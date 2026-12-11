const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { promisify } = require("node:util");
const { execFile } = require("node:child_process");
const execFileAsync = promisify(execFile);
const { DatabaseSync } = require("node:sqlite");
const { createNexusAnalysisWorker, ANALYSIS_VERSION } = require("../backend/nexus-analysis-worker");
const { applyFilmIntelligenceMigration } = require("../backend/migrations/002-film-intelligence");
const { applyNexusAnalysisWorkerMigration } = require("../backend/migrations/008-nexus-analysis-worker");
const { applyNexusAnalysisLeaseMigration } = require("../backend/migrations/009-nexus-analysis-leases");
const { applyNexusSharedResourcesMigration } = require("../backend/migrations/010-nexus-shared-resources");
const { permissionForAdminRequest } = require("../backend/admin-permissions");

function createDatabase(filename = ":memory:") {
    const db = new DatabaseSync(filename);
    db.exec("PRAGMA busy_timeout=5000");
    db.exec(`CREATE TABLE movies(id TEXT PRIMARY KEY,title TEXT NOT NULL DEFAULT '',description TEXT NOT NULL DEFAULT '',
        movie_path TEXT,permission_confirmed INTEGER NOT NULL DEFAULT 0,review_status TEXT NOT NULL DEFAULT 'pending',created_at TEXT NOT NULL DEFAULT '')`);
    applyFilmIntelligenceMigration(db);
    applyNexusAnalysisWorkerMigration(db);
    applyNexusAnalysisLeaseMigration(db);
    applyNexusSharedResourcesMigration(db);
    return db;
}

test("worker fixture applies the complete production migration sequence", () => {
    const db = createDatabase();
    try {
        const columns = table => new Set(db.prepare(`PRAGMA table_info(${table})`).all().map(row => row.name));
        for (const column of ["analysis_version", "cancel_requested", "lease_owner", "lease_expires_at"])
            assert.ok(columns("film_analysis_jobs").has(column), `film_analysis_jobs.${column}`);
        assert.ok(columns("movie_dialogue").has("analysis_job_id"));
        assert.ok(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='nexus_analysis_resources'").get());
        assert.ok(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='nexus_analysis_limits'").get());
        const indexes = table => new Set(db.prepare(`PRAGMA index_list(${table})`).all().map(row => row.name));
        assert.ok(indexes("film_analysis_jobs").has("film_analysis_jobs_movie_version_unique"));
        assert.ok(indexes("film_analysis_jobs").has("film_analysis_jobs_lease"));
        assert.ok(indexes("movie_dialogue").has("movie_dialogue_analysis_job"));
        assert.deepEqual(db.prepare("SELECT migration_id FROM app_migrations WHERE migration_id LIKE 'nexus-%' ORDER BY migration_id").all()
            .map(row => row.migration_id), ["nexus-analysis-leases", "nexus-analysis-worker", "nexus-shared-resources"]);
    } finally { db.close(); }
});

test("migration 008 refuses duplicate active rows without deleting analysis data", () => {
    const db = new DatabaseSync(":memory:");
    try {
        db.exec("CREATE TABLE movies(id TEXT PRIMARY KEY)");
        applyFilmIntelligenceMigration(db);
        const stamp = new Date().toISOString();
        db.prepare(`INSERT INTO movies(id) VALUES ('duplicate-movie')`).run();
        const insert = db.prepare(`INSERT INTO film_analysis_jobs(id,movie_id,status,stage,progress,created_at,updated_at)
            VALUES (?,?,'processing','test',10,?,?)`);
        insert.run("dup-1", "duplicate-movie", stamp, stamp);
        insert.run("dup-2", "duplicate-movie", stamp, stamp);
        assert.throws(() => applyNexusAnalysisWorkerMigration(db), /conflicting active\/completed rows/);
        assert.equal(db.prepare("SELECT COUNT(*) AS n FROM film_analysis_jobs").get().n, 2);
        assert.equal(new Set(db.prepare("PRAGMA table_info(film_analysis_jobs)").all().map(row => row.name)).has("analysis_version"), false);
    } finally { db.close(); }
});

test("concurrent startup migration attempts serialize safely in a temporary SQLite database", async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "nexus-migration-race-"));
    const file = path.join(root, "temporary.sqlite");
    const db = new DatabaseSync(file);
    db.exec("CREATE TABLE movies(id TEXT PRIMARY KEY)");
    applyFilmIntelligenceMigration(db);
    db.close();
    const migrationModules = ["008-nexus-analysis-worker", "009-nexus-analysis-leases", "010-nexus-shared-resources"]
        .map(name => path.resolve(__dirname, "../backend/migrations", `${name}.js`));
    const script = `const {DatabaseSync}=require('node:sqlite');const d=new DatabaseSync(process.argv[1]);d.exec('PRAGMA busy_timeout=10000');for(const p of process.argv.slice(2))require(p)[Object.keys(require(p)).find(k=>k.startsWith('apply'))](d);d.close()`;
    await Promise.all([1, 2].map(() => execFileAsync(process.execPath, ["-e", script, file, ...migrationModules], { timeout: 20000 })));
    const verify = new DatabaseSync(file);
    try {
        assert.equal(verify.prepare("SELECT COUNT(*) AS n FROM app_migrations WHERE migration_id LIKE 'nexus-%'").get().n, 3);
        assert.ok(verify.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='nexus_analysis_resources'").get());
    } finally { verify.close(); }
});

