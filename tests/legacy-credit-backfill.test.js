const { test } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { applyUserCreditsAndSearchLimitsMigration } = require("../backend/migrations/011-user-credits-and-search-limits");
const { applyLegacyUserCreditBackfill } = require("../backend/migrations/012-legacy-user-credit-backfill");
const { grantSignupCreditsInTransaction, getCreditBalance } = require("../backend/user-credits");
const { normalizePhoneNumber, validatePhoneNumber } = require("../backend/phone-number");

function fixture() {
    const database = new DatabaseSync(":memory:");
    database.exec(`PRAGMA foreign_keys=ON;
        CREATE TABLE users (
            id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE,
            phone_number TEXT UNIQUE, role TEXT NOT NULL DEFAULT 'user', created_at TEXT NOT NULL
        );`);
    applyUserCreditsAndSearchLimitsMigration(database);
    database.prepare("UPDATE app_migrations SET applied_at=? WHERE migration_id=?")
        .run("2026-12-11T19:23:10.707Z", "user-credits-and-film-search-limits");
    return database;
}

function addUser(database, id, phone, createdAt, role = "user") {
    database.prepare("INSERT INTO users(id,username,phone_number,created_at,role) VALUES(?,?,?,?,?)")
        .run(id, id, phone, createdAt, role);
}

test("legacy backfill grants 10 once to eligible old accounts and preserves existing credits and ledger rows", () => {
    const database = fixture();
    const secret = "s".repeat(40);
    const cutoff = "2026-12-11T19:23:10.707Z";
    const old = "2026-11-24T01:52:01.506Z";
    try {
        addUser(database, "eligible", "08000000001", old);
        addUser(database, "claimed", "+2348000000002", old);
        addUser(database, "already-credited", "+2348000000003", old);
        addUser(database, "admin-funded", "+2348000000004", old);
        addUser(database, "invalid-phone", "not-a-phone", old);
        addUser(database, "missing-phone", null, old);
        addUser(database, "agent-account", "+2348000000008", old, "agent");
        addUser(database, "new-account", "+2348000000007", "2026-12-12T00:00:00.000Z");

        const hash = phone => crypto.createHmac("sha256", secret).update(normalizePhoneNumber(phone)).digest("hex");
        database.prepare("INSERT INTO credit_signup_claims(phone_hash,user_id,created_at) VALUES(?,?,?)")
            .run(hash("+2348000000002"), "claimed", old);
        database.prepare("INSERT INTO user_credits(user_id,balance,created_at,updated_at) VALUES(?,?,?,?)")
            .run("already-credited", 0, old, old);
        database.prepare("INSERT INTO credit_ledger(id,user_id,delta,event_type,note,created_at) VALUES(?,?,?,'signup_bonus',?,?)")
            .run("prior-signup", "already-credited", 10, "Existing signup credits", old);
        database.prepare("INSERT INTO user_credits(user_id,balance,created_at,updated_at) VALUES(?,?,?,?)")
            .run("admin-funded", 4, old, old);
        database.prepare("INSERT INTO credit_ledger(id,user_id,delta,event_type,note,created_at) VALUES(?,?,?,'admin_adjustment',?,?)")
            .run("admin-adjustment", "admin-funded", 4, "Existing admin adjustment", old);

        const result = applyLegacyUserCreditBackfill(database, { secret, now: cutoff });
        assert.deepEqual(result, {
            applied: true,
            cutoff,
            inspected: 7,
            granted: 2,
            skipped: { nonUserRole: 1, invalidPhone: 2, existingClaim: 1, priorSignupCredit: 1 }
        });
        assert.equal(getCreditBalance(database, "eligible"), 10);
        assert.equal(getCreditBalance(database, "admin-funded"), 14);
        assert.equal(getCreditBalance(database, "claimed"), 0);
        assert.equal(getCreditBalance(database, "already-credited"), 0);
        assert.equal(getCreditBalance(database, "new-account"), 0);
        assert.equal(database.prepare("SELECT COUNT(*) AS n FROM credit_ledger WHERE id='prior-signup'").get().n, 1);
        assert.equal(database.prepare("SELECT COUNT(*) AS n FROM credit_ledger WHERE id='admin-adjustment'").get().n, 1);
        assert.equal(database.prepare("SELECT COUNT(*) AS n FROM credit_ledger WHERE event_type='signup_bonus'").get().n, 3);
        assert.equal(database.prepare("SELECT COUNT(*) AS n FROM credit_signup_claims").get().n, 3);

        const repeated = applyLegacyUserCreditBackfill(database, { secret, now: "2026-12-13T00:00:00.000Z" });
        assert.deepEqual(repeated, { applied: false, inspected: 0, granted: 0, skipped: {} });
        assert.equal(getCreditBalance(database, "eligible"), 10);
        assert.equal(getCreditBalance(database, "admin-funded"), 14);
        assert.equal(database.prepare("SELECT COUNT(*) AS n FROM credit_ledger WHERE event_type='signup_bonus'").get().n, 3);

        assert.equal(normalizePhoneNumber("08000000008"), "+2348000000008");
        assert.equal(validatePhoneNumber("08000000008"), true);
        database.exec("BEGIN IMMEDIATE");
        assert.equal(grantSignupCreditsInTransaction(database, {
            userId: "new-account", phoneNumber: "+2348000000007", now: cutoff, secret
        }), 10);
        database.exec("COMMIT");
        assert.equal(getCreditBalance(database, "new-account"), 10);
    } finally { database.close(); }
});

test("legacy backfill requires 10 starting credits and a strong session secret", () => {
    const database = fixture();
    try {
        addUser(database, "legacy", "08000000001", "2026-11-24T01:52:01.506Z");
        assert.throws(() => applyLegacyUserCreditBackfill(database, { secret: "short" }), /SESSION_SECRET/);
        assert.equal(database.prepare("SELECT COUNT(*) AS n FROM user_credits").get().n, 0);
        database.prepare("UPDATE platform_usage_settings SET starting_credits=12 WHERE id=1").run();
        assert.throws(() => applyLegacyUserCreditBackfill(database, { secret: "s".repeat(40) }), /must be 10/);
        assert.equal(database.prepare("SELECT COUNT(*) AS n FROM user_credits").get().n, 0);
    } finally { database.close(); }
});

test("Upgrade balance reads the same backend balance and updates after AI responses", () => {
    const root = path.resolve(__dirname, "..");
    const frontend = fs.readFileSync(path.join(root, "social.js"), "utf8");
    const markup = fs.readFileSync(path.join(root, "index.html"), "utf8");
    assert.match(frontend, /socialApi\("\/api\/social\/usage"\)/);
    assert.match(frontend, /\["aiCreditBalance", "profileCreditBalance", "upgradeCreditBalance"\]/);
    assert.match(frontend, /cineora:credit-balance/);
    assert.match(markup, /id="upgradeCreditBalance"/);
});
