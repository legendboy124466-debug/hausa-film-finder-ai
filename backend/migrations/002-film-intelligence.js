const MIGRATION_ID = "film-intelligence";
const MIGRATION_VERSION = 1;
function applyFilmIntelligenceMigration(database) {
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
    if (!database.prepare(
        "SELECT 1 FROM sqlite_master WHERE type = ? AND name = ?"
    ).get("table", "movies")) {
        throw new Error("The movies table must exist.");
    }
    database.exec("BEGIN IMMEDIATE");
    try {
        database.exec(`
            CREATE TABLE IF NOT EXISTS app_migrations (
                migration_id TEXT PRIMARY KEY,
                version INTEGER NOT NULL,
                applied_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS actors (
                id TEXT PRIMARY KEY,
                canonical_name TEXT NOT NULL,
                biography TEXT NOT NULL DEFAULT '',
                country TEXT NOT NULL DEFAULT '',
                industry TEXT NOT NULL DEFAULT '',
                languages_json TEXT NOT NULL DEFAULT '[]',
                verification_status TEXT NOT NULL DEFAULT 'unverified'
                    CHECK (verification_status IN (
                        'unverified', 'pending_review', 'verified', 'rejected'
                    )),
                source TEXT NOT NULL DEFAULT 'manual',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS actor_aliases (
                id TEXT PRIMARY KEY,
                actor_id TEXT NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
                alias TEXT NOT NULL,
                normalized_alias TEXT NOT NULL,
                created_at TEXT NOT NULL,
                UNIQUE(actor_id, normalized_alias)
            );
            CREATE INDEX IF NOT EXISTS actor_aliases_normalized
                ON actor_aliases(normalized_alias);
            CREATE TABLE IF NOT EXISTS actor_photos (
                id TEXT PRIMARY KEY,
                actor_id TEXT NOT NULL REFERENCES actors(id) ON DELETE CASCADE,
                filename TEXT NOT NULL,
                mime_type TEXT NOT NULL,
                source TEXT NOT NULL DEFAULT 'admin',
                verification_status TEXT NOT NULL DEFAULT 'pending_review'
                    CHECK (verification_status IN (
                        'pending_review', 'verified', 'rejected'
                    )),
                created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS movie_cast (
                id TEXT PRIMARY KEY,
                movie_id TEXT NOT NULL REFERENCES movies(id) ON DELETE CASCADE,
                actor_id TEXT NOT NULL REFERENCES actors(id) ON DELETE RESTRICT,
                character_name TEXT NOT NULL DEFAULT '',
                role_type TEXT NOT NULL DEFAULT 'unknown',
                confidence REAL CHECK (
                    confidence IS NULL OR (confidence >= 0 AND confidence <= 1)
                ),
                evidence_json TEXT NOT NULL DEFAULT '{}',
                verification_status TEXT NOT NULL DEFAULT 'pending_review'
                    CHECK (verification_status IN (
                        'pending_review', 'verified', 'rejected'
                    )),
                source TEXT NOT NULL DEFAULT 'manual',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                UNIQUE(movie_id, actor_id, character_name)
            );
            CREATE INDEX IF NOT EXISTS movie_cast_actor
                ON movie_cast(actor_id);
            CREATE INDEX IF NOT EXISTS movie_cast_movie
                ON movie_cast(movie_id);
            CREATE TABLE IF NOT EXISTS actor_review_queue (
                id TEXT PRIMARY KEY,
                movie_id TEXT REFERENCES movies(id) ON DELETE CASCADE,
                actor_name TEXT NOT NULL,
                proposed_actor_id TEXT REFERENCES actors(id) ON DELETE SET NULL,
                evidence_json TEXT NOT NULL DEFAULT '{}',
                status TEXT NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending', 'approved', 'rejected')),
                reviewed_by TEXT,
                reviewed_at TEXT,
                created_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS film_analysis_jobs (
                id TEXT PRIMARY KEY,
                movie_id TEXT NOT NULL REFERENCES movies(id) ON DELETE CASCADE,
                status TEXT NOT NULL DEFAULT 'pending'
                    CHECK (status IN (
                        'pending', 'queued', 'processing', 'paused',
                        'completed', 'failed', 'cancelled'
                    )),
                stage TEXT NOT NULL DEFAULT 'pending',
                progress REAL NOT NULL DEFAULT 0
                    CHECK (progress >= 0 AND progress <= 100),
                provider TEXT NOT NULL DEFAULT '',
                model TEXT NOT NULL DEFAULT '',
                source_fingerprint TEXT NOT NULL DEFAULT '',
                error TEXT,
                started_at TEXT,
                completed_at TEXT,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS film_analysis_jobs_movie
                ON film_analysis_jobs(movie_id, created_at);
            CREATE INDEX IF NOT EXISTS film_analysis_jobs_status
                ON film_analysis_jobs(status);
            CREATE TABLE IF NOT EXISTS movie_scenes (
                id TEXT PRIMARY KEY,
                movie_id TEXT NOT NULL REFERENCES movies(id) ON DELETE CASCADE,
                analysis_job_id TEXT REFERENCES film_analysis_jobs(id) ON DELETE SET NULL,
                scene_number INTEGER NOT NULL,
                start_seconds REAL NOT NULL CHECK (start_seconds >= 0),
                end_seconds REAL NOT NULL CHECK (end_seconds > start_seconds),
                summary TEXT NOT NULL DEFAULT '',
                visual_description TEXT NOT NULL DEFAULT '',
                confidence REAL CHECK (
                    confidence IS NULL OR (confidence >= 0 AND confidence <= 1)
                ),
                evidence_json TEXT NOT NULL DEFAULT '{}',
                created_at TEXT NOT NULL,
                UNIQUE(movie_id, scene_number)
            );
            CREATE INDEX IF NOT EXISTS movie_scenes_timeline
                ON movie_scenes(movie_id, start_seconds);
            CREATE TABLE IF NOT EXISTS movie_dialogue (
                id TEXT PRIMARY KEY,
                movie_id TEXT NOT NULL REFERENCES movies(id) ON DELETE CASCADE,
                scene_id TEXT REFERENCES movie_scenes(id) ON DELETE CASCADE,
                start_seconds REAL NOT NULL CHECK (start_seconds >= 0),
                end_seconds REAL CHECK (
                    end_seconds IS NULL OR end_seconds >= start_seconds
                ),
                speaker_name TEXT NOT NULL DEFAULT '',
                dialogue_text TEXT NOT NULL,
                language TEXT NOT NULL DEFAULT '',
                source TEXT NOT NULL DEFAULT 'transcription',
                confidence REAL CHECK (
                    confidence IS NULL OR (confidence >= 0 AND confidence <= 1)
                ),
                created_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS movie_dialogue_timeline
                ON movie_dialogue(movie_id, start_seconds);
            CREATE TABLE IF NOT EXISTS movie_subtitles (
                id TEXT PRIMARY KEY,
                movie_id TEXT NOT NULL REFERENCES movies(id) ON DELETE CASCADE,
                scene_id TEXT REFERENCES movie_scenes(id) ON DELETE CASCADE,
                start_seconds REAL NOT NULL CHECK (start_seconds >= 0),
                end_seconds REAL NOT NULL CHECK (end_seconds >= start_seconds),
                text TEXT NOT NULL,
                language TEXT NOT NULL DEFAULT '',
                source TEXT NOT NULL DEFAULT 'embedded',
                created_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS movie_subtitles_timeline
                ON movie_subtitles(movie_id, start_seconds);
            CREATE TABLE IF NOT EXISTS movie_characters (
                id TEXT PRIMARY KEY,
                movie_id TEXT NOT NULL REFERENCES movies(id) ON DELETE CASCADE,
                actor_id TEXT REFERENCES actors(id) ON DELETE SET NULL,
                character_name TEXT NOT NULL,
                description TEXT NOT NULL DEFAULT '',
                evidence_json TEXT NOT NULL DEFAULT '{}',
                verification_status TEXT NOT NULL DEFAULT 'pending_review'
                    CHECK (verification_status IN (
                        'pending_review', 'verified', 'rejected'
                    )),
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                UNIQUE(movie_id, character_name)
            );
            CREATE TABLE IF NOT EXISTS movie_stories (
                id TEXT PRIMARY KEY,
                movie_id TEXT NOT NULL REFERENCES movies(id) ON DELETE CASCADE,
                analysis_job_id TEXT REFERENCES film_analysis_jobs(id) ON DELETE SET NULL,
                story_summary TEXT NOT NULL DEFAULT '',
                themes_json TEXT NOT NULL DEFAULT '[]',
                story_status TEXT NOT NULL DEFAULT 'NEEDS_REVIEW'
                    CHECK (story_status IN (
                        'VERIFIED_STORY',
                        'AI_ANALYZED_STORY',
                        'AI_INFERRED_STORY',
                        'NEEDS_REVIEW'
                    )),
                evidence_json TEXT NOT NULL DEFAULT '{}',
                provider TEXT NOT NULL DEFAULT '',
                model TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS movie_ad_segments (
                id TEXT PRIMARY KEY,
                movie_id TEXT NOT NULL REFERENCES movies(id) ON DELETE CASCADE,
                analysis_job_id TEXT REFERENCES film_analysis_jobs(id) ON DELETE SET NULL,
                start_seconds REAL NOT NULL CHECK (start_seconds >= 0),
                end_seconds REAL NOT NULL CHECK (end_seconds > start_seconds),
                detection_type TEXT NOT NULL DEFAULT 'ai',
                confidence REAL CHECK (
                    confidence IS NULL OR (confidence >= 0 AND confidence <= 1)
                ),
                evidence_json TEXT NOT NULL DEFAULT '{}',
                verification_status TEXT NOT NULL DEFAULT 'pending_review'
                    CHECK (verification_status IN (
                        'pending_review', 'verified', 'rejected'
                    )),
                created_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS movie_ad_segments_timeline
                ON movie_ad_segments(movie_id, start_seconds);
        `);
        const requiredColumns = {
            actors: ["id", "canonical_name", "biography", "verification_status", "created_at", "updated_at"],
            actor_aliases: ["id", "actor_id", "alias", "normalized_alias"],
            movie_cast: ["id", "movie_id", "actor_id", "verification_status"],
            film_analysis_jobs: ["id", "movie_id", "status", "progress"],
            movie_scenes: ["id", "movie_id", "start_seconds", "end_seconds"],
            movie_dialogue: ["id", "movie_id", "dialogue_text", "start_seconds"],
            movie_subtitles: ["id", "movie_id", "text", "start_seconds"],
            movie_characters: ["id", "movie_id", "character_name"],
            movie_stories: ["id", "movie_id", "story_status"],
            movie_ad_segments: ["id", "movie_id", "start_seconds", "end_seconds"]
        };
        for (const [table, expectedColumns] of Object.entries(requiredColumns)) {
            const actualColumns = new Set(
                database.prepare(`PRAGMA table_info("${table}")`)
                    .all()
                    .map(column => column.name)
            );
            for (const column of expectedColumns) {
                if (!actualColumns.has(column)) {
                    throw new Error(`Existing ${table} table is incompatible: missing ${column}.`);
                }
            }
        }
        const previous = database.prepare(
            "SELECT version FROM app_migrations WHERE migration_id = ?"
        ).get(MIGRATION_ID);
        if (previous && previous.version !== MIGRATION_VERSION) {
            throw new Error("Unexpected Film Intelligence migration version.");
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
    applyFilmIntelligenceMigration
};
