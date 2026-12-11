const { test } = require("node:test");
const assert = require("node:assert/strict");
const { DatabaseSync } = require("node:sqlite");
const { applyUserCreditsAndSearchLimitsMigration } = require("../backend/migrations/011-user-credits-and-search-limits");
const {
    grantSignupCreditsInTransaction, getCreditBalance, reserveAiCredits,
    completeAiCreditReservation, refundAiCreditReservation, withDailyFilmSearch
} = require("../backend/user-credits");

function fixture() {
    const database = new DatabaseSync(":memory:");
    database.exec("PRAGMA foreign_keys=ON; CREATE TABLE users(id TEXT PRIMARY KEY,username TEXT NOT NULL);");
    applyUserCreditsAndSearchLimitsMigration(database);
    database.exec("INSERT INTO users(id,username) VALUES ('u1','User One'),('u2','User Two')");
    return database;
}

test("signup grants configured credits once per phone claim", () => {
    const database = fixture();
    try {
        const now = "2026-12-01T00:00:00.000Z";
        database.exec("BEGIN IMMEDIATE");
        assert.equal(grantSignupCreditsInTransaction(database, { userId: "u1", phoneNumber: "+2348000000001", now, secret: "test-secret" }), 10);
        database.exec("COMMIT");
        assert.equal(getCreditBalance(database, "u1"), 10);
        database.exec("BEGIN IMMEDIATE");
        assert.throws(() => grantSignupCreditsInTransaction(database, { userId: "u2", phoneNumber: "+2348000000001", now, secret: "test-secret" }), /UNIQUE constraint/);
        database.exec("ROLLBACK");
        assert.equal(getCreditBalance(database, "u2"), 0);
    } finally { database.close(); }
});

test("AI reservations charge completed responses and refund failed responses exactly once", () => {
    const database = fixture();
    try {
        const now = "2026-12-01T00:00:00.000Z";
        database.exec("BEGIN IMMEDIATE");
        grantSignupCreditsInTransaction(database, { userId: "u1", phoneNumber: "08000000001", now, secret: "test-secret" });
        database.exec("COMMIT");
        const success = reserveAiCredits(database, "u1", now);
        assert.equal(success.ok, true);
        completeAiCreditReservation(database, success.requestId, "provider", now);
        assert.equal(getCreditBalance(database, "u1"), 9);
        const failed = reserveAiCredits(database, "u1", now);
        assert.equal(refundAiCreditReservation(database, failed.requestId, now), true);
        assert.equal(refundAiCreditReservation(database, failed.requestId, now), false);
        assert.equal(getCreditBalance(database, "u1"), 9);
        for (let index = 0; index < 9; index++) {
            const reservation = reserveAiCredits(database, "u1", now);
            assert.equal(reservation.ok, true);
            completeAiCreditReservation(database, reservation.requestId, "provider", now);
        }
        assert.deepEqual(reserveAiCredits(database, "u1", now), { ok: false, balance: 0, cost: 1 });
    } finally { database.close(); }
});

test("film search quota is per user, counts only successful searches, and resets 24 hours after first search", () => {
    const database = fixture();
    try {
        const first = new Date("2026-12-01T08:00:00.000Z");
        assert.throws(() => withDailyFilmSearch(database, "u1", () => { throw new Error("query failed"); }, first), /query failed/);
        for (let count = 1; count <= 5; count++) {
            const result = withDailyFilmSearch(database, "u1", () => ({ title: "Found" }), new Date(first.getTime() + count * 1000));
            assert.equal(result.allowed, true);
            assert.equal(result.count, count);
        }
        const blocked = withDailyFilmSearch(database, "u1", () => "must not run", new Date(first.getTime() + 10_000));
        assert.equal(blocked.allowed, false);
        assert.equal(blocked.resetAt, "2026-12-02T08:00:01.000Z");
        assert.equal(withDailyFilmSearch(database, "u2", () => "independent", first).allowed, true);
        const reset = withDailyFilmSearch(database, "u1", () => "new window", new Date(first.getTime() + 24 * 60 * 60 * 1000 + 1000));
        assert.equal(reset.allowed, true);
        assert.equal(reset.count, 1);
    } finally { database.close(); }
});
