const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const { promisify } = require("node:util");
const { execFile } = require("node:child_process");
const execFileAsync = promisify(execFile);

const ANALYSIS_VERSION = "nexus-v1";
const MAX_SCENES = 240;
const SCENE_THRESHOLD = 0.38;
const DEFAULT_MAX_MEDIA_BYTES = 150 * 1024 * 1024;
const MAX_TEMP_BYTES = 64 * 1024 * 1024;
const MAX_FRAME_BYTES = 1024 * 1024;
const MIN_FREE_DISK_BYTES = 128 * 1024 * 1024;
const MAX_DURATION_SECONDS = 4 * 60 * 60;
const MAX_JOB_MS = 2 * 60 * 60 * 1000;
const MAX_AI_DESCRIPTIONS = 40;
const AI_TIMEOUT_MS = 45000;
const MAX_CONCURRENCY = 8;

function boundedInteger(name, value, minimum, maximum) {
    if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
        throw new RangeError(`${name} must be an integer between ${minimum} and ${maximum}.`);
    }
    return value;
}

function inside(root, candidate) {
    const relative = path.relative(root, candidate);
    return relative === "" || (!path.isAbsolute(relative) && relative !== ".." &&
        !relative.startsWith(`..${path.sep}`));
}

function makeError(message, code) {
    const error = new Error(message);
    error.code = code;
    return error;
}

function sameMediaIdentity(first, next) {
    return first.path === next.path && first.stat.dev === next.stat.dev && first.stat.ino === next.stat.ino &&
        first.stat.size === next.stat.size && first.stat.mtimeMs === next.stat.mtimeMs &&
        first.stat.birthtimeMs === next.stat.birthtimeMs;
}

