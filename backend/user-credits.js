const crypto = require("node:crypto");

function getUsageSettings(database) {
    const row = database.prepare(`SELECT starting_credits AS startingCredits,
        ai_response_cost AS aiResponseCost, daily_film_search_limit AS dailyFilmSearchLimit
        FROM platform_usage_settings WHERE id=1`).get();
    return row || { startingCredits: 10, aiResponseCost: 1, dailyFilmSearchLimit: 5 };
}

function phoneClaimHash(phoneNumber, secret = process.env.SESSION_SECRET || "") {
    if (!secret || !phoneNumber) throw new Error("Signup credit claims require a configured session secret.");
    return crypto.createHmac("sha256", secret).update(String(phoneNumber)).digest("hex");
}

function grantSignupCreditsInTransaction(database, { userId, phoneNumber, now, secret }) {
    const claimHash = phoneClaimHash(phoneNumber, secret);
    const settings = getUsageSettings(database);
    database.prepare("INSERT INTO credit_signup_claims (phone_hash,user_id,created_at) VALUES (?,?,?)")
        .run(claimHash, userId, now);
    database.prepare("INSERT INTO user_credits (user_id,balance,created_at,updated_at) VALUES (?,?,?,?)")
        .run(userId, settings.startingCredits, now, now);
    if (settings.startingCredits > 0) {
        database.prepare(`INSERT INTO credit_ledger
            (id,user_id,delta,event_type,note,created_at) VALUES (?,?,?,'signup_bonus',?,?)`)
            .run(crypto.randomUUID(), userId, settings.startingCredits, "New account credits", now);
    }
    return settings.startingCredits;
}

function getCreditBalance(database, userId) {
    return database.prepare("SELECT balance FROM user_credits WHERE user_id=?").get(userId)?.balance || 0;
}

function reserveAiCredits(database, userId, now = new Date().toISOString()) {
    database.exec("BEGIN IMMEDIATE");
    try {
        const settings = getUsageSettings(database);
        const cost = settings.aiResponseCost;
        const balance = getCreditBalance(database, userId);
        if (balance < cost) {
            database.exec("ROLLBACK");
            return { ok: false, balance, cost };
        }
        const requestId = crypto.randomUUID();
        database.prepare("UPDATE user_credits SET balance=balance-?,updated_at=? WHERE user_id=? AND balance>=?")
            .run(cost, now, userId, cost);
        if (getCreditBalance(database, userId) !== balance - cost) throw new Error("Credit reservation failed.");
        database.prepare(`INSERT INTO ai_credit_usage (id,user_id,credits_charged,status,created_at)
            VALUES (?,?,?,'pending',?)`).run(requestId, userId, cost, now);
        database.prepare(`INSERT INTO credit_ledger
            (id,user_id,delta,event_type,request_id,note,created_at)
            VALUES (?,?,?,'ai_reserve',?,'Mohammad AI response reservation',?)`)
            .run(crypto.randomUUID(), userId, -cost, requestId, now);
        database.exec("COMMIT");
        return { ok: true, requestId, balance: balance - cost, cost };
    } catch (error) {
        try { database.exec("ROLLBACK"); } catch {}
        throw error;
    }
}

function completeAiCreditReservation(database, requestId, provider = "", now = new Date().toISOString()) {
    database.prepare(`UPDATE ai_credit_usage SET status='succeeded',provider=?,completed_at=?
        WHERE id=? AND status='pending'`).run(String(provider).slice(0, 40), now, requestId);
}

function refundAiCreditReservation(database, requestId, now = new Date().toISOString()) {
    database.exec("BEGIN IMMEDIATE");
    try {
        const usage = database.prepare(`SELECT user_id AS userId,credits_charged AS credits
            FROM ai_credit_usage WHERE id=? AND status='pending'`).get(requestId);
        if (!usage) { database.exec("COMMIT"); return false; }
        database.prepare("UPDATE ai_credit_usage SET status='failed',completed_at=? WHERE id=? AND status='pending'")
            .run(now, requestId);
        database.prepare("UPDATE user_credits SET balance=balance+?,updated_at=? WHERE user_id=?")
            .run(usage.credits, now, usage.userId);
        database.prepare(`INSERT INTO credit_ledger
            (id,user_id,delta,event_type,request_id,note,created_at)
            VALUES (?,?,?,'ai_refund',?,'Failed AI response refund',?)`)
            .run(crypto.randomUUID(), usage.userId, usage.credits, requestId, now);
        database.exec("COMMIT");
        return true;
    } catch (error) {
        try { database.exec("ROLLBACK"); } catch {}
        throw error;
    }
}

function withDailyFilmSearch(database, userId, performSearch, now = new Date()) {
    const timestamp = now.toISOString();
    database.exec("BEGIN IMMEDIATE");
    try {
        const limit = getUsageSettings(database).dailyFilmSearchLimit;
        let usage = database.prepare(`SELECT search_count AS count,window_started_at AS windowStartedAt
            FROM daily_film_search_usage WHERE user_id=?`).get(userId);
        const existingStart = usage ? Date.parse(usage.windowStartedAt) : NaN;
        if (!usage || !Number.isFinite(existingStart) || now.getTime() - existingStart >= 24 * 60 * 60 * 1000) {
            usage = { count: 0, windowStartedAt: timestamp };
        }
        const resetAt = new Date(Date.parse(usage.windowStartedAt) + 24 * 60 * 60 * 1000).toISOString();
        if (usage.count >= limit) {
            database.exec("ROLLBACK");
            return { allowed: false, count: usage.count, limit, resetAt };
        }
        const result = performSearch();
        const count = usage.count + 1;
        database.prepare(`INSERT INTO daily_film_search_usage (user_id,search_count,window_started_at,updated_at)
            VALUES (?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET
            search_count=excluded.search_count,window_started_at=excluded.window_started_at,updated_at=excluded.updated_at`)
            .run(userId, count, usage.windowStartedAt, timestamp);
        database.exec("COMMIT");
        return { allowed: true, count, limit, resetAt, result };
    } catch (error) {
        try { database.exec("ROLLBACK"); } catch {}
        throw error;
    }
}

function getDailySearchSnapshot(database, userId, now = new Date()) {
    const limit = getUsageSettings(database).dailyFilmSearchLimit;
    const usage = database.prepare(`SELECT search_count AS count,window_started_at AS windowStartedAt
        FROM daily_film_search_usage WHERE user_id=?`).get(userId);
    if (!usage || now.getTime() - Date.parse(usage.windowStartedAt) >= 24 * 60 * 60 * 1000) {
        return { count: 0, limit, resetAt: null };
    }
    return { count: usage.count, limit, resetAt: new Date(Date.parse(usage.windowStartedAt) + 24 * 60 * 60 * 1000).toISOString() };
}

module.exports = {
    getUsageSettings, phoneClaimHash, grantSignupCreditsInTransaction, getCreditBalance,
    reserveAiCredits, completeAiCreditReservation, refundAiCreditReservation,
    withDailyFilmSearch, getDailySearchSnapshot
};
