const crypto = require("node:crypto");
const { ADMIN_PERMISSIONS, parsePermissions } = require("./admin-permissions");

const ADMIN_USERNAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.-]{2,39}$/;
const PASSWORD_HASH_BYTES = 64;

function validateAdminPassword(password) {
    if (typeof password !== "string" || password.length < 14 || password.length > 256) return false;
    const categories = [/[a-z]/.test(password), /[A-Z]/.test(password), /[0-9]/.test(password), /[^A-Za-z0-9]/.test(password)];
    return categories.filter(Boolean).length >= 3;
}

function hashAdminPassword(password) {
    const salt = crypto.randomBytes(16);
    const hash = crypto.scryptSync(password, salt, PASSWORD_HASH_BYTES);
    return { passwordSalt: salt.toString("hex"), passwordHash: hash.toString("hex") };
}

function verifyAdminPassword(password, passwordSalt, passwordHash) {
    if (typeof password !== "string" || typeof passwordSalt !== "string" ||
        typeof passwordHash !== "string" || !/^[a-f0-9]{32}$/i.test(passwordSalt) ||
        !/^[a-f0-9]{128}$/i.test(passwordHash)) return false;
    const expected = Buffer.from(passwordHash, "hex");
    const actual = crypto.scryptSync(password, Buffer.from(passwordSalt, "hex"), PASSWORD_HASH_BYTES);
    return crypto.timingSafeEqual(actual, expected);
}

function cleanAdminRow(row) {
    return {
        id: row.id,
        username: row.username,
        permissions: parsePermissions(row.permissions_json),
        suspended: Boolean(row.is_suspended),
        createdBy: row.created_by,
        createdAt: row.created_at,
        updatedAt: row.updated_at
    };
}

function createAdminAccountRoutes(app, options) {
    const { database, sameOrigin, requireAdmin, requireOwner } = options;
    const requireOwnerAccount = [requireAdmin, requireOwner];

    app.get("/api/admin/admins", ...requireOwnerAccount, (request, response) => {
        const admins = database.prepare(`
            SELECT id, username, permissions_json, is_suspended, created_by, created_at, updated_at
            FROM admin_accounts ORDER BY created_at, username
        `).all().map(cleanAdminRow);
        response.json({ admins });
    });

    app.post("/api/admin/admins", sameOrigin, ...requireOwnerAccount, (request, response) => {
        const username = typeof request.body?.username === "string" ? request.body.username.trim() : "";
        const password = request.body?.password;
        const permissions = request.body?.permissions;
        if (!ADMIN_USERNAME_PATTERN.test(username) ||
            username.toLocaleLowerCase() === String(process.env.ADMIN_USERNAME || "").toLocaleLowerCase()) {
            response.status(400).json({ error: "Enter a valid Admin username that is different from the Owner account." });
            return;
        }
        if (!validateAdminPassword(password)) {
            response.status(400).json({ error: "Admin passwords must be at least 14 characters and use at least three character types." });
            return;
        }
        if (!Array.isArray(permissions) || permissions.some((permission) => !ADMIN_PERMISSIONS.includes(permission))) {
            response.status(400).json({ error: "One or more Admin permissions are invalid." });
            return;
        }

        const id = crypto.randomUUID();
        const timestamp = new Date().toISOString();
        const { passwordHash, passwordSalt } = hashAdminPassword(password);
        try {
            database.prepare(`
                INSERT INTO admin_accounts (
                    id, username, password_hash, password_salt, permissions_json,
                    is_suspended, session_version, created_by, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, 0, 0, ?, ?, ?)
            `).run(
                id,
                username,
                passwordHash,
                passwordSalt,
                JSON.stringify(parsePermissions(permissions)),
                request.admin.username,
                timestamp,
                timestamp
            );
        } catch (error) {
            if (String(error?.code || "").startsWith("SQLITE_CONSTRAINT")) {
                response.status(409).json({ error: "An Admin account with that username already exists." });
                return;
            }
            throw error;
        }
        response.status(201).json({ admin: cleanAdminRow({
            id,
            username,
            permissions_json: JSON.stringify(permissions),
            is_suspended: 0,
            created_by: request.admin.username,
            created_at: timestamp,
            updated_at: timestamp
        }) });
    });

    app.patch("/api/admin/admins/:id", sameOrigin, ...requireOwnerAccount, (request, response) => {
        const account = database.prepare(`
            SELECT id, username, permissions_json, is_suspended, session_version,
                created_by, created_at, updated_at, password_hash, password_salt
            FROM admin_accounts WHERE id = ?
        `).get(request.params.id);
        if (!account) {
            response.status(404).json({ error: "Admin account was not found." });
            return;
        }

        const body = request.body || {};
        const hasPermissions = Object.hasOwn(body, "permissions");
        const hasSuspended = Object.hasOwn(body, "suspended");
        const hasPassword = Object.hasOwn(body, "password");
        if (!hasPermissions && !hasSuspended && !hasPassword) {
            response.status(400).json({ error: "Provide permissions, suspended status, or a replacement password." });
            return;
        }
        if (hasPermissions && (!Array.isArray(body.permissions) ||
            body.permissions.some((permission) => !ADMIN_PERMISSIONS.includes(permission)))) {
            response.status(400).json({ error: "One or more Admin permissions are invalid." });
            return;
        }
        if (hasSuspended && typeof body.suspended !== "boolean") {
            response.status(400).json({ error: "Suspended status must be true or false." });
            return;
        }
        if (hasPassword && !validateAdminPassword(body.password)) {
            response.status(400).json({ error: "Admin passwords must be at least 14 characters and use at least three character types." });
            return;
        }

        const permissionsJson = hasPermissions
            ? JSON.stringify(parsePermissions(body.permissions))
            : account.permissions_json;
        const suspended = hasSuspended ? Number(body.suspended) : account.is_suspended;
        const nextVersion = account.session_version + 1;
        const timestamp = new Date().toISOString();
        const passwordFields = hasPassword ? hashAdminPassword(body.password) : null;

        database.exec("BEGIN IMMEDIATE");
        try {
            database.prepare(`
                UPDATE admin_accounts SET
                    permissions_json = ?, is_suspended = ?,
                    password_hash = COALESCE(?, password_hash),
                    password_salt = COALESCE(?, password_salt),
                    session_version = ?, updated_at = ?
                WHERE id = ?
            `).run(
                permissionsJson,
                suspended,
                passwordFields?.passwordHash || null,
                passwordFields?.passwordSalt || null,
                nextVersion,
                timestamp,
                account.id
            );
            database.prepare(`
                UPDATE admin_sessions SET revoked_at = ?
                WHERE admin_id = ? AND revoked_at IS NULL
            `).run(timestamp, account.id);
            database.exec("COMMIT");
        } catch (error) {
            try { database.exec("ROLLBACK"); } catch {}
            throw error;
        }

        response.json({ admin: cleanAdminRow({
            ...account,
            permissions_json: permissionsJson,
            is_suspended: suspended,
            updated_at: timestamp
        }) });
    });
}

module.exports = {
    createAdminAccountRoutes,
    validateAdminPassword,
    hashAdminPassword,
    verifyAdminPassword
};
