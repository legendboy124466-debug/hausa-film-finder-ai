const PROVIDERS = Object.freeze(["gemini", "openai", "ollama"]);
const DEFAULT_SETTINGS = Object.freeze({
    primary_provider: "auto",
    fallback_enabled: 1,
    gemini_model: "",
    openai_model: "",
    ollama_model: ""
});

function readAiAdminSettings(database) {
    try {
        const row = database.prepare(`
            SELECT primary_provider, fallback_enabled, gemini_model, openai_model, ollama_model
            FROM mohammad_ai_settings WHERE id = 1
        `).get();
        return row || { ...DEFAULT_SETTINGS };
    } catch {
        return { ...DEFAULT_SETTINGS };
    }
}

function recordAiUsage(database, provider, usage) {
    if (!PROVIDERS.includes(provider) || !usage || typeof usage !== "object") return false;
    const inputTokens = Number(usage.inputTokens);
    const outputTokens = Number(usage.outputTokens);
    if (!Number.isSafeInteger(inputTokens) || inputTokens < 0 ||
        !Number.isSafeInteger(outputTokens) || outputTokens < 0 || inputTokens + outputTokens < 1) {
        return false;
    }
    const now = new Date().toISOString();
    database.prepare(`
        INSERT INTO mohammad_ai_usage_daily (
            usage_date, provider, request_count, input_tokens, output_tokens, updated_at
        ) VALUES (?, ?, 1, ?, ?, ?)
        ON CONFLICT(usage_date, provider) DO UPDATE SET
            request_count = request_count + 1,
            input_tokens = input_tokens + excluded.input_tokens,
            output_tokens = output_tokens + excluded.output_tokens,
            updated_at = excluded.updated_at
    `).run(now.slice(0, 10), provider, inputTokens, outputTokens, now);
    return true;
}

function cleanSettings(row) {
    return {
        primaryProvider: row.primary_provider,
        fallbackEnabled: Boolean(row.fallback_enabled),
        models: {
            gemini: row.gemini_model || "",
            openai: row.openai_model || "",
            ollama: row.ollama_model || ""
        }
    };
}

function createAiAdminRoutes(app, { database, sameOrigin, requireAdmin }) {
    app.get("/api/admin/ai/control", requireAdmin, (request, response) => {
        const row = readAiAdminSettings(database);
        response.set("Cache-Control", "no-store").json({
            settings: cleanSettings(row),
            providers: {
                gemini: { configured: Boolean(process.env.GEMINI_API_KEY?.trim()) },
                openai: { configured: Boolean(process.env.OPENAI_API_KEY?.trim()) },
                ollama: { configured: Boolean(row.ollama_model || process.env.MOHAMMAD_AI_MODEL?.trim()) }
            },
            pricing: { available: false, reason: "No verified pricing schedule is configured." }
        });
    });

    app.patch("/api/admin/ai/control", sameOrigin, requireAdmin, (request, response) => {
        const body = request.body || {};
        const current = readAiAdminSettings(database);
        const primaryProvider = body.primaryProvider === undefined
            ? current.primary_provider : body.primaryProvider;
        const fallbackEnabled = body.fallbackEnabled === undefined
            ? Boolean(current.fallback_enabled) : body.fallbackEnabled;
        if (!new Set(["auto", ...PROVIDERS]).has(primaryProvider) || typeof fallbackEnabled !== "boolean") {
            response.status(400).json({ error: "Provider selection or fallback setting is invalid." });
            return;
        }
        const models = {};
        for (const provider of PROVIDERS) {
            const key = `${provider}Model`;
            const currentKey = `${provider}_model`;
            const value = body[key] === undefined ? current[currentKey] : body[key];
            if (typeof value !== "string" || value.length > 120 ||
                (value && (!/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,119}$/.test(value) || value.includes("://")))) {
                response.status(400).json({ error: `The ${provider} model identifier is invalid.` });
                return;
            }
            models[provider] = value.trim();
        }
        const updatedAt = new Date().toISOString();
        database.prepare(`
            UPDATE mohammad_ai_settings SET primary_provider = ?, fallback_enabled = ?,
                gemini_model = ?, openai_model = ?, ollama_model = ?, updated_by = ?, updated_at = ?
            WHERE id = 1
        `).run(primaryProvider, Number(fallbackEnabled), models.gemini, models.openai,
            models.ollama, request.admin.username, updatedAt);
        response.set("Cache-Control", "no-store").json({
            saved: true,
            settings: cleanSettings(readAiAdminSettings(database)),
            updatedAt
        });
    });

    app.get("/api/admin/ai/usage", requireAdmin, (request, response) => {
        const requestedDays = Number.parseInt(request.query.days, 10);
        const days = Number.isInteger(requestedDays) ? Math.min(Math.max(requestedDays, 1), 90) : 30;
        const since = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
        const rows = database.prepare(`
            SELECT usage_date AS date, provider, request_count AS requests,
                input_tokens AS inputTokens, output_tokens AS outputTokens
            FROM mohammad_ai_usage_daily WHERE usage_date >= ?
            ORDER BY usage_date DESC, provider
        `).all(since);
        response.set("Cache-Control", "no-store").json({
            periodDays: days,
            source: "provider-reported chat token usage",
            entries: rows,
            pricing: { available: false, reason: "No verified pricing schedule is configured." }
        });
    });
}

module.exports = { PROVIDERS, readAiAdminSettings, recordAiUsage, createAiAdminRoutes };
