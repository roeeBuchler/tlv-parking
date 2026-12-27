-- latest occupancy per source (src/live.ts): one row each, overwritten every few minutes
CREATE TABLE live (
  source TEXT PRIMARY KEY,
  data TEXT NOT NULL -- JSON: { lot key: { status, updated, free? } }, updated = Jerusalem local time
);
