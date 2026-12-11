const SENSITIVE_DETAIL_KEY = /password|secret|token|cookie|authorization|credential|payload|body|email|phone|message/i;

function sanitizeAuditDetails(input) {
    if (!input || typeof input !== "object" || Array.isArray(input)) return {};
    const safe = {};
    for (const [key, value] of Object.entries(input)) {
        if (!/^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(key) || SENSITIVE_DETAIL_KEY.test(key)) continue;
        if (typeof value === "string") safe[key] = value.slice(0, 160);
        else if (typeof value === "number" && Number.isFinite(value)) safe[key] = value;
        else if (typeof value === "boolean" || value === null) safe[key] = value;
        else if (Array.isArray(value) && value.length <= 40 && value.every((item) =>
            typeof item === "string" && item.length <= 80)) {
            safe[key] = value.slice();
        }
    }
    return safe;
}

function recordAdminAudit(database, event) {
    const actor = event.actor || {};
    const actorRole = ["owner", "admin", "system"].includes(actor.role) ? actor.role : "system";
    const action = typeof event.action === "string" ? event.action.slice(0, 120) : "admin-action";
    const targetType = typeof event.targetType === "string" ? event.targetType.slice(0, 80) : "";
    const targetId = typeof event.targetId === "string" ? event.targetId.slice(0, 120) : "";
    const outcome = event.outcome === "failure" ? "failure" : "success";
    database.prepare(`
        INSERT INTO admin_audit_log (
            actor_id, actor_username, actor_role, action, target_type,
            target_id, outcome, details_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
        typeof actor.id === "string" ? actor.id : null,
        typeof actor.username === "string" ? actor.username.slice(0, 80) : "system",
        actorRole,
        action,
        targetType,
        targetId,
        outcome,
        JSON.stringify(sanitizeAuditDetails(event.details)),
        new Date().toISOString()
    );
}

module.exports = { recordAdminAudit, sanitizeAuditDetails };