function createNexusAnalysisWorker({ database, movieRoots, movieRoot, ffmpeg = process.env?.FFMPEG_PATH || "ffmpeg",
    ffprobe = process.env?.FFPROBE_PATH || "ffprobe", concurrency = 1, describeFrame = null,
    transcribe = null, pollMs = 5000, leaseMs = 30000, heartbeatMs = 5000,
    maxMediaBytes = DEFAULT_MAX_MEDIA_BYTES, maxDurationSeconds = MAX_DURATION_SECONDS,
    maxJobMs = MAX_JOB_MS, maxScenes = MAX_SCENES, maxTempBytes = MAX_TEMP_BYTES,
    maxFrameBytes = MAX_FRAME_BYTES, aiTimeoutMs = AI_TIMEOUT_MS,
    tempRoot = path.join(os.tmpdir(), "cineora-analysis"),
    runCommand = null, removeTemp = (directory) => fs.rm(directory, { recursive: true, force: true }) } = {}) {
    if (!database || !(movieRoot || (Array.isArray(movieRoots) && movieRoots.length))) {
        throw new TypeError("Database and at least one approved movie root are required.");
    }
    const roots = [...new Set([...(movieRoots || []), movieRoot].filter(Boolean).map(root => path.resolve(root)))];
    boundedInteger("concurrency", concurrency, 1, MAX_CONCURRENCY);
    const slots = concurrency;
    const mediaByteLimit = boundedInteger("maxMediaBytes", maxMediaBytes, 1, DEFAULT_MAX_MEDIA_BYTES);
    const durationLimit = boundedInteger("maxDurationSeconds", maxDurationSeconds, 1, MAX_DURATION_SECONDS);
    const sceneLimit = boundedInteger("maxScenes", maxScenes, 1, MAX_SCENES);
    const tempByteLimit = boundedInteger("maxTempBytes", maxTempBytes, 1024 * 1024, MAX_TEMP_BYTES);
    const frameByteLimit = boundedInteger("maxFrameBytes", maxFrameBytes, 1024, MAX_FRAME_BYTES);
    const maxJobDurationMs = boundedInteger("maxJobMs", maxJobMs, 1000, MAX_JOB_MS);
    const aiDeadlineMs = boundedInteger("aiTimeoutMs", aiTimeoutMs, 1000, AI_TIMEOUT_MS);
    boundedInteger("pollMs", pollMs, 1, 60000);
    boundedInteger("leaseMs", leaseMs, 10000, 120000);
    boundedInteger("heartbeatMs", heartbeatMs, 250, Math.floor(leaseMs / 2));
    if (typeof transcribe === "function") {
        throw new TypeError("In-process transcription providers are disabled: arbitrary adapters cannot be safely terminated.");
    }
    const workerId = crypto.randomUUID().replaceAll("-", "");
    const leaseDuration = leaseMs;
    const heartbeatInterval = heartbeatMs;
    const active = new Map();
    let timer = null;
    let stopped = true;
    let acceptingRequests = true;
    let canonicalRootsPromise = null;
    let canonicalTempRoot = null;
    const now = () => new Date().toISOString();
    const run = (file, args, options = {}) => typeof runCommand === "function"
        ? runCommand(file, args, options)
        : execFileAsync(file, args, { windowsHide: true, maxBuffer: 8 * 1024 * 1024, ...options });

    let gemini = null;
    let aiProvider = describeFrame;
    if (!aiProvider && process.env?.NEXUS_ANALYSIS_AI_ENABLED === "true" && process.env?.GEMINI_API_KEY) {
        try {
            const { GoogleGenAI } = require("@google/genai");
            gemini = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
            aiProvider = async (framePath, { timestampSeconds, signal }) => {
                const bytes = await fs.readFile(framePath);
                const result = await gemini.models.generateContent({
                    model: process.env?.GEMINI_MODEL || "gemini-flash-latest",
                    contents: [{ inlineData: { mimeType: "image/jpeg", data: bytes.toString("base64") } },
                        { text: `Describe only visible details in this sampled movie frame in one concise sentence. Do not infer character identity, dialogue, or plot. Timestamp ${timestampSeconds.toFixed(2)} seconds.` }],
                    config: { abortSignal: signal }
                });
                return { text: String(typeof result.text === "function" ? result.text() : result.text || "").trim(), provider: "gemini" };
            };
        } catch { aiProvider = null; }
    }

    function canonicalRoots() {
        if (!canonicalRootsPromise) canonicalRootsPromise = Promise.all(roots.map(root => fs.realpath(root)))
            .catch(() => []);
        return canonicalRootsPromise;
    }

    async function resolveMovie(movieId) {
        const row = database.prepare(`SELECT movie_path AS moviePath,permission_confirmed AS permissionConfirmed,
            review_status AS reviewStatus FROM movies WHERE id=?`).get(movieId);
        if (!row || row.permissionConfirmed !== 1 || row.reviewStatus !== "approved") {
            throw makeError("Movie permission or review approval is no longer valid.", "ELIGIBILITY_REVOKED");
        }
        if (typeof row.moviePath !== "string" || !row.moviePath) throw makeError("Movie media path is missing.", "MEDIA_MISSING");
        let realMediaPath;
        try { realMediaPath = await fs.realpath(row.moviePath); }
        catch { throw makeError("Movie media file is missing or unreadable.", "MEDIA_MISSING"); }
        const allowedRoots = await canonicalRoots();
        if (!allowedRoots.some(root => inside(root, realMediaPath))) {
            throw makeError("Movie media resolves outside the configured movie directories.", "MEDIA_PATH_REJECTED");
        }
        let stat;
        try { stat = await fs.stat(realMediaPath); }
        catch { throw makeError("Movie media file is missing or unreadable.", "MEDIA_MISSING"); }
        if (!stat.isFile()) throw makeError("Movie media path is not a regular file.", "MEDIA_INVALID");
        if (stat.size <= 0 || stat.size > mediaByteLimit) {
            throw makeError(`Movie media exceeds the analysis file limit (${mediaByteLimit} bytes).`, "MEDIA_SIZE_LIMIT");
        }
        return { path: realMediaPath, stat };
    }

    function ownedJob(jobId) {
        return database.prepare(`SELECT id,status,cancel_requested AS cancelRequested,lease_owner AS leaseOwner
            FROM film_analysis_jobs WHERE id=?`).get(jobId);
    }

    function setJobStatus(jobId, status, stage, error = null) {
        database.exec("BEGIN IMMEDIATE");
        try {
            const changed = database.prepare(`UPDATE film_analysis_jobs SET status=?,stage=?,error=?,lease_owner=NULL,
                lease_expires_at=NULL,updated_at=? WHERE id=? AND lease_owner=? AND status='processing'`)
                .run(status, stage, error, now(), jobId, workerId).changes === 1;
            database.exec("COMMIT");
            return changed;
        } catch (error) { try { database.exec("ROLLBACK"); } catch {} throw error; }
    }

    function abortOwnedJob(jobId, reason) {
        const row = ownedJob(jobId);
        if (!row || row.leaseOwner !== workerId) return false;
        if (row.cancelRequested) {
            setJobStatus(jobId, "cancelled", "cancelled");
            return true;
        }
        if (reason === "ELIGIBILITY_REVOKED") {
            setJobStatus(jobId, "cancelled", "eligibility-revoked");
            return true;
        }
        return false;
    }

    async function verifyJob(job, controller, startedAt) {
        if (Date.now() - startedAt > maxJobDurationMs) throw makeError("Analysis exceeded the maximum job duration.", "JOB_TIMEOUT");
        if (controller.signal.aborted) throw makeError("Analysis was aborted.", String(controller.signal.reason || "ABORTED"));
        const current = ownedJob(job.id);
        if (!current || current.leaseOwner !== workerId || current.status !== "processing") {
            controller.abort("lease-lost");
            throw makeError("Analysis lease is no longer owned by this worker.", "LEASE_LOST");
        }
        if (current.cancelRequested) {
            abortOwnedJob(job.id, "CANCELLED");
            controller.abort("cancel-requested");
            throw makeError("Analysis was cancelled.", "CANCELLED");
        }
        try { return await resolveMovie(job.movie_id); }
        catch (error) {
            if (error.code === "ELIGIBILITY_REVOKED") {
                abortOwnedJob(job.id, error.code);
                controller.abort(error.code);
            }
            throw error;
        }
    }

    function heartbeat(job, controller) {
        if (controller.signal.aborted) return;
        const timestamp = now();
        const expires = new Date(Date.now() + leaseDuration).toISOString();
        database.exec("BEGIN IMMEDIATE");
        try {
            const eligibility = database.prepare(`SELECT m.permission_confirmed,m.review_status,j.cancel_requested,
                j.lease_owner,j.status FROM movies m JOIN film_analysis_jobs j ON j.movie_id=m.id WHERE j.id=?`).get(job.id);
            if (!eligibility || eligibility.lease_owner !== workerId || eligibility.status !== "processing") {
                database.exec("ROLLBACK"); controller.abort("lease-lost"); return;
            }
            if (eligibility.cancel_requested || eligibility.permission_confirmed !== 1 || eligibility.review_status !== "approved") {
                const stage = eligibility.cancel_requested ? "cancelled" : "eligibility-revoked";
                database.prepare(`UPDATE film_analysis_jobs SET status='cancelled',stage=?,lease_owner=NULL,
                    lease_expires_at=NULL,updated_at=? WHERE id=? AND lease_owner=?`).run(stage, timestamp, job.id, workerId);
                database.exec("COMMIT"); controller.abort(stage); return;
            }
            const renewed = database.prepare(`UPDATE film_analysis_jobs SET lease_expires_at=?,updated_at=?
                WHERE id=? AND lease_owner=? AND status='processing' AND cancel_requested=0`).run(expires, timestamp, job.id, workerId);
            const resource = database.prepare(`UPDATE nexus_analysis_resources SET lease_expires_at=?,updated_at=?
                WHERE job_id=? AND owner_id=? AND lease_expires_at>?`).run(expires, timestamp, job.id, workerId, timestamp);
            if (renewed.changes !== 1 || resource.changes !== 1) {
                database.exec("ROLLBACK"); controller.abort("lease-lost"); return;
            }
            database.exec("COMMIT");
        } catch {
            try { database.exec("ROLLBACK"); } catch {}
            controller.abort("lease-lost");
        }
    }

    function claimNextJob(freeBytes) {
        const timestamp = now();
        const expires = new Date(Date.now() + leaseDuration).toISOString();
        database.exec("BEGIN IMMEDIATE");
        try {
            const limits = database.prepare("SELECT max_concurrency AS maxConcurrency,temp_budget_bytes AS tempBudget FROM nexus_analysis_limits WHERE id=1").get();
            if (!limits) { database.exec("COMMIT"); return null; }
            const usage = database.prepare(`SELECT COUNT(*) AS count,COALESCE(SUM(reserved_bytes),0) AS bytes
                FROM nexus_analysis_resources`).get();
            if (usage.count >= limits.maxConcurrency || usage.bytes + tempByteLimit > limits.tempBudget ||
                freeBytes < MIN_FREE_DISK_BYTES + usage.bytes + tempByteLimit) {
                database.exec("COMMIT"); return null;
            }
            const candidate = database.prepare(`SELECT j.id,j.movie_id FROM film_analysis_jobs j
                JOIN movies m ON m.id=j.movie_id WHERE m.permission_confirmed=1 AND m.review_status='approved'
                AND j.cancel_requested=0 AND NOT EXISTS (SELECT 1 FROM nexus_analysis_resources r WHERE r.job_id=j.id)
                AND (j.status IN ('pending','queued') OR
                    (j.status='processing' AND (j.lease_expires_at IS NULL OR j.lease_expires_at<=?)))
                ORDER BY j.created_at LIMIT 1`).get(timestamp);
            if (!candidate) { database.exec("COMMIT"); return null; }
            const claim = database.prepare(`UPDATE film_analysis_jobs SET status='processing',
                stage=CASE WHEN status='processing' THEN 'recovered-after-expired-lease' ELSE 'claimed' END,
                lease_owner=?,lease_expires_at=?,started_at=COALESCE(started_at,?),updated_at=?
                WHERE id=? AND cancel_requested=0 AND (status IN ('pending','queued') OR
                    (status='processing' AND (lease_expires_at IS NULL OR lease_expires_at<=?)))`)
                .run(workerId, expires, timestamp, timestamp, candidate.id, timestamp);
            if (claim.changes === 1) database.prepare(`INSERT INTO nexus_analysis_resources
                (job_id,owner_id,lease_expires_at,reserved_bytes,created_at,updated_at) VALUES (?,?,?,?,?,?)
                ON CONFLICT(job_id) DO UPDATE SET owner_id=excluded.owner_id,lease_expires_at=excluded.lease_expires_at,
                    reserved_bytes=excluded.reserved_bytes,updated_at=excluded.updated_at`)
                .run(candidate.id, workerId, expires, tempByteLimit, timestamp, timestamp);
            const claimed = claim.changes === 1
                ? database.prepare("SELECT * FROM film_analysis_jobs WHERE id=? AND lease_owner=?").get(candidate.id, workerId)
                : null;
            database.exec("COMMIT");
            return claimed;
        } catch (error) {
            try { database.exec("ROLLBACK"); } catch {}
            throw error;
        }
    }

    function updateStage(job, stage, progress) {
        const result = database.prepare(`UPDATE film_analysis_jobs SET stage=?,progress=?,updated_at=?
            WHERE id=? AND lease_owner=? AND status='processing' AND cancel_requested=0`).run(stage, progress, now(), job.id, workerId);
        if (result.changes !== 1) throw makeError("Analysis lease was lost before stage update.", "LEASE_LOST");
    }

    function writeIfEligible(job, operation) {
        database.exec("BEGIN IMMEDIATE");
        try {
            const allowed = database.prepare(`SELECT 1 FROM film_analysis_jobs j JOIN movies m ON m.id=j.movie_id
                WHERE j.id=? AND j.lease_owner=? AND j.status='processing' AND j.cancel_requested=0
                AND m.permission_confirmed=1 AND m.review_status='approved'`).get(job.id, workerId);
            if (!allowed) throw makeError("Movie eligibility or job ownership changed before evidence write.", "ELIGIBILITY_REVOKED");
            operation();
            database.exec("COMMIT");
        } catch (error) {
            try { database.exec("ROLLBACK"); } catch {}
            if (error.code === "ELIGIBILITY_REVOKED") {
                abortOwnedJob(job.id, error.code);
                active.get(job.id)?.controller.abort(error.code);
            }
            throw error;
        }
    }

    async function runWithTimeout(operation, timeoutMs, controller, code) {
        let timeout;
        let abortListener;
        try {
            return await Promise.race([
                Promise.resolve().then(operation),
                new Promise((resolve, reject) => {
                    abortListener = () => reject(makeError("Analysis operation was aborted.", String(controller.signal.reason || "ABORTED")));
                    if (controller.signal.aborted) abortListener();
                    else controller.signal.addEventListener("abort", abortListener, { once: true });
                }),
                new Promise((resolve, reject) => {
                    timeout = setTimeout(() => {
                        controller.abort(code);
                        reject(makeError(`Analysis stage timed out (${code}).`, code));
                    }, timeoutMs);
                    timeout.unref?.();
                })
            ]);
        } finally {
            if (timeout) clearTimeout(timeout);
            if (abortListener) controller.signal.removeEventListener("abort", abortListener);
        }
    }

    async function directoryBytes(directory) {
        let total = 0;
        for (const entry of await fs.readdir(directory, { withFileTypes: true })) {
            const file = path.join(directory, entry.name);
            const stat = await fs.lstat(file);
            if (stat.isFile()) total += stat.size;
            else if (stat.isDirectory()) total += await directoryBytes(file);
            if (total > maxTempBytes) return total;
        }
        return total;
    }

    async function assertDiskBudget(directory) {
        if (typeof fs.statfs === "function") {
            try {
                const disk = await fs.statfs(canonicalTempRoot);
                const freeBytes = Number(disk.bavail) * Number(disk.bsize);
                if (freeBytes < MIN_FREE_DISK_BYTES + MAX_FRAME_BYTES) {
                    throw makeError("Insufficient free disk space for safe analysis.", "DISK_SPACE_LOW");
                }
            } catch (error) {
                if (error.code === "DISK_SPACE_LOW") throw error;
            }
        }
        if (await directoryBytes(directory) + frameByteLimit > tempByteLimit) {
            throw makeError("Analysis temporary storage limit reached.", "TEMP_LIMIT");
        }
    }

    async function cleanTempForJob(jobId) {
        const prefix = `${Buffer.from(jobId).toString("hex")}-`;
        const entries = await fs.readdir(canonicalTempRoot, { withFileTypes: true });
        const held = database.prepare("SELECT owner_id,lease_expires_at FROM nexus_analysis_resources WHERE job_id=?").get(jobId);
        for (const entry of entries) {
            const entryOwner = entry.name.slice(prefix.length).split("-")[0];
            if (entry.isDirectory() && entry.name.startsWith(prefix) &&
                !(held && held.owner_id === entryOwner && held.lease_expires_at > now())) {
                await removeTemporaryDirectory(path.join(canonicalTempRoot, entry.name));
            }
        }
    }

    async function cleanExpiredTempDirs() {
        const timestamp = now();
        const entries = await fs.readdir(canonicalTempRoot, { withFileTypes: true });
        for (const entry of entries) {
            if (!entry.isDirectory()) continue;
            const parts = entry.name.split("-");
            const idHex = parts[0];
            const owner = parts[1];
            if (!/^(?:[0-9a-f]{2})+$/i.test(idHex || "") || !/^[0-9a-f]{32}$/i.test(owner || "")) continue;
            const jobId = Buffer.from(idHex, "hex").toString("utf8");
            const resource = database.prepare("SELECT owner_id,lease_expires_at FROM nexus_analysis_resources WHERE job_id=?").get(jobId);
            const activeLease = resource?.owner_id === owner && resource.lease_expires_at > timestamp;
            if (!activeLease) await removeTemporaryDirectory(path.join(canonicalTempRoot, entry.name));
        }
        const expired = database.prepare(`SELECT job_id AS jobId,owner_id AS ownerId FROM nexus_analysis_resources
            WHERE lease_expires_at<=?`).all(timestamp);
        for (const reservation of expired) {
            const prefix = `${Buffer.from(reservation.jobId).toString("hex")}-${reservation.ownerId}-`;
            const remaining = await fs.readdir(canonicalTempRoot, { withFileTypes: true });
            if (remaining.some(entry => entry.isDirectory() && entry.name.startsWith(prefix))) continue;
            database.exec("BEGIN IMMEDIATE");
            try {
                const held = database.prepare(`SELECT 1 FROM nexus_analysis_resources WHERE job_id=? AND owner_id=?
                    AND lease_expires_at<=?`).get(reservation.jobId, reservation.ownerId, now());
                if (held) {
                    database.prepare(`UPDATE film_analysis_jobs SET status='pending',stage='recovered-after-temp-cleanup',
                        lease_owner=NULL,lease_expires_at=NULL,updated_at=? WHERE id=? AND status='processing'
                        AND lease_owner=? AND lease_expires_at<=?`).run(now(), reservation.jobId, reservation.ownerId, now());
                    database.prepare("DELETE FROM nexus_analysis_resources WHERE job_id=? AND owner_id=? AND lease_expires_at<=?")
                        .run(reservation.jobId, reservation.ownerId, now());
                }
                database.exec("COMMIT");
            } catch (error) { try { database.exec("ROLLBACK"); } catch {} throw error; }
        }
    }

    async function removeTemporaryDirectory(directory) {
        await removeTemp(directory);
        try {
            await fs.lstat(directory);
            throw makeError("NEXUS temporary directory still exists after cleanup.", "TEMP_CLEANUP_INCOMPLETE");
        } catch (error) {
            if (error.code !== "ENOENT") throw error;
        }
    }

    async function process(job) {
        const controller = new AbortController();
        const startedAt = Date.now();
        const jobTempPrefix = `${Buffer.from(job.id).toString("hex")}-${workerId}-`;
        const versionMatch = /^nexus-v([1-9]\d*)$/.exec(job.analysis_version || ANALYSIS_VERSION);
        if (!versionMatch || Number(versionMatch[1]) > 10000) {
            database.prepare(`UPDATE film_analysis_jobs SET status='failed',stage='failed',error=?,updated_at=?,
                lease_owner=NULL,lease_expires_at=NULL WHERE id=? AND lease_owner=?`)
                .run("Unsupported NEXUS analysis version.", now(), job.id, workerId);
            try { database.prepare("DELETE FROM nexus_analysis_resources WHERE job_id=? AND owner_id=?").run(job.id, workerId); } catch {}
            return;
        }
        const analysisVersion = job.analysis_version || ANALYSIS_VERSION;
        const sceneOffset = (Number(versionMatch[1]) - 1) * MAX_SCENES;
        let temporary = null;
        const deadline = setTimeout(() => controller.abort("job-timeout"), maxJobDurationMs);
        deadline.unref?.();
        const heartbeatTimer = setInterval(() => heartbeat(job, controller), heartbeatInterval);
        heartbeatTimer.unref?.();
        active.set(job.id, { controller });
        try {
            await cleanTempForJob(job.id);
            let media = await verifyJob(job, controller, startedAt);
            const pinnedMedia = media;
            writeIfEligible(job, () => database.prepare(`DELETE FROM movie_dialogue WHERE movie_id=?
                AND source=? AND analysis_job_id IN (SELECT id FROM film_analysis_jobs
                    WHERE movie_id=? AND analysis_version=? AND status!='completed')`)
                .run(job.movie_id, `nexus-analysis:${ANALYSIS_VERSION}:configured-provider`, job.movie_id, ANALYSIS_VERSION));
            const probe = await run(ffprobe, ["-v", "error", "-show_entries", "format=duration", "-of",
                "default=noprint_wrappers=1:nokey=1", media.path], {
                timeout: 30000, signal: controller.signal
            });
            media = await verifyJob(job, controller, startedAt);
            if (!sameMediaIdentity(pinnedMedia, media)) throw makeError("Media file identity changed during probing.", "MEDIA_CHANGED");
            const duration = Number(probe.stdout.trim());
            if (!Number.isFinite(duration) || duration <= 0) throw makeError("FFprobe returned an invalid duration.", "MEDIA_INVALID");
            if (duration > durationLimit) throw makeError(`Movie duration exceeds ${durationLimit} seconds.`, "MEDIA_DURATION_LIMIT");
            media = await verifyJob(job, controller, startedAt);
            if (!sameMediaIdentity(pinnedMedia, media)) throw makeError("Media file identity changed before scene detection.", "MEDIA_CHANGED");
            temporary = await fs.mkdtemp(path.join(canonicalTempRoot, jobTempPrefix));
            updateStage(job, "scene-detection", 5);
            const detectionTimeout = Math.min(20 * 60 * 1000, Math.max(60000, duration * 1000 * 1.5));
            const detection = await run(ffmpeg, ["-hide_banner", "-loglevel", "info", "-i", media.path,
                "-vf", `select='gt(scene,${SCENE_THRESHOLD})',showinfo`, "-an", "-f", "null", "-"], {
                timeout: detectionTimeout, signal: controller.signal
            });
            media = await verifyJob(job, controller, startedAt);
            if (!sameMediaIdentity(pinnedMedia, media)) throw makeError("Media file identity changed during scene detection.", "MEDIA_CHANGED");
            const cuts = [...`${detection.stderr || ""}`.matchAll(/pts_time:([\d.]+)/g)]
                .map(match => Number(match[1])).filter(value => value > 0 && value < duration)
                .filter((value, index, values) => index === 0 || value - values[index - 1] >= 2)
                .slice(0, Math.max(0, sceneLimit - 1));
            const boundaries = [0, ...cuts].sort((left, right) => left - right);
            const insertScene = database.prepare(`INSERT INTO movie_scenes
                (id,movie_id,analysis_job_id,scene_number,start_seconds,end_seconds,summary,visual_description,evidence_json,created_at)
                VALUES (?,?,?,?,?,?,'',?,?,?) ON CONFLICT(movie_id,scene_number) DO UPDATE SET
                analysis_job_id=CASE WHEN json_extract(movie_scenes.evidence_json,'$.review.status') IS NULL
                    THEN excluded.analysis_job_id ELSE movie_scenes.analysis_job_id END,
                start_seconds=CASE WHEN json_extract(movie_scenes.evidence_json,'$.review.status') IS NULL THEN excluded.start_seconds ELSE movie_scenes.start_seconds END,
                end_seconds=CASE WHEN json_extract(movie_scenes.evidence_json,'$.review.status') IS NULL THEN excluded.end_seconds ELSE movie_scenes.end_seconds END,
                summary=CASE WHEN json_extract(movie_scenes.evidence_json,'$.review.status') IS NULL THEN excluded.summary ELSE movie_scenes.summary END,
                visual_description=CASE WHEN json_extract(movie_scenes.evidence_json,'$.review.status') IS NULL THEN excluded.visual_description ELSE movie_scenes.visual_description END,
                evidence_json=CASE WHEN json_extract(movie_scenes.evidence_json,'$.review.status') IS NULL THEN excluded.evidence_json ELSE movie_scenes.evidence_json END,
                created_at=CASE WHEN json_extract(movie_scenes.evidence_json,'$.review.status') IS NULL THEN excluded.created_at ELSE movie_scenes.created_at END`);
            const aiStride = Math.max(1, Math.ceil(boundaries.length / MAX_AI_DESCRIPTIONS));
            for (let index = 0; index < boundaries.length; index++) {
                media = await verifyJob(job, controller, startedAt);
                if (!sameMediaIdentity(pinnedMedia, media)) throw makeError("Media file identity changed before frame extraction.", "MEDIA_CHANGED");
                const start = boundaries[index];
                const end = boundaries[index + 1] || duration;
                if (end <= start) continue;
                const sampleAt = Math.min(end - 0.05, start + Math.min(1, (end - start) / 2));
                const framePath = path.join(temporary, `scene-${index + 1}.jpg`);
                await assertDiskBudget(temporary);
                await run(ffmpeg, ["-hide_banner", "-loglevel", "error", "-ss", String(sampleAt), "-i", media.path,
                    "-frames:v", "1", "-vf", "scale=640:640:force_original_aspect_ratio=decrease", "-q:v", "5", framePath], {
                    timeout: 30000, signal: controller.signal
                });
                media = await verifyJob(job, controller, startedAt);
                if (!sameMediaIdentity(pinnedMedia, media)) throw makeError("Media file identity changed during frame extraction.", "MEDIA_CHANGED");
                const frameStat = await fs.stat(framePath);
                if (!frameStat.isFile() || frameStat.size <= 0 || frameStat.size > frameByteLimit) {
                    throw makeError("FFmpeg produced an invalid or oversized representative frame.", "FRAME_SIZE_LIMIT");
                }
                let visual = "";
                let visualSource = "ffmpeg-sampled-frame";
                if (typeof aiProvider === "function" && index % aiStride === 0) {
                    media = await verifyJob(job, controller, startedAt);
                    try {
                        const described = await runWithTimeout(
                            () => aiProvider(framePath, { timestampSeconds: sampleAt, signal: controller.signal }),
                            aiDeadlineMs, controller, "AI_TIMEOUT");
                        visual = String(described?.text || "").slice(0, 600);
                        visualSource = described?.provider || "configured-provider";
                    } catch (error) {
                        if (controller.signal.aborted) throw error;
                        visualSource = "provider-failed";
                    }
                }
                const evidence = JSON.stringify({ sourceType: visual ? "ai-generated" : "sampled-video",
                    source: visualSource, timestampSeconds: sampleAt, analysisVersion,
                    verificationStatus: visual ? "pending_review" : "not-applicable" });
                writeIfEligible(job, () => insertScene.run(crypto.randomUUID(), job.movie_id, job.id,
                    sceneOffset + index + 1, start, end, visual, evidence, now()));
                updateStage(job, "scene-sampling", Math.min(88, 10 + Math.round((index + 1) / boundaries.length * 75)));
            }
            media = await verifyJob(job, controller, startedAt);
            writeIfEligible(job, () => database.prepare(`DELETE FROM movie_scenes WHERE movie_id=?
                AND analysis_job_id=? AND json_extract(evidence_json,'$.analysisVersion')=? AND scene_number>?
                AND scene_number<=? AND json_extract(evidence_json,'$.review.status') IS NULL`)
                .run(job.movie_id, job.id, analysisVersion, sceneOffset + boundaries.length, sceneOffset + MAX_SCENES));
            updateStage(job, "transcription", 90);
            let transcriptionStatus = "unavailable";
            // No in-process transcription adapter is accepted; arbitrary JS promises cannot be terminated.
            media = await verifyJob(job, controller, startedAt);
            const movie = database.prepare("SELECT description FROM movies WHERE id=?").get(job.movie_id);
            if (movie?.description?.trim()) {
                const existingSummary = database.prepare(`SELECT id FROM movie_stories WHERE movie_id=?
                    AND story_status='NEEDS_REVIEW' AND provider='movie-metadata'
                    AND json_extract(evidence_json,'$.analysisVersion')=?
                    AND json_extract(evidence_json,'$.review.status') IS NULL ORDER BY created_at DESC LIMIT 1`)
                    .get(job.movie_id, analysisVersion);
                writeIfEligible(job, () => {
                    const evidence = JSON.stringify({ source: "existing-movie-description", analysisVersion,
                        verificationStatus: "pending_review" });
                    if (existingSummary) {
                        database.prepare(`UPDATE movie_stories SET analysis_job_id=?,story_summary=?,evidence_json=?,
                            updated_at=? WHERE id=?`).run(job.id, movie.description.trim().slice(0, 1200), evidence, now(), existingSummary.id);
                    } else {
                        database.prepare(`INSERT INTO movie_stories
                            (id,movie_id,analysis_job_id,story_summary,themes_json,story_status,evidence_json,provider,model,created_at,updated_at)
                            VALUES (?,?,?,?,'[]','NEEDS_REVIEW',?,'movie-metadata','',?,?)`).run(
                            crypto.randomUUID(), job.movie_id, job.id, movie.description.trim().slice(0, 1200), evidence, now(), now());
                    }
                });
            }
            await verifyJob(job, controller, startedAt);
            const sceneCount = database.prepare("SELECT COUNT(*) AS count FROM movie_scenes WHERE analysis_job_id=?").get(job.id).count;
            database.exec("BEGIN IMMEDIATE");
            const final = database.prepare(`UPDATE film_analysis_jobs SET status='completed',stage=?,progress=100,
                completed_at=?,updated_at=?,lease_owner=NULL,lease_expires_at=NULL
                WHERE id=? AND lease_owner=? AND status='processing' AND cancel_requested=0
                AND EXISTS(SELECT 1 FROM movies m WHERE m.id=movie_id AND m.permission_confirmed=1 AND m.review_status='approved')`)
                .run(`completed; transcription-${transcriptionStatus}; ${sceneCount}-scenes`, now(), now(), job.id, workerId);
            if (final.changes !== 1) { database.exec("ROLLBACK"); throw makeError("Movie approval or lease changed before job completion.", "ELIGIBILITY_REVOKED"); }
            database.exec("COMMIT");
        } catch (error) {
            const current = ownedJob(job.id);
            if (current?.leaseOwner === workerId) {
                if (controller.signal.reason === "shutdown") {
                    // Keep the processing lease and disk reservation until the temp directory is gone.
                } else if (current.cancelRequested || ["CANCELLED", "ELIGIBILITY_REVOKED"].includes(error.code)) {
                    const stage = error.code === "ELIGIBILITY_REVOKED" ? "eligibility-revoked" : "cancelled";
                    setJobStatus(job.id, "cancelled", stage);
                } else if (error.code === "LEASE_LOST") {
                    // The new lease owner is responsible for recovery.
                } else {
                    const safeError = String(error?.message || "Analysis failed").replace(/[\r\n\0]/g, " ").slice(0, 1000);
                    database.prepare(`UPDATE film_analysis_jobs SET status='failed',stage='failed',error=?,updated_at=?,
                        lease_owner=NULL,lease_expires_at=NULL WHERE id=? AND lease_owner=? AND status='processing'`)
                        .run(safeError, now(), job.id, workerId);
                }
            }
        } finally {
            clearTimeout(deadline);
            clearInterval(heartbeatTimer);
            const cleanupHeartbeat = setInterval(() => {
                const timestamp = now(); const expires = new Date(Date.now() + leaseDuration).toISOString();
                database.exec("BEGIN IMMEDIATE");
                try {
                    database.prepare(`UPDATE nexus_analysis_resources SET lease_expires_at=?,updated_at=?
                        WHERE job_id=? AND owner_id=?`).run(expires, timestamp, job.id, workerId);
                    database.prepare(`UPDATE film_analysis_jobs SET lease_expires_at=?,updated_at=?
                        WHERE id=? AND lease_owner=? AND status='processing'`).run(expires, timestamp, job.id, workerId);
                    database.exec("COMMIT");
                } catch { try { database.exec("ROLLBACK"); } catch {} }
            }, heartbeatInterval);
            cleanupHeartbeat.unref?.();
            let temporaryCleaned = true;
            if (temporary) {
                try { await removeTemporaryDirectory(temporary); }
                catch (error) {
                    temporaryCleaned = false;
                    console.error("NEXUS temporary directory cleanup failed.", { jobId: job.id, errorType: String(error?.name || "Error") });
                }
            }
            if (temporaryCleaned) {
                try {
                    database.exec("BEGIN IMMEDIATE");
                    if (controller.signal.reason === "shutdown") {
                        database.prepare(`UPDATE film_analysis_jobs SET status='pending',stage='released-on-shutdown',
                            lease_owner=NULL,lease_expires_at=NULL,updated_at=? WHERE id=? AND lease_owner=? AND status='processing'`)
                            .run(now(), job.id, workerId);
                    }
                    database.prepare("DELETE FROM nexus_analysis_resources WHERE job_id=? AND owner_id=?").run(job.id, workerId);
                    database.exec("COMMIT");
                }
                catch (error) { console.error("NEXUS resource reservation release failed.", {
                    jobId: job.id, errorType: String(error?.name || "Error"),
                    reason: String(error?.message || "Database error").replace(/[\r\n\0]/g, " ").slice(0, 160)
                }); }
            }
            clearInterval(cleanupHeartbeat);
            active.delete(job.id);
        }
    }

    function request(movieId, { reanalysis = false, analysisVersion = ANALYSIS_VERSION } = {}) {
        if (!acceptingRequests) return { queued: false, reason: "worker-stopped" };
        const movie = database.prepare(`SELECT id FROM movies WHERE id=? AND permission_confirmed=1
            AND review_status='approved' AND movie_path IS NOT NULL`).get(movieId);
        if (!movie) return { queued: false, reason: "movie-not-approved-or-media-missing" };
        if (reanalysis) {
            const completedVersions = database.prepare(`SELECT DISTINCT analysis_version FROM film_analysis_jobs
                WHERE movie_id=? AND status='completed' AND analysis_version GLOB 'nexus-v[0-9]*'`).all(movieId)
                .map(row => Number(/^nexus-v([1-9]\d*)$/.exec(row.analysis_version)?.[1] || 0));
            const latestCompleted = Math.max(0, ...completedVersions);
            if (!latestCompleted) return { queued: false, reason: "no-completed-analysis-to-rerun" };
            if (latestCompleted >= 10000) return { queued: false, reason: "analysis-version-limit" };
            analysisVersion = `nexus-v${latestCompleted + 1}`;
        }
        if (!/^nexus-v([1-9]\d*)$/.test(analysisVersion) || Number(analysisVersion.slice(7)) > 10000) {
            return { queued: false, reason: "invalid-analysis-version" };
        }
        const id = crypto.randomUUID();
        const timestamp = now();
        database.exec("BEGIN IMMEDIATE");
        try {
            const activeJob = database.prepare(`SELECT id FROM film_analysis_jobs WHERE movie_id=?
                AND status IN ('pending','queued','processing','paused') LIMIT 1`).get(movieId);
            if (activeJob) { database.exec("ROLLBACK"); return { queued: false, reason: "already-exists" }; }
            database.prepare(`INSERT INTO film_analysis_jobs
                (id,movie_id,status,stage,progress,analysis_version,created_at,updated_at)
                VALUES (?,?,'pending','queued',0,?,?,?)`).run(id, movieId, analysisVersion, timestamp, timestamp);
            database.exec("COMMIT");
            return { queued: true, id };
        } catch (error) {
            try { database.exec("ROLLBACK"); } catch {}
            if (String(error.message).includes("UNIQUE")) return { queued: false, reason: "already-exists" };
            throw error;
        }
    }

    async function inspectMovie(movieId) {
        try { return { eligible: true, ...(await resolveMovie(movieId)) }; }
        catch (error) { return { eligible: false, reason: error.code || "MEDIA_INVALID" }; }
    }

    async function scheduleTick() {
        if (stopped) return;
        try {
            await cleanExpiredTempDirs();
            if (stopped) return;
            const disk = typeof fs.statfs === "function" ? await fs.statfs(canonicalTempRoot) : null;
            if (stopped) return;
            const freeBytes = disk ? Number(disk.bavail) * Number(disk.bsize) : 0;
            const movies = database.prepare(`SELECT m.id FROM movies m WHERE m.permission_confirmed=1
                AND m.review_status='approved' AND m.movie_path IS NOT NULL AND NOT EXISTS (
                    SELECT 1 FROM film_analysis_jobs j WHERE j.movie_id=m.id AND j.analysis_version LIKE 'nexus-v%')
                ORDER BY m.created_at`).all();
            for (const movie of movies) request(movie.id);
            while (!stopped && active.size < slots) {
                const job = claimNextJob(freeBytes);
                if (!job) break;
                void process(job);
            }
        } catch (error) {
            if (!stopped) console.error("NEXUS analysis scheduler error:", String(error?.message || error).slice(0, 240));
        }
        if (stopped) return;
        timer = setTimeout(() => { void scheduleTick(); }, pollMs);
        timer.unref?.();
    }

    async function start() {
        if (!stopped) return;
        acceptingRequests = true;
        stopped = false;
        try {
            await fs.mkdir(tempRoot, { recursive: true, mode: 0o700 });
            canonicalTempRoot = await fs.realpath(tempRoot);
            database.exec("BEGIN IMMEDIATE");
            try {
                const limits = database.prepare("SELECT temp_root AS tempRoot FROM nexus_analysis_limits WHERE id=1").get();
                if (!limits) throw makeError("Shared NEXUS resource configuration is missing.", "RESOURCE_CONFIG_MISSING");
                if (limits.tempRoot && path.resolve(limits.tempRoot) !== path.resolve(canonicalTempRoot)) {
                    throw makeError("All NEXUS worker instances must use the same shared temporary directory.", "TEMP_ROOT_MISMATCH");
                }
                if (!limits.tempRoot) database.prepare("UPDATE nexus_analysis_limits SET temp_root=?,updated_at=? WHERE id=1")
                    .run(canonicalTempRoot, now());
                database.exec("COMMIT");
            } catch (error) { try { database.exec("ROLLBACK"); } catch {} throw error; }
            await cleanExpiredTempDirs();
            scheduleTick();
        } catch (error) { stopped = true; throw error; }
    }

    function stop() {
        acceptingRequests = false;
        stopped = true;
        if (timer) clearTimeout(timer);
        timer = null;
        for (const { controller } of active.values()) controller.abort("shutdown");
        return waitForIdle();
    }

    function waitForIdle(timeoutMs = 20000) {
        const deadline = Date.now() + timeoutMs;
        return new Promise(resolve => {
            const check = () => {
                if (!active.size) return resolve(true);
                if (Date.now() >= deadline) return resolve(false);
                setTimeout(check, 25).unref?.();
            };
            check();
        });
    }

    function cancel(jobId) {
        const result = database.prepare(`UPDATE film_analysis_jobs SET cancel_requested=1,
            status=CASE WHEN status IN ('pending','queued') THEN 'cancelled' ELSE status END,
            stage=CASE WHEN status IN ('pending','queued') THEN 'cancelled' ELSE stage END,
            lease_owner=CASE WHEN status IN ('pending','queued') THEN NULL ELSE lease_owner END,
            lease_expires_at=CASE WHEN status IN ('pending','queued') THEN NULL ELSE lease_expires_at END,updated_at=?
            WHERE id=? AND status IN ('pending','queued','processing')`).run(now(), jobId);
        active.get(jobId)?.controller.abort("cancel-requested");
        return result.changes > 0;
    }

    return { start, stop, waitForIdle, request, cancel, inspectMovie, get activeCount() { return active.size; } };
}

module.exports = { ANALYSIS_VERSION, MAX_SCENES, createNexusAnalysisWorker };
