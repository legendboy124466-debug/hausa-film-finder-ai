const MIGRATION_ID = "nexus-shared-resources";
const MIGRATION_VERSION = 1;

// Full rollback (reverse apply order): stop all workers and deploy code that no longer
// expects NEXUS schema; back up SQLite; first DROP INDEX nexus_analysis_resources_lease;
// DROP TABLE nexus_analysis_resources; DROP TABLE nexus_analysis_limits;
// DELETE FROM app_migrations WHERE migration_id='nexus-shared-resources'; then drop
// indexes/columns and ledger rows for 009, then drop the 008 index/columns and ledger row.

function applyNexusSharedResourcesMigration(database) {
    database.exec("BEGIN IMMEDIATE");
    try {
        const jobs = database.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='film_analysis_jobs'").get();
        const ledger = database.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='app_migrations'").get();
        if (!jobs || !ledger) throw new Error("Migrations 002 and 008 must run before NEXUS resource migration.");
        const prior = database.prepare("SELECT version FROM app_migrations WHERE migration_id=?").get(MIGRATION_ID);
        if (prior && prior.version !== MIGRATION_VERSION) throw new Error(`Unsupported ${MIGRATION_ID} migration version ${prior.version}.`);
        database.exec(`
            CREATE TABLE IF NOT EXISTS nexus_analysis_limits (
                id INTEGER PRIMARY KEY CHECK(id=1),
                max_concurrency INTEGER NOT NULL CHECK(max_concurrency BETWEEN 1 AND 8),
                temp_budget_bytes INTEGER NOT NULL CHECK(temp_budget_bytes BETWEEN 67108864 AND 1073741824),
                temp_root TEXT,
                updated_at TEXT NOT NULL
            );
            INSERT OR IGNORE INTO nexus_analysis_limits(id,max_concurrency,temp_budget_bytes,updated_at)
            VALUES (1,2,134217728,datetime('now'));
            CREATE TABLE IF NOT EXISTS nexus_analysis_resources (
                job_id TEXT PRIMARY KEY REFERENCES film_analysis_jobs(id) ON DELETE CASCADE,
                owner_id TEXT NOT NULL,
                lease_expires_at TEXT NOT NULL,
                reserved_bytes INTEGER NOT NULL CHECK(reserved_bytes BETWEEN 1 AND 67108864),
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS nexus_analysis_resources_lease
            ON nexus_analysis_resources(lease_expires_at);
        `);
        database.prepare("INSERT OR IGNORE INTO app_migrations(migration_id,version,applied_at) VALUES (?,?,?)")
            .run(MIGRATION_ID, MIGRATION_VERSION, new Date().toISOString());
        database.exec("COMMIT");
    } catch (error) {
        try { database.exec("ROLLBACK"); } catch {}
        throw error;
    }
    return { migrationId: MIGRATION_ID, version: MIGRATION_VERSION };
}

module.exports = { MIGRATION_ID, MIGRATION_VERSION, applyNexusSharedResourcesMigration };
