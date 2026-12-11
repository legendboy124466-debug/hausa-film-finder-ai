function applyCreatorGrowthMigration(database) {
    const existed = Boolean(database.prepare(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'post_view_events'"
    ).get());
    database.exec(`
        CREATE TABLE IF NOT EXISTS post_view_events (
            id TEXT PRIMARY KEY,
            post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
            viewer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            viewed_at TEXT NOT NULL,
            watch_duration_ms INTEGER NOT NULL DEFAULT 0 CHECK (watch_duration_ms >= 0)
        );
        CREATE INDEX IF NOT EXISTS post_view_events_post_time
            ON post_view_events(post_id, viewed_at DESC);
        CREATE INDEX IF NOT EXISTS post_view_events_viewer_time
            ON post_view_events(viewer_id, viewed_at DESC);

        CREATE TABLE IF NOT EXISTS admin_post_boosts (
            id TEXT PRIMARY KEY,
            post_id TEXT NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
            admin_username TEXT NOT NULL,
            amount INTEGER NOT NULL CHECK (amount BETWEEN 1 AND 1000000),
            note TEXT NOT NULL DEFAULT '' CHECK (length(note) <= 500),
            created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS admin_post_boosts_post_time
            ON admin_post_boosts(post_id, created_at DESC);
    `);
    return { applied: !existed };
}

module.exports = { applyCreatorGrowthMigration };
