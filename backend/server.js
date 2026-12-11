const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const envPath = path.join(root, ".env");
if (fs.existsSync(envPath)) {
    process.loadEnvFile(envPath);
}
const { loadFileSecrets, configureProxyTrust, validateProductionAdminSecrets } = require("./runtime-config");
loadFileSecrets();

const express = require("express");
const multer = require("multer");
const { createAdminSessionStore } = require("./admin-sessions");
const { ADMIN_PERMISSIONS, parsePermissions, permissionForAdminRequest, createPermissionMiddleware } = require("./admin-permissions");
const { createAdminAccountRoutes, verifyAdminPassword } = require("./admin-accounts");
const { recordAdminAudit } = require("./admin-audit");
const { createAiAdminRoutes } = require("./ai-admin");
const { createActorAdminRoutes } = require("./actor-admin");
const { createAdminOperationsRoutes } = require("./admin-operations");
const { createCreditRoutes } = require("./credit-routes");
const { createRequestRateLimit, createConcurrentMediaLimit } = require("./media-guards");
const { database, rowToMovie, getSharedMerlinPoster, getMerlinEpisodePoster } = require("./database");
const { enqueueJob, resumeInterruptedJobs, retryJob, verifyFingerprints, stopAcceptingJobs, waitForIdle: waitForFingerprintIdle } = require("./processor");
const { createNexusAnalysisWorker } = require("./nexus-analysis-worker");
const { installGracefulShutdown, installShutdownRequestGate } = require("./graceful-shutdown");
const {
    probeMedia,
    generateMoviePoster,
    probeAudio,
    probeImage,
    validateSampleDuration,
    createImageFingerprintFromFile,
    createSampleFingerprints,
    ensureChromePlayback
} = require("./media");
const { createSocialRoutes, notifyStudioFollowers, cleanupSocialUpload, requireSocialUser, getSocialUserForRequest, authorizeDirectCall, notify } = require("./social");
const { withDailyFilmSearch } = require("./user-credits");
const { createDirectCalls } = require("./direct-calls");
const { createMohammadAiRoutes, checkMediaTools } = require("./mohammad-ai");
const { createHomepageSettingsRoutes } = require("./homepage-settings");
const { isTrustedOrigin, isCrossSiteAppRequest } = require("./app-origins");
const merlinEpisodeNumberFromFilename = require("../admin/merlin-episode");
const { getAIResponse, formatAIResponse, sanitizePrompt } = require("./ai");
const { loadUsers, hashPassword, validatePassword, validatePasswordLength, generateSessionId, createSession, getSession, invalidateSession, checkRateLimit } = require("./users");
const {
    imageMatch,
    visualVideoMatch,
    audioMatch,
    combineVideoAndAudio,
    result,
    IMAGE_THRESHOLD,
    AUDIO_THRESHOLD,
    VIDEO_THRESHOLD,
    AUDIO_VIDEO_THRESHOLD
} = require("./matching");

const uploadsRoot = path.join(root, "uploads");
const movieUploads = path.resolve(process.env.MOVIE_UPLOAD_DIR || path.join(uploadsRoot, "movies"));
const posterUploads = path.resolve(process.env.POSTER_UPLOAD_DIR || path.join(uploadsRoot, "posters"));
const sampleUploads = path.resolve(process.env.SAMPLE_UPLOAD_DIR || path.join(uploadsRoot, "samples"));
const merlinUploads = path.resolve(process.env.MERLIN_UPLOAD_DIR || path.join(uploadsRoot, "merlin"));
const mohammadAiUploads = path.resolve(process.env.MOHAMMAD_AI_UPLOAD_DIR || path.join(uploadsRoot, "mohammad-ai"));
const merlinMovieUploads = path.resolve(
    process.env.MERLIN_MOVIE_UPLOAD_DIR || path.join(uploadsRoot, "movies", "merlin")
);
const maxUploadBytes = Number(process.env.MAX_UPLOAD_BYTES || 150 * 1024 * 1024); // 150 MB max for short video clips
const nexusAnalysisWorker = createNexusAnalysisWorker({
    database,
    movieRoots: [movieUploads, merlinMovieUploads],
    concurrency: 1,
    maxMediaBytes: Math.min(maxUploadBytes, 150 * 1024 * 1024)
});
for (const directory of [movieUploads, posterUploads, sampleUploads, merlinUploads, merlinMovieUploads, mohammadAiUploads]) {
    fs.mkdirSync(directory, { recursive: true });
}

const videoExtensions = new Set([".mp4", ".mkv", ".mov", ".webm", ".avi", ".m4v", ".mpg", ".mpeg"]);
const audioExtensions = new Set([".mp3", ".wav", ".m4a", ".aac", ".ogg", ".flac", ".opus", ".webm"]);
const imageExtensions = new Set([".jpg", ".jpeg", ".png", ".webp", ".bmp"]);
const rateLimits = new Map();
const actionRateLimits = new Map();
const nativeAdminSessions = createAdminSessionStore();
const identifyMediaRateLimit = createRequestRateLimit({
    limit: 20,
    windowMs: 10 * 60 * 1000
});
const mohammadMediaRateLimit = createRequestRateLimit({
    limit: 6,
    windowMs: 10 * 60 * 1000,
    keysForRequest: (request) => [
        request.ip || request.socket?.remoteAddress || "unknown",
        request.user?.id ? `user:${request.user.id}` : null
    ]
});
const mediaProcessingLimit = createConcurrentMediaLimit(2);
const directCalls = createDirectCalls({
    database,
    requireUser: requireSocialUser,
    authorizeDirectCall,
    notify,
    sameOrigin,
    isTrustedOrigin
});

function safeEqualText(left, right) {
    const leftHash = crypto.createHash("sha256").update(String(left)).digest();
    const rightHash = crypto.createHash("sha256").update(String(right)).digest();
    return crypto.timingSafeEqual(leftHash, rightHash);
}

function setSessionCookie(response, token, request) {
    const crossSite = isCrossSiteAppRequest(request);
    const secure = crossSite || process.env.NODE_ENV === "production" ? "; Secure" : "";
    const sameSite = crossSite ? "None" : "Strict";
    response.setHeader(
        "Set-Cookie",
        `hf_admin=${token}; Path=/api; HttpOnly; SameSite=${sameSite}${secure}; Max-Age=28800`
    );
}

function setUserSessionCookie(response, token, request) {
    const crossSite = isCrossSiteAppRequest(request);
    const secure = crossSite || process.env.NODE_ENV === "production" ? "; Secure" : "";
    const sameSite = crossSite ? "None" : "Strict";
    response.setHeader(
        "Set-Cookie",
        `hf_user=${token}; Path=/api; HttpOnly; SameSite=${sameSite}${secure}; Max-Age=28800`
    );
}

function getRequestCookie(request, name) {
    const prefix = name + "=";
    const part = (request.headers.cookie || "").split(";")
        .map(value => value.trim())
        .find(value => value.startsWith(prefix));
    return part ? decodeURIComponent(part.slice(prefix.length)) : null;
}

function createSessionToken(username, claims = {}) {
    const secret = process.env.SESSION_SECRET;
    const payload = Buffer.from(JSON.stringify({
        username,
        expiresAt: Date.now() + 8 * 60 * 60 * 1000,
        ...claims
    })).toString("base64url");
    const signature = crypto.createHmac("sha256", secret).update(payload).digest("base64url");
    return `${payload}.${signature}`;
}

function verifySessionToken(token) {
    const secret = process.env.SESSION_SECRET;
    if (!secret || typeof token !== "string") return null;
    const [payload, signature, extra] = token.split(".");
    if (!payload || !signature || extra) return null;
    const expected = crypto.createHmac("sha256", secret).update(payload).digest("base64url");
    if (!safeEqualText(signature, expected)) return null;
    try {
        const session = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
        if (typeof session.username !== "string" || session.expiresAt < Date.now()) return null;
        return session;
    } catch {
        return null;
    }
}

function adminReady() {
    return Boolean(
        process.env.ADMIN_USERNAME &&
        process.env.ADMIN_PASSWORD &&
        process.env.ADMIN_PASSWORD.length >= 12 &&
        process.env.SESSION_SECRET &&
        process.env.SESSION_SECRET.length >= 32
    );
}

function adminSessionDigest(sessionId) {
    return crypto.createHash("sha256").update(sessionId).digest("hex");
}

function loadAdminAccount(username) {
    if (!username) return null;
    return database.prepare(`
        SELECT id, username, password_hash, password_salt, permissions_json, is_suspended, session_version
        FROM admin_accounts WHERE username = ?
    `).get(username) || null;
}

function adminPrincipal(session, nativeSession = false) {
    if (!session || typeof session.username !== "string") return null;
    const ownerUsername = process.env.ADMIN_USERNAME || "";
    if (ownerUsername && safeEqualText(session.username, ownerUsername)) {
        return {
            id: "configured-owner",
            username: ownerUsername,
            role: "owner",
            permissions: [...ADMIN_PERMISSIONS],
            sessionId: session.sessionId || null
        };
    }

    const account = loadAdminAccount(session.username);
    if (!account || account.is_suspended) return null;
    if (!Number.isSafeInteger(session.sessionVersion) ||
        session.sessionVersion !== account.session_version) return null;
    if (!nativeSession) {
        if (typeof session.sessionId !== "string") return null;
        const storedSession = database.prepare(`
            SELECT id FROM admin_sessions
            WHERE admin_id = ? AND token_hash = ? AND session_version = ?
                AND revoked_at IS NULL AND expires_at > ?
        `).get(account.id, adminSessionDigest(session.sessionId), account.session_version, new Date().toISOString());
        if (!storedSession) return null;
    }
    return {
        id: account.id,
        username: account.username,
        role: "admin",
        permissions: parsePermissions(account.permissions_json),
        sessionId: session.sessionId || null,
        sessionVersion: account.session_version
    };
}

const { requireOwner, requirePermission } = createPermissionMiddleware();

function requireAdmin(request, response, next) {
    const authorization = request.get("authorization") || "";
    const bearer = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(authorization);
    let session;
    if (authorization) {
        session = bearer ? nativeAdminSessions.verify(bearer[1]) : null;
    } else {
        const cookieToken = request.headers.cookie?.split(";")
            .map((part) => part.trim())
            .find((part) => part.startsWith("hf_admin="))
            ?.slice("hf_admin=".length);
        session = verifySessionToken(cookieToken);
    }
    const principal = adminPrincipal(session, Boolean(authorization));
    if (!principal) {
        response.status(401).json({ error: "Dole ne mai gudanarwa ya fara shiga." });
        return;
    }
    const requiredPermission = permissionForAdminRequest(request.method, request.path);
    if (principal.role !== "owner" && requiredPermission &&
        (requiredPermission === "owner.only" || !principal.permissions.includes(requiredPermission))) {
        recordAdminAudit(database, {
            actor: principal,
            action: "authorization-denied",
            targetType: "admin-route",
            targetId: "",
            outcome: "failure",
            details: { method: request.method, route: request.path.slice(0, 120) }
        });
        response.status(403).json({ error: "This Admin account does not have permission for this action." });
        return;
    }
    request.admin = principal;
    if (!["GET", "HEAD", "OPTIONS"].includes(request.method)) {
        response.once("finish", () => {
            try {
                const route = request.route?.path || request.path;
                const category = route.match(/^\/api\/(?:admin|mohammad-ai)\/([a-z-]+)/)?.[1] || "admin";
                const targetId = request.params?.id || request.params?.episode || request.params?.studioId || "";
                recordAdminAudit(database, {
                    actor: principal,
                    action: `${request.method} ${route}`,
                    targetType: category,
                    targetId: String(targetId),
                    outcome: response.statusCode < 400 ? "success" : "failure",
                    details: { method: request.method, statusCode: response.statusCode }
                });
            } catch {
                console.error("[admin-audit] Failed to persist an administrative action.");
            }
        });
    }
    next();
}

function requireUploader(request, response, next) {
    if (!request.user || request.user.role !== "uploader") {
        response.status(403).json({
            error: "Ba ka da izinin upload fim. Uploader kawai zai iya amfani da wannan."
        });
        return;
    }
    next();
}

function sameOrigin(request, response, next) {
    const origin = request.get("origin");
    if (!origin) return next();
    if (!isTrustedOrigin(origin, request.get("host"))) {
        response.status(403).json({ error: "Origin ɗin buƙatar bai inganta ba." });
        return;
    }
    next();
}