async function waitFor(db, predicate, timeoutMs = 3000) {
    const until = Date.now() + timeoutMs;
    while (Date.now() < until) {
        const value = predicate();
        if (value) return value;
        await new Promise(resolve => setTimeout(resolve, 10));
    }
    throw new Error("Timed out waiting for analysis worker state.");
}

async function setup(t, { approved = true, permission = true, missing = false, runCommand, describeFrame, transcribe, removeTemp, deferCleanup = false } = {}) {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "nexus-worker-test-"));
    const mediaPath = path.join(root, "movie.mp4");
    if (!missing) await fs.writeFile(mediaPath, "fixture");
    const db = createDatabase(path.join(root, "analysis.sqlite"));
    db.prepare(`INSERT INTO movies(id,title,description,movie_path,permission_confirmed,review_status)
        VALUES ('movie-1','Test Movie','Reviewed source description',?,?,?)`)
        .run(missing ? path.join(root, "missing.mp4") : mediaPath, permission ? 1 : 0, approved ? "approved" : "pending");
    const worker = createNexusAnalysisWorker({ database: db, movieRoot: root, ffmpeg: "fake-ffmpeg",
        ffprobe: "fake-ffprobe", concurrency: 1, pollMs: 5, runCommand, describeFrame, transcribe,
        tempRoot: path.join(root, "temporary"), removeTemp });
    if (!deferCleanup) t.after(async () => { await worker.stop(); db.close(); await fs.rm(root, { recursive: true, force: true }); });
    return { db, root, mediaPath, worker };
}

function fakeCommand({ failProbe = false, delay = 0, concurrency = { active: 0, max: 0 }, frames = [] } = {}) {
    let failed = false;
    return async (file, args) => {
        if (file === "fake-ffprobe") {
            if (failProbe && !failed) { failed = true; throw new Error("temporary probe failure"); }
            return { stdout: "9\n", stderr: "" };
        }
        if (args.includes("-f") && args.includes("null")) {
            concurrency.active++; concurrency.max = Math.max(concurrency.max, concurrency.active);
            if (delay) await new Promise(resolve => setTimeout(resolve, delay));
            concurrency.active--;
            return { stdout: "", stderr: "pts_time:3.000 pts_time:6.000" };
        }
        frames.push(args.at(-1));
        await fs.writeFile(args.at(-1), Buffer.from("synthetic-jpeg-frame"));
        return { stdout: "", stderr: "" };
    };
}

test("worker gates permissions, avoids duplicate versions, stores provenance, and cleans samples", async t => {
    const frames = [];
    const { db, worker } = await setup(t, { runCommand: fakeCommand({ delay: 5, frames }) });
    db.prepare("UPDATE movies SET permission_confirmed=0 WHERE id='movie-1'").run();
    assert.equal(worker.request("movie-1").queued, false);
    db.prepare("UPDATE movies SET permission_confirmed=1 WHERE id='movie-1'").run();
    assert.equal(worker.request("movie-1").queued, true);
    assert.equal(worker.request("movie-1").reason, "already-exists");
    worker.start();
    const job = await waitFor(db, () => db.prepare("SELECT * FROM film_analysis_jobs WHERE status IN ('completed','failed')").get());
    assert.equal(job.status, "completed", job.error);
    assert.equal(job.analysis_version, ANALYSIS_VERSION);
    assert.match(job.stage, /transcription-unavailable/);
    const scenes = db.prepare("SELECT * FROM movie_scenes WHERE analysis_job_id=? ORDER BY scene_number").all(job.id);
    assert.equal(scenes.length, 3);
    assert.equal(JSON.parse(scenes[0].evidence_json).source, "ffmpeg-sampled-frame");
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM movie_dialogue").get().n, 0);
    assert.equal(db.prepare("SELECT story_status FROM movie_stories WHERE analysis_job_id=?").get(job.id).story_status, "NEEDS_REVIEW");
    assert.ok(frames.length > 0);
    await new Promise(resolve => setTimeout(resolve, 25));
    await assert.rejects(fs.stat(path.dirname(frames[0])), { code: "ENOENT" });
});

