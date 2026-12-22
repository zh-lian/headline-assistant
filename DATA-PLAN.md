# Data Plan

## Context provenance
- `只移植稿標助手以及歷史紀錄幫我分析` / `按照這個做 介面要把用不到的移除 必要時重新設計介面 你先開一版設計prompt讓我核` / `核准，照這個設計做` (prior user statements; scope = headline assistant + history only, approved design at ~/workspace/news-ai-design-prompt.md, analysis at ~/workspace/news-ai-headline-history-analysis.md)
- 設計 prompt 定案：雙頁籤（稿標助手／歷史紀錄）、手機優先、深色紅主色、拿掉掃報/逐字/網址分析與 KPI 裝飾卡；保留三分類＋加辣、T2 點複製＋字數徽章、自動存歷史、injection 防護；補好 is_spicy、刪除/匯出按鈕、載入重新生成、全文搜尋、T2 字數自動修正迴圈（最多 2 輪）、舊紀錄匯入。
- 提示詞必須原文搬移自用戶私人 repo zh-lian/news-ai 的 server.js，存 server 端、不進前端、不貼到公開文件或回覆。

## Tested sources
### GitHub 私人 repo zh-lian/news-ai（server.js，build-time 抽取）
**Used by**: build-time 產生 server/src/prompts.ts（HEADLINE_PROMPTS 三分類、加辣覆寫、輸出鐵律包裝、prompt injection 攔截清單）；runtime 不連 GitHub
**Test command**: `/opt/hatch/bin/github call-read-tool --name get_file_contents --arguments-json '{"owner":"zh-lian","repo":"news-ai","path":"server.js"}' > /tmp/news-ai-server.json`
**Sample output**: exit 0，270,628 bytes；檔案 4,566 行。定位：PROMPT_ATTACK_PATTERNS/KEYWORDS + findPromptAttack 約 L2446–2504；HEADLINE_PROMPTS L4121–4259（social L4122、politics L4167、life L4220）；加辣覆寫 L4269–4290；輸出鐵律 L4303–4322（${selectedSystemInstruction} … ${message}）。HEADLINE 段 5,120 字元、加辣 1,245 字元、鐵律 253 字元，皆無非預期 ${} 插值，可程式化原文抽取成 TS 常數，避免人工重打錯字。
**Processing**: 以 Python 腳本依行號邊界抽取原文寫入 server/src/prompts.ts：HEADLINE_PROMPTS 物件、SPICY_OVERRIDE 模板、buildHeadlinePrompt(selected, message) 模板、injection patterns/keywords/findPromptAttack。組裝順序與原版一致：分類提示詞 → 加辣覆寫（isSpicy 時）→ 輸出鐵律 → 毛稿。分類查不到 fallback politics（原版行為）；UI 預設社會線。

### Muse 內建推理 ctx.inference.complete（取代 Gemini key）
**Used by**: generate action（主生成＋T2 字數修正迴圈）
**Test command**: `bun /opt/muse/assets/spaces/ts-runtime/dist/probe-ctx.js < /tmp/probe-inference.ts`（schema {reply: string}，三段格式＋T2 16–18 字規則＋一篇社會線測試毛稿）
**Sample output**: 約 17 秒回傳，正確三段【編輯台分析邏輯】【主播稿頭】【各段標題】，3 條 T2 實算 16/17/16 字全合規。
**Processing**: schema 用 { reply: string } 包裝，reply 內仍是原版三段純文字，server 解析三段（容錯段名別名）、逐條以 [...line].length（含半形空格標點）驗證 T2 16–18 字；不合格條目丟回模型只重寫該條，最多 2 輪；仍不合格照原版橘色標示。ctx.inference 無 temperature 參數（原版一般 0.2／加辣 0.7 無法直接對應），以提示詞原文為準，model 欄位記錄 'muse-inference' 供日後 A/B 追溯。

