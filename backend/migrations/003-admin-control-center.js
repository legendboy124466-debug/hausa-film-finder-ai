const MIGRATION_ID = "admin-control-center";
const MIGRATION_VERSION = 1;

function applyAdminControlCenterMigration(database) {
    if (!database || typeof database.exec !== "function" ||
        typeof database.prepare !== "function") {
        throw new TypeError("Pass an open SQLite database connection.");
    }
    if (database.isTransaction) {
        throw new Error("Migration must run outside an existing transaction.");
    }
    database.exec("PRAGMA foreign_keys = ON");
    if (database.prepare("PRAGMA foreign_keys").get().foreign_keys !== 1) {
        throw new Error("SQLite foreign keys could not be enabled.");
    }
    for (const table of ["users", "movies"]) {
        if (!database.prepare(
            "SELECT 1 FROM sqlite_master WHERE type = ? AND name = ?"
        ).get("table", table)) {
            throw new Error(`The ${table} table must exist before this migration.`);
        }
    }

    database.exec("BEGIN IMMEDIATE");
    try {
        database.exec(`
            CREATE TABLE IF NOT EXISTS app_migrations (
                migration_id TEXT PRIMARY KEY,
                version INTEGER NOT NULL,
                applied_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS admin_accounts (
                id TEXT PRIMARY KEY,
                username TEXT NOT NULL COLLATE NOCASE UNIQUE,
                password_hash TEXT NOT NULL,
                password_salt TEXT NOT NULL,
                permissions_json TEXT NOT NULL DEFAULT '[]',
                is_suspended INTEGER NOT NULL DEFAULT 0 CHECK (is_suspended IN (0, 1)),
                session_version INTEGER NOT NULL DEFAULT 0,
                created_by TEXT NOT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS admin_sessions (
                id TEXT PRIMARY KEY,
                admin_id TEXT NOT NULL REFERENCES admin_accounts(id) ON DELETE CASCADE,
                token_hash TEXT NOT NULL UNIQUE,
                session_version INTEGER NOT NULL,
                created_at TEXT NOT NULL,
                expires_at TEXT NOT NULL,
                revoked_at TEXT
            );
            CREATE TABLE IF NOT EXISTS admin_audit_log (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                actor_id TEXT,
                actor_username TEXT NOT NULL,
                actor_role TEXT NOT NULL CHECK (actor_role IN ('owner', 'admin', 'system')),
                action TEXT NOT NULL,
                target_type TEXT NOT NULL DEFAULT '',
                target_id TEXT NOT NULL DEFAULT '',
                outcome TEXT NOT NULL CHECK (outcome IN ('success', 'failure')),
                details_json TEXT NOT NULL DEFAULT '{}',
                created_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS admin_sessions_account_expiry
                ON admin_sessions(admin_id, expires_at);
            CREATE INDEX IF NOT EXISTS admin_audit_log_recent
                ON admin_audit_log(created_at DESC, id DESC);
            CREATE INDEX IF NOT EXISTS admin_audit_log_target
                ON admin_audit_log(target_type, target_id, created_at DESC);
        `);

        const requiredColumns = {
            admin_accounts: ["id", "username", "password_hash", "password_salt", "permissions_json", "is_suspended", "session_version", "created_by", "created_at", "updated_at"],
            admin_sessions: ["id", "admin_id", "token_hash", "session_version", "created_at", "expires_at", "revoked_at"],
            admin_audit_log: ["id", "actor_id", "actor_username", "actor_role", "action", "target_type", "target_id", "outcome", "details_json", "created_at"]
        };
        for (const [table, columns] of Object.entries(requiredColumns)) {
            const actual = new Set(database.prepare(`PRAGMA table_info("${table}")`)
                .all().map((column) => column.name));
            for (const column of columns) {
                if (!actual.has(column)) {
                    throw new Error(`Existing ${table} table is incompatible: missing ${column}.`);
                }
            }
        }

        const previous = database.prepare(
            "SELECT version FROM app_migrations WHERE migration_id = ?"
        ).get(MIGRATION_ID);
        if (previous && previous.version !== MIGRATION_VERSION) {
            throw new Error("Unexpected Admin Control Center migration version.");
        }
        if (!previous) {
            database.prepare(`
                INSERT INTO app_migrations (migration_id, version, applied_at)
                VALUES (?, ?, ?)
            `).run(MIGRATION_ID, MIGRATION_VERSION, new Date().toISOString());
        }
        database.exec("COMMIT");
        return {
            migrationId: MIGRATION_ID,
            version: MIGRATION_VERSION,
            applied: !previous
        };
    } catch (error) {
        try {
            database.exec("ROLLBACK");
        } catch {}
        throw error;
    }
}

module.exports = {
    MIGRATION_ID,
    MIGRATION_VERSION,
    applyAdminControlCenterMigration
};