test("worker excludes unapproved and missing media, recovers active jobs, and retries failures", async t => {
    const { worker } = await setup(t, { approved: false, runCommand: fakeCommand() });
    worker.start();
    await new Promise(resolve => setTimeout(resolve, 25));
    assert.equal(worker.activeCount, 0);
    worker.stop();
    const retry = await setup(t, { runCommand: fakeCommand({ failProbe: true }) });
    retry.worker.start();
    const failedJob = await waitFor(retry.db, () => retry.db.prepare("SELECT * FROM film_analysis_jobs WHERE status='failed'").get());
    assert.match(failedJob.error, /temporary probe failure/);
    assert.equal(retry.worker.request("movie-1").queued, true);
    await waitFor(retry.db, () => retry.db.prepare("SELECT * FROM film_analysis_jobs WHERE status='completed'").get());
    retry.worker.stop();
    const missing = await setup(t, { missing: true, runCommand: fakeCommand() });
    assert.equal(missing.worker.request("movie-1").queued, true);
    missing.worker.start();
    const missingJob = await waitFor(missing.db, () => missing.db.prepare("SELECT * FROM film_analysis_jobs WHERE status='failed'").get());
    assert.match(missingJob.error, /missing/i);
    missing.worker.stop();
});

test("worker recovers an interrupted processing record", async t => {
    const { db, worker, root } = await setup(t, { runCommand: fakeCommand() });
    const timestamp = new Date().toISOString();
    db.prepare(`INSERT INTO film_analysis_jobs(id,movie_id,status,stage,progress,analysis_version,created_at,updated_at)
        VALUES ('interrupted','movie-1','processing','scene-sampling',40,?,?,?)`).run(ANALYSIS_VERSION, timestamp, timestamp);
    const abandoned = path.join(root, "temporary", `${Buffer.from("interrupted").toString("hex")}-${"b".repeat(32)}-abandoned`);
    await fs.mkdir(abandoned, { recursive: true });
    worker.start();
    const recovered = await waitFor(db, () => db.prepare("SELECT * FROM film_analysis_jobs WHERE id='interrupted' AND status IN ('completed','failed')").get());
    assert.equal(recovered.status, "completed", recovered.error);
    assert.equal(recovered.progress, 100);
    await assert.rejects(fs.stat(abandoned), { code: "ENOENT" });
});

test("worker cancellation aborts active FFmpeg work and records cancellation", async t => {
    let detectionStarted = false;
    const runCommand = async (file, args, options = {}) => {
        if (file === "fake-ffprobe") return { stdout: "9", stderr: "" };
        if (args.includes("-f") && args.includes("null")) {
            detectionStarted = true;
            await new Promise((resolve, reject) => {
                if (options.signal.aborted) return reject(new Error("aborted"));
                options.signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
            });
        }
        return { stdout: "", stderr: "" };
    };
    const { db, worker } = await setup(t, { runCommand });
    worker.start();
    const job = await waitFor(db, () => db.prepare("SELECT * FROM film_analysis_jobs WHERE status='processing'").get());
    await waitFor(db, () => detectionStarted);
    assert.equal(worker.cancel(job.id), true);
    const cancelled = await waitFor(db, () => db.prepare("SELECT * FROM film_analysis_jobs WHERE id=? AND status='cancelled'").get(job.id));
    assert.equal(cancelled.stage, "cancelled");
    assert.equal(worker.request("movie-1").queued, true);
});

test("worker shutdown stops claims, cleans active samples, releases reservations, and leaves work recoverable", async t => {
    let detectionStarted = false;
    const runCommand = async (file, args, options = {}) => {
        if (file === "fake-ffprobe") return { stdout: "9", stderr: "" };
        if (args.includes("-f") && args.includes("null")) {
            detectionStarted = true;
            await new Promise((resolve, reject) => {
                if (options.signal.aborted) return reject(new Error("aborted"));
                options.signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
            });
        }
        return { stdout: "", stderr: "" };
    };
    const { db, worker, root } = await setup(t, { runCommand });
    worker.start();
    const job = await waitFor(db, () => db.prepare("SELECT * FROM film_analysis_jobs WHERE status='processing'").get());
    await waitFor(db, () => detectionStarted);
    const stopping = worker.stop();
    assert.equal(worker.request("movie-1").reason, "worker-stopped");
    assert.equal(await stopping, true);
    const stoppedJob = db.prepare("SELECT status,stage FROM film_analysis_jobs WHERE id=?").get(job.id);
    assert.equal(stoppedJob.status, "pending");
    assert.equal(stoppedJob.stage, "released-on-shutdown");
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM nexus_analysis_resources WHERE job_id=?").get(job.id).n, 0);
    assert.deepEqual(await fs.readdir(path.join(root, "temporary")), []);
});

