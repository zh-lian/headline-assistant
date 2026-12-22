// 辛辣天蠍稿標助手 — 雙頁籤（稿標助手／歷史紀錄），手機優先、深色紅主色。
// 依核准設計：拿掉掃報/逐字/網址分析；保留三分類＋加辣、T2 點複製＋字數徽章、
// 自動存歷史；補好刪除/匯出/匯入/清空、載入重新生成、全文搜尋。

import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { actionFields } from "@hatch/space-sdk/fields" with { type: "macro" };
import type { Actions } from "../../server/src/actions";
import { api, type ApiResponse } from "./api";

const FIELDS = actionFields<typeof Actions>();

type Category = "social" | "politics" | "life";
type Filter = "all" | Category | "spicy";
type RecordOut = ApiResponse<typeof api, "generate">["record"];
type TitleItem = RecordOut["titles"][number];
type HistoryItem = ApiResponse<typeof api, "historyList">["items"][number];

const CATEGORIES: { value: Category; label: string }[] = [
  { value: "social", label: "社會線" },
  { value: "politics", label: "政治線" },
  { value: "life", label: "生活線" },
];
const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "全部" },
  { value: "social", label: "社會" },
  { value: "politics", label: "政治" },
  { value: "life", label: "生活" },
  { value: "spicy", label: "加辣" },
];

const categoryLabel = (c: Category) =>
  CATEGORIES.find((x) => x.value === c)?.label ?? c;

function formatTime(iso: string): string {
  return new Intl.DateTimeFormat("zh-TW", {
    timeZone: "Asia/Taipei",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(iso));
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      ok = false;
    }
    document.body.removeChild(ta);
    return ok;
  }
}

