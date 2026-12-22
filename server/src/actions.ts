// Actions for 辛辣天蠍稿標助手 — ported from zh-lian/news-ai
// (headline assistant + history only). Prompts live in ./prompts.ts,
// verbatim from the original server.js; generation runs on Muse inference.

import { defineAction, z, type ActionsModule, type Ctx } from "@hatch/space-sdk";
import { and, desc, eq, like, or, sql } from "drizzle-orm";
import * as schema from "./schema";
import {
  COMMON_CALIBRATION,
  GENERAL_CALIBRATION,
  HEADLINE_PROMPTS,
  INTRO_CALIBRATIONS,
  SPICY_CALIBRATION,
  SPICY_OVERRIDE,
  buildHeadlinePrompt,
  findPromptAttack,
  type HeadlineCategory,
} from "./prompts";

const categorySchema = z.enum(["social", "politics", "life"]);
const titleSchema = z.object({
  text: z.string(),
  count: z.number(),
  compliant: z.boolean(),
});
type TitleItem = z.infer<typeof titleSchema>;

const recordSchema = z.object({
  id: z.number(),
  createdAt: z.string(),
  category: categorySchema,
  isSpicy: z.boolean().nullable(),
  draft: z.string(),
  replyRaw: z.string(),
  analysis: z.string(),
  intro: z.string(),
  titles: z.array(titleSchema),
  model: z.string(),
});
type RecordOut = z.infer<typeof recordSchema>;

const MODEL_LABEL = "muse-inference";
const T2_MIN = 16;
const T2_MAX = 18;

function countChars(text: string): number {
  return [...text].length;
}

function toTitle(text: string): TitleItem {
  const count = countChars(text);
  return { text, count, compliant: count >= T2_MIN && count <= T2_MAX };
}

// 標點全形正規化（程式保證，不靠模型自律）：! ? : 轉全形、直引號轉「」。
// 全形與半形同為 1 字元，不影響 T2 字數；半形空格斷句保留。
function normalizeTitlePunctuation(text: string): string {
  return text
    .replace(/"([^"]*)"/g, "「$1」")
    .replace(/"/g, "」")
    .replace(/!/g, "！")
    .replace(/\?/g, "？")
    .replace(/:/g, "：");
}

function cleanTitleLine(line: string): string {
  return normalizeTitlePunctuation(
    line
      .replace(/\*\*/g, "")
      .replace(/^\s*(?:[-*•]|\d+[.)、])\s*/, "")
      .replace(/\[T2\]/gi, "")
      .replace(/[（(]\s*\d+\s*字\s*[）)]\s*$/, "")
      .replace(/\s+/g, " ")
      .trim(),
  );
}

type Parsed = { analysis: string; intro: string; titles: TitleItem[] };