test("cross-instance shutdown keeps the NEXUS lease and reservation until temporary cleanup completes", async t => {
    let detectionStarted = false;
    let cleanupStarted;
    const cleanupEntered = new Promise(resolve => { cleanupStarted = resolve; });
    let releaseCleanup;
    const cleanupGate = new Promise(resolve => { releaseCleanup = resolve; });
    let secondWorkerStarted = false;
    const { db, root, mediaPath, worker: first } = await setup(t, {
        runCommand: async (file, args, options = {}) => {
            if (file === "fake-ffprobe") return { stdout: "9", stderr: "" };
            if (args.includes("-f") && args.includes("null")) {
                detectionStarted = true;
                await new Promise((resolve, reject) => {
                    if (options.signal.aborted) return reject(new Error("aborted"));
                    options.signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
                });
            }
            return { stdout: "", stderr: "" };
        },
        removeTemp: async directory => { cleanupStarted(); await cleanupGate; await fs.rm(directory, { recursive: true, force: true }); },
        deferCleanup: true
    });
    const second = createNexusAnalysisWorker({ database: db, movieRoot: root, ffmpeg: "fake-ffmpeg", ffprobe: "fake-ffprobe",
        concurrency: 1, pollMs: 5, tempRoot: path.join(root, "temporary"),
        runCommand: async (file, args) => {
            secondWorkerStarted = true;
            if (file === "fake-ffprobe") return { stdout: "9", stderr: "" };
            if (args.includes("-f") && args.includes("null")) return { stdout: "", stderr: "" };
            await fs.writeFile(args.at(-1), "frame");
            return { stdout: "", stderr: "" };
        }
    });
    t.after(async () => { releaseCleanup(); await second.stop(); await first.stop(); db.close(); await fs.rm(root, { recursive: true, force: true }); });
    first.start();
    const job = await waitFor(db, () => db.prepare("SELECT * FROM film_analysis_jobs WHERE status='processing'").get());
    await waitFor(db, () => detectionStarted);
    const stopping = first.stop();
    await cleanupEntered;
    const held = db.prepare(`SELECT j.status,j.lease_owner AS owner,j.lease_expires_at AS jobLease,
        r.owner_id AS reservationOwner,r.lease_expires_at AS reservationLease
        FROM film_analysis_jobs j JOIN nexus_analysis_resources r ON r.job_id=j.id WHERE j.id=?`).get(job.id);
    assert.equal(held.status, "processing");
    assert.ok(held.owner);
    assert.equal(held.owner, held.reservationOwner);
    assert.ok(held.jobLease > new Date().toISOString());
    assert.ok(held.reservationLease > new Date().toISOString());
    second.start();
    await new Promise(resolve => setTimeout(resolve, 100));
    assert.equal(secondWorkerStarted, false, "second instance must not claim during cleanup");
    releaseCleanup();
    assert.equal(await stopping, true);
    const complete = await waitFor(db, () => db.prepare("SELECT * FROM film_analysis_jobs WHERE id=? AND status IN ('completed','failed')").get(job.id));
    assert.equal(complete.status, "completed", complete.error);
    assert.equal(secondWorkerStarted, true);
    await waitFor(db, () => db.prepare("SELECT COUNT(*) AS n FROM nexus_analysis_resources WHERE job_id=?").get(job.id).n === 0);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM nexus_analysis_resources WHERE job_id=?").get(job.id).n, 0);
});