## 2026-12-22 微調＋速度優化（對抗測驗 v1 後，用戶核准）
- 原文提示詞不動，附加校準覆寫（server/src/prompts.ts 的 *_CALIBRATION）：加辣禁「太冷血！」類形容詞罐頭開場＋標點全形；一般模式禁「吵翻天／火大／噴飛」等加辣詞；稿頭必帶毛稿最有感具體數字；分析段限 2–3 句 80 字。標點另以程式正規化（! ? : → ！？：、直引號 → 「」）保證，字數不變。
- 速度：生成拆「分析＋稿頭」「T2 標題」兩路平行推理（失敗各重試一次），reply_raw 以原版三段格式組裝（標題為字數修正後最終版）；修正迴圈只在不合規時觸發；前端進度條＋完成 toast 顯示秒數。實測同篇社會線：單路約 15–24 秒 → 平行平均 12.6 秒（9.8/14.0/13.9）；對抗 v2 五篇平均 12.9 秒 vs 原版 Cloud Run 2.6 秒（平台無快速模型檔位可選）。純文字 schema 實測未較快，維持 {reply} 包裝。
- 對抗測驗 v2（~/workspace/news-ai-adversarial-test-v2.md）：T2 22/22、稿頭 5/5、半形標點 0、三處微調皆生效；測試紀錄已刪。

## Long-term data behavior
- **Refresh policy**: 無外部資料刷新；歷史只由使用者生成/匯入/刪除寫入。
- **Growth**: headline_history 單表（id、created_at、category、is_spicy、draft、reply_raw、intro、analysis、titles JSON 含每條字數與合規、model）；純文字，量級無壓力。
- **Ordering**: 歷史依 created_at 新到舊，預設 10 筆、載入更多；全文搜尋比對 draft＋intro＋titles，分類篩選 全部/社會/政治/生活/加辣。
- **Time semantics**: created_at 存 UTC instant，前端以 Asia/Taipei 顯示。
- **匯入/匯出**: 匯出全部或單筆 JSON 下載；匯入舊 IndexedDB 匯出 JSON，只挑 type=headline（或本 app 匯出格式），舊紀錄 is_spicy 未知填 null 顯示不標辣椒；清空全部需確認（分享前用）。

## Rejected approaches
- **Tried**: schema 直接用結構化欄位（analysis/intro/titles[]）讓模型回 JSON
  **Why rejected**: 偏離原版提示詞要求的三段純文字格式與 (X字) 標註，reply_raw 也失去原貌；{reply} 包裝實測可完整保留原格式，解析在 server 做。
- **Tried**: 人工重打提示詞進程式碼
  **Why rejected**: 4,800+ 字易錯字且違反原文搬移；改程式化抽取。

## 2026-12-22 注入鐵律修正（用戶強調：注入提示詞必須遵守）
- 逐字驗證：重新抓 repo zh-lian/news-ai server.js（SHA 369bcd55…），程式抽取五段模板與 server/src/prompts.ts 比對——social 1602 字、politics 1903 字、life 1543 字、加辣覆寫 1199 字、輸出鐵律模板 219 字，長度與 sha256 全部相同；唯一差異是 repo 檔 CRLF 換行（JS template literal 執行期正規化為 LF，執行期字串逐字一致）。原版組裝確認：selected = HEADLINE_PROMPTS[category] || politics；isSpicy 時 += 加辣覆寫；headlinePrompt = selected + 輸出鐵律 + 毛稿，單次呼叫。
- 稀釋點移除：v2 平行拆分把輸出鐵律第 5 條換成「只輸出兩段／只輸出一段」，與原文三段格式衝突、稿頭語氣偏離（v3 專節）。改回單路完整注入（buildHeadlinePrompt），刪除 buildPartialPrompt；速度其次，前端進度估計改 18 秒。
- 校準定位：只能附加在原文之後、輸出鐵律之前，標頭明寫衝突以原文為準。新增 INTRO_CALIBRATIONS 分線稿頭結構檢查（社會第二句畫面細節非數字羅列／政治禁問句名嘴收尾／生活破題丟帶）；共通校準改「數字只帶最有感一個」「不得照 OS 順序羅列/照抄」「分析段先規劃稿頭結構」。
- 已知衝突點（用戶 v2 核准微調，保留並回報）：加辣/一般校準的「標點一律全形、禁罐頭開場、禁加辣詞」與原文範例寫法不完全一致，屬刻意微調；標點另有程式正規化保證。除此之外校準不取代原文指令。
- 回歸測驗：v3 同批 6 篇毛稿新版 vs 原版 Cloud Run，報告 ~/workspace/news-ai-adversarial-test-v4.md；測試紀錄刪除不污染用戶歷史。
