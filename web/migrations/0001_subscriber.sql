-- Weekly report by email (worker/email.js). One row per opted-in account; opting out deletes
-- the row. Times are epoch milliseconds. lastSummaryJson is the client's compact weekly numbers
-- (no games, no moves): see validateSummary in worker/summary.js.
CREATE TABLE subscriber (
  userId TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  lang TEXT NOT NULL DEFAULT 'en',
  optedInAt INTEGER NOT NULL,
  unsubToken TEXT NOT NULL UNIQUE,
  lastSummaryJson TEXT,
  lastSummaryAt INTEGER,
  lastSentAt INTEGER
);
CREATE INDEX subscriber_due ON subscriber (lastSummaryAt);