test("failed NEXUS temp cleanup retains the reservation until another instance removes it", async t => {
    let detectionStarted = false;
    const { db, root, worker: first } = await setup(t, {
        runCommand: async (file, args, options = {}) => {
            if (file === "fake-ffprobe") return { stdout: "9", stderr: "" };
            if (args.includes("-f") && args.includes("null")) {
                detectionStarted = true;
                await new Promise((resolve, reject) => {
                    if (options.signal.aborted) return reject(new Error("aborted"));
                    options.signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
                });
            }
            return { stdout: "", stderr: "" };
        },
        removeTemp: async () => { throw new Error("temporary cleanup unavailable"); },
        deferCleanup: true
    });
    let secondWorkerStarted = false;
    const second = createNexusAnalysisWorker({ database: db, movieRoot: root, ffmpeg: "fake-ffmpeg", ffprobe: "fake-ffprobe",
        concurrency: 1, pollMs: 5, tempRoot: path.join(root, "temporary"),
        runCommand: async (file, args) => {
            secondWorkerStarted = true;
            if (file === "fake-ffprobe") return { stdout: "9", stderr: "" };
            if (args.includes("-f") && args.includes("null")) return { stdout: "", stderr: "" };
            await fs.writeFile(args.at(-1), "frame"); return { stdout: "", stderr: "" };
        }
    });
    t.after(async () => { await second.stop(); await first.stop(); db.close(); await fs.rm(root, { recursive: true, force: true }); });
    first.start();
    const job = await waitFor(db, () => db.prepare("SELECT * FROM film_analysis_jobs WHERE status='processing'").get());
    await waitFor(db, () => detectionStarted);
    assert.equal(await first.stop(), true);
    const held = db.prepare(`SELECT j.status,j.lease_owner AS owner,r.owner_id AS reservationOwner
        FROM film_analysis_jobs j JOIN nexus_analysis_resources r ON r.job_id=j.id WHERE j.id=?`).get(job.id);
    assert.equal(held.status, "processing");
    assert.equal(held.owner, held.reservationOwner);
    second.start();
    await new Promise(resolve => setTimeout(resolve, 100));
    assert.equal(secondWorkerStarted, false);
    const expired = new Date(Date.now() - 1000).toISOString();
    db.prepare("UPDATE film_analysis_jobs SET lease_expires_at=? WHERE id=?").run(expired, job.id);
    db.prepare("UPDATE nexus_analysis_resources SET lease_expires_at=? WHERE job_id=?").run(expired, job.id);
    const completed = await waitFor(db, () => db.prepare("SELECT * FROM film_analysis_jobs WHERE id=? AND status IN ('completed','failed')").get(job.id));
    assert.equal(completed.status, "completed", completed.error);
    assert.equal(secondWorkerStarted, true);
    await waitFor(db, () => db.prepare("SELECT COUNT(*) AS n FROM nexus_analysis_resources WHERE job_id=?").get(job.id).n === 0);
});

test("FFmpeg detects a cut and extracts bounded representative frames from synthetic media", async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "nexus-ffmpeg-test-"));
    const mediaPath = path.join(root, "synthetic.mp4");
    const db = createDatabase();
    let worker;
    t.after(async () => { await worker?.stop(); db.close(); await fs.rm(root, { recursive: true, force: true }); });
    try {
        await execFileAsync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "color=c=red:s=160x120:d=2:r=10",
            "-f", "lavfi", "-i", "color=c=blue:s=160x120:d=2:r=10", "-filter_complex", "[0:v][1:v]concat=n=2:v=1:a=0,format=yuv420p[v]",
            "-map", "[v]", "-c:v", "libx264", "-y", mediaPath], { windowsHide: true, timeout: 30000 });
    } catch {
        t.skip("FFmpeg synthetic video encoder is unavailable");
        return;
    }
    db.prepare(`INSERT INTO movies(id,title,description,movie_path,permission_confirmed,review_status)
        VALUES ('synthetic','Synthetic Scene Cut','',?,1,'approved')`).run(mediaPath);
    worker = createNexusAnalysisWorker({ database: db, movieRoot: root, concurrency: 1, pollMs: 5,
        tempRoot: path.join(root, "temporary") });
    worker.start();
    const job = await waitFor(db, () => db.prepare("SELECT * FROM film_analysis_jobs WHERE status IN ('completed','failed')").get(), 10000);
    assert.equal(job.status, "completed", job.error);
    const scenes = db.prepare("SELECT start_seconds,end_seconds FROM movie_scenes WHERE movie_id='synthetic'").all();
    assert.ok(scenes.length >= 2);
    assert.ok(scenes.every(scene => scene.end_seconds > scene.start_seconds && scene.end_seconds <= 4.1));
});

test("worker concurrency stays bounded and provider failures remain non-verified", async t => {
    const concurrency = { active: 0, max: 0 };
    const { db, worker, root } = await setup(t, {
        runCommand: fakeCommand({ delay: 20, concurrency }),
        describeFrame: async () => { throw new Error("provider unavailable"); }
    });
    db.prepare(`INSERT INTO movies(id,title,description,movie_path,permission_confirmed,review_status)
        VALUES ('movie-2','Second','',?,1,'approved')`).run(path.join(root, "movie.mp4"));
    worker.start();
    await waitFor(db, () => db.prepare("SELECT COUNT(*) AS n FROM film_analysis_jobs WHERE status='completed'").get().n === 2);
    assert.equal(concurrency.max, 1);
    const scene = db.prepare("SELECT visual_description,evidence_json FROM movie_scenes WHERE movie_id='movie-1' LIMIT 1").get();
    assert.equal(scene.visual_description, "");
    assert.equal(JSON.parse(scene.evidence_json).source, "provider-failed");
});

