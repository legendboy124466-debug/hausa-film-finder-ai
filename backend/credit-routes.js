const { recordAdminAudit } = require("./admin-audit");
const {
    getUsageSettings, getCreditBalance, getDailySearchSnapshot
} = require("./user-credits");

function createCreditRoutes(app, { database, sameOrigin, requireAdmin, requirePermission, requireUser }) {
    app.get("/api/social/usage", requireUser, (request, response) => {
        const settings = getUsageSettings(database);
        response.set("Cache-Control", "no-store").json({
            credits: getCreditBalance(database, request.user.id),
            startingCredits: settings.startingCredits,
            aiResponseCost: settings.aiResponseCost,
            dailyFilmSearch: getDailySearchSnapshot(database, request.user.id),
            paymentAvailable: false,
            packages: [25, 100, 500].map(credits => ({ credits, price: null, purchasable: false }))
        });
    });

    app.get("/api/admin/credits", requireAdmin, requirePermission("credits.read"), (request, response) => {
        const settings = getUsageSettings(database);
        const users = database.prepare(`SELECT u.id AS userId,u.username,COALESCE(c.balance,0) AS balance,
            COALESCE(s.search_count,0) AS dailySearchCount,s.window_started_at AS searchWindowStartedAt,
            (SELECT COUNT(*) FROM ai_credit_usage a WHERE a.user_id=u.id AND a.status='succeeded') AS successfulAiResponses,
            (SELECT COALESCE(SUM(credits_charged),0) FROM ai_credit_usage a WHERE a.user_id=u.id AND a.status='succeeded') AS creditsUsed
            FROM users u LEFT JOIN user_credits c ON c.user_id=u.id
            LEFT JOIN daily_film_search_usage s ON s.user_id=u.id
            ORDER BY u.created_at DESC LIMIT 200`).all();
        response.set("Cache-Control", "no-store").json({ settings, users });
    });

    app.get("/api/admin/credits/users/:userId", requireAdmin, requirePermission("credits.read"), (request, response) => {
        const user = database.prepare("SELECT id AS userId,username,created_at AS createdAt FROM users WHERE id=?")
            .get(request.params.userId);
        if (!user) return response.status(404).json({ error: "User not found." });
        const usage = getDailySearchSnapshot(database, user.userId);
        const ledger = database.prepare(`SELECT delta,event_type AS eventType,request_id AS requestId,
            admin_id AS adminId,note,created_at AS createdAt FROM credit_ledger
            WHERE user_id=? ORDER BY created_at DESC LIMIT 100`).all(user.userId);
        const aiRequests = database.prepare(`SELECT id,credits_charged AS credits,status,provider,
            created_at AS createdAt,completed_at AS completedAt FROM ai_credit_usage
            WHERE user_id=? ORDER BY created_at DESC LIMIT 100`).all(user.userId);
        response.set("Cache-Control", "no-store").json({
            user, credits: getCreditBalance(database, user.userId), dailyFilmSearch: usage, ledger, aiRequests
        });
    });

    app.post("/api/admin/credits/users/:userId/reset-search", sameOrigin, requireAdmin, requirePermission("credits.manage"), (request, response) => {
        const user = database.prepare("SELECT id,username FROM users WHERE id=?").get(request.params.userId);
        if (!user) return response.status(404).json({ error: "User not found." });
        database.prepare("DELETE FROM daily_film_search_usage WHERE user_id=?").run(user.id);
        recordAdminAudit(database, {
            actor: request.admin, action: "user-film-search-reset", targetType: "user", targetId: user.id,
            details: { username: user.username }
        });
        response.json({ userId: user.id, dailyFilmSearch: getDailySearchSnapshot(database, user.id) });
    });

    app.patch("/api/admin/credits/settings", sameOrigin, requireAdmin, requirePermission("credits.configure"), (request, response) => {
        const body = request.body || {};
        const fields = ["startingCredits", "aiResponseCost", "dailyFilmSearchLimit"];
        const current = getUsageSettings(database);
        const next = {};
        for (const field of fields) {
            const value = Object.hasOwn(body, field) ? body[field] : current[field];
            if (!Number.isSafeInteger(value) || value < (field === "startingCredits" ? 0 : 1) || value > 1000000) {
                return response.status(400).json({ error: `Invalid ${field}.` });
            }
            next[field] = value;
        }
        const now = new Date().toISOString();
        database.prepare(`UPDATE platform_usage_settings SET starting_credits=?,ai_response_cost=?,
            daily_film_search_limit=?,updated_by=?,updated_at=? WHERE id=1`)
            .run(next.startingCredits,next.aiResponseCost,next.dailyFilmSearchLimit,request.admin.id,now);
        recordAdminAudit(database, {
            actor: request.admin, action: "usage-settings-update", targetType: "usage-settings", targetId: "1",
            details: next
        });
        response.json({ settings: getUsageSettings(database) });
    });

    app.post("/api/admin/credits/users/:userId/adjust", sameOrigin, requireAdmin, requirePermission("credits.manage"), (request, response) => {
        const amount = request.body?.amount;
        const note = typeof request.body?.note === "string" ? request.body.note.trim().slice(0, 160) : "";
        if (!Number.isSafeInteger(amount) || amount === 0 || Math.abs(amount) > 1000000 || !note) {
            return response.status(400).json({ error: "Provide a nonzero adjustment and a short audit note." });
        }
        const now = new Date().toISOString();
        database.exec("BEGIN IMMEDIATE");
        try {
            const user = database.prepare("SELECT id,username FROM users WHERE id=?").get(request.params.userId);
            if (!user) { database.exec("ROLLBACK"); return response.status(404).json({ error: "User not found." }); }
            database.prepare("INSERT OR IGNORE INTO user_credits (user_id,balance,created_at,updated_at) VALUES (?,0,?,?)")
                .run(user.id,now,now);
            const balance = getCreditBalance(database,user.id);
            if (balance + amount < 0) { database.exec("ROLLBACK"); return response.status(400).json({ error: "Credits cannot be negative." }); }
            database.prepare("UPDATE user_credits SET balance=balance+?,updated_at=? WHERE user_id=?")
                .run(amount,now,user.id);
            database.prepare(`INSERT INTO credit_ledger
                (id,user_id,delta,event_type,admin_id,note,created_at) VALUES (?,?,?,'admin_adjustment',?,?,?)`)
                .run(require("node:crypto").randomUUID(),user.id,amount,request.admin.id,note,now);
            database.exec("COMMIT");
            recordAdminAudit(database, {
                actor: request.admin, action: "user-credit-adjustment", targetType: "user", targetId: user.id,
                details: { amount, balance: balance + amount, note }
            });
            response.json({ userId: user.id, balance: balance + amount });
        } catch (error) {
            try { database.exec("ROLLBACK"); } catch {}
            throw error;
        }
    });
}

module.exports = { createCreditRoutes };
