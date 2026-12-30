-- The coach's setup per signed-in account (worker/profile.js), so signing in on a new browser or
-- after the browser dropped its storage skips onboarding. One row per account; json is the
-- validated setup only (linked chess.com / Lichess name, ratings, goal, plan focus): no games, no
-- moves. Settings › Reset deletes the row. Times are epoch milliseconds.
CREATE TABLE profile (
  userId TEXT PRIMARY KEY,
  json TEXT NOT NULL,
  updatedAt INTEGER NOT NULL
);