test("two worker instances share the database-backed global concurrency limit", async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "nexus-global-slot-test-"));
    const dbPath = path.join(root, "shared.sqlite");
    const db = createDatabase(dbPath);
    const peerDb = new DatabaseSync(dbPath); peerDb.exec("PRAGMA busy_timeout=5000");
    let active = 0;
    let maximum = 0;
    const command = async (file, args) => {
        if (file === "fake-ffprobe") return { stdout: "9", stderr: "" };
        if (args.includes("-f") && args.includes("null")) {
            active++; maximum = Math.max(maximum, active);
            await new Promise(resolve => setTimeout(resolve, 80));
            active--; return { stdout: "", stderr: "pts_time:3.000 pts_time:6.000" };
        }
        await fs.writeFile(args.at(-1), Buffer.from("frame")); return { stdout: "", stderr: "" };
    };
    const media1 = path.join(root, "one.mp4"), media2 = path.join(root, "two.mp4");
    await fs.writeFile(media1, "one"); await fs.writeFile(media2, "two");
    db.prepare("UPDATE nexus_analysis_limits SET max_concurrency=1,temp_budget_bytes=134217728 WHERE id=1").run();
    db.prepare(`INSERT INTO movies(id,title,movie_path,permission_confirmed,review_status,created_at)
        VALUES ('one','One',?,1,'approved','1'),('two','Two',?,1,'approved','2')`).run(media1, media2);
    const workers = [db, peerDb].map((connection, number) => createNexusAnalysisWorker({ database: connection, movieRoot: root,
        ffmpeg: "fake-ffmpeg", ffprobe: "fake-ffprobe", concurrency: 2, pollMs: 5, runCommand: command,
        tempRoot: path.join(root, "shared-temp") }));
    t.after(async () => { await Promise.all(workers.map(worker => worker.stop())); db.close(); peerDb.close(); await fs.rm(root, { recursive: true, force: true }); });
    workers.forEach(worker => worker.start());
    await waitFor(db, () => db.prepare("SELECT COUNT(*) AS n FROM film_analysis_jobs WHERE status='completed'").get().n === 2, 8000);
    assert.equal(maximum, 1);
});

test("shared disk reservations prevent budget overcommit across worker instances", async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "nexus-global-disk-test-"));
    const dbPath = path.join(root, "shared.sqlite");
    const db = createDatabase(dbPath);
    const peerDb = new DatabaseSync(dbPath); peerDb.exec("PRAGMA busy_timeout=5000");
    let releaseDetection;
    const held = new Promise(resolve => { releaseDetection = resolve; });
    const command = async (file, args) => {
        if (file === "fake-ffprobe") return { stdout: "9", stderr: "" };
        if (args.includes("-f") && args.includes("null")) {
            await held; return { stdout: "", stderr: "pts_time:3.000" };
        }
        await fs.writeFile(args.at(-1), Buffer.from("frame")); return { stdout: "", stderr: "" };
    };
    const media = [];
    for (let i = 1; i <= 2; i++) { media.push(path.join(root, `${i}.mp4`)); await fs.writeFile(media.at(-1), "fixture");
        db.prepare(`INSERT INTO movies(id,title,movie_path,permission_confirmed,review_status,created_at) VALUES (?,?,?,1,'approved',?)`)
            .run(`movie-${i}`, `Movie ${i}`, media.at(-1), `${i}`); }
    db.prepare("UPDATE nexus_analysis_limits SET max_concurrency=2,temp_budget_bytes=67108864 WHERE id=1").run();
    const workers = [db, peerDb].map((connection, number) => createNexusAnalysisWorker({ database: connection, movieRoot: root,
        ffmpeg: "fake-ffmpeg", ffprobe: "fake-ffprobe", concurrency: 2, pollMs: 5, runCommand: command,
        tempRoot: path.join(root, "shared-temp") }));
    t.after(async () => { releaseDetection(); await Promise.all(workers.map(worker => worker.stop())); db.close(); peerDb.close(); await fs.rm(root, { recursive: true, force: true }); });
    workers.forEach(worker => worker.start());
    await waitFor(db, () => db.prepare("SELECT COUNT(*) AS n FROM nexus_analysis_resources").get().n === 1);
    const usage = db.prepare("SELECT COUNT(*) AS n,SUM(reserved_bytes) AS bytes FROM nexus_analysis_resources").get();
    assert.equal(usage.n, 1);
    assert.equal(usage.bytes, 64 * 1024 * 1024);
    releaseDetection();
    await waitFor(db, () => db.prepare("SELECT COUNT(*) AS n FROM film_analysis_jobs WHERE status='completed'").get().n === 2, 8000);
});