function requireUser(request, response, next) {
    const token = getRequestCookie(request, "hf_user");
    const session = getSession(token);

    if (!session || typeof session.username !== "string") {
        return response.status(401).json({
            error: "Dole ne ka fara shiga kafin amfani da Mohammad AI."
        });
    }

    const users = loadUsers();
    const user = users[session.username];

    if (!user) {
        return response.status(401).json({
            error: "Ba a tabbatar da asusunka ba. Ka sake shiga."
        });
    }

    request.user = {
        id: user.id || session.username,
        username: session.username,
        role: user.role || "user"
    };

    next();
}

function userActionLimit(limit = 12) {
    return (request, response, next) => {
        const identity = request.user?.username ||
            request.admin?.username ||
            request.ip ||
            request.socket.remoteAddress ||
            "unknown";

        const now = Date.now();
        const key = String(identity);
        let entry = actionRateLimits.get(key);

        if (!entry || entry.resetAt <= now) {
            entry = { count: 0, resetAt: now + 60000 };
        }

        if (entry.count >= limit) {
            return response.status(429).json({
                error: "Ka yi yawan amfani da wannan sabis. Jira minti ?aya ka sake gwadawa."
            });
        }

        entry.count++;
        actionRateLimits.set(key, entry);

        if (actionRateLimits.size > 1000) {
            for (const [storedKey, value] of actionRateLimits) {
                if (value.resetAt <= now) actionRateLimits.delete(storedKey);
            }
        }

        next();
    };
}

function rateLimitLogin(request, response, next) {
    const now = Date.now();
    const key = request.ip || request.socket.remoteAddress || "unknown";
    const entry = rateLimits.get(key) || { attempts: 0, resetAt: now + 15 * 60 * 1000 };
    if (entry.resetAt <= now) {
        entry.attempts = 0;
        entry.resetAt = now + 15 * 60 * 1000;
    }
    if (entry.attempts >= 8) {
        response.status(429).json({ error: "An yi yawan ƙoƙarin shiga. Jira kafin sake gwadawa." });
        return;
    }
    entry.attempts += 1;
    rateLimits.set(key, entry);
    next();
}

function rateLimitLegacyAccountAuth(request, response, next) {
    const now = Date.now();
    const address = request.ip || request.socket.remoteAddress || "unknown";
    const key = `legacy-account:${address}`;
    const entry = rateLimits.get(key) || { attempts: 0, resetAt: now + 15 * 60 * 1000 };
    if (entry.resetAt <= now) {
        entry.attempts = 0;
        entry.resetAt = now + 15 * 60 * 1000;
    }
    if (entry.attempts >= 8) {
        response.status(429).json({ error: "Too many sign-in attempts. Please wait before trying again." });
        return;
    }
    entry.attempts += 1;
    rateLimits.set(key, entry);
    request.legacyAccountRateLimitKey = key;
    next();
}

function createStorage(destinationForFile) {
    return multer.diskStorage({
        destination(request, file, callback) {
            callback(null, destinationForFile(file));
        },
        filename(request, file, callback) {
            callback(null, `${crypto.randomUUID()}${path.extname(file.originalname).toLowerCase()}`);
        }
    });
}

function mediaFileFilter(allowedExtensions, expectedMimePrefixes) {
    return (request, file, callback) => {
        const extension = path.extname(file.originalname).toLowerCase();
        const mimeOkay = expectedMimePrefixes.some((prefix) => file.mimetype.startsWith(prefix));
        if (!allowedExtensions.has(extension) || !mimeOkay) {
            callback(new Error("Nau'in fayil ɗin da aka tura ba ya cikin waɗanda aka amince da su."));
            return;
        }
        callback(null, true);
    };
}

const movieUpload = multer({
    storage: createStorage((file) => file.fieldname === "poster" ? posterUploads : movieUploads),
    limits: { fileSize: maxUploadBytes, files: 2, fields: 12, fieldSize: 64 * 1024 },
    fileFilter(request, file, callback) {
        const extensions = file.fieldname === "poster" ? imageExtensions : videoExtensions;
        const mimeTypes = file.fieldname === "poster" ? ["image/"] : ["video/", "application/octet-stream"];
        mediaFileFilter(extensions, mimeTypes)(request, file, callback);
    }
});

const bulkMovieUpload = multer({
    storage: createStorage(() => movieUploads),
    limits: {
        fileSize: maxUploadBytes,
        files: 100,
        fields: 12,
        fieldSize: 64 * 1024
    },
    fileFilter(request, file, callback) {
        mediaFileFilter(videoExtensions, ["video/", "application/octet-stream"])(
            request, file, callback
        );
    }
});
const sampleUpload = multer({
    storage: createStorage(() => sampleUploads),
    limits: { fileSize: 50 * 1024 * 1024, files: 1 },
    fileFilter(request, file, callback) {
        const allowed = request.path.endsWith("/image")
            ? imageExtensions
            : request.path.endsWith("/audio")
                ? audioExtensions
                : new Set([...videoExtensions, ...audioExtensions]);
        const mimeTypes = request.path.endsWith("/image")
            ? ["image/"]
            : request.path.endsWith("/audio")
                ? ["audio/", "application/octet-stream"]
                : ["video/", "audio/", "application/octet-stream"];
        mediaFileFilter(allowed, mimeTypes)(request, file, callback);
    }
});

const merlinVideoUpload = multer({
    storage: createStorage(() => merlinUploads),
    limits: { fileSize: maxUploadBytes, files: 1, fields: 2, fieldSize: 6 * 1024 },
    fileFilter(request, file, callback) {
        const extension = path.extname(file.originalname).toLowerCase();
        const allowed = file.fieldname === "video" && videoExtensions.has(extension) &&
            (file.mimetype.startsWith("video/") || file.mimetype === "application/octet-stream");
        if (!allowed) {
            callback(new Error("Nau'in bidiyon Merlin bai inganta ba."));
            return;
        }
        callback(null, true);
    }
});

const merlinMovieUpload = multer({
    storage: createStorage(() => merlinMovieUploads),
    // episode, season, studio, year, language, actors, and permission confirmation
    limits: { fileSize: maxUploadBytes, files: 1, fields: 7, fieldSize: 6 * 1024 },
    fileFilter(request, file, callback) {
        const extension = path.extname(file.originalname).toLowerCase();
        const allowed = file.fieldname === "movie" && videoExtensions.has(extension) &&
            (file.mimetype.startsWith("video/") || file.mimetype === "application/octet-stream");
        if (!allowed) {
            callback(new Error("Nau'in bidiyon Merlin bai inganta ba."));
            return;
        }
        callback(null, true);
    }
});

const merlinPosterUpload = multer({
    storage: createStorage(() => merlinUploads),
    limits: { fileSize: 10 * 1024 * 1024, files: 1 },
    fileFilter(request, file, callback) {
        const extension = path.extname(file.originalname).toLowerCase();
        if (file.fieldname !== "poster" || !imageExtensions.has(extension) ||
            !file.mimetype.startsWith("image/")) {
            callback(new Error("Nau'in poster na Merlin bai inganta ba."));
            return;
        }
        callback(null, true);
    }
});

function merlinEpisodeNumber(request, response, next) {
    if (!/^(?:[1-9]|10)$/.test(request.params.episode)) {
        response.status(404).json({ error: "Ba a sami wannan episode na Merlin ba." });
        return;
    }
    request.merlinEpisodeNumber = Number(request.params.episode);
    next();
}

function merlinFileMimeType(file) {
    if (file.mimetype !== "application/octet-stream") return file.mimetype;
    return {
        ".mp4": "video/mp4",
        ".m4v": "video/mp4",
        ".mkv": "video/x-matroska",
        ".mov": "video/quicktime",
        ".webm": "video/webm",
        ".avi": "video/x-msvideo",
        ".mpg": "video/mpeg",
        ".mpeg": "video/mpeg"
    }[path.extname(file.originalname).toLowerCase()] || "application/octet-stream";
}

function movieFileMimeType(filePath) {
    return {
        ".mp4": "video/mp4",
        ".m4v": "video/mp4",
        ".mkv": "video/x-matroska",
        ".mov": "video/quicktime",
        ".webm": "video/webm",
        ".avi": "video/x-msvideo",
        ".mpg": "video/mpeg",
        ".mpeg": "video/mpeg"
    }[path.extname(filePath).toLowerCase()] || "application/octet-stream";
}

function streamMovie(request, response, filePath, next) {
    const fileSize = fs.statSync(filePath).size;
    const range = request.headers.range;
    response.setHeader("Accept-Ranges", "bytes");
    response.setHeader("Content-Type", movieFileMimeType(filePath));
    response.setHeader("Content-Disposition", "inline");
    response.setHeader("X-Content-Type-Options", "nosniff");

    if (!range) {
        response.setHeader("Content-Length", fileSize);
        fs.createReadStream(filePath).on("error", next).pipe(response);
        return;
    }

    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!match || (!match[1] && !match[2])) {
        response.setHeader("Content-Range", `bytes */${fileSize}`);
        response.status(416).end();
        return;
    }
    let start = match[1] ? Number(match[1]) : Math.max(0, fileSize - Number(match[2]));
    let end = match[2] && match[1] ? Number(match[2]) : fileSize - 1;
    if (!match[1] && match[2]) end = fileSize - 1;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) ||
        start < 0 || end < start || start >= fileSize) {
        response.setHeader("Content-Range", `bytes */${fileSize}`);
        response.status(416).end();
        return;
    }
    end = Math.min(end, fileSize - 1);
    response.status(206);
    response.setHeader("Content-Range", `bytes ${start}-${end}/${fileSize}`);
    response.setHeader("Content-Length", end - start + 1);
    fs.createReadStream(filePath, { start, end }).on("error", next).pipe(response);
}

function removeMerlinFile(filename) {
    if (!filename) return;
    const filePath = path.resolve(merlinUploads, path.basename(filename));
    if (path.dirname(filePath) !== merlinUploads) {
        throw new Error("Hanyar fayil ɗin Merlin ba ta inganta ba.");
    }
    fs.rmSync(filePath, { force: true });
}

function removeUploadedFiles(files) {
    if (!files) return;
    for (const entries of Object.values(files)) {
        for (const file of entries) fs.rmSync(file.path, { force: true });
    }
}

function hashFileSha256(filePath) {
    return new Promise((resolve, reject) => {
        const hash = crypto.createHash("sha256");
        const stream = fs.createReadStream(filePath);
        stream.on("data", (chunk) => hash.update(chunk));
        stream.on("error", reject);
        stream.on("end", () => resolve(hash.digest("hex")));
    });
}

function isWithinDirectory(filePath, directory) {
    const relativePath = path.relative(directory, filePath);
    return relativePath !== "" && !path.isAbsolute(relativePath) &&
        relativePath !== ".." && !relativePath.startsWith(`..${path.sep}`);
}

function merlinMovieEpisodeFromFilename(filename) {
    return merlinEpisodeNumberFromFilename(filename);
}

function removeSample(filePath) {
    if (filePath) fs.rmSync(filePath, { force: true });
}

function safeRecognitionFailure(error) {
    if (error?.name === "AbortError" || error?.code === "ABORT_ERR") {
        return { status: 408, message: "Media processing was cancelled. Please try again." };
    }
    if (error?.code === "IMAGE_PIXEL_LIMIT") {
        return { status: 413, message: "The image dimensions exceed the supported limit." };
    }
    if (error?.code === "INVALID_IMAGE") {
        return { status: 400, message: "The uploaded file is not a valid supported image." };
    }
    if (error?.code === "MEDIA_PROBE_TIMEOUT" || error?.code === "MEDIA_PROCESS_TIMEOUT") {
        return { status: 504, message: "Media validation took too long. Try a shorter or smaller sample." };
    }
    if (/^(?:FFmpeg|FFprobe|Chromaprint)/.test(String(error?.message || ""))) {
        return { status: 503, message: "Media recognition tools are unavailable. Please try again later." };
    }
    return { status: 400, message: "The media could not be validated or processed." };
}

function addStudioIfMissing(name) {
    const normalized = name.trim();
    database.prepare(`
        INSERT OR IGNORE INTO studios (id, name, permission_status, created_at)
        VALUES (?, ?, 'unverified', ?)
    `).run(crypto.randomUUID(), normalized, new Date().toISOString());
}

function movieQuery(sql, ...params) {
    return database.prepare(sql).all(...params).map((row) => rowToMovie({
        ...row,
        processing_status: verifiedProcessingStatus(
            row.id,
            row.processing_status,
            Boolean(row.has_audio)
        )
    }));
}

