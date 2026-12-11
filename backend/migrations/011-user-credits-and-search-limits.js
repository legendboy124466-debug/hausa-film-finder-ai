const MIGRATION_ID = "user-credits-and-film-search-limits";
const MIGRATION_VERSION = 1;

function applyUserCreditsAndSearchLimitsMigration(database) {
    if (!database || typeof database.exec !== "function" || typeof database.prepare !== "function") {
        throw new TypeError("Pass an open SQLite database connection.");
    }
    if (database.isTransaction) throw new Error("Migration must run outside an existing transaction.");
    if (!database.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='users'").get()) {
        throw new Error("The users table must exist before this migration.");
    }
    database.exec("PRAGMA foreign_keys=ON");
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
            CREATE TABLE IF NOT EXISTS platform_usage_settings (
                id INTEGER PRIMARY KEY CHECK (id=1),
                starting_credits INTEGER NOT NULL DEFAULT 10 CHECK (starting_credits >= 0 AND starting_credits <= 1000000),
                ai_response_cost INTEGER NOT NULL DEFAULT 1 CHECK (ai_response_cost >= 1 AND ai_response_cost <= 1000000),
                daily_film_search_limit INTEGER NOT NULL DEFAULT 5 CHECK (daily_film_search_limit >= 1 AND daily_film_search_limit <= 1000000),
                updated_by TEXT NOT NULL DEFAULT 'system',
                updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS user_credits (
                user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
                balance INTEGER NOT NULL DEFAULT 0 CHECK (balance >= 0),
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS credit_signup_claims (
                phone_hash TEXT PRIMARY KEY,
                user_id TEXT NOT NULL UNIQUE,
                created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS credit_ledger (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                delta INTEGER NOT NULL CHECK (delta != 0),
                event_type TEXT NOT NULL CHECK (event_type IN ('signup_bonus','ai_reserve','ai_refund','admin_adjustment')),
                request_id TEXT,
                admin_id TEXT,
                note TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS credit_ledger_user_recent ON credit_ledger(user_id, created_at DESC);
            CREATE INDEX IF NOT EXISTS credit_ledger_request ON credit_ledger(request_id);
            CREATE TABLE IF NOT EXISTS ai_credit_usage (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                credits_charged INTEGER NOT NULL CHECK (credits_charged >= 0),
                status TEXT NOT NULL CHECK (status IN ('pending','succeeded','failed')),
                provider TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL,
                completed_at TEXT
            );
            CREATE INDEX IF NOT EXISTS ai_credit_usage_user_recent ON ai_credit_usage(user_id, created_at DESC);
            CREATE TABLE IF NOT EXISTS daily_film_search_usage (
                user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
                search_count INTEGER NOT NULL DEFAULT 0 CHECK (search_count >= 0),
                window_started_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
        `);
        const now = new Date().toISOString();
        database.prepare("INSERT OR IGNORE INTO platform_usage_settings (id, updated_at) VALUES (1, ?)").run(now);
        const previous = database.prepare("SELECT version FROM app_migrations WHERE migration_id=?").get(MIGRATION_ID);
        if (previous && previous.version !== MIGRATION_VERSION) throw new Error("Unexpected credits migration version.");
        if (!previous) database.prepare("INSERT INTO app_migrations (migration_id,version,applied_at) VALUES (?,?,?)")
            .run(MIGRATION_ID, MIGRATION_VERSION, now);
        database.exec("COMMIT");
        return { migrationId: MIGRATION_ID, version: MIGRATION_VERSION, applied: !previous };
    } catch (error) {
        try { database.exec("ROLLBACK"); } catch {}
        throw error;
    }
}

module.exports = { MIGRATION_ID, MIGRATION_VERSION, applyUserCreditsAndSearchLimitsMigration };