test("workers refuse an unshared temporary root for one shared resource database", async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "nexus-temp-root-test-"));
    const db = createDatabase();
    const first = createNexusAnalysisWorker({ database: db, movieRoot: root, tempRoot: path.join(root, "one") });
    const second = createNexusAnalysisWorker({ database: db, movieRoot: root, tempRoot: path.join(root, "two") });
    t.after(async () => { await Promise.all([first.stop(), second.stop()]); db.close(); await fs.rm(root, { recursive: true, force: true }); });
    await first.start();
    await assert.rejects(second.start(), { code: "TEMP_ROOT_MISMATCH" });
});

test("active lease protects its slot and expired lease can be recovered", async t => {
    const { db, worker } = await setup(t, { runCommand: fakeCommand() });
    const timestamp = new Date(Date.now() + 60000).toISOString();
    worker.request("movie-1");
    db.prepare(`UPDATE film_analysis_jobs SET status='processing',lease_owner='other-worker',lease_expires_at=?`).run(timestamp);
    db.prepare(`INSERT INTO nexus_analysis_resources(job_id,owner_id,lease_expires_at,reserved_bytes,created_at,updated_at)
        SELECT id,'other-worker',?,67108864,?,? FROM film_analysis_jobs`).run(timestamp, timestamp, timestamp);
    worker.start();
    await new Promise(resolve => setTimeout(resolve, 50));
    assert.equal(worker.activeCount, 0);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM nexus_analysis_resources WHERE owner_id='other-worker'").get().n, 1);
    worker.stop();
});

test("invalid hard resource limits and arbitrary in-process transcription providers fail closed", async t => {
    const { db, root, worker } = await setup(t, { runCommand: fakeCommand() });
    worker.stop();
    for (const maxJobMs of [-1, Infinity, Number.MAX_SAFE_INTEGER]) {
        assert.throws(() => createNexusAnalysisWorker({ database: db, movieRoot: root, maxJobMs }), RangeError);
    }
    assert.throws(() => createNexusAnalysisWorker({ database: db, movieRoot: root, maxScenes: 241 }), RangeError);
    let providerStarted = false;
    const ignoresAbortSignal = () => { providerStarted = true; return new Promise(() => {}); };
    assert.throws(() => createNexusAnalysisWorker({ database: db, movieRoot: root, transcribe: ignoresAbortSignal }), /cannot be safely terminated/);
    assert.equal(providerStarted, false);
});

test("admin moderation routes require media.manage while analysis reads require media.read", () => {
    assert.equal(permissionForAdminRequest("GET", "/api/admin/nexus/analysis"), "media.read");
    assert.equal(permissionForAdminRequest("POST", "/api/admin/nexus/analysis/scenes/scene-1/review"), "media.manage");
    assert.equal(permissionForAdminRequest("POST", "/api/admin/nexus/analysis/stories/story-1/review"), "media.manage");
});

test("media replacement during probing fails safely", async t => {
    const { db, worker, mediaPath } = await setup(t, { runCommand: async (file, args) => {
        if (file === "fake-ffprobe") {
            await fs.rename(mediaPath, `${mediaPath}.replaced`);
            await fs.writeFile(mediaPath, "different media");
            return { stdout: "9", stderr: "" };
        }
        return { stdout: "", stderr: "" };
    } });
    worker.start();
    const failed = await waitFor(db, () => db.prepare("SELECT * FROM film_analysis_jobs WHERE status='failed'").get());
    assert.match(failed.error, /identity changed/i);
});

test("symlinked media resolving outside approved roots is rejected", async t => {
    const { db, worker, root } = await setup(t, { runCommand: fakeCommand() });
    const outside = await fs.mkdtemp(path.join(os.tmpdir(), "nexus-outside-test-"));
    const outsideFile = path.join(outside, "outside.mp4");
    await fs.writeFile(outsideFile, "outside");
    const link = path.join(root, "linked.mp4");
    try { await fs.symlink(outsideFile, link, "file"); }
    catch (error) { t.skip(`Symlink creation is unavailable: ${error.code}`); await fs.rm(outside, { recursive: true, force: true }); return; }
    db.prepare("UPDATE movies SET movie_path=? WHERE id='movie-1'").run(link);
    assert.equal((await worker.inspectMovie("movie-1")).reason, "MEDIA_PATH_REJECTED");
    await fs.rm(outside, { recursive: true, force: true });
});

