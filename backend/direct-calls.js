const crypto = require("node:crypto");
const { WebSocketServer, WebSocket } = require("ws");

const RING_TIMEOUT_MS = 45_000;
const RECONNECT_GRACE_MS = 12_000;
const TERMINAL = new Set(["completed", "declined", "cancelled", "busy", "missed", "failed"]);
const METERED_ICE_CACHE_MS = 5 * 60_000;
const METERED_EXPIRY_SKEW_MS = 60_000;
const ICE_CONFIGURATION_ERROR = "Call network configuration is unavailable.";

function csv(value) {
    return String(value || "").split(",").map((item) => item.trim()).filter(Boolean);
}

function makeIceServers(userId, options = {}) {
    const env = options.env || process.env;
    const servers = [];
    const stunUrls = csv(env.CINEORA_STUN_URLS);
    const turnUrls = csv(env.CINEORA_TURN_URLS);
    if (stunUrls.length) servers.push({ urls: stunUrls });
    if (turnUrls.length) {
        const secret = env.CINEORA_TURN_SHARED_SECRET || "";
        if (secret.length < 32) throw new Error("TURN shared secret is not configured (minimum 32 characters).");
        const expiry = Math.floor(Date.now() / 1000) + 3600;
        const username = `${expiry}:${userId}`;
        const credential = crypto.createHmac("sha1", secret).update(username).digest("base64");
        servers.push({ urls: turnUrls, username, credential });
    }
    return servers;
}

function validateMeteredIceServers(value) {
    if (!Array.isArray(value) || value.length === 0 || value.length > 20) throw new Error("Invalid ICE configuration.");
    let hasTurn = false;
    const servers = value.map((entry) => {
        if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw new Error("Invalid ICE configuration.");
        const urls = Array.isArray(entry.urls) ? entry.urls : [entry.urls];
        if (!urls.length || urls.length > 8 || urls.some((url) => typeof url !== "string" || url.length > 512 || !/^(?:stun|stuns|turn|turns):[^\s]+$/i.test(url))) {
            throw new Error("Invalid ICE configuration.");
        }
        const turn = urls.some((url) => /^(?:turn|turns):/i.test(url));
        if (turn) {
            if (typeof entry.username !== "string" || !entry.username || entry.username.length > 1024 ||
                typeof entry.credential !== "string" || !entry.credential || entry.credential.length > 2048) {
                throw new Error("Invalid ICE configuration.");
            }
            hasTurn = true;
            return { urls, username: entry.username, credential: entry.credential };
        }
        return { urls };
    });
    if (!hasTurn) throw new Error("Invalid ICE configuration.");
    return servers;
}

function meteredConfig(env, now) {
    const domain = String(env.METERED_APP_DOMAIN || "").trim().toLowerCase();
    const apiKey = String(env.METERED_TURN_CREDENTIAL_API_KEY || "").trim();
    const configuredExpiry = String(env.METERED_TURN_CREDENTIAL_EXPIRES_AT || "").trim();
    const expiresAt = configuredExpiry ? Date.parse(configuredExpiry) : null;
    if (!/^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+metered\.live$/.test(domain) ||
        !apiKey || apiKey.length > 256 || /[\s\u0000-\u001f]/.test(apiKey) ||
        (configuredExpiry && (!Number.isFinite(expiresAt) || expiresAt <= now + METERED_EXPIRY_SKEW_MS))) {
        throw new Error(ICE_CONFIGURATION_ERROR);
    }
    return { domain, apiKey, expiresAt };
}