// Tolerant three-section parse, mirroring the original parseJsonOrMarkdown:
// 【編輯台分析邏輯】/【主播稿頭】/【各段標題】 with **段名：** aliases.
function parseReply(reply: string): Parsed {
  const lines = reply.replace(/\r\n/g, "\n").split("\n");
  const headerKind = (line: string): "analysis" | "intro" | "titles" | null => {
    const s = line.trim();
    if (s.length > 40) return null;
    if (/編輯台分析邏輯/.test(s)) return "analysis";
    if (/主播稿頭/.test(s)) return "intro";
    if (/各段.*標題|各段落.*標題/.test(s)) return "titles";
    return null;
  };
  const sections: Record<string, string[]> = { analysis: [], intro: [], titles: [] };
  let current: string | null = null;
  for (const line of lines) {
    const kind = headerKind(line);
    if (kind) {
      current = kind;
      continue;
    }
    if (current) sections[current]?.push(line);
  }
  const join = (arr: string[] | undefined) =>
    (arr ?? []).join("\n").replace(/\*\*/g, "").trim();
  const titles = (sections.titles ?? [])
    .map(cleanTitleLine)
    .filter((t) => t.length >= 6 && !/^[（(註說]/.test(t))
    .slice(0, 8)
    .map(toTitle);
  return { analysis: join(sections.analysis), intro: join(sections.intro), titles };
}

function distanceToRange(count: number): number {
  if (count < T2_MIN) return T2_MIN - count;
  if (count > T2_MAX) return count - T2_MAX;
  return 0;
}

// T2 字數程式驗證＋自動修正迴圈（原版沒有，移植升級）：
// 不合格條目丟回模型只重寫該批，最多 2 輪；仍不合格保留最接近者，
// 前端照原版亮橘色標示。
async function fixTitles(
  ctx: Ctx,
  titles: TitleItem[],
  isSpicy: boolean,
): Promise<{ titles: TitleItem[]; rounds: number }> {
  let current = titles;
  let rounds = 0;
  for (let round = 0; round < 2; round++) {
    const bad = current
      .map((t, i) => ({ t, i }))
      .filter(({ t }) => !t.compliant);
    if (bad.length === 0) break;
    rounds++;
    const list = bad
      .map(({ t }, n) => `${n + 1}. 「${t.text}」（目前 ${t.count} 字）`)
      .join("\n");
    const prompt = [
      "你是電視新聞編輯台，專門校正 T2 標題字數。以下每一條標題字數不合格，請逐條重寫。",
      "",
      "鐵律：",
      `- 每條重寫後含半形空格與標點，總字數必須剛好 ${T2_MIN}、17 或 ${T2_MAX} 字，逐字計算，空格也算一字。`,
      "- 保留原標題的事實與意思，只增刪字詞調整長度，不要換新聞點。",
      "- 用半形空格斷句；冒號僅限人物發言；驚嘆號節制使用。",
      "- 標點一律全形（！？：），引號用「」，禁止半形 ! ? : 與直引號。",
      isSpicy
        ? "- 禁止「太冷血！」「太誇張！」類形容詞罐頭開場，辣度藏在動詞與畫面裡。"
        : "- 維持客觀編輯台語氣，禁用「吵翻天」「火大」「噴飛」等加辣詞彙。",
      "- 一律繁體中文。不要加 [T2] 前綴，不要標註字數。",
      "",
      "不合格標題：",
      list,
    ].join("\n");
    try {
      const out = await ctx.inference.complete(prompt, {
        schema: z.object({ titles: z.array(z.string()) }),
        timeout_secs: 120,
      });
      if (out.titles.length !== bad.length) break;
      const next = [...current];
      bad.forEach(({ t, i }, n) => {
        const candidate = cleanTitleLine(out.titles[n] ?? "");
        if (!candidate) return;
        const rewritten = toTitle(candidate);
        if (distanceToRange(rewritten.count) <= distanceToRange(t.count)) {
          next[i] = rewritten;
        }
      });
      current = next;
    } catch {
      break;
    }
  }
  return { titles: current, rounds };
}

function rowToRecord(row: typeof schema.headlineHistory.$inferSelect): RecordOut {
  let titles: TitleItem[] = [];
  try {
    const parsed: unknown = JSON.parse(row.titles);
    if (Array.isArray(parsed)) {
      titles = parsed
        .filter(
          (t): t is { text: string } =>
            typeof t === "object" && t !== null && typeof (t as { text?: unknown }).text === "string",
        )
        .map((t) => toTitle(t.text));
    }
  } catch {
    titles = [];
  }
  return {
    id: row.id,
    createdAt: row.createdAt.toISOString(),
    category: row.category,
    isSpicy: row.isSpicy,
    draft: row.draft,
    replyRaw: row.replyRaw,
    analysis: row.analysis,
    intro: row.intro,
    titles,
    model: row.model,
  };
}

export const Actions = {
  generate: defineAction({
    description:
      "依新聞線（社會/政治/生活）與加辣開關，用原版提示詞生成主播稿頭與 T2 標題，驗證 T2 字數並自動修正，成功後寫入歷史。",
    request: z.object({
      draft: z.string().trim().min(1, "請貼上新聞毛稿").max(20000),
      category: categorySchema.default("social"),
      isSpicy: z.boolean().default(false),
    }),
    response: z.object({
      record: recordSchema,
      fixRounds: z.number(),
      elapsedMs: z.number(),
    }),
    async handler(ctx, args) {
      const startedAt = Date.now();
      if (findPromptAttack({ message: args.draft })) {
        throw new Error("輸入內容疑似包含提示詞攻擊，已拒絕送入模型。");
      }
      const category: HeadlineCategory = args.category;
      // 鐵律：原文提示詞逐字完整注入，組裝順序照原版——
      // 分類提示詞 → 加辣覆寫（isSpicy）→ 輸出鐵律 → 毛稿，單路一次生成。
      // 補充校準只能附加在原文之後、輸出鐵律之前，不取代或弱化原文；
      // 不做平行拆分（拆分會改寫輸出鐵律第 5 條、稀釋稿頭設計）。
      let selected: string = HEADLINE_PROMPTS[category] ?? HEADLINE_PROMPTS.politics;
      if (args.isSpicy) selected += SPICY_OVERRIDE;
      selected += args.isSpicy ? SPICY_CALIBRATION : GENERAL_CALIBRATION;
      selected += INTRO_CALIBRATIONS[category] ?? "";
      selected += COMMON_CALIBRATION;
      const prompt = buildHeadlinePrompt(selected, args.draft);

      const completeOnce = async (): Promise<string> => {
        try {
          const out = await ctx.inference.complete(prompt, {
            schema: z.object({ reply: z.string() }),
            timeout_secs: 240,
          });
          return out.reply.trim();
        } catch {
          const out = await ctx.inference.complete(prompt, {
            schema: z.object({ reply: z.string() }),
            timeout_secs: 240,
          });
          return out.reply.trim();
        }
      };
      const replyText = await completeOnce();
      if (!replyText) {
        throw new Error("模型沒有回傳內容，請再試一次。");
      }
      const parsed: Parsed = parseReply(replyText);
      // 修正迴圈只在 T2 字數不合規時才觸發（合規直接回傳，不多往返）
      const fixed = await fixTitles(ctx, parsed.titles, args.isSpicy);
      // reply_raw 以原版三段格式組裝保存（標題為修正後最終版），歷史格式不變；
      // 三段全解析不到時保留模型原文，前端照舊顯示原文供複製。
      const assembled = [
        parsed.analysis && `【編輯台分析邏輯】\n${parsed.analysis}`,
        parsed.intro && `【主播稿頭】\n${parsed.intro}`,
        fixed.titles.length > 0 &&
          `【各段標題】\n${fixed.titles.map((t) => `[T2] ${t.text} (${t.count}字)`).join("\n")}`,
      ]
        .filter(Boolean)
        .join("\n\n");
      const reply = assembled || replyText;

      const db = ctx.db<typeof schema>();
      const [inserted] = await db
        .insert(schema.headlineHistory)
        .values({
          category,
          isSpicy: args.isSpicy,
          draft: args.draft,
          replyRaw: reply,
          analysis: parsed.analysis,
          intro: parsed.intro,
          titles: JSON.stringify(fixed.titles),
          model: MODEL_LABEL,
        })
        .returning();
      if (!inserted) throw new Error("寫入歷史失敗。");
      ctx.invalidateQueries();
      return {
        record: rowToRecord(inserted),
        fixRounds: fixed.rounds,
        elapsedMs: Date.now() - startedAt,
      };
    },
  }),

  historyList: defineAction({
    description: "列出歷史紀錄（新到舊），支援全文搜尋（毛稿＋稿頭＋標題）與分類/加辣篩選、分頁。",
    request: z.object({
      query: z.string().trim().max(200).default(""),
      filter: z.enum(["all", "social", "politics", "life", "spicy"]).default("all"),
      limit: z.number().int().positive().max(50).default(10),
      offset: z.number().int().nonnegative().default(0),
    }),
    response: z.object({
      items: z.array(
        z.object({
          id: z.number(),
          createdAt: z.string(),
          category: categorySchema,
          isSpicy: z.boolean().nullable(),
          summary: z.string(),
          titleCount: z.number(),
        }),
      ),
      total: z.number(),
    }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const conditions = [];
      if (args.filter === "spicy") {
        conditions.push(eq(schema.headlineHistory.isSpicy, true));
      } else if (args.filter !== "all") {
        conditions.push(eq(schema.headlineHistory.category, args.filter));
      }
      if (args.query) {
        const escaped = args.query.replace(/[%_\\]/g, (c) => `\\${c}`);
        const pattern = `%${escaped}%`;
        conditions.push(
          or(
            like(schema.headlineHistory.draft, pattern),
            like(schema.headlineHistory.intro, pattern),
            like(schema.headlineHistory.titles, pattern),
          ),
        );
      }
      const where = conditions.length ? and(...conditions) : undefined;
      const rows = await db
        .select()
        .from(schema.headlineHistory)
        .where(where)
        .orderBy(desc(schema.headlineHistory.id))
        .limit(args.limit)
        .offset(args.offset);
      const [countRow] = await db
        .select({ n: sql<number>`count(*)` })
        .from(schema.headlineHistory)
        .where(where);
      return {
        items: rows.map((row) => {
          const record = rowToRecord(row);
          const summarySource = record.intro || record.draft;
          return {
            id: record.id,
            createdAt: record.createdAt,
            category: record.category,
            isSpicy: record.isSpicy,
            summary: summarySource.split("\n")[0]?.slice(0, 80) ?? "",
            titleCount: record.titles.length,
          };
        }),
        total: countRow?.n ?? 0,
      };
    },
  }),

  historyGet: defineAction({
    description: "取得單筆歷史紀錄完整內容（毛稿、稿頭、T2、分析邏輯）。",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ record: recordSchema.nullable() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const [row] = await db
        .select()
        .from(schema.headlineHistory)
        .where(eq(schema.headlineHistory.id, args.id))
        .limit(1);
      return { record: row ? rowToRecord(row) : null };
    },
  }),

  historyDelete: defineAction({
    description: "刪除單筆歷史紀錄。",
    request: z.object({ id: z.number().int().positive() }),
    response: z.object({ ok: z.boolean() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      await db
        .delete(schema.headlineHistory)
        .where(eq(schema.headlineHistory.id, args.id));
      ctx.invalidateQueries();
      return { ok: true };
    },
  }),

  historyExport: defineAction({
    description: "匯出歷史紀錄 JSON（給 id 匯出單筆，省略匯出全部），供下載備份。",
    request: z.object({ id: z.number().int().positive().optional() }),
    response: z.object({ filename: z.string(), json: z.string(), count: z.number() }),
    async handler(ctx, args) {
      const db = ctx.db<typeof schema>();
      const rows = args.id
        ? await db
            .select()
            .from(schema.headlineHistory)
            .where(eq(schema.headlineHistory.id, args.id))
        : await db
            .select()
            .from(schema.headlineHistory)
            .orderBy(desc(schema.headlineHistory.id));
      const records = rows.map(rowToRecord);
      const stamp = new Date().toISOString().slice(0, 10);
      return {
        filename: args.id
          ? `headline-history-${args.id}.json`
          : `headline-history-${stamp}.json`,
        json: JSON.stringify(
          { app: "xin-la-tian-xie-gao-biao-zhu-shou", exportedAt: new Date().toISOString(), records },
          null,
          2,
        ),
        count: records.length,
      };
    },
  }),

  historyImport: defineAction({
    description:
      "匯入舊紀錄 JSON：支援本 app 匯出格式與原版 IndexedDB 匯出（只挑 type=headline，is_spicy 未知）。",
    request: z.object({ json: z.string().min(2).max(5_000_000) }),
    response: z.object({ imported: z.number(), skipped: z.number() }),
    async handler(ctx, args) {
      let data: unknown;
      try {
        data = JSON.parse(args.json);
      } catch {
        throw new Error("匯入失敗：不是有效的 JSON 檔。");
      }
      const rawList: unknown[] = Array.isArray(data)
        ? data
        : Array.isArray((data as { records?: unknown }).records)
          ? ((data as { records: unknown[] }).records)
          : Array.isArray((data as { history?: unknown }).history)
            ? ((data as { history: unknown[] }).history)
            : [];
      if (rawList.length === 0) throw new Error("匯入失敗：檔案裡找不到紀錄。");
      if (rawList.length > 2000) throw new Error("匯入失敗：紀錄超過 2000 筆上限。");

      type NewRow = typeof schema.headlineHistory.$inferInsert;
      const rows: NewRow[] = [];
      let skipped = 0;
      const asCategory = (v: unknown): HeadlineCategory =>
        v === "social" || v === "politics" || v === "life" ? v : "politics";
      const asDate = (v: unknown): Date => {
        const d = typeof v === "string" ? new Date(v) : new Date();
        return Number.isNaN(d.getTime()) ? new Date() : d;
      };

      for (const item of rawList) {
        if (typeof item !== "object" || item === null) {
          skipped++;
          continue;
        }
        const r = item as Record<string, unknown>;
        // 本 app 匯出格式
        if (typeof r.draft === "string" && typeof r.replyRaw === "string") {
          const parsed = parseReply(r.replyRaw);
          rows.push({
            createdAt: asDate(r.createdAt),
            category: asCategory(r.category),
            isSpicy: typeof r.isSpicy === "boolean" ? r.isSpicy : null,
            draft: r.draft,
            replyRaw: r.replyRaw,
            analysis: typeof r.analysis === "string" ? r.analysis : parsed.analysis,
            intro: typeof r.intro === "string" ? r.intro : parsed.intro,
            titles: JSON.stringify(
              Array.isArray(r.titles)
                ? r.titles
                    .filter(
                      (t): t is { text: string } =>
                        typeof t === "object" &&
                        t !== null &&
                        typeof (t as { text?: unknown }).text === "string",
                    )
                    .map((t) => toTitle(t.text))
                : parsed.titles,
            ),
            model: typeof r.model === "string" && r.model ? r.model : "imported",
          });
          continue;
        }
        // 原版 IndexedDB 格式：{ type, input, output, meta: { category }, createdAt }
        if (r.type === "headline" && typeof r.input === "string" && typeof r.output === "string") {
          const meta = (typeof r.meta === "object" && r.meta !== null ? r.meta : {}) as Record<
            string,
            unknown
          >;
          const parsed = parseReply(r.output);
          rows.push({
            createdAt: asDate(r.createdAt),
            category: asCategory(meta.category),
            isSpicy: null,
            draft: r.input,
            replyRaw: r.output,
            analysis: parsed.analysis,
            intro: parsed.intro,
            titles: JSON.stringify(parsed.titles),
            model: "legacy-import",
          });
          continue;
        }
        skipped++;
      }
      if (rows.length === 0) throw new Error("匯入失敗：沒有可匯入的稿標紀錄。");
      const db = ctx.db<typeof schema>();
      await db.insert(schema.headlineHistory).values(rows);
      ctx.invalidateQueries();
      return { imported: rows.length, skipped };
    },
  }),

  historyClear: defineAction({
    description: "清空全部歷史紀錄（分享前使用，需前端確認）。",
    request: z.object({}),
    response: z.object({ deleted: z.number() }),
    async handler(ctx) {
      const db = ctx.db<typeof schema>();
      const [countRow] = await db
        .select({ n: sql<number>`count(*)` })
        .from(schema.headlineHistory);
      await db.delete(schema.headlineHistory);
      ctx.invalidateQueries();
      return { deleted: countRow?.n ?? 0 };
    },
  }),
} satisfies ActionsModule;
