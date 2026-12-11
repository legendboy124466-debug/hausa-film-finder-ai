const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const migration = require("../backend/migrations/002-film-intelligence");
function withDatabase(run) {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), "hff-film-test-"));
    const database = new DatabaseSync(path.join(directory, "test.sqlite"));
    try {
        database.exec(`
            PRAGMA foreign_keys = ON;
            CREATE TABLE movies (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                actors_json TEXT NOT NULL DEFAULT '[]',
                movie_path TEXT
            );
        `);
        run(database);
    } finally {
        database.close();
        fs.rmSync(directory, { recursive: true, force: true });
    }
}
test("importing migration does not modify database", () => {
    assert.equal(typeof migration.applyFilmIntelligenceMigration, "function");
    assert.equal(migration.MIGRATION_VERSION, 1);
});
test("creates all Actor Intelligence and Film Reading tables", () => {
    withDatabase((db) => {
        const result = migration.applyFilmIntelligenceMigration(db);
        assert.equal(result.applied, true);
        const tables = db.prepare(
            "SELECT name FROM sqlite_master WHERE type='table'"
        ).all().map(row => row.name);
        for (const table of [
            "actors", "actor_aliases", "actor_photos", "movie_cast",
            "actor_review_queue", "film_analysis_jobs", "movie_scenes",
            "movie_dialogue", "movie_subtitles", "movie_characters",
            "movie_stories", "movie_ad_segments"
        ]) {
            assert.ok(tables.includes(table), `Missing table: ${table}`);
        }
    });
});
test("migration is idempotent", () => {
    withDatabase((db) => {
        assert.equal(migration.applyFilmIntelligenceMigration(db).applied, true);
        assert.equal(migration.applyFilmIntelligenceMigration(db).applied, false);
        assert.equal(
            db.prepare("SELECT COUNT(*) AS n FROM app_migrations").get().n,
            1
        );
    });
});
test("preserves existing movies and legacy actors_json", () => {
    withDatabase((db) => {
        db.prepare(
            "INSERT INTO movies (id, title, actors_json) VALUES (?, ?, ?)"
        ).run("movie-1", "Test Film", '["Actor One"]');
        migration.applyFilmIntelligenceMigration(db);
        const movie = db.prepare(
            "SELECT id, title, actors_json FROM movies WHERE id = ?"
        ).get("movie-1");
        assert.equal(movie.title, "Test Film");
        assert.equal(movie.actors_json, '["Actor One"]');
        assert.equal(db.prepare("SELECT COUNT(*) AS n FROM movies").get().n, 1);
    });
});
test("enforces actor and movie relationships", () => {
    withDatabase((db) => {
        migration.applyFilmIntelligenceMigration(db);
        db.prepare(
            "INSERT INTO movies (id, title) VALUES (?, ?)"
        ).run("movie-1", "Test Film");
        db.prepare(`
            INSERT INTO actors (id, canonical_name, created_at, updated_at)
            VALUES (?, ?, ?, ?)
        `).run("actor-1", "Actor One", new Date().toISOString(), new Date().toISOString());
        db.prepare(`
            INSERT INTO movie_cast (
                id, movie_id, actor_id, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?)
        `).run("cast-1", "movie-1", "actor-1", new Date().toISOString(), new Date().toISOString());
        assert.equal(db.prepare("SELECT COUNT(*) AS n FROM movie_cast").get().n, 1);
        assert.throws(() => db.prepare(`
            INSERT INTO movie_cast (
                id, movie_id, actor_id, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?)
        `).run("cast-2", "missing-movie", "actor-1", new Date().toISOString(), new Date().toISOString()));
    });
});
test("rejects invalid scene timestamps and confidence values", () => {
    withDatabase((db) => {
        migration.applyFilmIntelligenceMigration(db);
        db.prepare("INSERT INTO movies (id, title) VALUES (?, ?)").run("movie-1", "Test");
        assert.throws(() => db.prepare(`
            INSERT INTO movie_scenes (
                id, movie_id, scene_number, start_seconds, end_seconds, created_at
            ) VALUES (?, ?, ?, ?, ?, ?)
        `).run("scene-1", "movie-1", 1, 50, 20, new Date().toISOString()));
        assert.throws(() => db.prepare(`
            INSERT INTO movie_ad_segments (
                id, movie_id, start_seconds, end_seconds, confidence, created_at
            ) VALUES (?, ?, ?, ?, ?, ?)
        `).run("ad-1", "movie-1", 0, 10, 1.5, new Date().toISOString()));
    });
});
test("rolls back migration when an incompatible table exists", () => {
    withDatabase((db) => {
        db.exec("CREATE TABLE actors (wrong_column TEXT)");
        assert.throws(
            () => migration.applyFilmIntelligenceMigration(db),
            /no such column|incompatible|constraint/i
        );
        assert.equal(
            db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='app_migrations'").get(),
            undefined
        );
    });
});