function download(filename: string, content: string) {
  const blob = new Blob([content], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function App() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<"generate" | "history">("generate");
  const [toast, setToast] = useState("");
  const toastTimer = useRef<number | undefined>(undefined);
  const showToast = (msg: string) => {
    setToast(msg);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(""), 2600);
  };
  const invalidateHistory = () =>
    queryClient.invalidateQueries({ queryKey: ["history"] });

  // 稿標助手狀態（切頁籤不中斷、不遺失）
  const [category, setCategory] = useState<Category>("social");
  const [isSpicy, setIsSpicy] = useState(false);
  const [draft, setDraft] = useState("");
  const [draftError, setDraftError] = useState("");
  const [result, setResult] = useState<RecordOut | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const resultRef = useRef<HTMLDivElement>(null);

  const generate = useMutation({
    mutationFn: () => api.generate({ draft: draft.trim(), category, isSpicy }),
    onSuccess: ({ record, fixRounds, elapsedMs }) => {
      setResult(record);
      invalidateHistory();
      const bad = record.titles.filter((t) => !t.compliant).length;
      const secs = (elapsedMs / 1000).toFixed(1);
      showToast(
        bad > 0
          ? `生成完成（${secs} 秒），已存入歷史（${bad} 條 T2 字數未合規）`
          : fixRounds > 0
            ? `生成完成（${secs} 秒），T2 字數已自動修正合規`
            : `生成完成（${secs} 秒），已存入歷史`,
      );
      requestAnimationFrame(() =>
        resultRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }),
      );
    },
    onError: (error) => {
      showToast(error instanceof Error ? error.message : "生成失敗，毛稿已保留，請再試一次");
    },
  });

  useEffect(() => {
    if (!generate.isPending) return;
    setElapsed(0);
    const started = Date.now();
    const id = window.setInterval(
      () => setElapsed(Math.floor((Date.now() - started) / 1000)),
      500,
    );
    return () => window.clearInterval(id);
  }, [generate.isPending]);

  const stageText =
    elapsed < 6 ? "分析毛稿中…" : elapsed < 20 ? "下稿頭與標題中…" : "字數校驗中…";
  // 進度感：單路完整注入生成實測平均約 27 秒（v4 回歸 17–36 秒），
  // 以 27 秒估算，逼近上限後放慢，不假裝完成
  const progressPct = Math.min(92, (elapsed / 27) * 92);

  const submitGenerate = () => {
    if (!draft.trim()) {
      setDraftError("請貼上新聞毛稿");
      showToast("請貼上新聞毛稿");
      return;
    }
    setDraftError("");
    generate.mutate();
  };

  const loadForRegenerate = (record: RecordOut) => {
    setCategory(record.category);
    setIsSpicy(record.isSpicy ?? false);
    setDraft(record.draft);
    setDraftError("");
    setTab("generate");
    window.scrollTo({ top: 0, behavior: "smooth" });
    showToast("毛稿已載入，調整後按生成稿標");
  };

  const accent = isSpicy ? "var(--accent-hot)" : "var(--accent)";

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <header className="sticky top-0 z-20 border-b border-[var(--border)] bg-[var(--bg)]/95 pt-safe backdrop-blur">
        <div
          className="mx-auto flex max-w-5xl gap-1 px-3 py-2"
          role="tablist"
          aria-label="主要頁籤"
        >
          {(
            [
              { value: "generate", label: "稿標助手" },
              { value: "history", label: "歷史紀錄" },
            ] as const
          ).map((t) => (
            <button
              key={t.value}
              type="button"
              role="tab"
              aria-selected={tab === t.value}
              onClick={() => setTab(t.value)}
              className="min-h-11 flex-1 rounded-lg text-base font-bold tracking-wide transition-colors"
              style={
                tab === t.value
                  ? { background: accent, color: "var(--on-accent)" }
                  : { background: "var(--surface)", color: "var(--dim)" }
              }
            >
              {t.label}
            </button>
          ))}
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-3 pb-10 pt-3 sm:px-4">
        {/* 稿標助手頁（保持掛載，切頁不中斷生成） */}
        <section hidden={tab !== "generate"} aria-label="稿標助手">
          <div
            className="flex gap-1 rounded-xl bg-[var(--surface)] p-1"
            role="radiogroup"
            aria-label="新聞分類"
          >
            {CATEGORIES.map((c) => (
              <button
                key={c.value}
                type="button"
                role="radio"
                aria-checked={category === c.value}
                onClick={() => setCategory(c.value)}
                className="min-h-12 flex-1 rounded-lg text-base font-bold transition-colors"
                style={
                  category === c.value
                    ? { background: accent, color: "var(--on-accent)" }
                    : { color: "var(--dim)" }
                }
              >
                {c.label}
              </button>
            ))}
          </div>

          <div className="mt-3 flex items-center justify-between rounded-xl bg-[var(--surface)] px-4 py-2">
            <span className="text-base font-bold">
              標題加辣模式
              <span className="ml-2 text-sm font-normal text-[var(--dim)]">
                {isSpicy ? "台式嗜血下標啟動" : "客觀編輯台下標"}
              </span>
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={isSpicy}
              aria-label="標題加辣模式"
              onClick={() => setIsSpicy((v) => !v)}
              className="relative h-9 w-16 shrink-0 rounded-full transition-colors"
              style={{ background: isSpicy ? "var(--accent-hot)" : "var(--surface-2)" }}
            >
              <span
                className="absolute top-1 h-7 w-7 rounded-full bg-white shadow ring-1 ring-black/20 transition-all"
                style={{ left: isSpicy ? "calc(100% - 2rem)" : "0.25rem" }}
              />
            </button>
          </div>

          <div className="relative mt-3">
            <label htmlFor="draft" className="sr-only">
              新聞毛稿
            </label>
            <textarea
              id="draft"
              {...FIELDS.generate.draft}
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                if (e.target.value.trim()) setDraftError("");
              }}
              placeholder="貼上新聞毛稿…"
              rows={10}
              className={`w-full resize-y rounded-xl border bg-[var(--surface)] p-4 pb-9 text-base leading-relaxed text-[var(--text)] placeholder:text-[var(--dim)] focus:outline-none ${
                isSpicy ? "spicy-glow border-transparent" : "border-[var(--border)]"
              }`}
            />
            <div className="absolute bottom-2 right-3 flex items-center gap-3">
              {draft && (
                <button
                  type="button"
                  onClick={() => {
                    setDraft("");
                    setDraftError("");
                  }}
                  className="min-h-8 px-1 text-sm text-[var(--dim)] underline underline-offset-2"
                >
                  清除
                </button>
              )}
              <span className="font-mono text-xs text-[var(--dim)]" aria-label="毛稿字數">
                {[...draft].length} 字
              </span>
            </div>
          </div>
          {draftError && (
            <p role="alert" className="mt-1 text-sm font-bold text-[var(--warn)]">
              {draftError}
            </p>
          )}

          <button
            type="button"
            onClick={submitGenerate}
            disabled={generate.isPending}
            className="mt-3 min-h-14 w-full rounded-xl text-lg font-black tracking-widest text-[var(--on-accent)] transition-opacity disabled:opacity-70"
            style={{ background: accent }}
          >
            {generate.isPending ? `${stageText}（${elapsed} 秒）` : "生成稿標"}
          </button>
          {generate.isPending && (
            <div
              className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--surface)]"
              role="progressbar"
              aria-label="生成進度"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(progressPct)}
            >
              <div
                className="h-full rounded-full transition-[width] duration-500 ease-out"
                style={{ width: `${progressPct}%`, background: accent }}
              />
            </div>
          )}

          {result && (
            <div ref={resultRef} className="mt-5 scroll-mt-20">
              <ResultBlock record={result} showToast={showToast} />
            </div>
          )}
        </section>

        {/* 歷史紀錄頁 */}
        <section hidden={tab !== "history"} aria-label="歷史紀錄">
          <HistoryView
            showToast={showToast}
            onLoadRegenerate={loadForRegenerate}
            onGoGenerate={() => setTab("generate")}
            invalidateHistory={invalidateHistory}
          />
        </section>
      </main>

      {toast && (
        <div
          role="status"
          className="fixed inset-x-0 bottom-safe-offset-4 z-30 mx-auto w-fit max-w-[92vw] rounded-full bg-[var(--surface-2)] px-4 py-2 text-center text-sm font-bold shadow-lg ring-1 ring-[var(--border)]"
        >
          {toast}
        </div>
      )}
    </div>
  );
}

