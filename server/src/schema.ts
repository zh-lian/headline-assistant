// Drizzle schema for 辛辣天蠍稿標助手.
// headline_history: one row per generation (or imported legacy record).
// is_spicy is nullable: legacy IndexedDB records never stored it (unknown).
// titles: JSON array of { text, count, compliant } parsed on the server.

import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const headlineHistory = sqliteTable("headline_history", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  createdAt: integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date()),
  category: text("category", { enum: ["social", "politics", "life"] }).notNull(),
  isSpicy: integer("is_spicy", { mode: "boolean" }),
  draft: text("draft").notNull(),
  replyRaw: text("reply_raw").notNull(),
  analysis: text("analysis").notNull().default(""),
  intro: text("intro").notNull().default(""),
  titles: text("titles").notNull().default("[]"),
  model: text("model").notNull().default(""),
});