async function fetchMeteredIceServers({ env, fetchImpl, now, cache }) {
    let fingerprint = "";
    try {
        const config = meteredConfig(env, now());
        fingerprint = crypto.createHash("sha256").update(`${config.domain}\n${config.apiKey}\n${config.expiresAt ?? "provider-verified"}`).digest("hex");
        if (cache.fingerprint === fingerprint && cache.servers && now() < cache.validUntil) {
            return cache.servers.map((entry) => ({ ...entry, urls: [...entry.urls] }));
        }
        if (cache.fingerprint === fingerprint && cache.pending) return await cache.pending;

        cache.fingerprint = fingerprint;
        cache.servers = null;
        cache.validUntil = 0;
        const pending = (async () => {
            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), 8_000);
            try {
                const url = new URL(`https://${config.domain}/api/v1/turn/credentials`);
                url.searchParams.set("apiKey", config.apiKey);
                const response = await fetchImpl(url, { method: "GET", signal: controller.signal, headers: { Accept: "application/json" } });
                if (!response?.ok) throw new Error(ICE_CONFIGURATION_ERROR);
                const iceServers = validateMeteredIceServers(await response.json());
                const fetchedAt = now();
                if (config.expiresAt !== null && config.expiresAt <= fetchedAt + METERED_EXPIRY_SKEW_MS) throw new Error(ICE_CONFIGURATION_ERROR);
                if (cache.fingerprint === fingerprint) {
                    cache.servers = iceServers;
                    cache.validUntil = config.expiresAt === null
                        ? fetchedAt + METERED_ICE_CACHE_MS
                        : Math.min(fetchedAt + METERED_ICE_CACHE_MS, config.expiresAt - METERED_EXPIRY_SKEW_MS);
                }
                return iceServers.map((entry) => ({ ...entry, urls: [...entry.urls] }));
            } finally {
                clearTimeout(timeout);
            }
        })();
        cache.pending = pending;
        try { return await pending; }
        finally { if (cache.pending === pending) cache.pending = null; }
    } catch {
        if (fingerprint && cache.fingerprint === fingerprint) {
            cache.servers = null;
            cache.validUntil = 0;
            cache.pending = null;
        }
        throw new Error(ICE_CONFIGURATION_ERROR);
    }
}

