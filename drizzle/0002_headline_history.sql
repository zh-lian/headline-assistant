DROP TABLE entries;
--> statement-breakpoint
DROP TABLE entry_details;
--> statement-breakpoint
CREATE TABLE headline_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at INTEGER NOT NULL,
  category TEXT NOT NULL,
  is_spicy INTEGER,
  draft TEXT NOT NULL,
  reply_raw TEXT NOT NULL,
  analysis TEXT NOT NULL DEFAULT '',
  intro TEXT NOT NULL DEFAULT '',
  titles TEXT NOT NULL DEFAULT '[]',
  model TEXT NOT NULL DEFAULT ''
);
