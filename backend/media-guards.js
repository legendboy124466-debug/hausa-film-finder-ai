function clientAddress(request) {
    return String(request.ip || request.socket?.remoteAddress || "unknown").slice(0, 128);
}

function boundedMediaUploadLimit(configuredLimit, hardLimit = 150 * 1024 * 1024) {
    const configured = Number(configuredLimit);
    if (!Number.isSafeInteger(configured) || configured < 1) return hardLimit;
    return Math.min(configured, hardLimit);
}

function createRequestRateLimit({ limit, windowMs, keysForRequest = (request) => [clientAddress(request)] }) {
    if (!Number.isInteger(limit) || limit < 1 || !Number.isFinite(windowMs) || windowMs < 1) {
        throw new TypeError("A positive request limit and window are required.");
    }
    const entries = new Map();
    return (request, response, next) => {
        const now = Date.now();
        const keys = [...new Set(keysForRequest(request).filter(Boolean))];
        for (const key of keys) {
            const prior = entries.get(key);
            if (prior && prior.resetAt > now && prior.count >= limit) {
                response.status(429).json({ error: "Too many media requests. Please wait and try again." });
                return;
            }
        }
        for (const key of keys) {
            const prior = entries.get(key);
            const current = !prior || prior.resetAt <= now
                ? { count: 0, resetAt: now + windowMs }
                : prior;
            current.count += 1;
            entries.set(key, current);
        }
        if (entries.size > 5000) {
            for (const [key, entry] of entries) {
                if (entry.resetAt <= now) entries.delete(key);
            }
        }
        next();
    };
}

function createConcurrentMediaLimit(maxConcurrent = 2) {
    if (!Number.isInteger(maxConcurrent) || maxConcurrent < 1) {
        throw new TypeError("A positive media concurrency limit is required.");
    }
    let active = 0;
    const middleware = (request, response, next) => {
        if (active >= maxConcurrent) {
            response.status(503).json({ error: "Media processing is busy. Please try again shortly." });
            return;
        }
        active += 1;
        const controller = new AbortController();
        request.mediaSignal = controller.signal;
        let released = false;
        const release = () => {
            if (released) return;
            released = true;
            active = Math.max(0, active - 1);
            request.off("aborted", abort);
            response.off("finish", release);
            response.off("close", onClose);
        };
        const abort = () => controller.abort();
        const onClose = () => {
            if (!response.writableEnded) controller.abort();
            release();
        };
        request.once("aborted", abort);
        response.once("finish", release);
        response.once("close", onClose);
        next();
    };
    middleware.activeCount = () => active;
    return middleware;
}

module.exports = { createRequestRateLimit, createConcurrentMediaLimit, boundedMediaUploadLimit };