test("restart after a crash during FFmpeg recovers partial scene work without duplicates", async t => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "nexus-crash-recovery-"));
    const dbPath = path.join(root, "worker.sqlite");
    const mediaPath = path.join(root, "movie.mp4");
    const marker = path.join(root, "ffmpeg-started");
    await fs.writeFile(mediaPath, "fixture");
    const initial = createDatabase(dbPath);
    initial.prepare(`INSERT INTO movies(id,title,movie_path,permission_confirmed,review_status,created_at)
        VALUES ('crash-movie','Crash movie',?,1,'approved','1')`).run(mediaPath);
    initial.prepare(`INSERT INTO film_analysis_jobs(id,movie_id,status,stage,progress,analysis_version,created_at,updated_at)
        VALUES ('crash-job','crash-movie','pending','queued',0,?,?,?)`).run(ANALYSIS_VERSION, new Date().toISOString(), new Date().toISOString());
    initial.close();
    const workerModule = path.resolve(__dirname, "../backend/nexus-analysis-worker.js");
    const childCode = `const {DatabaseSync}=require('node:sqlite');const {createNexusAnalysisWorker}=require(process.argv[3]);const d=new DatabaseSync(process.argv[1]);const w=createNexusAnalysisWorker({database:d,movieRoot:process.argv[2],tempRoot:process.argv[5],ffmpeg:'fake',ffprobe:'probe',pollMs:5,runCommand:async(f,a)=>{if(f==='probe')return{stdout:'9',stderr:''};if(a.includes('-f')&&a.includes('null')){require('node:fs').writeFileSync(process.argv[4],'started');process.exit(67)}return{stdout:'',stderr:''}}});w.start();setInterval(()=>{},1000)`;
    await assert.rejects(execFileAsync(process.execPath, ["-e", childCode, dbPath, root, workerModule, marker, path.join(root, "worker-temp")], { timeout: 10000 }));
    await fs.access(marker);
    const recoveredDb = new DatabaseSync(dbPath);
    const expired = "2000-01-01T00:00:00.000Z";
    recoveredDb.prepare("UPDATE film_analysis_jobs SET lease_expires_at=? WHERE id='crash-job'").run(expired);
    recoveredDb.prepare("UPDATE nexus_analysis_resources SET lease_expires_at=? WHERE job_id='crash-job'").run(expired);
    const worker = createNexusAnalysisWorker({ database: recoveredDb, movieRoot: root, ffmpeg: "fake-ffmpeg",
        ffprobe: "fake-ffprobe", pollMs: 5, runCommand: fakeCommand(), tempRoot: path.join(root, "worker-temp") });
    t.after(async () => {
        worker.stop();
        const until = Date.now() + 3000;
        while (worker.activeCount && Date.now() < until) await new Promise(resolve => setTimeout(resolve, 10));
        recoveredDb.close();
        await fs.rm(root, { recursive: true, force: true });
    });
    worker.start();
    const completed = await waitFor(recoveredDb, () => recoveredDb.prepare("SELECT * FROM film_analysis_jobs WHERE id='crash-job' AND status='completed'").get(), 5000);
    assert.equal(completed.progress, 100);
    assert.equal(recoveredDb.prepare("SELECT COUNT(*) AS n FROM movie_scenes WHERE analysis_job_id='crash-job'").get().n, 3);
});

test("explicit reanalysis uses a new version and preserves reviewed evidence", async t => {
    const { db, worker } = await setup(t, { runCommand: fakeCommand() });
    worker.start();
    const original = await waitFor(db, () => db.prepare("SELECT * FROM film_analysis_jobs WHERE status='completed'").get());
    const originalScene = db.prepare("SELECT * FROM movie_scenes WHERE analysis_job_id=? ORDER BY scene_number LIMIT 1").get(original.id);
    const evidence = JSON.parse(originalScene.evidence_json); evidence.review = { status: "verified" };
    db.prepare("UPDATE movie_scenes SET evidence_json=? WHERE id=?").run(JSON.stringify(evidence), originalScene.id);
    assert.equal(worker.request("movie-1").queued, false);
    const next = worker.request("movie-1", { reanalysis: true });
    assert.equal(next.queued, true);
    const second = await waitFor(db, () => db.prepare("SELECT * FROM film_analysis_jobs WHERE id=? AND status='completed'").get(next.id));
    assert.equal(second.analysis_version, "nexus-v2");
    assert.equal(JSON.parse(db.prepare("SELECT evidence_json FROM movie_scenes WHERE id=?").get(originalScene.id).evidence_json).review.status, "verified");
    assert.ok(db.prepare("SELECT COUNT(*) AS n FROM movie_scenes WHERE analysis_job_id=?").get(second.id).n > 0);
});
