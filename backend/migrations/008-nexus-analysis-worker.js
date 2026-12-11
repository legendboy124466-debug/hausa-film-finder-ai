const MIGRATION_ID = "nexus-analysis-worker";
const MIGRATION_VERSION = 1;

// Rollback: stop the worker and deploy code that no longer expects these fields;
// back up SQLite; DROP INDEX film_analysis_jobs_movie_version_unique;
// ALTER TABLE film_analysis_jobs DROP COLUMN cancel_requested;
// ALTER TABLE film_analysis_jobs DROP COLUMN analysis_version;
// DELETE FROM app_migrations WHERE migration_id='nexus-analysis-worker'.
// Existing jobs and Film Intelligence records are retained.

function applyNexusAnalysisWorkerMigration(database) {
    database.exec("BEGIN IMMEDIATE");
    try {
        const table = database.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='film_analysis_jobs'").get();
        if (!table) throw new Error("Film Intelligence migration must run before NEXUS analysis migration.");
        const columns = new Set(database.prepare("PRAGMA table_info(film_analysis_jobs)").all().map(row => row.name));
        const prior = database.prepare("SELECT version FROM app_migrations WHERE migration_id=?").get(MIGRATION_ID);
        if (prior && prior.version !== MIGRATION_VERSION) {
            throw new Error(`Unsupported ${MIGRATION_ID} migration version ${prior.version}.`);
        }
        if (!columns.has("analysis_version")) {
            database.exec("ALTER TABLE film_analysis_jobs ADD COLUMN analysis_version TEXT NOT NULL DEFAULT 'nexus-v1'");
        }
        if (!columns.has("cancel_requested")) {
            database.exec("ALTER TABLE film_analysis_jobs ADD COLUMN cancel_requested INTEGER NOT NULL DEFAULT 0");
        }
        const duplicates = database.prepare(`SELECT movie_id,analysis_version,COUNT(*) AS count,
                GROUP_CONCAT(id) AS job_ids FROM film_analysis_jobs
            WHERE status IN ('pending','queued','processing','paused','completed')
            GROUP BY movie_id,analysis_version HAVING COUNT(*)>1 LIMIT 10`).all();
        if (duplicates.length) {
            const detail = duplicates.map(row => `${row.movie_id}/${row.analysis_version}: ${row.job_ids}`).join("; ");
            throw new Error(`Cannot create the NEXUS job uniqueness index; conflicting active/completed rows exist: ${detail}`);
        }
        database.exec(`
            CREATE UNIQUE INDEX IF NOT EXISTS film_analysis_jobs_movie_version_unique
            ON film_analysis_jobs(movie_id, analysis_version)
            WHERE status IN ('pending', 'queued', 'processing', 'paused', 'completed')
        `);
        database.prepare(`INSERT OR IGNORE INTO app_migrations(migration_id, version, applied_at)
            VALUES (?, ?, ?)`).run(MIGRATION_ID, MIGRATION_VERSION, new Date().toISOString());
        database.exec("COMMIT");
    } catch (error) {
        try { database.exec("ROLLBACK"); } catch {}
        throw error;
    }
    return { migrationId: MIGRATION_ID, version: MIGRATION_VERSION };
}

module.exports = { MIGRATION_ID, MIGRATION_VERSION, applyNexusAnalysisWorkerMigration };
