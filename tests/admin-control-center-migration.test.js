const { test } = require("node:test");
const assert = require("node:assert/strict");
const { DatabaseSync } = require("node:sqlite");
const { applyAdminControlCenterMigration } = require("../backend/migrations/003-admin-control-center");

test("Admin Control Center migration is additive, idempotent, and preserves existing account and movie rows", () => {
    const database = new DatabaseSync(":memory:");
    try {
        database.exec(`
            PRAGMA foreign_keys = ON;
            CREATE TABLE users (id TEXT PRIMARY KEY, username TEXT NOT NULL);
            CREATE TABLE movies (id TEXT PRIMARY KEY, title TEXT NOT NULL);
            INSERT INTO users (id, username) VALUES ('user-1', 'cineora-user');
            INSERT INTO movies (id, title) VALUES ('movie-1', 'Existing movie');
        `);

        assert.equal(applyAdminControlCenterMigration(database).applied, true);
        assert.equal(applyAdminControlCenterMigration(database).applied, false);
        assert.deepEqual(database.prepare("SELECT id, username FROM users").all().map((row) => ({
            id: row.id,
            username: row.username
        })), [
            { id: "user-1", username: "cineora-user" }
        ]);
        assert.deepEqual(database.prepare("SELECT id, title FROM movies").all().map((row) => ({
            id: row.id,
            title: row.title
        })), [
            { id: "movie-1", title: "Existing movie" }
        ]);
        assert.equal(database.prepare("SELECT COUNT(*) AS count FROM admin_accounts").get().count, 0);
        assert.equal(database.prepare("SELECT COUNT(*) AS count FROM admin_audit_log").get().count, 0);
        assert.throws(() => database.prepare(`
            INSERT INTO admin_sessions (id, admin_id, token_hash, session_version, created_at, expires_at)
            VALUES ('s', 'missing-admin', 'hash', 0, 'now', 'later')
        `).run(), /FOREIGN KEY constraint failed/);
    } finally {
        database.close();
    }
});

test("Admin Control Center migration rolls back on an incompatible pre-existing table", () => {
    const database = new DatabaseSync(":memory:");
    try {
        database.exec(`
            PRAGMA foreign_keys = ON;
            CREATE TABLE users (id TEXT PRIMARY KEY);
            CREATE TABLE movies (id TEXT PRIMARY KEY);
            CREATE TABLE admin_accounts (unexpected_column TEXT);
        `);
        assert.throws(() => applyAdminControlCenterMigration(database), /incompatible/);
        assert.equal(database.prepare(
            "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'admin_audit_log'"
        ).get(), undefined);
        assert.equal(database.prepare(
            "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'app_migrations'"
        ).get(), undefined);
    } finally {
        database.close();
    }
});
