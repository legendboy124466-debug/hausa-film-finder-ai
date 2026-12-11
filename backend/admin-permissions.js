const ADMIN_PERMISSIONS = Object.freeze([
    "overview.read",
    "users.read",
    "users.manage",
    "media.read",
    "media.manage",
    "media.delete",
    "media.process",
    "community.read",
    "community.moderate",
    "ai.read",
    "ai.configure",
    "credits.read",
    "credits.manage",
    "credits.configure",
    "settings.read",
    "settings.manage",
    "settings.publish",
    "operations.read",
    "operations.manage",
    "audit.read"
]);

const OWNER_ONLY_ADMIN_PATHS = Object.freeze([
    /^\/api\/admin\/admins(?:\/|$)/,
    /^\/api\/admin\/owner-agent(?:\/|$)/,
    /^\/api\/admin\/integrations(?:\/|$)/,
    /^\/api\/admin\/operations(?:\/|$)/
]);

function parsePermissions(value) {
    let parsed = value;
    if (typeof parsed === "string") {
        try {
            parsed = JSON.parse(parsed);
        } catch {
            return [];
        }
    }
    if (!Array.isArray(parsed)) return [];
    return [...new Set(parsed.filter((permission) => ADMIN_PERMISSIONS.includes(permission)))];
}

function permissionForAdminRequest(method, pathname) {
    const verb = String(method || "GET").toUpperCase();
    const path = String(pathname || "").split("?")[0];
    if (verb === "GET" && path === "/api/admin/me") return null;
    if (verb === "POST" && path === "/api/admin/logout") return null;
    if (OWNER_ONLY_ADMIN_PATHS.some((pattern) => pattern.test(path))) return "owner.only";

    if (path === "/api/admin/audit-logs" && verb === "GET") return "audit.read";
    if (path === "/api/admin/overview" && verb === "GET") return "overview.read";
    if (path === "/api/admin/ai/control") return verb === "GET" ? "ai.read" : "ai.configure";
    if (path === "/api/admin/ai/usage" && verb === "GET") return "ai.read";
    if (path === "/api/admin/credits" && verb === "GET") return "credits.read";
    if (/^\/api\/admin\/credits\/users\/[^/]+$/.test(path) && verb === "GET") return "credits.read";
    if (path === "/api/admin/credits/settings" && verb === "PATCH") return "credits.configure";
    if (/^\/api\/admin\/credits\/users\/[^/]+\/adjust$/.test(path) && verb === "POST") return "credits.manage";
    if (/^\/api\/admin\/credits\/users\/[^/]+\/reset-search$/.test(path) && verb === "POST") return "credits.manage";
    if (/^\/api\/admin\/actors(?:\/|$)/.test(path) || /^\/api\/admin\/cast(?:\/|$)/.test(path) || /^\/api\/admin\/movies\/[^/]+\/cast(?:\/|$)/.test(path)) {
        if (verb === "GET") return "media.read";
        return verb === "DELETE" ? "media.delete" : "media.manage";
    }
    if (/^\/api\/admin\/nexus\/analysis(?:\/|$)/.test(path)) {
        return ["GET", "HEAD"].includes(verb) ? "media.read" : "media.manage";
    }
    if (/^\/api\/admin\/social\/(?:posts|comments|boost-history|media)(?:\/|$)/.test(path)) {
        return verb === "GET" ? "community.read" : "community.moderate";
    }
    if (path === "/api/admin/admins" || path.startsWith("/api/admin/admins/")) return "owner.only";

    if (/^\/api\/admin\/social\/reports(?:\/|$)/.test(path)) {
        return verb === "GET" ? "community.read" : "community.moderate";
    }
    if (/^\/api\/admin\/social\/users(?:\/|$)/.test(path)) {
        return verb === "GET" ? "users.read" : "users.manage";
    }
    if (/^\/api\/admin\/homepage-settings\/(?:hero-image|promotion-image)$/.test(path)) return "settings.manage";
    if (/^\/api\/admin\/homepage-settings\/(?:publish|rollback)$/.test(path)) {
        return "settings.publish";
    }
    if (path === "/api/admin/homepage-settings" && verb === "GET") return "settings.read";
    if (path === "/api/admin/homepage-settings/draft" && verb === "POST") return "settings.manage";
    if (/^\/api\/mohammad-ai\/visual-(?:settings|image)(?:\/|$)/.test(path) && verb !== "GET") {
        return "ai.configure";
    }
    if (/^\/api\/admin\/movies\/[^/]+\/permission$/.test(path) && verb !== "GET") return "media.manage";
    if (/^\/api\/admin\/movies\/[^/]+$/.test(path) && verb === "DELETE") return "media.delete";
    if (/^\/api\/admin\/jobs\/[^/]+\/(?:pause|resume)$/.test(path)) return "media.process";
    if (/^\/api\/admin\/(?:movies|studios|merlin|merlin-movies|jobs)(?:\/|$)/.test(path)) {
        return ["GET", "HEAD"].includes(verb) ? "media.read" : "media.manage";
    }

    return "owner.only";
}

function createPermissionMiddleware() {
    function requireOwner(request, response, next) {
        if (!request.admin) {
            response.status(401).json({ error: "Admin sign-in is required." });
            return;
        }
        if (request.admin.role !== "owner") {
            response.status(403).json({ error: "Owner permission is required." });
            return;
        }
        next();
    }

    function requirePermission(permission) {
        if (!ADMIN_PERMISSIONS.includes(permission)) {
            throw new TypeError("Unknown Admin permission.");
        }
        return (request, response, next) => {
            if (!request.admin) {
                response.status(401).json({ error: "Admin sign-in is required." });
                return;
            }
            if (request.admin.role === "owner" || request.admin.permissions.includes(permission)) {
                next();
                return;
            }
            response.status(403).json({ error: "This Admin account does not have permission for this action." });
        };
    }

    return { requireOwner, requirePermission };
}

module.exports = {
    ADMIN_PERMISSIONS,
    parsePermissions,
    permissionForAdminRequest,
    createPermissionMiddleware
};
