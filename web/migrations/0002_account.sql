-- Signed-in accounts (worker/session.js), so support can find a person's account id (their
-- RevenueCat app user id) from the email they signed in with: to restore or grant Coach Pro.
-- One row per account; times are epoch milliseconds. Nothing about games or play is stored.
CREATE TABLE account (
  userId TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  email TEXT,
  firstSeenAt INTEGER NOT NULL,
  lastSeenAt INTEGER NOT NULL
);
CREATE INDEX account_email ON account (email);
