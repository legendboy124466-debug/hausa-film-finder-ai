const MIGRATION_ID = "user-session-revocation";
const MIGRATION_VERSION = 1;

function applyUserSessionMigration(database) {
    if (!database || typeof database.exec !== "function" ||
        typeof database.prepare !== "function") {
        throw new TypeError("Pass an open SQLite database connection.");
    }
    if (database.isTransaction) {
        throw new Error("Migration must run outside an existing transaction.");
    }
    if (!database.prepare(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'users'"
    ).get()) {
        throw new Error("The users table must exist before this migration.");
    }

    database.exec("PRAGMA foreign_keys = ON");
    if (database.prepare("PRAGMA foreign_keys").get().foreign_keys !== 1) {
        throw new Error("SQLite foreign keys could not be enabled.");
    }

    database.exec("BEGIN IMMEDIATE");
    try {
        database.exec(`
            CREATE TABLE IF NOT EXISTS app_migrations (
                migration_id TEXT PRIMARY KEY,
                version INTEGER NOT NULL,
                applied_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS user_sessions (
                session_id TEXT PRIMARY KEY,
                token_hash TEXT NOT NULL UNIQUE,
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                session_version INTEGER NOT NULL,
                created_at TEXT NOT NULL,
                expires_at TEXT NOT NULL,
                revoked_at TEXT
            );
            CREATE INDEX IF NOT EXISTS user_sessions_user_expiry
                ON user_sessions(user_id, expires_at);
        `);

        const requiredColumns = new Set(database.prepare("PRAGMA table_info(user_sessions)")
            .all().map((column) => column.name));
        for (const column of ["session_id", "token_hash", "user_id", "session_version", "created_at", "expires_at", "revoked_at"]) {
            if (!requiredColumns.has(column)) {
                throw new Error(`Existing user_sessions table is incompatible: missing ${column}.`);
            }
        }

        const previous = database.prepare(
            "SELECT version FROM app_migrations WHERE migration_id = ?"
        ).get(MIGRATION_ID);
        if (previous && previous.version !== MIGRATION_VERSION) {
            throw new Error("Unexpected user-session migration version.");
        }
        if (!previous) {
            database.prepare(`
                INSERT INTO app_migrations (migration_id, version, applied_at)
                VALUES (?, ?, ?)
            `).run(MIGRATION_ID, MIGRATION_VERSION, new Date().toISOString());
        }
        database.exec("COMMIT");
        return { migrationId: MIGRATION_ID, version: MIGRATION_VERSION, applied: !previous };
    } catch (error) {
        try { database.exec("ROLLBACK"); } catch {}
        throw error;
    }
}

module.exports = { MIGRATION_ID, MIGRATION_VERSION, applyUserSessionMigration };