function ResultBlock({
  record,
  showToast,
}: {
  record: RecordOut;
  showToast: (msg: string) => void;
}) {
  const copy = async (text: string, label: string) => {
    showToast((await copyText(text)) ? `已複製${label}` : "複製失敗，請長按選取複製");
  };
  const titlesText = record.titles.map((t) => `[T2] ${t.text}`).join("\n");
  const allText = [
    record.intro && `【主播稿頭】\n${record.intro}`,
    record.titles.length > 0 && `【各段標題】\n${titlesText}`,
  ]
    .filter(Boolean)
    .join("\n\n");

  if (!record.intro && record.titles.length === 0) {
    return (
      <div className="rounded-xl bg-[var(--surface)] p-4">
        <p className="mb-2 text-sm font-bold text-[var(--warn)]">
          這次輸出格式異常，以下是模型原文：
        </p>
        <pre className="whitespace-pre-wrap text-sm leading-relaxed">{record.replyRaw}</pre>
        <button
          type="button"
          onClick={() => copy(record.replyRaw, "原文")}
          className="mt-3 min-h-10 rounded-lg bg-[var(--surface-2)] px-4 text-sm font-bold"
        >
          複製原文
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {record.intro && (
        <div className="rounded-xl bg-[var(--surface)] p-4">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-black tracking-widest text-[var(--dim)]">
              主播稿頭
              <span className="ml-2 font-mono font-normal">
                {[...record.intro].length} 字
              </span>
            </h2>
            <button
              type="button"
              onClick={() => copy(record.intro, "主播稿頭")}
              className="min-h-9 rounded-lg bg-[var(--surface-2)] px-3 text-sm font-bold"
            >
              複製
            </button>
          </div>
          <p className="whitespace-pre-wrap text-base leading-relaxed">{record.intro}</p>
        </div>
      )}

      {record.titles.length > 0 && (
        <div className="rounded-xl bg-[var(--surface)] p-4">
          <div className="mb-2 flex items-center justify-between">
            <h2 className="text-sm font-black tracking-widest text-[var(--dim)]">
              T2 標題
              <span className="ml-2 font-normal">點一條即複製</span>
            </h2>
            <button
              type="button"
              onClick={() => copy(titlesText, "全部 T2")}
              className="min-h-9 rounded-lg bg-[var(--surface-2)] px-3 text-sm font-bold"
            >
              複製 T2
            </button>
          </div>
          <ul className="divide-y divide-[var(--border)]">
            {record.titles.map((t, i) => (
              <TitleRow key={i} title={t} onCopy={() => copy(t.text, "T2 標題")} />
            ))}
          </ul>
        </div>
      )}

      <button
        type="button"
        onClick={() => copy(allText, "全部內容")}
        className="min-h-12 w-full rounded-xl bg-[var(--surface-2)] text-base font-black tracking-widest ring-1 ring-[var(--border)]"
      >
        複製全部
      </button>

      {record.analysis && (
        <details className="rounded-xl bg-[var(--surface)] px-4 py-2">
          <summary className="cursor-pointer py-2 text-sm font-bold text-[var(--dim)]">
            編輯台分析邏輯
          </summary>
          <p className="whitespace-pre-wrap pb-3 text-sm leading-relaxed text-[var(--dim)]">
            {record.analysis}
          </p>
        </details>
      )}
    </div>
  );
}

function TitleRow({ title, onCopy }: { title: TitleItem; onCopy: () => void }) {
  return (
    <li>
      <button
        type="button"
        onClick={onCopy}
        aria-label={`複製標題：${title.text}，${title.count} 字`}
        className="flex w-full items-center gap-3 py-3 text-left"
      >
        <span className="min-w-0 flex-1 break-words text-base font-bold leading-snug">
          {title.text}
        </span>
        <span
          className="shrink-0 rounded-full px-2 py-0.5 font-mono text-xs font-bold"
          style={
            title.compliant
              ? { background: "color-mix(in srgb, var(--ok) 18%, transparent)", color: "var(--ok)" }
              : { background: "color-mix(in srgb, var(--warn) 18%, transparent)", color: "var(--warn)" }
          }
        >
          {title.count} 字
        </span>
      </button>
    </li>
  );
}

function HistoryView({
  showToast,
  onLoadRegenerate,
  onGoGenerate,
  invalidateHistory,
}: {
  showToast: (msg: string) => void;
  onLoadRegenerate: (record: RecordOut) => void;
  onGoGenerate: () => void;
  invalidateHistory: () => void;
}) {
  const [queryInput, setQueryInput] = useState("");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [limit, setLimit] = useState(10);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [confirm, setConfirm] = useState<
    | { kind: "delete"; id: number }
    | { kind: "clear" }
    | null
  >(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const id = window.setTimeout(() => {
      setQuery(queryInput.trim());
      setLimit(10);
    }, 300);
    return () => window.clearTimeout(id);
  }, [queryInput]);

  const list = useQuery({
    queryKey: ["history", "list", query, filter, limit],
    queryFn: () => api.historyList({ query, filter, limit, offset: 0 }),
  });
  const detail = useQuery({
    queryKey: ["history", "detail", selectedId],
    queryFn: () => api.historyGet({ id: selectedId ?? 0 }),
    enabled: selectedId !== null,
  });

  const deleteMutation = useMutation({
    mutationFn: (id: number) => api.historyDelete({ id }),
    onSuccess: () => {
      setConfirm(null);
      setSelectedId(null);
      invalidateHistory();
      showToast("已刪除該筆紀錄");
    },
    onError: () => showToast("刪除失敗，請再試一次"),
  });
  const clearMutation = useMutation({
    mutationFn: () => api.historyClear({}),
    onSuccess: ({ deleted }) => {
      setConfirm(null);
      setSelectedId(null);
      invalidateHistory();
      showToast(`已清空 ${deleted} 筆歷史紀錄`);
    },
    onError: () => showToast("清空失敗，請再試一次"),
  });
  const exportMutation = useMutation({
    mutationFn: (id?: number) => api.historyExport(id ? { id } : {}),
    onSuccess: ({ filename, json, count }) => {
      if (count === 0) {
        showToast("沒有紀錄可匯出");
        return;
      }
      download(filename, json);
      showToast(`已匯出 ${count} 筆紀錄`);
    },
    onError: () => showToast("匯出失敗，請再試一次"),
  });
  const importMutation = useMutation({
    mutationFn: (json: string) => api.historyImport({ json }),
    onSuccess: ({ imported, skipped }) => {
      invalidateHistory();
      showToast(
        skipped > 0
          ? `已匯入 ${imported} 筆，略過 ${skipped} 筆非稿標紀錄`
          : `已匯入 ${imported} 筆紀錄`,
      );
    },
    onError: (error) =>
      showToast(error instanceof Error ? error.message : "匯入失敗，請確認檔案格式"),
  });

  const items = list.data?.items ?? [];
  const total = list.data?.total ?? 0;
  const record = detail.data?.record ?? null;

  return (
    <div className="lg:grid lg:grid-cols-[380px_1fr] lg:items-start lg:gap-4">
      <div className={selectedId !== null ? "hidden lg:block" : ""}>
        <label htmlFor="history-search" className="sr-only">
          搜尋歷史紀錄
        </label>
        <input
          id="history-search"
          {...FIELDS.historyList.query}
          type="search"
          value={queryInput}
          onChange={(e) => setQueryInput(e.target.value)}
          placeholder="搜尋毛稿、稿頭、標題…"
          className="min-h-12 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 text-base text-[var(--text)] placeholder:text-[var(--dim)] focus:outline-none"
        />
        <div className="mt-2 flex gap-1" role="radiogroup" aria-label="分類篩選">
          {FILTERS.map((f) => (
            <button
              key={f.value}
              type="button"
              role="radio"
              aria-checked={filter === f.value}
              onClick={() => {
                setFilter(f.value);
                setLimit(10);
              }}
              className="min-h-10 flex-1 rounded-lg text-sm font-bold"
              style={
                filter === f.value
                  ? { background: "var(--accent)", color: "var(--on-accent)" }
                  : { background: "var(--surface)", color: "var(--dim)" }
              }
            >
              {f.label}
            </button>
          ))}
        </div>

        {list.isPending ? (
          <p className="py-10 text-center text-sm text-[var(--dim)]">載入歷史紀錄中…</p>
        ) : list.isError ? (
          <div className="py-10 text-center">
            <p className="text-sm text-[var(--warn)]">歷史紀錄載入失敗</p>
            <button
              type="button"
              onClick={() => list.refetch()}
              className="mt-3 min-h-10 rounded-lg bg-[var(--surface-2)] px-4 text-sm font-bold"
            >
              重新載入
            </button>
          </div>
        ) : items.length === 0 ? (
          <div className="py-12 text-center">
            <p className="text-base font-bold">
              {query || filter !== "all" ? "找不到符合的紀錄" : "還沒有歷史紀錄"}
            </p>
            <p className="mt-1 text-sm text-[var(--dim)]">
              {query || filter !== "all"
                ? "換個關鍵字或篩選試試"
                : "生成第一組稿標後，會自動存在這裡"}
            </p>
            {!query && filter === "all" && (
              <button
                type="button"
                onClick={onGoGenerate}
                className="mt-4 min-h-11 rounded-xl bg-[var(--accent)] px-5 font-black text-[var(--on-accent)]"
              >
                去生成稿標
              </button>
            )}
          </div>
        ) : (
          <>
            <p className="mt-3 text-xs text-[var(--dim)]">共 {total} 筆</p>
            <ul className="mt-1 space-y-2">
              {items.map((item) => (
                <HistoryCard
                  key={item.id}
                  item={item}
                  selected={selectedId === item.id}
                  onSelect={() => setSelectedId(item.id)}
                />
              ))}
            </ul>
            {items.length < total && (
              <button
                type="button"
                onClick={() => setLimit((v) => v + 10)}
                className="mt-3 min-h-11 w-full rounded-xl bg-[var(--surface)] text-sm font-bold text-[var(--dim)]"
              >
                載入更多（已顯示 {items.length} / {total}）
              </button>
            )}
          </>
        )}

        <div className="mt-6 flex gap-2 border-t border-[var(--border)] pt-4">
          <button
            type="button"
            onClick={() => exportMutation.mutate(undefined)}
            disabled={exportMutation.isPending}
            className="min-h-11 flex-1 rounded-xl bg-[var(--surface)] text-sm font-bold disabled:opacity-60"
          >
            匯出全部
          </button>
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={importMutation.isPending}
            className="min-h-11 flex-1 rounded-xl bg-[var(--surface)] text-sm font-bold disabled:opacity-60"
          >
            {importMutation.isPending ? "匯入中…" : "匯入舊紀錄"}
          </button>
          <button
            type="button"
            onClick={() => setConfirm({ kind: "clear" })}
            className="min-h-11 flex-1 rounded-xl bg-[var(--surface)] text-sm font-bold text-[var(--accent-hot)]"
          >
            清空全部
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            aria-label="選擇要匯入的 JSON 檔"
            className="hidden"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file) return;
              importMutation.mutate(await file.text());
            }}
          />
        </div>
      </div>

      <div className={selectedId === null ? "hidden lg:block" : ""}>
        {selectedId === null ? (
          <p className="hidden py-16 text-center text-sm text-[var(--dim)] lg:block">
            點左側一筆紀錄查看詳情
          </p>
        ) : detail.isPending ? (
          <p className="py-10 text-center text-sm text-[var(--dim)]">載入詳情中…</p>
        ) : !record ? (
          <div className="py-10 text-center">
            <p className="text-sm text-[var(--warn)]">這筆紀錄不存在或已被刪除</p>
            <button
              type="button"
              onClick={() => setSelectedId(null)}
              className="mt-3 min-h-10 rounded-lg bg-[var(--surface-2)] px-4 text-sm font-bold lg:hidden"
            >
              返回列表
            </button>
          </div>
        ) : (
          <div>
            <button
              type="button"
              onClick={() => setSelectedId(null)}
              className="mb-3 min-h-10 rounded-lg bg-[var(--surface)] px-4 text-sm font-bold lg:hidden"
            >
              ← 返回列表
            </button>
            <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
              <CategoryBadge category={record.category} isSpicy={record.isSpicy} />
              <span className="font-mono text-xs text-[var(--dim)]">
                {formatTime(record.createdAt)}
              </span>
            </div>

            <ResultBlock record={record} showToast={showToast} />

            <details className="mt-3 rounded-xl bg-[var(--surface)] px-4 py-2">
              <summary className="cursor-pointer py-2 text-sm font-bold text-[var(--dim)]">
                毛稿原文
              </summary>
              <p className="whitespace-pre-wrap pb-2 text-sm leading-relaxed">{record.draft}</p>
              <button
                type="button"
                onClick={async () =>
                  showToast(
                    (await copyText(record.draft)) ? "已複製毛稿" : "複製失敗，請長按選取複製",
                  )
                }
                className="mb-3 min-h-9 rounded-lg bg-[var(--surface-2)] px-3 text-sm font-bold"
              >
                複製毛稿
              </button>
            </details>

            <div className="mt-3 flex gap-2">
              <button
                type="button"
                onClick={() => onLoadRegenerate(record)}
                className="min-h-12 flex-[2] rounded-xl bg-[var(--accent)] font-black text-[var(--on-accent)]"
              >
                載入重新生成
              </button>
              <button
                type="button"
                onClick={() => exportMutation.mutate(record.id)}
                disabled={exportMutation.isPending}
                className="min-h-12 flex-1 rounded-xl bg-[var(--surface)] text-sm font-bold disabled:opacity-60"
              >
                匯出此筆
              </button>
              <button
                type="button"
                onClick={() => setConfirm({ kind: "delete", id: record.id })}
                className="min-h-12 flex-1 rounded-xl bg-[var(--surface)] text-sm font-bold text-[var(--accent-hot)]"
              >
                刪除
              </button>
            </div>
          </div>
        )}
      </div>

      {confirm && (
        <div
          className="fixed inset-0 z-40 flex items-end justify-center bg-black/70 p-4 sm:items-center"
          role="alertdialog"
          aria-modal="true"
          aria-label={confirm.kind === "clear" ? "確認清空全部歷史" : "確認刪除紀錄"}
        >
          <div className="w-full max-w-sm rounded-2xl bg-[var(--surface)] p-5 pb-safe">
            <p className="text-base font-black">
              {confirm.kind === "clear" ? "清空全部歷史紀錄？" : "刪除這筆紀錄？"}
            </p>
            <p className="mt-1 text-sm text-[var(--dim)]">
              {confirm.kind === "clear"
                ? "所有毛稿與稿標都會被刪掉，無法復原。分享前清空可用這裡，建議先匯出備份。"
                : "刪掉後無法復原。"}
            </p>
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => setConfirm(null)}
                className="min-h-12 flex-1 rounded-xl bg-[var(--surface-2)] font-bold"
              >
                取消
              </button>
              <button
                type="button"
                disabled={deleteMutation.isPending || clearMutation.isPending}
                onClick={() =>
                  confirm.kind === "clear"
                    ? clearMutation.mutate()
                    : deleteMutation.mutate(confirm.id)
                }
                className="min-h-12 flex-1 rounded-xl bg-[var(--accent-hot)] font-black text-white disabled:opacity-60"
              >
                {confirm.kind === "clear" ? "確認清空" : "確認刪除"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function CategoryBadge({
  category,
  isSpicy,
}: {
  category: Category;
  isSpicy: boolean | null;
}) {
  return (
    <span className="flex shrink-0 items-center gap-1">
      <span className="rounded-full bg-[var(--surface-2)] px-2 py-0.5 text-xs font-bold">
        {categoryLabel(category)}
      </span>
      {isSpicy && (
        <span className="rounded-full bg-[var(--accent-hot)] px-2 py-0.5 text-xs font-black text-white">
          加辣
        </span>
      )}
    </span>
  );
}

function HistoryCard({
  item,
  selected,
  onSelect,
}: {
  item: HistoryItem;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <li>
      <button
        type="button"
        onClick={onSelect}
        aria-label={`查看紀錄：${item.summary}`}
        className="w-full rounded-xl bg-[var(--surface)] p-3 text-left"
        style={selected ? { boxShadow: "inset 0 0 0 2px var(--accent)" } : undefined}
      >
        <span className="flex items-start gap-2">
          <span className="line-clamp-2 min-w-0 flex-1 break-words text-sm font-bold leading-snug">
            {item.summary || "（無稿頭）"}
          </span>
          <CategoryBadge category={item.category} isSpicy={item.isSpicy} />
        </span>
        <span className="mt-1 block font-mono text-xs text-[var(--dim)]">
          {formatTime(item.createdAt)} · T2 {item.titleCount} 條
        </span>
      </button>
    </li>
  );
}
