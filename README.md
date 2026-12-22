# 辛辣天蠍稿標助手（headline-assistant）

Muse 分頁版稿標助手：貼上新聞毛稿，選社會線／政治線／生活線（可開標題加辣模式），
生成主播稿頭與 T2 標題，並自動存入歷史紀錄（可搜尋、篩選、匯出／匯入、載入重新生成）。

源自私人專案 `news-ai`（辛辣天蠍新聞工作台）的稿標助手移植，僅移植稿標助手與歷史紀錄，
未包含掃報、逐字稿、網址分析等其他功能；原專案未被更動。

## 架構

- TypeScript fullstack Muse web artifact：React client（`client/`）＋ server actions（`server/src/actions.ts`）
- 三分類提示詞、加辣覆寫、輸出鐵律與 prompt injection 攔截清單都在 server 端
  （`server/src/prompts.ts`），不進前端 bundle；生成走 Muse 內建推理（`ctx.inference`），無需 API key
- 歷史紀錄存 artifact 資料庫（schema 見 `server/src/schema.ts`，migration 見 `drizzle/`）
- 介面手機優先，深淺色跟隨系統 `prefers-color-scheme`

## 注意

- 本 repo 為私人 repo：`server/src/prompts.ts` 含完整提示詞原文，請勿公開。
- repo 不含資料庫檔案與歷史紀錄資料；歷史只存在 Muse 分頁的資料庫中。
- `@hatch/space-sdk` 為 Muse 平台 SDK（見 `package.json` 的 file: 依賴），
  本專案需在 Muse web artifact 環境建置與執行，無法直接以一般 bun/npm 專案方式跑起完整功能。
