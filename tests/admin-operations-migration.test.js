const { test } = require("node:test");
const assert = require("node:assert/strict");
const { DatabaseSync } = require("node:sqlite");
const { applyAdminOperationsMigration } = require("../backend/migrations/004-admin-operations");

test("Admin Operations migration is additive, repeatable, and retains stored AI operations data", () => {
    const database = new DatabaseSync(":memory:");
    try {
        database.exec(`
            PRAGMA foreign_keys = ON;
            CREATE TABLE app_migrations (migration_id TEXT PRIMARY KEY, version INTEGER NOT NULL, applied_at TEXT NOT NULL);
            CREATE TABLE movies (id TEXT PRIMARY KEY, title TEXT NOT NULL);
            INSERT INTO movies VALUES ('existing-movie', 'Existing Film');
        `);
        assert.equal(applyAdminOperationsMigration(database).applied, true);
        assert.equal(applyAdminOperationsMigration(database).applied, false);
        database.prepare("UPDATE mohammad_ai_settings SET primary_provider = 'openai', openai_model = 'gpt-test' WHERE id = 1").run();
        database.prepare(`INSERT INTO mohammad_ai_usage_daily
            (usage_date, provider, request_count, input_tokens, output_tokens, updated_at)
            VALUES ('2026-12-03', 'openai', 1, 12, 7, 'now')`).run();
        assert.equal(database.prepare("SELECT title FROM movies WHERE id = 'existing-movie'").get().title, "Existing Film");
        assert.equal(database.prepare("SELECT primary_provider FROM mohammad_ai_settings WHERE id = 1").get().primary_provider, "openai");
        assert.equal(database.prepare("SELECT input_tokens FROM mohammad_ai_usage_daily WHERE provider = 'openai'").get().input_tokens, 12);
    } finally {
        database.close();
    }
});