function createDirectCalls({ database, requireUser, authorizeDirectCall, notify, sameOrigin, isTrustedOrigin,
    ringTimeoutMs = RING_TIMEOUT_MS, reconnectGraceMs = RECONNECT_GRACE_MS,
    environment = process.env, fetchImpl = globalThis.fetch, now = Date.now }) {
    const clients = new Map();
    const sessions = new Map();
    const startAttempts = new Map();
    const iceCache = { fingerprint: "", servers: null, validUntil: 0, pending: null };
    const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024, perMessageDeflate: false });

    function send(client, packet) {
        if (client?.readyState === WebSocket.OPEN) client.send(JSON.stringify(packet));
    }
    function each(call, callback) {
        for (const id of [call.callerId, call.recipientId]) {
            for (const client of clients.get(id) || []) callback(client);
        }
    }
    function findCall(callId) {
        const row = database.prepare("SELECT * FROM direct_calls WHERE id = ?").get(callId);
        return row && {
            id: row.id,
            conversationId: row.conversation_id,
            callerId: row.caller_id,
            recipientId: row.recipient_id,
            mediaType: row.media_type,
            status: row.status,
            createdAt: row.created_at,
            answeredAt: row.answered_at
        };
    }
    function update(call, status, extra = {}) {
        if (TERMINAL.has(call.status)) return false;
        const now = new Date().toISOString();
        const answeredAt = extra.answeredAt || call.answeredAt || null;
        const duration = answeredAt && ["completed", "failed"].includes(status)
            ? Math.max(0, Math.floor((Date.now() - Date.parse(answeredAt)) / 1000)) : null;
        database.prepare(`
            UPDATE direct_calls SET status = ?, answered_at = ?, ended_at = ?, duration_seconds = ?
            WHERE id = ? AND status NOT IN ('completed','declined','cancelled','busy','missed','failed')
        `).run(status, answeredAt, TERMINAL.has(status) ? now : null, duration, call.id);
        call.status = status;
        call.answeredAt = answeredAt;
        if (status === "active") clearTimeout(sessions.get(call.id)?.connectTimer);
        if (TERMINAL.has(status)) {
            clearTimeout(sessions.get(call.id)?.ringTimer);
            clearTimeout(sessions.get(call.id)?.disconnectTimer);
            clearTimeout(sessions.get(call.id)?.connectTimer);
            sessions.delete(call.id);
        }
        return true;
    }
    function finish(call, status, reason) {
        if (!update(call, status)) return;
        each(call, (client) => send(client, { type: "call:ended", callId: call.id, status, reason }));
        if (status === "missed" || status === "declined") {
            try {
                if (status === "missed") notify(call.recipientId, call.callerId, "missed_call", call.id, { mediaType: call.mediaType });
                else notify(call.callerId, call.recipientId, "declined_call", call.id, { mediaType: call.mediaType });
            }
            catch (error) { console.error("Call notification failed:", error); }
        }
    }
    function connectedUser(request) {
        return new Promise((resolve) => {
            const response = {
                status(code) { this.code = code; return this; },
                json() { resolve(null); }
            };
            requireUser(request, response, () => resolve(request.user || null));
        });
    }
    async function authenticate(client) {
        const user = await connectedUser(client.request);
        if (!user || user.id !== client.userId) {
            client.close(4401, "Session expired");
            return null;
        }
        return user;
    }
    function addClient(userId, client) {
        if (!clients.has(userId)) clients.set(userId, new Set());
        clients.get(userId).add(client);
    }
    function removeClient(userId, client) {
        const set = clients.get(userId);
        set?.delete(client);
        if (set?.size === 0) clients.delete(userId);
    }
    function activeFor(userId) {
        return Boolean(database.prepare(`
            SELECT 1 FROM direct_calls WHERE (caller_id = ? OR recipient_id = ?)
                AND status IN ('ringing','connecting','active') LIMIT 1
        `).get(userId, userId));
    }
    async function handle(client, packet) {
        const user = await authenticate(client);
        if (!user) return;
        if (!packet || typeof packet !== "object" || Array.isArray(packet) || typeof packet.type !== "string") {
            client.close(4400, "Invalid message"); return;
        }
        const nowMs = Date.now();
        client.signalWindow ||= { start: nowMs, count: 0 };
        if (nowMs - client.signalWindow.start > 10_000) client.signalWindow = { start: nowMs, count: 0 };
        if (++client.signalWindow.count > 120) { send(client, { type: "call:error", code: "rate_limited" }); return; }
        if (packet.type === "call:start") {
            const nowMs = Date.now();
            const recent = (startAttempts.get(user.id) || []).filter((time) => time > nowMs - 60_000);
            if (recent.length >= 5) { send(client, { type: "call:error", code: "rate_limited", message: "Too many call attempts. Try again shortly." }); return; }
            recent.push(nowMs); startAttempts.set(user.id, recent);
            const conversationId = typeof packet.conversationId === "string" ? packet.conversationId.slice(0, 100) : "";
            const mediaType = packet.mediaType === "video" ? "video" : packet.mediaType === "audio" ? "audio" : null;
            const access = authorizeDirectCall(conversationId, user.id);
            if (!access || !mediaType) {
                send(client, { type: "call:error", code: "not_allowed", message: "This conversation cannot start a call." }); return;
            }
            if (activeFor(user.id)) {
                const id = crypto.randomUUID(); const createdAt = new Date().toISOString();
                database.prepare(`INSERT INTO direct_calls
                    (id, conversation_id, caller_id, recipient_id, media_type, status, created_at, ended_at)
                    VALUES (?, ?, ?, ?, ?, 'busy', ?, ?)`)
                    .run(id, conversationId, user.id, access.peer.id, mediaType, createdAt, createdAt);
                send(client, { type: "call:ended", callId: id, status: "busy", reason: "busy" }); return;
            }
            const recipientId = access.peer.id;
            const recipientClients = clients.get(recipientId);
            if (!recipientClients?.size) {
                const id = crypto.randomUUID();
                database.prepare(`INSERT INTO direct_calls
                    (id, conversation_id, caller_id, recipient_id, media_type, status, created_at)
                    VALUES (?, ?, ?, ?, ?, 'missed', ?)`)
                    .run(id, conversationId, user.id, recipientId, mediaType, new Date().toISOString());
                const call = { id, callerId: user.id, recipientId, mediaType, status: "missed" };
                try { notify(recipientId, user.id, "missed_call", id, { mediaType }); } catch (error) { console.error(error); }
                send(client, { type: "call:ended", callId: id, status: "missed", reason: "unavailable" });
                return;
            }
            if (activeFor(recipientId)) {
                const id = crypto.randomUUID(); const createdAt = new Date().toISOString();
                database.prepare(`INSERT INTO direct_calls
                    (id, conversation_id, caller_id, recipient_id, media_type, status, created_at, ended_at)
                    VALUES (?, ?, ?, ?, ?, 'busy', ?, ?)`)
                    .run(id, conversationId, user.id, recipientId, mediaType, createdAt, createdAt);
                send(client, { type: "call:ended", callId: id, status: "busy", reason: "busy" }); return;
            }
            const id = crypto.randomUUID();
            const createdAt = new Date().toISOString();
            database.prepare(`INSERT INTO direct_calls
                (id, conversation_id, caller_id, recipient_id, media_type, status, created_at)
                VALUES (?, ?, ?, ?, ?, 'ringing', ?)`)
                .run(id, conversationId, user.id, recipientId, mediaType, createdAt);
            const call = { id, conversationId, callerId: user.id, recipientId, mediaType, status: "ringing", createdAt };
            const ringTimer = setTimeout(() => finish(call, "missed", "timeout"), ringTimeoutMs);
            ringTimer.unref?.();
            sessions.set(id, { ringTimer });
            const caller = database.prepare(`SELECT COALESCE(p.full_name, u.username) AS name
                FROM users u LEFT JOIN profiles p ON p.user_id = u.id WHERE u.id = ?`).get(user.id);
            each(call, (peer) => send(peer, peer.userId === call.callerId ? {
                type: "call:ringing", callId: id, status: "ringing"
            } : {
                type: "call:incoming", callId: id, conversationId, mediaType,
                callerId: user.id, callerName: caller?.name || "Contact", status: "ringing"
            }));
            return;
        }
        const callId = typeof packet.callId === "string" ? packet.callId : "";
        const call = findCall(callId);
        if (!call || ![call.callerId, call.recipientId].includes(user.id) ||
            !authorizeDirectCall(call.conversationId, user.id)) {
            send(client, { type: "call:error", code: "not_allowed" }); return;
        }
        const peerId = user.id === call.callerId ? call.recipientId : call.callerId;
        const peerClients = clients.get(peerId);
        const relay = (type, data = {}) => {
            if (TERMINAL.has(call.status)) return;
            if (!["call:offer", "call:answer", "call:ice", "call:connected", "call:accept", "call:decline", "call:cancel", "call:end", "call:fail", "call:busy", "call:restart", "call:resume"].includes(type)) return;
            for (const peer of peerClients || []) send(peer, { type, callId: call.id, from: user.id, ...data });
        };
        if (packet.type === "call:accept") {
            if (user.id !== call.recipientId || call.status !== "ringing") { send(client, { type: "call:error", code: "invalid_transition" }); return; }
            update(call, "connecting", { answeredAt: new Date().toISOString() });
            clearTimeout(sessions.get(call.id)?.ringTimer);
            const connectTimer = setTimeout(() => finish(call, "failed", "connect_timeout"), 30_000);
            connectTimer.unref?.();
            if (sessions.has(call.id)) sessions.get(call.id).connectTimer = connectTimer;
            relay(packet.type);
        } else if (packet.type === "call:resume") {
            if (["ringing", "connecting", "active"].includes(call.status)) {
                const state = sessions.get(call.id);
                clearTimeout(state?.disconnectTimer);
                if (state) state.disconnectTimer = null;
                send(client, { type: "call:resumed", callId: call.id, status: call.status });
            } else send(client, { type: "call:ended", callId: call.id, status: call.status, reason: "call_no_longer_active" });
        } else if (packet.type === "call:decline" && user.id === call.recipientId && call.status === "ringing") {
            finish(call, "declined", "rejected");
        } else if (packet.type === "call:cancel" && user.id === call.callerId && call.status === "ringing") {
            finish(call, "cancelled", "cancelled");
        } else if (packet.type === "call:busy" && user.id === call.recipientId && call.status === "ringing") {
            finish(call, "busy", "busy");
        } else if (packet.type === "call:fail") {
            finish(call, "failed", "failed");
        } else if (packet.type === "call:connected" && call.status === "connecting") {
            update(call, "active", { answeredAt: call.answeredAt || new Date().toISOString() });
            relay(packet.type);
        } else if (packet.type === "call:end") {
            const result = call.status === "ringing"
                ? (user.id === call.callerId ? "cancelled" : "declined")
                : call.status === "connecting" ? "failed" : "completed";
            finish(call, result, "ended");
        } else if (["call:offer", "call:answer", "call:ice", "call:restart"].includes(packet.type) && call.status !== "ringing") {
            let data = {};
            if (packet.type === "call:ice") {
                if (packet.candidate !== null && (typeof packet.candidate !== "object" || JSON.stringify(packet.candidate).length > 8_000)) {
                    send(client, { type: "call:error", code: "invalid_signal" }); return;
                }
                data = { candidate: packet.candidate };
            } else {
                const expectedType = packet.type === "call:answer" ? "answer" : "offer";
                if (!packet.description || packet.description.type !== expectedType ||
                    typeof packet.description.sdp !== "string" || !packet.description.sdp.trim() || packet.description.sdp.length > 48_000) {
                    send(client, { type: "call:error", code: "invalid_signal" }); return;
                }
                const callSession = sessions.get(call.id);
                if (packet.type === "call:offer" && user.id !== call.callerId) {
                    send(client, { type: "call:error", code: "invalid_transition" }); return;
                }
                if (packet.type === "call:answer" &&
                    !(callSession?.restartFrom && user.id !== callSession.restartFrom) && user.id !== call.recipientId) {
                    send(client, { type: "call:error", code: "invalid_transition" }); return;
                }
                if (packet.type === "call:restart") {
                    if (!callSession) { send(client, { type: "call:error", code: "invalid_transition" }); return; }
                    callSession.restartFrom = user.id;
                } else if (packet.type === "call:answer" && callSession?.restartFrom) {
                    callSession.restartFrom = null;
                }
                data = { description: packet.description };
            }
            if (call.status === "connecting") update(call, "connecting", { answeredAt: call.answeredAt || new Date().toISOString() });
            relay(packet.type, data);
        }
    }

    function install(server) {
        server.on("upgrade", (request, socket, head) => {
            let url;
            try { url = new URL(request.url, `https://${request.headers.host || "invalid"}`); }
            catch { socket.destroy(); return; }
            if (url.pathname !== "/api/social/calls/socket" || !request.headers.origin ||
                !isTrustedOrigin(request.headers.origin, request.headers.host) ||
                !/^https:\/\//i.test(request.headers.origin) ||
                !(request.socket.encrypted || String(request.headers["x-forwarded-proto"] || "").split(",")[0].trim() === "https") || url.search) {
                socket.write("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n"); socket.destroy(); return;
            }
            const response = {
                status(code) { this.code = code; return this; },
                json() { socket.write(`HTTP/1.1 ${this.code || 401} Unauthorized\r\nConnection: close\r\n\r\n`); socket.destroy(); }
            };
            requireUser(request, response, () => {
                const userId = request.user?.id;
                if (!userId) { socket.destroy(); return; }
                wss.handleUpgrade(request, socket, head, (ws) => {
                    ws.userId = userId; ws.request = request; addClient(userId, ws);
                    ws.send(JSON.stringify({ type: "ready" }));
                    ws.on("message", (buffer) => {
                        let packet;
                        try { packet = JSON.parse(buffer.toString("utf8")); }
                        catch { ws.close(4400, "Invalid JSON"); return; }
                        handle(ws, packet).catch((error) => {
                            console.error("Call signaling failed:", error);
                            send(ws, { type: "call:error", code: "failed" });
                        });
                    });
                    ws.on("close", () => {
                        removeClient(userId, ws);
                        if (clients.get(userId)?.size) return;
                        for (const [callId, state] of sessions) {
                            const call = findCall(callId);
                            if (!call || ![call.callerId, call.recipientId].includes(userId)) continue;
                            const grace = setTimeout(() => finish(call, "failed", "connection_lost"), reconnectGraceMs);
                            grace.unref?.(); state.disconnectTimer = grace;
                        }
                    });
                });
            });
        });
        wss.on("error", (error) => console.error("Call WebSocket error:", error));
        const heartbeat = setInterval(() => {
            for (const ws of wss.clients) {
                if (ws.isAlive === false) { ws.terminate(); continue; }
                ws.isAlive = false; ws.ping();
            }
        }, 25_000);
        heartbeat.unref?.();
        server.once("close", () => {
            clearInterval(heartbeat);
            for (const client of wss.clients) client.close(1001, "Server shutting down");
            wss.close();
        });
        wss.on("connection", (ws) => ws.on("pong", () => { ws.isAlive = true; }));
        return wss;
    }

    function registerRoutes(app) {
        app.get("/api/social/calls/ice-config", sameOrigin, requireUser, async (request, response) => {
            const callId = typeof request.query?.callId === "string" ? request.query.callId : "";
            if (!/^[a-f0-9-]{36}$/i.test(callId)) return response.status(403).json({ error: ICE_CONFIGURATION_ERROR });
            const call = database.prepare(`SELECT id, conversation_id, caller_id, recipient_id, status
                FROM direct_calls WHERE id = ? AND status IN ('ringing','connecting','active')`).get(callId);
            const userId = request.user?.id;
            if (!call || ![call.caller_id, call.recipient_id].includes(userId)) {
                return response.status(403).json({ error: ICE_CONFIGURATION_ERROR });
            }
            const access = authorizeDirectCall(call.conversation_id, userId);
            const expectedPeerId = userId === call.caller_id ? call.recipient_id : call.caller_id;
            if (!access || access.peer?.id !== expectedPeerId) {
                return response.status(403).json({ error: ICE_CONFIGURATION_ERROR });
            }
            try {
                const iceServers = await fetchMeteredIceServers({ env: environment, fetchImpl, now, cache: iceCache });
                response.setHeader?.("Cache-Control", "no-store, private");
                response.setHeader?.("Pragma", "no-cache");
                return response.json({ iceServers });
            } catch {
                return response.status(503).json({ error: ICE_CONFIGURATION_ERROR });
            }
        });
        app.get("/api/social/calls", sameOrigin, requireUser, (request, response) => {
            const rows = database.prepare(`
                SELECT c.id, c.conversation_id AS conversationId, c.media_type AS mediaType,
                    c.status, c.created_at AS createdAt, c.answered_at AS answeredAt,
                    c.ended_at AS endedAt, c.duration_seconds AS durationSeconds,
                    CASE WHEN c.caller_id = ? THEN c.recipient_id ELSE c.caller_id END AS peerId,
                    COALESCE(p.full_name, u.username) AS peerName, p.photo_media_id AS peerPhotoMediaId
                FROM direct_calls c JOIN users u ON u.id = CASE WHEN c.caller_id = ? THEN c.recipient_id ELSE c.caller_id END
                JOIN profiles p ON p.user_id = u.id
                WHERE c.caller_id = ? OR c.recipient_id = ? ORDER BY c.created_at DESC LIMIT 100
            `).all(request.user.id, request.user.id, request.user.id, request.user.id);
            response.json({ calls: rows });
        });
    }

    function failOrphanedCalls() {
        const orphaned = database.prepare(`SELECT * FROM direct_calls
            WHERE status IN ('ringing','connecting','active')`).all();
        for (const row of orphaned) {
            const now = new Date().toISOString();
            const status = row.status === "ringing" ? "missed" : "failed";
            const duration = row.answered_at && status === "failed"
                ? Math.max(0, Math.floor((Date.now() - Date.parse(row.answered_at)) / 1000)) : null;
            database.prepare(`UPDATE direct_calls SET status = ?, ended_at = ?, duration_seconds = ?
                WHERE id = ? AND status IN ('ringing','connecting','active')`)
                .run(status, now, duration, row.id);
            if (status === "missed") {
                try { notify(row.recipient_id, row.caller_id, "missed_call", row.id, { mediaType: row.media_type }); }
                catch (error) { console.error("Call recovery notification failed:", error); }
            }
        }
    }
    failOrphanedCalls();
    return { install, registerRoutes, wss };
}

module.exports = { createDirectCalls, makeIceServers, validateMeteredIceServers, RING_TIMEOUT_MS, RECONNECT_GRACE_MS };