function verifiedProcessingStatus(movieId, status, hasAudio) {
    if (status !== "completed") return status;
    const job = database.prepare(`
        SELECT total_segments FROM processing_jobs
        WHERE movie_id = ? ORDER BY created_at DESC LIMIT 1
    `).get(movieId);
    return job && verifyFingerprints(movieId, job.total_segments, hasAudio)
        ? "completed"
        : "failed";
}

function merlinEpisodePayload(row) {
    const episode = row.episode_number;
    const poster = getMerlinEpisodePoster(episode);
    return {
        episodeNumber: episode,
        title: row.title,
        description: row.description,
        hasVideo: Boolean(row.video_filename),
        videoUrl: row.video_filename ? `/api/merlin/${episode}/video` : null,
        posterUrl: poster?.url || null,
        episodePosterUrl: poster?.source === "episode" ? poster.url : null,
        posterSource: poster?.source || null
    };
}

function registerMerlinEpisodeVideo(episodeNumber, filename, mimeType, updatedAt) {
    if (!Number.isInteger(episodeNumber) || episodeNumber < 1 || episodeNumber > 10 ||
        typeof filename !== "string" || !filename || path.basename(filename) !== filename ||
        typeof mimeType !== "string" || !mimeType) {
        throw new TypeError("Merlin episode video details are invalid.");
    }
    const result = database.prepare(`
        UPDATE merlin_episodes SET video_filename = ?, video_mime_type = ?, updated_at = ?
        WHERE episode_number = ? AND video_filename IS NULL
    `).run(filename, mimeType, updatedAt, episodeNumber);
    if (result.changes !== 1) {
        throw new Error(`Merlin episode ${episodeNumber} is missing or already has a video.`);
    }
}

