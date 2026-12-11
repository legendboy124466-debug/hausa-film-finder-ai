const MIGRATION_ID = "admin-operations-ai-usage";
const MIGRATION_VERSION = 1;

function applyAdminOperationsMigration(database) {
    if (!database || typeof database.exec !== "function" || typeof database.prepare !== "function") {
        throw new TypeError("Pass an open SQLite database connection.");
    }
    if (database.isTransaction) throw new Error("Migration must run outside an existing transaction.");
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
            CREATE TABLE IF NOT EXISTS mohammad_ai_settings (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                primary_provider TEXT NOT NULL DEFAULT 'auto'
                    CHECK (primary_provider IN ('auto', 'gemini', 'openai', 'ollama')),
                fallback_enabled INTEGER NOT NULL DEFAULT 1 CHECK (fallback_enabled IN (0, 1)),
                gemini_model TEXT NOT NULL DEFAULT '',
                openai_model TEXT NOT NULL DEFAULT '',
                ollama_model TEXT NOT NULL DEFAULT '',
                updated_by TEXT NOT NULL DEFAULT 'system',
                updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS mohammad_ai_usage_daily (
                usage_date TEXT NOT NULL,
                provider TEXT NOT NULL CHECK (provider IN ('gemini', 'openai', 'ollama')),
                request_count INTEGER NOT NULL DEFAULT 0 CHECK (request_count >= 0),
                input_tokens INTEGER NOT NULL DEFAULT 0 CHECK (input_tokens >= 0),
                output_tokens INTEGER NOT NULL DEFAULT 0 CHECK (output_tokens >= 0),
                updated_at TEXT NOT NULL,
                PRIMARY KEY (usage_date, provider)
            );
            CREATE INDEX IF NOT EXISTS mohammad_ai_usage_recent
                ON mohammad_ai_usage_daily(usage_date DESC, provider);
            CREATE TABLE IF NOT EXISTS admin_backup_verifications (
                backup_name TEXT PRIMARY KEY,
                manifest_sha256 TEXT NOT NULL,
                file_count INTEGER NOT NULL CHECK (file_count >= 1),
                verified_by TEXT NOT NULL,
                verified_at TEXT NOT NULL
            );
        `);
        const columns = {
            mohammad_ai_settings: ["id", "primary_provider", "fallback_enabled", "gemini_model", "openai_model", "ollama_model", "updated_by", "updated_at"],
            mohammad_ai_usage_daily: ["usage_date", "provider", "request_count", "input_tokens", "output_tokens", "updated_at"],
            admin_backup_verifications: ["backup_name", "manifest_sha256", "file_count", "verified_by", "verified_at"]
        };
        for (const [table, required] of Object.entries(columns)) {
            const found = new Set(database.prepare(`PRAGMA table_info("${table}")`).all().map((row) => row.name));
            for (const name of required) {
                if (!found.has(name)) throw new Error(`Existing ${table} table is incompatible: missing ${name}.`);
            }
        }
        const previous = database.prepare("SELECT version FROM app_migrations WHERE migration_id = ?").get(MIGRATION_ID);
        if (previous && previous.version !== MIGRATION_VERSION) throw new Error("Unexpected Admin Operations migration version.");
        if (!previous) {
            const now = new Date().toISOString();
            database.prepare("INSERT OR IGNORE INTO mohammad_ai_settings (id, updated_at) VALUES (1, ?)").run(now);
            database.prepare("INSERT INTO app_migrations (migration_id, version, applied_at) VALUES (?, ?, ?)")
                .run(MIGRATION_ID, MIGRATION_VERSION, now);
        }
        database.exec("COMMIT");
        return { migrationId: MIGRATION_ID, version: MIGRATION_VERSION, applied: !previous };
    } catch (error) {
        try { database.exec("ROLLBACK"); } catch {}
        throw error;
    }
}

module.exports = { MIGRATION_ID, MIGRATION_VERSION, applyAdminOperationsMigration };
