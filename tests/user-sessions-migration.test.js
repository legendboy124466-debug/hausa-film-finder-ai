const { test } = require("node:test");
const assert = require("node:assert/strict");
const { DatabaseSync } = require("node:sqlite");
const { applyUserSessionMigration } = require("../backend/migrations/007-user-sessions");

test("user-session migration is additive, repeatable, and enforces account ownership", () => {
    const database = new DatabaseSync(":memory:");
    try {
        database.exec(`
            PRAGMA foreign_keys = ON;
            CREATE TABLE users (id TEXT PRIMARY KEY);
            INSERT INTO users (id) VALUES ('existing-user');
        `);

        assert.equal(applyUserSessionMigration(database).applied, true);
        assert.equal(applyUserSessionMigration(database).applied, false);
        assert.deepEqual(database.prepare("SELECT id FROM users").all().map((row) => row.id), ["existing-user"]);
        assert.deepEqual(
            database.prepare("PRAGMA table_info(user_sessions)").all().map((column) => column.name),
            ["session_id", "token_hash", "user_id", "session_version", "created_at", "expires_at", "revoked_at"]
        );
        assert.throws(() => database.prepare(`
            INSERT INTO user_sessions
                (session_id, token_hash, user_id, session_version, created_at, expires_at)
            VALUES ('bad-session', 'hash', 'missing-user', 0, 'now', 'later')
        `).run(), /FOREIGN KEY constraint failed/);
    } finally {
        database.close();
    }
});
