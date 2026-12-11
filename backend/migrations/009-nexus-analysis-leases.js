const MIGRATION_ID = "nexus-analysis-leases";
const MIGRATION_VERSION = 1;

// Rollback: stop all workers and deploy code that no longer expects leases;
// back up SQLite; DROP INDEX film_analysis_jobs_lease;
// DROP INDEX movie_dialogue_analysis_job;
// ALTER TABLE movie_dialogue DROP COLUMN analysis_job_id;
// ALTER TABLE film_analysis_jobs DROP COLUMN lease_expires_at;
// ALTER TABLE film_analysis_jobs DROP COLUMN lease_owner;
// DELETE FROM app_migrations WHERE migration_id='nexus-analysis-leases'.
// Existing job, scene, dialogue, and story records are retained.

function applyNexusAnalysisLeaseMigration(database) {
    database.exec("BEGIN IMMEDIATE");
    try {
        const table = database.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='film_analysis_jobs'").get();
        if (!table) throw new Error("Film Intelligence migration must run before NEXUS lease migration.");
        const prior = database.prepare("SELECT version FROM app_migrations WHERE migration_id=?").get(MIGRATION_ID);
        if (prior && prior.version !== MIGRATION_VERSION) {
            throw new Error(`Unsupported ${MIGRATION_ID} migration version ${prior.version}.`);
        }
        const columns = new Set(database.prepare("PRAGMA table_info(film_analysis_jobs)").all().map(row => row.name));
        const dialogueExists = database.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='movie_dialogue'").get();
        if (!dialogueExists) throw new Error("Film Intelligence migration must create movie_dialogue before NEXUS lease migration.");
        const dialogueColumns = new Set(database.prepare("PRAGMA table_info(movie_dialogue)").all().map(row => row.name));
        if (!columns.has("lease_owner")) {
            database.exec("ALTER TABLE film_analysis_jobs ADD COLUMN lease_owner TEXT");
        }
        if (!columns.has("lease_expires_at")) {
            database.exec("ALTER TABLE film_analysis_jobs ADD COLUMN lease_expires_at TEXT");
        }
        if (!dialogueColumns.has("analysis_job_id")) {
            database.exec("ALTER TABLE movie_dialogue ADD COLUMN analysis_job_id TEXT REFERENCES film_analysis_jobs(id) ON DELETE SET NULL");
        }
        database.exec("CREATE INDEX IF NOT EXISTS film_analysis_jobs_lease ON film_analysis_jobs(status,lease_expires_at)");
        database.exec("CREATE INDEX IF NOT EXISTS movie_dialogue_analysis_job ON movie_dialogue(analysis_job_id,start_seconds)");
        database.prepare(`INSERT OR IGNORE INTO app_migrations(migration_id,version,applied_at)
            VALUES (?,?,?)`).run(MIGRATION_ID, MIGRATION_VERSION, new Date().toISOString());
        database.exec("COMMIT");
    } catch (error) {
        try { database.exec("ROLLBACK"); } catch {}
        throw error;
    }
    return { migrationId: MIGRATION_ID, version: MIGRATION_VERSION };
}

module.exports = { MIGRATION_ID, MIGRATION_VERSION, applyNexusAnalysisLeaseMigration };
