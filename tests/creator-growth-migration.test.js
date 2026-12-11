const { test } = require("node:test");
const assert = require("node:assert/strict");
const { DatabaseSync } = require("node:sqlite");
const { applyCreatorGrowthMigration } = require("../backend/migrations/006-creator-growth");

test("creator growth migration is additive, repeatable, and keeps organic events separate from boosts", () => {
    const database = new DatabaseSync(":memory:");
    database.exec(`PRAGMA foreign_keys = ON;
        CREATE TABLE users (id TEXT PRIMARY KEY);
        CREATE TABLE posts (id TEXT PRIMARY KEY, author_id TEXT NOT NULL REFERENCES users(id));
        INSERT INTO users VALUES ('creator');
        INSERT INTO posts VALUES ('post', 'creator');`);
    assert.equal(applyCreatorGrowthMigration(database).applied, true);
    assert.equal(applyCreatorGrowthMigration(database).applied, false);
    database.prepare(`INSERT INTO post_view_events (id, post_id, viewer_id, viewed_at, watch_duration_ms)
        VALUES ('view', 'post', 'creator', '2026-01-01T00:00:00.000Z', 2500)`).run();
    database.prepare(`INSERT INTO admin_post_boosts (id, post_id, admin_username, amount, note, created_at)
        VALUES ('boost', 'post', 'admin', 500, 'quality post', '2026-01-01T00:00:00.000Z')`).run();
    assert.equal(database.prepare("SELECT COUNT(*) AS count FROM post_view_events").get().count, 1);
    assert.equal(database.prepare("SELECT SUM(amount) AS amount FROM admin_post_boosts").get().amount, 500);
    assert.throws(() => database.prepare(`INSERT INTO admin_post_boosts
        (id, post_id, admin_username, amount, note, created_at) VALUES ('invalid','post','admin',0,'','now')`).run(), /CHECK constraint failed/);
    database.close();
});
