function applyOneToOneCallsMigration(database) {
    const existed = Boolean(database.prepare(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'direct_calls'"
    ).get());
    database.exec(`
        CREATE TABLE IF NOT EXISTS direct_calls (
            id TEXT PRIMARY KEY,
            conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
            caller_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            recipient_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
            media_type TEXT NOT NULL CHECK (media_type IN ('audio', 'video')),
            status TEXT NOT NULL CHECK (status IN (
                'ringing', 'connecting', 'active', 'completed', 'declined',
                'cancelled', 'busy', 'missed', 'failed'
            )),
            created_at TEXT NOT NULL,
            answered_at TEXT,
            ended_at TEXT,
            duration_seconds INTEGER CHECK (duration_seconds IS NULL OR duration_seconds >= 0),
            CHECK (caller_id != recipient_id)
        );
        CREATE INDEX IF NOT EXISTS direct_calls_caller_history
            ON direct_calls(caller_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS direct_calls_recipient_history
            ON direct_calls(recipient_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS direct_calls_conversation_history
            ON direct_calls(conversation_id, created_at DESC);
    `);
    return { applied: !existed };
}

module.exports = { applyOneToOneCallsMigration };
