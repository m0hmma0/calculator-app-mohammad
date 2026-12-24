-- 24 December: Remote control as a permission. An account given it opens a board as the
-- remote control for whoever presents it.
--
-- A column rather than a new value of `role`, whose CHECK would mean rebuilding the
-- table: `role` stays 'viewer' for these, which is all they are but for the remote.
ALTER TABLE shares ADD COLUMN remote INTEGER NOT NULL DEFAULT 0;

-- When the board's presentation began, while there is one: how an account that is a
-- remote control finds what to control without opening the board first.
ALTER TABLE boards ADD COLUMN presenting_at INTEGER;
CREATE INDEX IF NOT EXISTS idx_boards_presenting ON boards(presenting_at)
  WHERE presenting_at IS NOT NULL;