function createApp() {
    const app = express();
    installShutdownRequestGate(app);
    configureProxyTrust(app);
    app.disable("x-powered-by");
    app.use((request, response, next) => {
        response.setHeader("X-Content-Type-Options", "nosniff");
        response.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
        response.setHeader("X-Frame-Options", "DENY");
        next();
    });
    app.use((request, response, next) => {
        const origin = request.get("origin");
        if (!origin) return next();
        if (!isTrustedOrigin(origin, request.get("host"))) {
            if (request.method === "OPTIONS") {
                response.status(403).end();
                return;
            }
            next();
            return;
        }

        response.setHeader("Access-Control-Allow-Origin", origin);
        response.setHeader("Access-Control-Allow-Credentials", "true");
        response.setHeader("Access-Control-Expose-Headers", "Accept-Ranges, Content-Length, Content-Range");
        response.setHeader("Vary", "Origin");
        if (request.method === "OPTIONS") {
            const requestedHeaders = (request.get("access-control-request-headers") || "")
                .split(",").map((header) => header.trim().toLowerCase()).filter(Boolean);
            const allowedHeaders = new Set(["content-type", "range", "authorization"]);
            if (requestedHeaders.some((header) => !allowedHeaders.has(header))) {
                response.status(403).end();
                return;
            }
            response.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
            response.setHeader("Access-Control-Allow-Headers", requestedHeaders.join(", "));
            response.setHeader("Access-Control-Max-Age", "600");
            response.status(204).end();
            return;
        }
        next();
    });
    app.use(express.json({ limit: "1mb" }));

    let mediaToolsHealthCache = { checkedAt: 0, ready: false };

    app.get("/api/health", async (request, response) => {
        try {
            if (Date.now() - mediaToolsHealthCache.checkedAt >= 30000) {
                const tools = await checkMediaTools();
                mediaToolsHealthCache = {
                    checkedAt: Date.now(),
                    ready: tools.length > 0 && tools.every((tool) => tool.available)
                };
            }

            response.json({
                status: "ok",
                database: "sqlite",
                recognition: mediaToolsHealthCache.ready ? "ready" : "requires-media-tools"
            });
        } catch {
            response.json({
                status: "ok",
                database: "sqlite",
                recognition: "check-failed"
            });
        }
    });

    app.get("/api/movies", (request, response) => {
        const query = typeof request.query.q === "string" ? request.query.q.trim().slice(0, 100) : "";
        const searchCatalog = () => query
            ? movieQuery(`
                SELECT m.*, (SELECT status FROM processing_jobs WHERE movie_id = m.id
                    ORDER BY created_at DESC LIMIT 1) AS processing_status
                FROM movies m WHERE m.permission_confirmed = 1 AND m.review_status = 'approved'
                    AND (m.title LIKE ? OR m.original_title LIKE ? OR m.hausa_title LIKE ? OR
                        m.studio LIKE ? OR m.language LIKE ? OR m.actors_json LIKE ?)
                ORDER BY m.created_at DESC
            `, `%${query}%`, `%${query}%`, `%${query}%`, `%${query}%`, `%${query}%`, `%${query}%`)
            : movieQuery(`
                SELECT m.*, (SELECT status FROM processing_jobs WHERE movie_id = m.id
                    ORDER BY created_at DESC LIMIT 1) AS processing_status
                FROM movies m WHERE m.permission_confirmed = 1 AND m.review_status = 'approved'
                ORDER BY m.created_at DESC
            `);
        const user = query ? getSocialUserForRequest(request) : null;
        if (user) {
            const result = withDailyFilmSearch(database, user.id, searchCatalog);
            if (!result.allowed) {
                response.status(429).json({
                    error: "You have reached your daily film search limit. Try again when your 24-hour window resets.",
                    limitReached: true,
                    dailyFilmSearch: { count: result.count, limit: result.limit, resetAt: result.resetAt }
                });
                return;
            }
            response.json({ movies: result.result, dailyFilmSearch: { count: result.count, limit: result.limit, resetAt: result.resetAt } });
            return;
        }
        response.json({ movies: searchCatalog() });
    });

    app.get("/api/movies/:id", (request, response) => {
        const row = database.prepare(`
            SELECT m.*, (SELECT status FROM processing_jobs WHERE movie_id = m.id
                ORDER BY created_at DESC LIMIT 1) AS processing_status
            FROM movies m WHERE m.id = ? AND m.permission_confirmed = 1 AND m.review_status = 'approved'
        `).get(request.params.id);
        if (!row) {
            response.status(404).json({ error: "Ba a sami fim ɗin ba." });
            return;
        }
        response.json({
            movie: rowToMovie({
                ...row,
                processing_status: verifiedProcessingStatus(
                    row.id,
                    row.processing_status,
                    Boolean(row.has_audio)
                )
            })
        });
    });

    app.get("/api/movies/:id/video", async (request, response, next) => {
        const movie = database.prepare(`
            SELECT movie_path FROM movies
            WHERE id = ? AND permission_confirmed = 1 AND review_status = 'approved'
        `).get(request.params.id);
        if (!movie?.movie_path) {
            response.status(404).json({ error: "Ba a sami bidiyon fim ɗin ba." });
            return;
        }
        const filePath = path.resolve(movie.movie_path);
        const storedMovie = [movieUploads, merlinMovieUploads]
            .some((directory) => isWithinDirectory(filePath, directory));
        if (!storedMovie ||
            !fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
            response.status(404).json({ error: "Fayil ɗin bidiyon fim ɗin ba ya nan." });
            return;
        }
        const playbackPath = await ensureChromePlayback(filePath);
        streamMovie(request, response, playbackPath, next);
    });

    app.get("/api/studios", (request, response) => {
        const studios = database.prepare(`
            SELECT id, name, permission_status AS permissionStatus
            FROM studios ORDER BY name
        `).all();
        response.json({ studios });
    });

    app.get("/api/merlin", (request, response) => {
        const episodes = database.prepare(`
            SELECT episode_number, title, description, video_filename, poster_filename
            FROM merlin_episodes ORDER BY episode_number
        `).all().map(merlinEpisodePayload);
        response.json({ episodes });
    });

    app.get("/api/merlin/:episode/video", merlinEpisodeNumber, async (request, response, next) => {
        const episode = database.prepare(`
            SELECT video_filename, video_mime_type FROM merlin_episodes
            WHERE episode_number = ?
        `).get(request.merlinEpisodeNumber);
        if (!episode?.video_filename) {
            response.status(404).json({ error: "Ba a ɗora bidiyon wannan episode ba tukuna." });
            return;
        }
        const filePath = [merlinUploads, merlinMovieUploads]
            .map((directory) => path.resolve(directory, path.basename(episode.video_filename)))
            .find((candidate) =>
                [merlinUploads, merlinMovieUploads].some((directory) =>
                    isWithinDirectory(candidate, directory)) &&
                fs.existsSync(candidate) && fs.statSync(candidate).isFile()
            );
        if (!filePath) {
            response.status(404).json({ error: "Fayil ɗin bidiyon Merlin ba ya nan." });
            return;
        }
        const playbackPath = await ensureChromePlayback(filePath);
        streamMovie(request, response, playbackPath, next);
    });

    app.get("/api/merlin/:episode/poster", merlinEpisodeNumber, (request, response, next) => {
        const poster = getMerlinEpisodePoster(request.merlinEpisodeNumber);
        if (!poster) {
            response.status(404).json({ error: "Poster is unavailable." });
            return;
        }
        response.setHeader("Content-Type", poster.mimeType);
        response.setHeader("X-Content-Type-Options", "nosniff");
        response.sendFile(poster.filePath, (error) => {
            if (error && !response.headersSent) next(error);
        });
    });

    createSocialRoutes(app, {
        sameOrigin,
        requireAdmin,
        storagePaths: { root, movieUploads, posterUploads, merlinUploads, mohammadAiUploads }
    });
    directCalls.registerRoutes(app);

    createMohammadAiRoutes(app, {
        sameOrigin,
        requireUser: requireSocialUser,
        requireAdmin,
        requireOwner,
        userActionLimit,
        mediaRateLimit: mohammadMediaRateLimit,
        mediaProcessingLimit,
        maxMediaUploadBytes: Math.min(maxUploadBytes, 150 * 1024 * 1024),
        storagePaths: { root, mohammadAiUploads, merlinUploads, merlinMovieUploads }
    });
    createAiAdminRoutes(app, { database, sameOrigin, requireAdmin });
    createCreditRoutes(app, { database, sameOrigin, requireAdmin, requirePermission, requireUser: requireSocialUser });
    createCreditRoutes(app, { database, sameOrigin, requireAdmin, requirePermission, requireUser: requireSocialUser });
    createActorAdminRoutes(app, { database, sameOrigin, requireAdmin });
    createAdminOperationsRoutes(app, { database, sameOrigin, requireAdmin, checkMediaTools });

    app.get("/api/admin/nexus/analysis", requireAdmin, requirePermission("media.read"), async (request, response) => {
        const jobs = database.prepare(`SELECT j.id,j.movie_id AS movieId,m.title,j.status,j.stage,j.progress,
            j.analysis_version AS analysisVersion,j.error,j.created_at AS createdAt,j.updated_at AS updatedAt,
            (SELECT COUNT(*) FROM movie_scenes s WHERE s.analysis_job_id=j.id) AS sceneCount,
            (SELECT COUNT(*) FROM movie_dialogue d WHERE d.analysis_job_id=j.id) AS dialogueCount,
            (SELECT COUNT(*) FROM movie_scenes s WHERE s.analysis_job_id=j.id
                AND json_extract(s.evidence_json,'$.sourceType')='ai-generated'
                AND json_extract(s.evidence_json,'$.review.status') IS NULL) AS aiDescriptionsAwaitingReview,
            (SELECT COUNT(*) FROM movie_scenes s WHERE s.analysis_job_id=j.id
                AND json_extract(s.evidence_json,'$.sourceType')='ai-generated'
                AND json_extract(s.evidence_json,'$.review.status')='verified') AS approvedDescriptions,
            (SELECT COUNT(*) FROM movie_scenes s WHERE s.analysis_job_id=j.id
                AND json_extract(s.evidence_json,'$.sourceType')='ai-generated'
                AND json_extract(s.evidence_json,'$.review.status')='rejected') AS rejectedDescriptions
            FROM film_analysis_jobs j JOIN movies m ON m.id=j.movie_id
            WHERE j.analysis_version LIKE 'nexus-v%' ORDER BY j.created_at DESC LIMIT 100`).all();
        const statusCounts = database.prepare(`SELECT
            SUM(CASE WHEN status IN ('pending','queued') THEN 1 ELSE 0 END) AS awaitingProcessing,
            SUM(CASE WHEN status='processing' AND lease_expires_at>? THEN 1 ELSE 0 END) AS processing,
            SUM(CASE WHEN status='processing' AND (lease_expires_at IS NULL OR lease_expires_at<=?) THEN 1 ELSE 0 END) AS recoverable,
            SUM(CASE WHEN status='completed' THEN 1 ELSE 0 END) AS completed,
            SUM(CASE WHEN status='failed' THEN 1 ELSE 0 END) AS failed,
            SUM(CASE WHEN status='cancelled' THEN 1 ELSE 0 END) AS cancelled
            FROM film_analysis_jobs WHERE analysis_version LIKE 'nexus-v%'`).get(new Date().toISOString(), new Date().toISOString());
        const aiReviewCounts = database.prepare(`SELECT
            SUM(CASE WHEN json_extract(s.evidence_json,'$.review.status') IS NULL THEN 1 ELSE 0 END) AS awaitingReview,
            SUM(CASE WHEN json_extract(s.evidence_json,'$.review.status')='verified' THEN 1 ELSE 0 END) AS approved,
            SUM(CASE WHEN json_extract(s.evidence_json,'$.review.status')='rejected' THEN 1 ELSE 0 END) AS rejected
            FROM movie_scenes s JOIN movies m ON m.id=s.movie_id
            WHERE m.permission_confirmed=1 AND m.review_status='approved'
                AND json_extract(s.evidence_json,'$.sourceType')='ai-generated'
                AND json_extract(s.evidence_json,'$.analysisVersion') LIKE 'nexus-v%'`).get();
        const dialogueRecords = database.prepare("SELECT COUNT(*) AS count FROM movie_dialogue").get().count;
        const awaitingRows = database.prepare(`SELECT m.id FROM movies m WHERE m.permission_confirmed=1
            AND m.review_status='approved' AND m.movie_path IS NOT NULL AND NOT EXISTS (
                SELECT 1 FROM film_analysis_jobs j WHERE j.movie_id=m.id AND j.analysis_version LIKE 'nexus-v%')`)
            .all();
        let availableMoviesAwaitingAnalysis = 0;
        for (const movie of awaitingRows) {
            if ((await nexusAnalysisWorker.inspectMovie(movie.id)).eligible) availableMoviesAwaitingAnalysis++;
        }
        const stats = {
            ...Object.fromEntries(Object.entries(statusCounts).map(([key, value]) => [key, value || 0])),
            availableMoviesAwaitingAnalysis,
            aiDescriptionsAwaitingReview: aiReviewCounts.awaitingReview || 0,
            approvedDescriptions: aiReviewCounts.approved || 0,
            rejectedDescriptions: aiReviewCounts.rejected || 0,
            dialogueRecords
        };
        const pendingScenes = database.prepare(`SELECT s.id,s.movie_id AS movieId,m.title,s.scene_number AS sceneNumber,
            s.start_seconds AS startSeconds,s.visual_description AS description
            FROM movie_scenes s JOIN movies m ON m.id=s.movie_id WHERE m.permission_confirmed=1
            AND m.review_status='approved' AND json_extract(s.evidence_json,'$.review.status') IS NULL
            AND json_extract(s.evidence_json,'$.sourceType')='ai-generated'
            AND s.visual_description<>'' ORDER BY s.created_at DESC LIMIT 100`).all();
        const pendingStories = database.prepare(`SELECT st.id,st.movie_id AS movieId,m.title,st.story_summary AS summary
            FROM movie_stories st JOIN movies m ON m.id=st.movie_id WHERE m.permission_confirmed=1
            AND m.review_status='approved' AND st.story_status='NEEDS_REVIEW'
            AND json_extract(st.evidence_json,'$.review.status') IS NULL ORDER BY st.created_at DESC LIMIT 50`).all();
        response.json({ jobs, stats, pendingScenes, pendingStories });
    });
    app.post("/api/admin/nexus/analysis/:movieId/queue", sameOrigin, requireAdmin, requirePermission("media.manage"), (request, response) => {
        const result = nexusAnalysisWorker.request(request.params.movieId, { reanalysis: request.body?.reanalysis === true });
        response.status(result.queued ? 202 : result.reason === "already-exists" ? 200 : 409).json(result);
    });
    app.post("/api/admin/nexus/analysis/:jobId/cancel", sameOrigin, requireAdmin, requirePermission("media.manage"), (request, response) => {
        const cancelled = nexusAnalysisWorker.cancel(request.params.jobId);
        response.status(cancelled ? 200 : 409).json({ cancelled });
    });
    app.post("/api/admin/nexus/analysis/:jobId/retry", sameOrigin, requireAdmin, requirePermission("media.manage"), (request, response) => {
        const job = database.prepare("SELECT movie_id AS movieId,status,analysis_version AS analysisVersion FROM film_analysis_jobs WHERE id=?").get(request.params.jobId);
        if (!job || !["failed", "cancelled"].includes(job.status)) return response.status(409).json({ error: "Only failed or cancelled analysis can be retried." });
        const result = nexusAnalysisWorker.request(job.movieId, { analysisVersion: job.analysisVersion });
        response.status(result.queued ? 202 : 409).json(result);
    });
    app.post("/api/admin/nexus/analysis/scenes/:sceneId/review", sameOrigin, requireAdmin, requirePermission("media.manage"), (request, response) => {
        const decision = request.body?.decision;
        if (!["verified", "rejected"].includes(decision)) return response.status(400).json({ error: "Decision must be verified or rejected." });
        database.exec("BEGIN IMMEDIATE");
        try {
            const scene = database.prepare(`SELECT s.id,s.evidence_json FROM movie_scenes s JOIN movies m ON m.id=s.movie_id
                WHERE s.id=? AND m.permission_confirmed=1 AND m.review_status='approved'`).get(request.params.sceneId);
            if (!scene) { database.exec("ROLLBACK"); return response.status(404).json({ error: "Eligible scene not found." }); }
            let evidence = {}; try { evidence = JSON.parse(scene.evidence_json || "{}"); } catch {}
            if (evidence.sourceType !== "ai-generated" || evidence.review?.status) {
                database.exec("ROLLBACK"); return response.status(409).json({ error: "Only unreviewed AI descriptions can be moderated." });
            }
            const reviewedAt = new Date().toISOString();
            evidence.review = { status: decision, reviewedAt, reviewedBy: request.admin.username };
            evidence.verificationStatus = decision;
            database.prepare("UPDATE movie_scenes SET evidence_json=? WHERE id=?").run(JSON.stringify(evidence), scene.id);
            database.exec("COMMIT");
            response.json({ reviewed: true, decision, reviewedAt });
        } catch (error) { try { database.exec("ROLLBACK"); } catch {} throw error; }
    });
    app.post("/api/admin/nexus/analysis/stories/:storyId/review", sameOrigin, requireAdmin, requirePermission("media.manage"), (request, response) => {
        const decision = request.body?.decision;
        if (!["verified", "rejected"].includes(decision)) return response.status(400).json({ error: "Decision must be verified or rejected." });
        database.exec("BEGIN IMMEDIATE");
        try {
            const story = database.prepare(`SELECT st.id,st.evidence_json FROM movie_stories st JOIN movies m ON m.id=st.movie_id
                WHERE st.id=? AND m.permission_confirmed=1 AND m.review_status='approved'
                AND st.story_status='NEEDS_REVIEW'`).get(request.params.storyId);
            if (!story) { database.exec("ROLLBACK"); return response.status(404).json({ error: "Eligible story summary not found." }); }
            let evidence = {}; try { evidence = JSON.parse(story.evidence_json || "{}"); } catch {}
            if (evidence.review?.status) { database.exec("ROLLBACK"); return response.status(409).json({ error: "Story summary has already been reviewed." }); }
            const reviewedAt = new Date().toISOString();
            evidence.review = { status: decision, reviewedAt, reviewedBy: request.admin.username };
            evidence.verificationStatus = decision;
            database.prepare("UPDATE movie_stories SET evidence_json=?,story_status=?,updated_at=? WHERE id=?")
                .run(JSON.stringify(evidence), decision === "verified" ? "VERIFIED_STORY" : "NEEDS_REVIEW", reviewedAt, story.id);
            database.exec("COMMIT");
            response.json({ reviewed: true, decision, reviewedAt });
        } catch (error) { try { database.exec("ROLLBACK"); } catch {} throw error; }
    });

    createHomepageSettingsRoutes(app, {
        sameOrigin,
        requireAdmin,
        storageDirectory: path.join(__dirname, "data"),
        assetsDirectory: path.join(root, "assets")
    });
    createAdminAccountRoutes(app, { database, sameOrigin, requireAdmin, requireOwner });
    app.get("/api/admin/audit-logs", requireAdmin, requirePermission("audit.read"), (request, response) => {
        const requestedLimit = Number.parseInt(request.query.limit, 10);
        const limit = Number.isInteger(requestedLimit) ? Math.min(Math.max(requestedLimit, 1), 100) : 50;
        const requestedBefore = Number.parseInt(request.query.before, 10);
        const before = Number.isSafeInteger(requestedBefore) && requestedBefore > 0 ? requestedBefore : null;
        const rows = before
            ? database.prepare(`
                SELECT id, actor_username AS actor, actor_role AS role, action,
                    target_type AS targetType, target_id AS targetId, outcome,
                    details_json AS detailsJson, created_at AS createdAt
                FROM admin_audit_log WHERE id < ? ORDER BY id DESC LIMIT ?
            `).all(before, limit)
            : database.prepare(`
                SELECT id, actor_username AS actor, actor_role AS role, action,
                    target_type AS targetType, target_id AS targetId, outcome,
                    details_json AS detailsJson, created_at AS createdAt
                FROM admin_audit_log ORDER BY id DESC LIMIT ?
            `).all(limit);
        const entries = rows.map((row) => {
            let details = {};
            try { details = JSON.parse(row.detailsJson || "{}"); } catch {}
            return {
                id: row.id,
                actor: row.actor,
                role: row.role,
                action: row.action,
                targetType: row.targetType,
                targetId: row.targetId,
                outcome: row.outcome,
                details,
                createdAt: row.createdAt
            };
        });
        response.set("Cache-Control", "no-store").json({ entries });
    });
    app.post("/api/admin/login", sameOrigin, rateLimitLogin, (request, response) => {
        if (!adminReady()) {
            response.status(503).json({
                error: "Ba a saita ADMIN_USERNAME, kalmar sirri mai ƙarfi, da SESSION_SECRET ba."
            });
            return;
        }
        const username = typeof request.body?.username === "string" ? request.body.username : "";
        const password = typeof request.body?.password === "string" ? request.body.password : "";
        const isOwner = safeEqualText(username, process.env.ADMIN_USERNAME) &&
            safeEqualText(password, process.env.ADMIN_PASSWORD);
        const account = isOwner ? null : loadAdminAccount(username);
        const isManagedAdmin = Boolean(account && !account.is_suspended &&
            verifyAdminPassword(password, account.password_salt, account.password_hash));
        if (!isOwner && !isManagedAdmin) {
            recordAdminAudit(database, {
                actor: { username: "unknown", role: "system" },
                action: "admin-login",
                targetType: "session",
                outcome: "failure"
            });
            response.status(401).json({ error: "Sunan mai amfani ko kalmar sirri ba daidai ba ce." });
            return;
        }
        // A verified login clears only this client's failed-attempt counter.
        const rateLimitKey = request.ip || request.socket.remoteAddress || "unknown";
        rateLimits.delete(rateLimitKey);
        if (isCrossSiteAppRequest(request)) {
            const session = nativeAdminSessions.issue(username, isManagedAdmin
                ? { accountId: account.id, sessionVersion: account.session_version }
                : { role: "owner" });
            recordAdminAudit(database, {
                actor: { id: isManagedAdmin ? account.id : "configured-owner", username, role: isManagedAdmin ? "admin" : "owner" },
                action: "admin-login",
                targetType: "session",
                outcome: "success",
                details: { client: "native" }
            });
            response.json({
                authenticated: true,
                accessToken: session.token,
                expiresAt: session.expiresAt
            });
            return;
        }
        if (isManagedAdmin) {
            const sessionId = crypto.randomBytes(32).toString("base64url");
            const expiresAt = Date.now() + 8 * 60 * 60 * 1000;
            database.prepare(`
                INSERT INTO admin_sessions (
                    id, admin_id, token_hash, session_version, created_at, expires_at
                ) VALUES (?, ?, ?, ?, ?, ?)
            `).run(
                crypto.randomUUID(),
                account.id,
                adminSessionDigest(sessionId),
                account.session_version,
                new Date().toISOString(),
                new Date(expiresAt).toISOString()
            );
            setSessionCookie(response, createSessionToken(username, {
                sessionId,
                sessionVersion: account.session_version,
                expiresAt
            }), request);
        } else {
            setSessionCookie(response, createSessionToken(username), request);
        }
        recordAdminAudit(database, {
            actor: { id: isManagedAdmin ? account.id : "configured-owner", username, role: isManagedAdmin ? "admin" : "owner" },
            action: "admin-login",
            targetType: "session",
            outcome: "success",
            details: { client: "web" }
        });
        response.json({ authenticated: true });
    });

    app.get("/api/admin/me", requireAdmin, (request, response) => {
        response.set("Cache-Control", "no-store").json({
            authenticated: true,
            username: request.admin.username,
            role: request.admin.role,
            permissions: request.admin.permissions,
            owner: request.admin.role === "owner"
        });
    });

    app.get("/api/admin/overview", requireAdmin, async (request, response) => {
        try {
            if (Date.now() - mediaToolsHealthCache.checkedAt >= 30000) {
                const tools = await checkMediaTools();
                mediaToolsHealthCache = {
                    checkedAt: Date.now(),
                    ready: tools.length > 0 && tools.every((tool) => tool.available)
                };
            }
            const databaseCheck = database.prepare("PRAGMA quick_check").get();
            const jobRows = database.prepare(`
                SELECT status, COUNT(*) AS count FROM processing_jobs GROUP BY status
            `).all();
            const jobsByStatus = Object.fromEntries(jobRows.map((row) => [row.status, row.count]));
            const stats = {
                users: database.prepare("SELECT COUNT(*) AS count FROM users").get().count,
                suspendedUsers: database.prepare("SELECT COUNT(*) AS count FROM users WHERE is_suspended = 1").get().count,
                admins: database.prepare("SELECT COUNT(*) AS count FROM admin_accounts WHERE is_suspended = 0").get().count,
                movies: database.prepare("SELECT COUNT(*) AS count FROM movies").get().count,
                studios: database.prepare("SELECT COUNT(*) AS count FROM studios").get().count,
                merlinEpisodes: database.prepare("SELECT COUNT(*) AS count FROM merlin_episodes").get().count,
                fingerprints: database.prepare("SELECT COUNT(*) AS count FROM fingerprints").get().count,
                openReports: database.prepare("SELECT COUNT(*) AS count FROM reports WHERE status = 'open'").get().count,
                jobsByStatus
            };
            const failedJobs = jobsByStatus.failed || 0;
            const unconfirmedMovies = database.prepare(
                "SELECT COUNT(*) AS count FROM movies WHERE permission_confirmed = 0"
            ).get().count;
            const alerts = [];
            if (stats.openReports > 0) alerts.push({ type: "moderation", count: stats.openReports, message: "Community reports need review." });
            if (failedJobs > 0) alerts.push({ type: "processing", count: failedJobs, message: "Media processing jobs have failed." });
            if (unconfirmedMovies > 0) alerts.push({ type: "permissions", count: unconfirmedMovies, message: "Movies are awaiting usage-permission confirmation." });
            response.set("Cache-Control", "no-store").json({
                generatedAt: new Date().toISOString(),
                health: {
                    server: "healthy",
                    database: databaseCheck?.quick_check === "ok" ? "healthy" : "attention",
                    recognition: mediaToolsHealthCache.ready ? "ready" : "requires-media-tools"
                },
                stats,
                alerts
            });
        } catch {
            response.status(503).json({ error: "The Admin overview could not read the current application status." });
        }
    });

    app.post("/api/admin/logout", sameOrigin, requireAdmin, (request, response) => {
        const bearer = /^Bearer ([A-Za-z0-9_-]{43})$/.exec(request.get("authorization") || "");
        if (bearer) {
            nativeAdminSessions.revoke(bearer[1]);
        } else {
            if (request.admin.sessionId && request.admin.role === "admin") {
                database.prepare(`
                    UPDATE admin_sessions SET revoked_at = ?
                    WHERE token_hash = ? AND revoked_at IS NULL
                `).run(new Date().toISOString(), adminSessionDigest(request.admin.sessionId));
            }
            const secure = process.env.NODE_ENV === "production" ? "; Secure" : "";
            response.setHeader("Set-Cookie", `hf_admin=; Path=/api; HttpOnly; SameSite=Strict${secure}; Max-Age=0`);
        }
        response.json({ authenticated: false });
    });

    app.get("/api/admin/studios", requireAdmin, (request, response) => {
        response.json({
            studios: database.prepare("SELECT * FROM studios ORDER BY name").all()
        });
    });

    app.post("/api/admin/studios", sameOrigin, requireAdmin, (request, response) => {
        const name = typeof request.body?.name === "string" ? request.body.name.trim() : "";
        const permissionStatus = request.body?.permissionStatus;
        if (!name || name.length > 200 ||
            !["unverified", "pending", "verified", "not-authorized"].includes(permissionStatus)) {
            response.status(400).json({ error: "Sunan studio ko matsayin izini bai inganta ba." });
            return;
        }
        const links = Array.isArray(request.body.authorizedLinks)
            ? request.body.authorizedLinks.filter((link) => typeof link === "string" && link.length <= 2048).slice(0, 20)
            : [];
        const id = crypto.randomUUID();
        try {
            database.prepare(`
                INSERT INTO studios (id, name, permission_status, authorized_links_json, created_at)
                VALUES (?, ?, ?, ?, ?)
            `).run(id, name, permissionStatus, JSON.stringify(links), new Date().toISOString());
        } catch (error) {
            if (String(error.message).includes("UNIQUE")) {
                response.status(409).json({ error: "An riga an yi rijistar wannan studio." });
                return;
            }
            throw error;
        }
        response.status(201).json({ studio: { id, name, permissionStatus, authorizedLinks: links } });
    });

    app.get("/api/admin/movies", requireAdmin, (request, response) => {
        const movies = movieQuery(`
            SELECT m.*, (SELECT status FROM processing_jobs WHERE movie_id = m.id
                ORDER BY created_at DESC LIMIT 1) AS processing_status
            FROM movies m ORDER BY m.created_at DESC
        `);
        response.json({ movies });
    });

    app.patch("/api/admin/movies/:id", sameOrigin, requireAdmin, (request, response) => {
        const movie = database.prepare("SELECT id FROM movies WHERE id = ?").get(request.params.id);
        if (!movie) {
            response.status(404).json({ error: "Ba a sami fim ɗin ba." });
            return;
        }
        const body = request.body || {};
        const title = typeof body.title === "string" ? body.title.trim() : "";
        const hausaTitle = typeof body.hausaTitle === "string" ? body.hausaTitle.trim() : "";
        const language = typeof body.language === "string" ? body.language.trim() : "";
        const actors = Array.isArray(body.actors) ? body.actors : [];
        const studio = typeof body.studio === "string" ? body.studio.trim() : "";
        const country = typeof body.country === "string" ? body.country.trim() : "";
        const description = typeof body.description === "string" ? body.description.trim() : "";
        const year = body.year === null || body.year === "" ? null : Number(body.year);
        const categories = Array.isArray(body.categories) ? body.categories : [];
        const episodes = Array.isArray(body.episodes) ? body.episodes : [];
        const validEpisodes = episodes.length <= 20 && episodes.every((episode) =>
            episode && Number.isInteger(episode.seasonNumber) && episode.seasonNumber >= 1 &&
            episode.seasonNumber <= 999 && Number.isInteger(episode.episodeNumber) &&
            episode.episodeNumber >= 1 && episode.episodeNumber <= 999
        );
        if (!title || title.length > 200 || hausaTitle.length > 200 || language.length > 100 ||
            actors.length > 100 || actors.some((actor) => typeof actor !== "string" || actor.trim().length > 120) ||
            !studio || studio.length > 200 ||
            country.length > 100 || description.length > 5000 ||
            (year !== null && (!Number.isInteger(year) || year < 1888 || year > 2100)) ||
            categories.length > 20 || categories.some((item) => typeof item !== "string" || item.length > 80) ||
            !validEpisodes) {
            response.status(400).json({ error: "Duba taken fim, studio, shekarar fitarwa, rukuni, da bayanan season/episode." });
            return;
        }
        database.prepare(`
            UPDATE movies SET title = ?, original_title = ?, hausa_title = ?, language = ?, actors_json = ?,
                description = ?, country = ?, year = ?, studio = ?, categories_json = ?, episodes_json = ?, updated_at = ?
            WHERE id = ?
        `).run(
            title, title, hausaTitle, language,
            JSON.stringify(actors.map((actor) => actor.trim()).filter(Boolean)),
            description, country, year, studio,
            JSON.stringify(categories.map((item) => item.trim()).filter(Boolean)),
            JSON.stringify(episodes), new Date().toISOString(), request.params.id
        );
        addStudioIfMissing(studio);
        response.json({ updated: true });
    });

    app.delete("/api/admin/movies/:id", sameOrigin, requireAdmin, (request, response) => {
        const movie = database.prepare(`
            SELECT id, movie_path, poster_filename FROM movies WHERE id = ?
        `).get(request.params.id);
        if (!movie) {
            response.status(404).json({ error: "Ba a sami fim ɗin ba." });
            return;
        }
        const activeJob = database.prepare(`
            SELECT 1 AS active FROM processing_jobs
            WHERE movie_id = ? AND status IN ('waiting', 'processing')
        `).get(movie.id);
        if (activeJob) {
            response.status(409).json({ error: "Dakatar da aikin fingerprint ko jira ya ƙare kafin a cire wannan fim." });
            return;
        }

        const managedMoviePath = movie.movie_path && [movieUploads, merlinMovieUploads]
            .some((directory) => isWithinDirectory(path.resolve(movie.movie_path), directory))
            ? path.resolve(movie.movie_path)
            : null;
        const managedPosterPath = movie.poster_filename
            ? path.resolve(posterUploads, path.basename(movie.poster_filename))
            : null;
        database.exec("BEGIN IMMEDIATE");
        try {
            database.prepare("DELETE FROM merlin_movie_uploads WHERE movie_id = ?").run(movie.id);
            database.prepare("DELETE FROM fingerprints WHERE movie_id = ?").run(movie.id);
            database.prepare("DELETE FROM segments WHERE movie_id = ?").run(movie.id);
            database.prepare("DELETE FROM processing_jobs WHERE movie_id = ?").run(movie.id);
            database.prepare(`
                UPDATE merlin_episodes SET video_filename = NULL, video_mime_type = NULL,
                    updated_at = ? WHERE video_filename = ?
            `).run(new Date().toISOString(), managedMoviePath ? path.basename(managedMoviePath) : "");
            database.prepare("DELETE FROM movies WHERE id = ?").run(movie.id);
            database.exec("COMMIT");
        } catch (error) {
            database.exec("ROLLBACK");
            throw error;
        }
        if (managedMoviePath) {
            fs.rmSync(managedMoviePath, { force: true });
            fs.rmSync(`${managedMoviePath}.chrome.mp4`, { force: true });
        }
        if (managedPosterPath && path.dirname(managedPosterPath) === posterUploads) {
            fs.rmSync(managedPosterPath, { force: true });
        }
        response.json({ deleted: true });
    });

    app.get("/api/admin/merlin", requireAdmin, (request, response) => {
        const episodes = database.prepare(`
            SELECT episode_number, title, description, video_filename, poster_filename,
                updated_at
            FROM merlin_episodes ORDER BY episode_number
        `).all().map((row) => ({
            ...merlinEpisodePayload(row),
            updatedAt: row.updated_at
        }));
        response.json({ episodes });
    });

    app.put("/api/admin/merlin/:episode", sameOrigin, requireAdmin, merlinEpisodeNumber,
        merlinVideoUpload.single("video"), (request, response) => {
            const episodeNumber = request.merlinEpisodeNumber;
            const existing = database.prepare(`
                SELECT * FROM merlin_episodes WHERE episode_number = ?
            `).get(episodeNumber);
            const videoFile = request.file;
            const title = typeof request.body.title === "string"
                ? request.body.title.trim()
                : existing?.title;
            const description = typeof request.body.description === "string"
                ? request.body.description.trim()
                : existing?.description;
            if (!existing || !title || title.length > 200 ||
                typeof description !== "string" || description.length > 5000) {
                removeUploadedFiles({ video: videoFile ? [videoFile] : [] });
                response.status(existing ? 400 : 404).json({
                    error: existing
                        ? "Sunan episode ko bayaninsa bai inganta ba."
                        : "Ba a sami wannan episode na Merlin ba."
                });
                return;
            }

            const videoFilename = videoFile?.filename || existing.video_filename;
            const videoMimeType = videoFile ? merlinFileMimeType(videoFile) : existing.video_mime_type;
            try {
                database.prepare(`
                    UPDATE merlin_episodes SET title = ?, description = ?, video_filename = ?,
                        video_mime_type = ?, updated_at = ?
                    WHERE episode_number = ?
                `).run(
                    title, description, videoFilename, videoMimeType,
                    new Date().toISOString(), episodeNumber
                );
            } catch (error) {
                removeUploadedFiles({ video: videoFile ? [videoFile] : [] });
                throw error;
            }

            if (videoFile && existing.video_filename) removeMerlinFile(existing.video_filename);
            response.json({
                episode: merlinEpisodePayload({
                    episode_number: episodeNumber,
                    title,
                    description,
                    video_filename: videoFilename,
                    poster_filename: existing.poster_filename
                })
            });
        });

    app.put("/api/admin/merlin/:episode/poster", sameOrigin, requireAdmin, merlinEpisodeNumber,
        merlinPosterUpload.single("poster"), (request, response) => {
            const existing = database.prepare(`
                SELECT * FROM merlin_episodes WHERE episode_number = ?
            `).get(request.merlinEpisodeNumber);
            if (!existing) {
                if (request.file) removeMerlinFile(request.file.filename);
                response.status(404).json({ error: "Ba a sami wannan episode na Merlin ba." });
                return;
            }
            if (!request.file) {
                response.status(400).json({ error: "Zaɓi poster na wannan episode." });
                return;
            }
            try {
                database.prepare(`
                    UPDATE merlin_episodes SET poster_filename = ?, poster_mime_type = ?,
                        updated_at = ? WHERE episode_number = ?
                `).run(
                    request.file.filename, request.file.mimetype,
                    new Date().toISOString(), request.merlinEpisodeNumber
                );
            } catch (error) {
                removeMerlinFile(request.file.filename);
                throw error;
            }
            if (existing.poster_filename) removeMerlinFile(existing.poster_filename);
            response.json({
                episode: merlinEpisodePayload({
                    ...existing,
                    poster_filename: request.file.filename
                })
            });
        });

    app.delete("/api/admin/merlin/:episode/video", sameOrigin, requireAdmin, merlinEpisodeNumber,
        (request, response) => {
            const episode = database.prepare(`
                SELECT video_filename FROM merlin_episodes WHERE episode_number = ?
            `).get(request.merlinEpisodeNumber);
            if (!episode?.video_filename) {
                response.status(404).json({ error: "Babu bidiyon da za a cire daga wannan slot." });
                return;
            }
            database.prepare(`
                UPDATE merlin_episodes SET video_filename = NULL, video_mime_type = NULL,
                    updated_at = ? WHERE episode_number = ?
            `).run(new Date().toISOString(), request.merlinEpisodeNumber);
            removeMerlinFile(episode.video_filename);
            response.json({ episodeNumber: request.merlinEpisodeNumber, hasVideo: false });
        });

    app.post("/api/admin/movies/:id/permission", sameOrigin, requireAdmin, (request, response) => {
        if (request.body?.permissionConfirmed !== true) {
            response.status(400).json({ error: "Dole ne a tabbatar da izinin wannan kayan fim." });
            return;
        }
        const movie = database.prepare(`
            SELECT id, title, studio, permission_confirmed AS permissionConfirmed
            FROM movies WHERE id = ?
        `).get(request.params.id);
        if (!movie) {
            response.status(404).json({ error: "Ba a sami fim ɗin ba." });
            return;
        }
        const now = new Date().toISOString();
        database.prepare(`
            UPDATE movies
            SET permission_confirmed = 1,
                review_status = 'approved',
                reviewed_by = ?,
                reviewed_at = ?,
                updated_at = ?
            WHERE id = ?
        `).run(request.admin.username, now, now, request.params.id);
        if (!movie.permissionConfirmed) {
            notifyStudioFollowers(movie.studio, movie.id, movie.title);
        }
        const job = database.prepare(`
            SELECT id FROM processing_jobs
            WHERE movie_id = ? AND status = 'waiting'
        `).get(movie.id);
        if (job) enqueueJob(job.id);
        response.json({ permissionConfirmed: true, reviewStatus: "approved" });
    });

    app.post("/api/admin/merlin-movies", sameOrigin, requireAdmin,
        merlinMovieUpload.single("movie"), async (request, response, next) => {
            const file = request.file;
            if (!file) {
                response.status(400).json({ error: "Zaɓi bidiyon Merlin da za a loda." });
                return;
            }

            let registered = false;
            try {
                const episodeNumber = Number(request.body.episodeNumber);
                const seasonNumber = Number(request.body.seasonNumber || 1);
                const studio = typeof request.body.studio === "string" ? request.body.studio.trim() : "";
                const language = typeof request.body.language === "string" ? request.body.language.trim() : "";
                const actors = typeof request.body.actors === "string"
                    ? request.body.actors.split(",").map((item) => item.trim()).filter(Boolean).slice(0, 100)
                    : [];
                const year = request.body.year ? Number(request.body.year) : null;
                const permissionConfirmed = request.body.permissionConfirmed === "true";
                const filenameEpisode = merlinMovieEpisodeFromFilename(file.originalname);
                if (!Number.isInteger(episodeNumber) || episodeNumber < 1 || episodeNumber > 10 ||
                    !Number.isInteger(seasonNumber) || seasonNumber < 1 || seasonNumber > 999 ||
                    filenameEpisode !== episodeNumber ||
                    !studio || studio.length > 200 || language.length > 100 ||
                    actors.some((actor) => actor.length > 120) ||
                    (year !== null && (!Number.isInteger(year) || year < 1888 || year > 2100)) ||
                    !permissionConfirmed) {
                    response.status(400).json({
                        error: "Duba lambar episode (1–10), season, studio, shekara, sunan fayil, da tabbatar da izinin amfani."
                    });
                    return;
                }

                const sha256 = await hashFileSha256(file.path);
                const movieTitle = `Merlin Season ${String(seasonNumber).padStart(2, "0")} Episode ${String(episodeNumber).padStart(2, "0")}`;
                const hausaTitle = `Merlin Kashi ${String(episodeNumber).padStart(2, "0")}`;
                const now = new Date().toISOString();
                const movieId = crypto.randomUUID();
                const jobId = crypto.randomUUID();

                database.exec("BEGIN IMMEDIATE");
                let transactionOpen = true;
                try {
                    const priorEpisode = database.prepare(`
                        SELECT m.id, m.title, j.id AS job_id, j.status
                        FROM merlin_movie_uploads u
                        JOIN movies m ON m.id = u.movie_id
                        LEFT JOIN processing_jobs j ON j.movie_id = m.id
                        WHERE u.sha256 = ? OR (u.season_number = ? AND u.episode_number = ?)
                        LIMIT 1
                    `).get(sha256, seasonNumber, episodeNumber);
                    const priorMovie = priorEpisode || database.prepare(`
                        SELECT id, title FROM movies
                        WHERE title = ? COLLATE NOCASE AND studio = ? COLLATE NOCASE
                        LIMIT 1
                    `).get(movieTitle, studio);
                    if (priorMovie) {
                        database.exec("ROLLBACK");
                        transactionOpen = false;
                        fs.rmSync(file.path, { force: true });
                        response.status(409).json({
                            error: `An riga akwai rikodin ${priorMovie.title}; ba a ƙara kwafi ba.`,
                            movieId: priorMovie.id,
                            jobId: priorMovie.job_id || null,
                            status: priorMovie.status || null
                        });
                        return;
                    }

                    const slot = database.prepare(`
                        SELECT poster_filename, video_filename FROM merlin_episodes
                        WHERE episode_number = ?
                    `).get(episodeNumber);
                    if (!slot) throw new Error(`Merlin episode ${episodeNumber} does not exist.`);
                    if (slot.video_filename) {
                        database.exec("ROLLBACK");
                        transactionOpen = false;
                        fs.rmSync(file.path, { force: true });
                        response.status(409).json({
                            error: `Merlin Episode ${String(episodeNumber).padStart(2, "0")} already has a slot video; it was left unchanged.`
                        });
                        return;
                    }
                    database.prepare(`
                        INSERT INTO movies (
                            id, title, original_title, hausa_title, language, actors_json, year, studio,
                            categories_json, episodes_json, movie_path, poster_path,
                            permission_confirmed, created_at, updated_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
                    `).run(
                        movieId,
                        movieTitle,
                        movieTitle,
                        hausaTitle,
                        language,
                        JSON.stringify(actors),
                        year,
                        studio,
                        JSON.stringify(["TV Series", "Hausa Dubbed"]),
                        JSON.stringify([{ seasonNumber, episodeNumber }]),
                        file.path,
                        slot?.poster_filename ? `/api/merlin/${episodeNumber}/poster` : null,
                        now,
                        now
                    );
                    database.prepare(`
                        INSERT INTO merlin_movie_uploads (
                            movie_id, season_number, episode_number, sha256, created_at
                        ) VALUES (?, ?, ?, ?, ?)
                    `).run(movieId, seasonNumber, episodeNumber, sha256, now);
                    addStudioIfMissing(studio);
                    database.prepare(`
                        INSERT INTO processing_jobs (id, movie_id, status, created_at, updated_at)
                        VALUES (?, ?, 'waiting', ?, ?)
                    `).run(jobId, movieId, now, now);
                    registerMerlinEpisodeVideo(
                        episodeNumber,
                        path.basename(file.filename),
                        merlinFileMimeType(file),
                        now
                    );
                    database.exec("COMMIT");
                    transactionOpen = false;
                    registered = true;
                } catch (error) {
                    if (transactionOpen) database.exec("ROLLBACK");
                    throw error;
                }

                notifyStudioFollowers(studio, movieId, movieTitle);
                enqueueJob(jobId);
                response.status(202).json({
                    movieId,
                    jobId,
                    title: movieTitle,
                    episodeNumber,
                    seasonNumber,
                    uploadStatus: "completed",
                    fingerprintStatus: "waiting"
                });
            } catch (error) {
                if (!registered) fs.rmSync(file.path, { force: true });
                next(error);
            }
        });

    app.post("/api/admin/movies", sameOrigin, requireAdmin, movieUpload.fields([
        { name: "movie", maxCount: 1 },
        { name: "poster", maxCount: 1 }
    ]), (request, response) => {
        const uploaded = request.files || {};
        const movieFile = uploaded.movie?.[0];
        const posterFile = uploaded.poster?.[0];
        const title = typeof request.body.title === "string" ? request.body.title.trim() : "";
        const hausaTitle = typeof request.body.hausaTitle === "string" ? request.body.hausaTitle.trim() : "";
        const language = typeof request.body.language === "string" ? request.body.language.trim() : "";
        const actors = typeof request.body.actors === "string"
            ? request.body.actors.split(",").map((item) => item.trim()).filter(Boolean).slice(0, 100)
            : [];
        const studio = typeof request.body.studio === "string" ? request.body.studio.trim() : "";
        const country = typeof request.body.country === "string" ? request.body.country.trim() : "";
        const description = typeof request.body.description === "string" ? request.body.description.trim() : "";
        const year = request.body.year ? Number(request.body.year) : null;
        const seasonNumber = request.body.seasonNumber ? Number(request.body.seasonNumber) : null;
        const episodeNumber = request.body.episodeNumber ? Number(request.body.episodeNumber) : null;
        const permissionConfirmed = request.body.permissionConfirmed === "true";
        const categories = typeof request.body.categories === "string"
            ? request.body.categories.split(",").map((item) => item.trim()).filter(Boolean).slice(0, 20)
            : [];
        if (!movieFile || !title || title.length > 200 ||
            hausaTitle.length > 200 || language.length > 100 || actors.some((actor) => actor.length > 120) ||
            !studio || studio.length > 200 ||
            country.length > 100 || description.length > 5000 ||
            (year !== null && (!Number.isInteger(year) || year < 1888 || year > 2100)) ||
            (seasonNumber !== null && (!Number.isInteger(seasonNumber) || seasonNumber < 1 || seasonNumber > 999)) ||
            (episodeNumber !== null && (!Number.isInteger(episodeNumber) || episodeNumber < 1 || episodeNumber > 999)) ||
            !permissionConfirmed) {
            removeUploadedFiles(uploaded);
            response.status(400).json({
                error: "Ana buƙatar fayil ɗin fim, suna, studio, da tabbatar da izinin sarrafa fim ɗin. Season ko episode dole su zama lamba daga 1 zuwa 999."
            });
            return;
        }

        const episodes = seasonNumber !== null || episodeNumber !== null
            ? [{ seasonNumber, episodeNumber }]
            : [];
        const movieId = crypto.randomUUID();
        const jobId = crypto.randomUUID();
        const now = new Date().toISOString();
        try {
            database.exec("BEGIN IMMEDIATE");
            const duplicate = database.prepare(`
                SELECT id FROM movies
                WHERE title = ? COLLATE NOCASE
                    AND studio = ? COLLATE NOCASE
                    AND year IS ?
                LIMIT 1
            `).get(title, studio, year);
            if (duplicate) {
                database.exec("ROLLBACK");
                removeUploadedFiles(uploaded);
                response.status(409).json({
                    error: "An riga wannan fim ɗin tare da wannan studio da shekara. Ba a ƙirƙiri wani sabon rikodi ba."
                });
                return;
            }
            database.prepare(`
                INSERT INTO movies (
                    id, title, original_title, hausa_title, language, actors_json, description, country, year, studio,
                    categories_json, episodes_json, movie_path, poster_path, poster_filename,
                    permission_confirmed, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
            `).run(
                movieId, title, title, hausaTitle, language, JSON.stringify(actors), description, country, year, studio,
                JSON.stringify(categories), JSON.stringify(episodes), movieFile.path,
                posterFile ? `/uploads/posters/${encodeURIComponent(posterFile.filename)}` : null,
                posterFile?.filename || null, now, now
            );
            addStudioIfMissing(studio);
            database.prepare(`
                INSERT INTO processing_jobs (id, movie_id, status, created_at, updated_at)
                VALUES (?, ?, 'waiting', ?, ?)
            `).run(jobId, movieId, now, now);
            database.exec("COMMIT");
        } catch (error) {
            database.exec("ROLLBACK");
            removeUploadedFiles(uploaded);
            throw error;
        }
        notifyStudioFollowers(studio, movieId, title);
        enqueueJob(jobId);
        response.status(202).json({ movieId, jobId, status: "waiting" });
    });

    const bulkUploadPreflight = (request, response, next) => {
            const batchLimit = 25 * 1024 * 1024 * 1024;
            const reserveBytes = 5 * 1024 * 1024 * 1024;
            const contentLength = Number(request.get("content-length"));
            if (!Number.isSafeInteger(contentLength) || contentLength <= 0) {
                response.status(411).json({
                    error: "Server na bukatar sanin girman batch kafin upload."
                });
                return;
            }
            if (contentLength > batchLimit) {
                response.status(413).json({
                    error: "Batch ya wuce iyakar 25 GB."
                });
                return;
            }
            try {
                const disk = fs.statfsSync(movieUploads);
                const availableBytes = disk.bavail * disk.bsize;
                if (availableBytes < contentLength + reserveBytes) {
                    response.status(507).json({
                        error: "Sararin disk bai isa ba. Ana bukatar a bar aƙalla 5 GB a drive."
                    });
                    return;
                }
            } catch (error) {
                console.error("Bulk disk preflight failed.");
                response.status(503).json({
                    error: "An kasa tabbatar da sararin disk. Ba a fara upload ba."
                });
                return;
            }
            next();
    };

    function resolveUploaderStudio(request, response, next) {
        const studioId = request.params.studioId;
        const studio = database.prepare(
            "SELECT id, name FROM studios WHERE id = ?"
        ).get(studioId);

        if (!studio) {
            response.status(404).json({ error: "Ba a sami wannan studio ba." });
            return;
        }

        const permission = database.prepare(`
            SELECT 1 FROM user_studio_upload_permissions
            WHERE user_id = ? AND studio_id = ?
        `).get(request.user.id, studio.id);

        if (!permission) {
            response.status(403).json({
                error: "Ba a ba ka izinin upload a wannan studio ba."
            });
            return;
        }

        request.uploaderStudioName = studio.name;
        next();
    }

    async function handleBulkMovieUpload(request, response) {
            const files = request.files || [];
            const studio = request.uploaderStudioName ||
                (typeof request.body.studio === "string"
                    ? request.body.studio.trim()
                    : "");
            const language = typeof request.body.language === "string"
                ? request.body.language.trim()
                : "Hausa";
            const country = typeof request.body.country === "string"
                ? request.body.country.trim()
                : "";
            const year = request.body.year
                ? Number(request.body.year)
                : null;
            const permissionConfirmed = request.body.permissionConfirmed === "true";
            const results = [];
            if (!files.length || files.length > 100 ||
                !studio || studio.length > 200 ||
                language.length > 100 ||
                country.length > 100 ||
                (year !== null &&
                    (!Number.isInteger(year) || year < 1888 || year > 2100)) ||
                !permissionConfirmed) {
                removeUploadedFiles({ movies: files });
                return response.status(400).json({
                    error: "A buƙaci bidiyoyi, studio, da tabbatar da izinin sarrafa fina-finai."
                });
            }
            const actors = typeof request.body.actors === "string"
                ? request.body.actors.split(",")
                    .map((item) => item.trim())
                    .filter(Boolean)
                    .slice(0, 100)
                : [];
            const categories = typeof request.body.categories === "string"
                ? request.body.categories.split(",")
                    .map((item) => item.trim())
                    .filter(Boolean)
                    .slice(0, 20)
                : [];
            const concurrency = 3;
            let nextIndex = 0;
            async function processFile(file) {
                const originalName = path.basename(file.originalname || file.filename);
                const title = path.basename(
                    originalName,
                    path.extname(originalName)
                ).trim();
                let posterPath = null;
                let posterFilename = null;
                let transactionStarted = false;
                let committed = false;
                try {
                    if (!title || title.length > 200) {
                        throw new Error("Sunan fim daga sunan fayil bai dace ba.");
                    }
                    const metadata = await probeMedia(file.path);
                    posterFilename = `${crypto.randomUUID()}.jpg`;
                    posterPath = path.join(posterUploads, posterFilename);
                    await generateMoviePoster(
                        file.path,
                        posterPath,
                        metadata.duration
                    );
                    const movieId = crypto.randomUUID();
                    const jobId = crypto.randomUUID();
                    const now = new Date().toISOString();
                    database.exec("BEGIN IMMEDIATE");
                    transactionStarted = true;
                    const duplicate = database.prepare(`
                        SELECT id FROM movies
                        WHERE title = ? COLLATE NOCASE
                            AND studio = ? COLLATE NOCASE
                            AND year IS ?
                        LIMIT 1
                    `).get(title, studio, year);
                    if (duplicate) {
                        database.exec("ROLLBACK");
                        transactionStarted = false;
                        removeUploadedFiles({ movies: [file] });
                        fs.rmSync(posterPath, { force: true });
                        return {
                            filename: originalName,
                            title,
                            status: "duplicate",
                            error: "Wannan fim yana cikin wannan studio da wannan shekara."
                        };
                    }
                    database.prepare(`
                        INSERT INTO movies (
                            id, title, original_title, hausa_title, language,
                            actors_json, description, country, year, studio,
                            categories_json, episodes_json, movie_path,
                            poster_path, poster_filename, permission_confirmed,
                            created_at, updated_at
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
                    `).run(
                        movieId,
                        title,
                        title,
                        "",
                        language,
                        JSON.stringify(actors),
                        "",
                        country,
                        year,
                        studio,
                        JSON.stringify(categories),
                        JSON.stringify([]),
                        file.path,
                        `/uploads/posters/${encodeURIComponent(posterFilename)}`,
                        posterFilename,
                        now,
                        now
                    );
                    addStudioIfMissing(studio);
                    database.prepare(`
                        INSERT INTO processing_jobs (
                            id, movie_id, status, created_at, updated_at
                        ) VALUES (?, ?, 'waiting', ?, ?)
                    `).run(jobId, movieId, now, now);
                    database.exec("COMMIT");
                    transactionStarted = false;
                    committed = true;
                    try {
                        notifyStudioFollowers(studio, movieId, title);
                    } catch (error) {
                        console.error("Studio notification dispatch failed.");
                    }
                    try {
                        enqueueJob(jobId);
                    } catch (error) {
                        console.error("Fingerprint job enqueue failed.");
                    }
                    return {
                        filename: originalName,
                        title,
                        movieId,
                        jobId,
                        status: "waiting",
                        poster: true
                    };
                } catch (error) {
                    if (transactionStarted) {
                        try {
                            database.exec("ROLLBACK");
                        } catch (rollbackError) {
                            console.error("Bulk upload rollback failed.");
                        }
                    }
                    if (!committed) {
                        removeUploadedFiles({ movies: [file] });
                        if (posterPath) {
                            fs.rmSync(posterPath, { force: true });
                        }
                    }
                    return {
                        filename: originalName,
                        title,
                        status: "failed",
                        error: error.message || "An samu matsala yayin sarrafa fim."
                    };
                }
            }
            const workers = Array.from(
                { length: Math.min(concurrency, files.length) },
                async () => {
                    while (true) {
                        const index = nextIndex++;
                        if (index >= files.length) return;
                        results[index] = await processFile(files[index]);
                    }
                }
            );
            await Promise.all(workers);
            const successful = results.filter(
                (item) => item.status === "waiting"
            ).length;
            const duplicates = results.filter(
                (item) => item.status === "duplicate"
            ).length;
            const failed = results.filter(
                (item) => item.status === "failed"
            ).length;
            response.status(202).json({
                message: "An kammala karɓar batch upload.",
                total: files.length,
                successful,
                duplicates,
                failed,
                results
            });
    }

    app.post("/api/admin/movies/bulk", sameOrigin, requireAdmin,
        bulkUploadPreflight,
        bulkMovieUpload.array("movies", 100),
        handleBulkMovieUpload
    );

    app.post(
        "/api/social/uploader/studios/:studioId/movies/bulk",
        sameOrigin,
        requireSocialUser,
        requireUploader,
        resolveUploaderStudio,
        bulkUploadPreflight,
        bulkMovieUpload.array("movies", 100),
        handleBulkMovieUpload
    );

    app.get("/api/admin/jobs", requireAdmin, (request, response) => {
        const jobs = database.prepare(`
            SELECT j.*, m.title, m.hausa_title, m.poster_path, m.has_audio,
                m.episodes_json, m.movie_path
            FROM processing_jobs j JOIN movies m ON m.id = j.movie_id
            ORDER BY j.created_at DESC
        `).all().map((job) => {
            const { episodes_json: episodesJson, movie_path: moviePath, ...publicJob } = job;
            let episodes = [];
            try {
                episodes = JSON.parse(episodesJson || "[]");
            } catch {
                episodes = [];
            }
            const episodeNumber = Number.isInteger(episodes[0]?.episodeNumber)
                ? episodes[0].episodeNumber
                : null;
            const uploadStatus = moviePath && fs.existsSync(moviePath) ? "completed" : "failed";
            if (job.status !== "completed" ||
                verifyFingerprints(job.movie_id, job.total_segments, Boolean(job.has_audio))) {
                return { ...publicJob, episode_number: episodeNumber, upload_status: uploadStatus };
            }
            return {
                ...publicJob,
                episode_number: episodeNumber,
                upload_status: uploadStatus,
                status: "failed",
                processing_stage: "failed",
                error: job.error || "Fingerprint verification failed; this job cannot be marked completed."
            };
        });
        response.json({ jobs });
    });

    app.get("/api/admin/jobs/:id/segments", requireAdmin, (request, response) => {
        const segments = database.prepare(`
            SELECT segment_number AS segmentNumber, start_seconds AS startSeconds,
                end_seconds AS endSeconds, status, attempts, error
            FROM segments WHERE movie_id = (
                SELECT movie_id FROM processing_jobs WHERE id = ?
            ) ORDER BY segment_number
        `).all(request.params.id);
        response.json({ segments });
    });

    app.post("/api/admin/jobs/:id/pause", sameOrigin, requireAdmin, (request, response) => {
        const job = database.prepare("SELECT status FROM processing_jobs WHERE id = ?").get(request.params.id);
        if (!job) {
            response.status(404).json({ error: "Ba a sami aikin ba." });
            return;
        }
        if (job.status === "waiting") {
            database.prepare(`
                UPDATE processing_jobs SET status = 'paused', processing_stage = 'paused',
                    pause_requested = 1, updated_at = ?
                WHERE id = ?
            `).run(new Date().toISOString(), request.params.id);
        } else if (job.status === "processing") {
            database.prepare(`
                UPDATE processing_jobs SET processing_stage = 'pause requested',
                    pause_requested = 1, updated_at = ? WHERE id = ?
            `).run(new Date().toISOString(), request.params.id);
        }
        response.json({ status: job.status === "processing" ? "pause-requested" : "paused" });
    });

    app.post("/api/admin/jobs/:id/resume", sameOrigin, requireAdmin, (request, response) => {
        const job = database.prepare("SELECT id, status FROM processing_jobs WHERE id = ?").get(request.params.id);
        if (!job) {
            response.status(404).json({ error: "Ba a sami aikin ba." });
            return;
        }
        if (!retryJob(request.params.id)) {
            response.status(409).json({ error: "Aikin yana gudana ko ba a dakatar da shi ba; ba a sake saka shi a layi ba." });
            return;
        }
        response.json({ status: "waiting" });
    });

    app.post("/api/identify/image", identifyMediaRateLimit, mediaProcessingLimit,
        sampleUpload.single("sample"), async (request, response) => {
        const file = request.file;
        if (!file) {
            response.status(400).json({ error: "Zaɓi hoton da za a kwatanta." });
            return;
        }
        try {
            const image = await probeImage(file.path, { signal: request.mediaSignal });
            const expectedMime = {
                ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png",
                ".webp": "image/webp", ".bmp": "image/bmp"
            }[path.extname(file.originalname).toLowerCase()];
            if (image.mimeType !== expectedMime ||
                (file.mimetype !== "application/octet-stream" && file.mimetype !== image.mimeType)) {
                response.status(400).json({ error: "The image content does not match its file type." });
                return;
            }
            const hash = await createImageFingerprintFromFile(file.path, { signal: request.mediaSignal });
            const candidate = imageMatch(hash);
            response.json(result(candidate, IMAGE_THRESHOLD));
        } catch (error) {
            const failure = safeRecognitionFailure(error);
            if (!response.headersSent && !response.destroyed) response.status(failure.status).json({ error: failure.message });
        } finally {
            removeSample(file.path);
        }
    });

    app.post("/api/identify/audio", identifyMediaRateLimit, mediaProcessingLimit,
        sampleUpload.single("sample"), async (request, response) => {
        const file = request.file;
        if (!file) {
            response.status(400).json({ error: "Zaɓi samfurin sauti da za a kwatanta." });
            return;
        }
        try {
            const media = await probeAudio(file.path, { signal: request.mediaSignal, timeoutMs: 20000 });
            try { validateSampleDuration(media); } catch {
                response.status(400).json({ error: "Samfurin sauti ya fi minti biyu. Zaɓi ɗan gajeren ɓangare." });
                return;
            }
            const fingerprint = await require("../fingerprint/audio").createAudioFingerprint(
                file.path, 120, { signal: request.mediaSignal }
            );
            response.json(result(audioMatch(fingerprint.fingerprint), AUDIO_THRESHOLD));
        } catch (error) {
            const failure = safeRecognitionFailure(error);
            if (!response.headersSent && !response.destroyed) response.status(failure.status).json({ error: failure.message });
        } finally {
            removeSample(file.path);
        }
    });

    app.post("/api/identify/video", identifyMediaRateLimit, mediaProcessingLimit,
        sampleUpload.single("sample"), async (request, response) => {
        const file = request.file;
        if (!file) {
            response.status(400).json({ error: "Zaɓi ɗan gajeren bidiyo da za a kwatanta." });
            return;
        }
        try {
            const media = await probeMedia(file.path, { signal: request.mediaSignal, timeoutMs: 20000 });
            try { validateSampleDuration(media); } catch {
                response.status(400).json({ error: "Bidiyon nema ya fi minti biyu. Zaɓi ɗan gajeren ɓangare." });
                return;
            }
            const sample = await createSampleFingerprints(file.path, media, { signal: request.mediaSignal });
            const visual = visualVideoMatch(sample.visual);
            const audio = sample.audio ? audioMatch(sample.audio.fingerprint) : null;
            const candidate = combineVideoAndAudio(visual, audio);
            const threshold = candidate?.modality === "audio"
                ? AUDIO_THRESHOLD
                : candidate?.modality === "audio+video"
                    ? AUDIO_VIDEO_THRESHOLD
                    : VIDEO_THRESHOLD;
            response.json(result(candidate, threshold));
        } catch (error) {
            const failure = safeRecognitionFailure(error);
            if (!response.headersSent && !response.destroyed) response.status(failure.status).json({ error: failure.message });
        } finally {
            removeSample(file.path);
        }
    });

    app.get("/legacy-merlin-poster", (request, response) => {
        const poster = getSharedMerlinPoster();
        if (!poster) return response.status(404).end();
        response.type(poster.mimeType).sendFile(poster.filePath);
    });
    app.get("/manifest.webmanifest", (request, response) => {
        response.sendFile(path.join(root, "manifest.webmanifest"));
    });
    app.get("/apple-touch-icon.png", (request, response) => {
        response.sendFile(path.join(root, "assets", "apple-touch-icon.png"));
    });
    app.get("/", (request, response) => response.sendFile(path.join(root, "index.html")));
    app.get("/style.css", (request, response) => response.sendFile(path.join(root, "style.css")));
    app.get("/app.js", (request, response) => response.sendFile(path.join(root, "app.js")));
    app.get("/server-config.js", (request, response) => response.sendFile(path.join(root, "server-config.js")));
    app.get("/social.js", (request, response) => response.sendFile(path.join(root, "social.js")));
    app.get("/call-client.js", (request, response) => {
        response.type("application/javascript").sendFile(path.join(root, "call-client.js"));
    });
    app.get("/mohammad-visual-runtime.js", (request, response) => response.sendFile(path.join(root, "mohammad-visual-runtime.js")));
    app.get("/homepage-runtime.js", (request, response) => response.sendFile(path.join(root, "homepage-runtime.js")));
    app.get("/i18n.js", (request, response) => response.sendFile(path.join(root, "i18n.js")));
    app.get("/merlin-poster.html", (request, response) => response.sendFile(path.join(root, "merlin-poster.html")));
    app.get("/admin", (request, response) => response.sendFile(path.join(root, "admin", "admin.html")));
    app.use("/admin", express.static(path.join(root, "admin"), { index: false, dotfiles: "deny" }));

// Account routes
app.post("/api/account/register", sameOrigin, async (request, response) => {
  const username = typeof request.body?.username === "string" ? request.body.username : "";
  const password = typeof request.body?.password === "string" ? request.body.password : "";
  if (!username || !password) {
    return response.status(400).json({ error: "Sanan username da kalaKE password ba" });
  }
  if (username.length < 3 || username.length > 50) {
    return response.status(400).json({ error: "Username sunan 3-50 harsuwa" });
  }
  const passwordValidation = validatePasswordLength(password);
  if (!passwordValidation.valid) {
    return response.status(400).json({ error: passwordValidation.reason });
  }

  const users = loadUsers();
  if (users[username]) {
    return response.status(409).json({ error: "Samu da idace da aka samu dan nan username" });
  }

  const passwordHash = hashPassword(password);
  users[username] = {
    id: username,
    username,
    passwordHash,
    role: "user",
    createdAt: new Date().toISOString(),
  };
  saveUsers(users);

  const session = createSession(username);
  if (!session?.token) {
    return response.status(500).json({ error: "An samu gwada session" });
  }

  setUserSessionCookie(response, session.token, request);
  response.json({ success: true, role: "user" });
});

app.post("/api/account/login", sameOrigin, rateLimitLegacyAccountAuth, async (request, response) => {
  const username = typeof request.body?.username === "string" ? request.body.username : "";
  const password = typeof request.body?.password === "string" ? request.body.password : "";
  if (!username || !password) {
    return response.status(400).json({ error: "Sanan username da kalaKE password ba" });
  }

  const users = loadUsers();
  if (!users[username]) {
    return response.status(401).json({ error: "Sannan sunan username ba" });
  }

  if (!validatePassword(password, users[username].passwordHash)) {
    return response.status(401).json({ error: "Kalmar sirri babu sami" });
  }

  const session = createSession(username);
  if (!session?.token) {
    return response.status(500).json({ error: "An samu gwada session" });
  }

  setUserSessionCookie(response, session.token, request);
  if (request.legacyAccountRateLimitKey) rateLimits.delete(request.legacyAccountRateLimitKey);
  response.json({ success: true, role: "user" });
});

app.post("/api/account/logout", sameOrigin, (request, response) => {
  const token = getRequestCookie(request, "hf_user");
  if (token) {
    invalidateSession(token);
  }
  response.clearCookie("hf_user", { path: "/api" });
  response.json({ success: true });
});

app.get("/api/account/me", (request, response) => {
  const token = getRequestCookie(request, "hf_user");
  if (!token) {
    return response.status(401).json({ error: "Ba a shiga asusu ba." });
  }

  const session = getSession(token);
  if (!session || typeof session.username !== "string") {
    return response.status(401).json({ error: "Session ya kare. Ka sake shiga." });
  }

  const users = loadUsers();
  const user = users[session.username];

  if (!user) {
    return response.status(401).json({ error: "Ba a sami asusun ba." });
  }

  response.json({
    success: true,
    username: session.username,
    role: user.role || "user"
  });
});

// Rate limit check endpoint
app.post("/api/account/rate-limit", (request, response) => {
  const token = request.cookies?.hf_admin;
  if (!token) {
    return response.status(401).json({ error: "Badu da kowa kowa" });
  }

  const rate = checkRateLimit(token, 10, 60 * 1000);
  response.json({ allowed: rate.allowed, reset: rate.reset });
});
    app.use("/uploads/posters", express.static(posterUploads, { index: false, dotfiles: "deny" }));
    app.use("/assets", express.static(path.join(root, "assets"), { index: false, dotfiles: "deny" }));
    app.use("/movie-images", express.static(path.join(root, "movie-images"), { index: false, dotfiles: "deny" }));
    app.use("/cineora", express.static(path.join(root, "cineora-web"), { index: "index.html", dotfiles: "deny" }));

    app.use((request, response) => {
        response.status(404).json({ error: "Ba a sami hanyar da aka nema ba." });
    });

    app.use((error, request, response, next) => {
        if (response.headersSent) return next(error);
        cleanupSocialUpload(request);
        if (error instanceof multer.MulterError) {
            const status = error.code === "LIMIT_FILE_SIZE" ? 413 : 400;
            response.status(status).json({ error: `An ƙi fayil ɗin da aka tura: ${error.message}` });
            return;
        }
        const status = Number.isInteger(error.status) ? error.status : 400;
        if (status >= 500) {
            const requestId = crypto.randomUUID();
            response.setHeader("X-Request-Id", requestId);
            const code = /^[A-Z0-9_]{1,48}$/.test(String(error.code || ""))
                ? error.code
                : "UNEXPECTED_ERROR";
            console.error("Request failed", { requestId, code, errorType: String(error.name || "Error").slice(0, 40) });
        }
        response.status(status).json({
            error: status >= 500
                ? "An samu kuskure a server yayin aiwatar da buƙata."
                : error.message || "An samu kuskure wajen aiwatar da buƙata."
        });
    });
    return app;
}

function startServer() {
    validateProductionAdminSecrets();
    const app = createApp();
    const shutdownGraceMs = process.env.SHUTDOWN_GRACE_MS === undefined ? 25000 : Number(process.env.SHUTDOWN_GRACE_MS);
    if (!Number.isSafeInteger(shutdownGraceMs) || shutdownGraceMs < 1000 || shutdownGraceMs > 120000) {
        throw new RangeError("SHUTDOWN_GRACE_MS must be an integer between 1000 and 120000.");
    }
    const port = Number(process.env.PORT || 3000);
    const host = process.env.HOST || "0.0.0.0";
    const server = app.listen(port, host, () => {
        console.log(`HAUSA FILM FINDER AI yana sauraro a http://${host}:${port}`);
        resumeInterruptedJobs();
        void nexusAnalysisWorker.start().catch(() => console.error("NEXUS worker startup failed."));
    });
    installGracefulShutdown({ server, app, workers: [nexusAnalysisWorker],
        fingerprintWorker: { stopAcceptingJobs, waitForIdle: waitForFingerprintIdle }, database, graceMs: shutdownGraceMs });
    directCalls.install(server);
    return server;
}

if (require.main === module) startServer();

module.exports = { createApp, startServer, registerMerlinEpisodeVideo };
