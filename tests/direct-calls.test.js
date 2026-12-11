const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const { DatabaseSync } = require("node:sqlite");
const WebSocket = require("ws");
const { applyOneToOneCallsMigration } = require("../backend/migrations/005-one-to-one-calls");
const { createDirectCalls, makeIceServers } = require("../backend/direct-calls");

function fixture() {
    const database = new DatabaseSync(":memory:");
    database.exec(`
        PRAGMA foreign_keys = ON;
        CREATE TABLE users (id TEXT PRIMARY KEY, username TEXT NOT NULL);
        CREATE TABLE profiles (user_id TEXT PRIMARY KEY, full_name TEXT);
        CREATE TABLE conversations (id TEXT PRIMARY KEY, participant_a TEXT NOT NULL REFERENCES users(id),
            participant_b TEXT NOT NULL REFERENCES users(id), request_status TEXT NOT NULL);
        INSERT INTO users VALUES ('a', 'alice'), ('b', 'bob'), ('c', 'carol');
        INSERT INTO profiles VALUES ('a', 'Alice'), ('b', 'Bob'), ('c', 'Carol');
        INSERT INTO conversations VALUES ('ab', 'a', 'b', 'accepted');
    `);
    applyOneToOneCallsMigration(database);
    return database;
}

function nextPacket(socket, predicate = () => true, timeoutMs = 2000) {
    const bufferedIndex = socket.packets?.findIndex(predicate) ?? -1;
    if (bufferedIndex >= 0) return Promise.resolve(socket.packets.splice(bufferedIndex, 1)[0]);
    return new Promise((resolve, reject) => {
        const waiter = { predicate, resolve };
        const timer = setTimeout(() => {
            socket.waiters = socket.waiters.filter((entry) => entry !== waiter);
            reject(new Error("Timed out waiting for signal."));
        }, timeoutMs);
        waiter.resolve = (packet) => { clearTimeout(timer); resolve(packet); };
        socket.waiters.push(waiter);
    });
}

function connect(url, id, extraHeaders = {}) {
    return new Promise((resolve, reject) => {
        const socket = new WebSocket(url, { headers: {
            Origin: "https://cineora.example",
            "X-Forwarded-Proto": "https",
            Cookie: `hf_user=${id}`,
            ...extraHeaders
        } });
        socket.packets = []; socket.waiters = [];
        socket.on("message", (raw) => {
            let packet; try { packet = JSON.parse(raw.toString()); } catch { return; }
            const index = socket.waiters.findIndex((waiter) => waiter.predicate(packet));
            if (index < 0) socket.packets.push(packet);
            else socket.waiters.splice(index, 1)[0].resolve(packet);
        });
        socket.once("open", () => resolve(socket));
        socket.once("unexpected-response", (_request, response) => reject(Object.assign(new Error("WebSocket authorization rejected"), { statusCode: response.statusCode })));
        socket.once("error", reject);
    });
}

function iceRouteFixture({ environment = {}, fetchImpl = async () => ({ ok: true, json: async () => [] }), now = Date.now } = {}) {
    const database = fixture();
    const callId = "00000000-0000-4000-8000-000000000001";
    const requireUser = (request, _response, next) => { request.user = { id: request.testUserId }; next(); };
    const authorizeDirectCall = (conversationId, userId) => {
        const row = database.prepare("SELECT * FROM conversations WHERE id = ? AND request_status = 'accepted'").get(conversationId);
        if (!row || ![row.participant_a, row.participant_b].includes(userId)) return null;
        return { conversation: row, peer: { id: row.participant_a === userId ? row.participant_b : row.participant_a } };
    };
    const calls = createDirectCalls({ database, requireUser, authorizeDirectCall, notify() {}, sameOrigin: (_req, _res, next) => next(),
        isTrustedOrigin: () => true, environment, fetchImpl, now });
    database.prepare(`INSERT INTO direct_calls (id, conversation_id, caller_id, recipient_id, media_type, status, created_at)
        VALUES (?, 'ab', 'a', 'b', 'audio', 'active', 'now')`).run(callId);
    let handlers;
    calls.registerRoutes({ get(route, ...middleware) { if (route === "/api/social/calls/ice-config") handlers = middleware; } });
    async function request(userId, requestedCallId = callId) {
        const req = { testUserId: userId, query: requestedCallId ? { callId: requestedCallId } : {} };
        const res = {
            statusCode: 200,
            headers: {},
            status(code) { this.statusCode = code; return this; },
            setHeader(name, value) { this.headers[name] = value; },
            json(body) { this.body = body; return this; }
        };
        const run = (index) => {
            const handler = handlers[index];
            if (index === handlers.length - 1) return Promise.resolve(handler(req, res)).then(() => res);
            return new Promise((resolve, reject) => handler(req, res, (error) => error ? reject(error) : resolve(run(index + 1))));
        };
        return run(0);
    }
    return { database, calls, callId, request };
}

test("one-to-one call migration is additive, indexed, and repeatable", () => {
    const database = fixture();
    assert.equal(database.prepare("SELECT name FROM sqlite_master WHERE name = 'direct_calls'").get().name, "direct_calls");
    assert.equal(database.prepare("PRAGMA index_list(direct_calls)").all().length, 4);
    assert.equal(applyOneToOneCallsMigration(database).applied, false);
    assert.throws(() => database.prepare(`INSERT INTO direct_calls
        (id, conversation_id, caller_id, recipient_id, media_type, status, created_at)
        VALUES ('x','ab','a','b','group','ringing','now')`).run(), /CHECK constraint failed/);
    database.close();
});

test("TURN ICE credentials are short-lived per-user values and never expose the shared secret", () => {
    const secret = "s".repeat(40);
    const servers = makeIceServers("alice", { env: {
        CINEORA_STUN_URLS: "stun:stun.example:3478",
        CINEORA_TURN_URLS: "turn:turn.example:3478?transport=udp",
        CINEORA_TURN_SHARED_SECRET: secret
    } });
    assert.equal(servers.length, 2);
    assert.match(servers[1].username, /^\d+:alice$/);
    assert.notEqual(servers[1].credential, secret);
    assert.equal(JSON.stringify(servers).includes(secret), false);
    assert.throws(() => makeIceServers("alice", { env: { CINEORA_TURN_URLS: "turn:x", CINEORA_TURN_SHARED_SECRET: "short" } }), /not configured/);
});

test("Metered ICE configuration requires an active call participant and sanitizes provider data", async () => {
    const apiKey = "server-only-credential-scoped-key";
    let requests = 0;
    const providerIce = [
        { urls: "stun:global.relay.metered.ca:80", apiKey: "provider-extra" },
        { urls: ["turn:global.relay.metered.ca:80", "turns:global.relay.metered.ca:443"], username: "turn-user", credential: "turn-password", internalSecret: "provider-extra" }
    ];
    const fixtureData = iceRouteFixture({
        environment: { METERED_APP_DOMAIN: "cineora.metered.live", METERED_TURN_CREDENTIAL_API_KEY: apiKey,
            METERED_TURN_CREDENTIAL_EXPIRES_AT: new Date(Date.now() + 60 * 60_000).toISOString() },
        fetchImpl: async (url) => { requests++; assert.match(String(url), /apiKey=server-only-credential-scoped-key/); return { ok: true, json: async () => providerIce }; }
    });
    const unauthorized = await fixtureData.request("c");
    assert.equal(unauthorized.statusCode, 403);
    assert.equal(requests, 0);
    const missingId = await fixtureData.request("a", "");
    assert.equal(missingId.statusCode, 403);
    const authorized = await fixtureData.request("a");
    assert.equal(authorized.statusCode, 200);
    assert.deepEqual(authorized.body.iceServers, [
        { urls: ["stun:global.relay.metered.ca:80"] },
        { urls: ["turn:global.relay.metered.ca:80", "turns:global.relay.metered.ca:443"], username: "turn-user", credential: "turn-password" }
    ]);
    assert.equal(authorized.headers["Cache-Control"], "no-store, private");
    assert.equal(JSON.stringify(authorized.body).includes(apiKey), false);
    assert.equal(JSON.stringify(authorized.body).includes("provider-extra"), false);
    fixtureData.database.prepare("UPDATE direct_calls SET status = 'completed' WHERE id = ?").run(fixtureData.callId);
    assert.equal((await fixtureData.request("b")).statusCode, 403);
    fixtureData.database.close();
});

test("Metered ICE configuration fails closed for missing settings, provider errors, and invalid responses", async () => {
    let requests = 0;
    const validEnv = { METERED_APP_DOMAIN: "cineora.metered.live", METERED_TURN_CREDENTIAL_API_KEY: "private-provider-key",
        METERED_TURN_CREDENTIAL_EXPIRES_AT: new Date(Date.now() + 60 * 60_000).toISOString() };
    const missing = iceRouteFixture({ fetchImpl: async () => { requests++; }, environment: {} });
    const missingResponse = await missing.request("a");
    assert.equal(missingResponse.statusCode, 503);
    assert.deepEqual(missingResponse.body, { error: "Call network configuration is unavailable." });
    assert.equal(requests, 0);
    missing.database.close();

    for (const provider of [
        { ok: false, status: 401, json: async () => ({ error: "private-provider-key invalid" }) },
        { ok: true, json: async () => [{ urls: "turn:relay.metered.ca:443" }] },
        { ok: true, json: async () => ({ error: "private-provider-key" }) }
    ]) {
        const item = iceRouteFixture({ environment: validEnv, fetchImpl: async () => provider });
        const response = await item.request("a");
        assert.equal(response.statusCode, 503);
        assert.deepEqual(response.body, { error: "Call network configuration is unavailable." });
        assert.equal(JSON.stringify(response.body).includes("private-provider-key"), false);
        item.database.close();
    }
});

test("Metered ICE configuration accepts a provider-verified credential without a configured expiry", async () => {
    let now = Date.now();
    let requests = 0;
    const item = iceRouteFixture({
        environment: { METERED_APP_DOMAIN: "cineora.metered.live", METERED_TURN_CREDENTIAL_API_KEY: "private-provider-key" },
        now: () => now,
        fetchImpl: async () => {
            requests++;
            return { ok: true, json: async () => [{ urls: "turn:relay.metered.ca:443", username: "u", credential: "p" }] };
        }
    });
    assert.equal((await item.request("a")).statusCode, 200);
    assert.equal((await item.request("b")).statusCode, 200);
    assert.equal(requests, 1);
    now += 5 * 60_000 + 1;
    assert.equal((await item.request("a")).statusCode, 200);
    assert.equal(requests, 2);
    item.database.close();
});

test("Metered ICE configuration rejects an invalid configured expiry", async () => {
    let requests = 0;
    const item = iceRouteFixture({
        environment: { METERED_APP_DOMAIN: "cineora.metered.live", METERED_TURN_CREDENTIAL_API_KEY: "private-provider-key",
            METERED_TURN_CREDENTIAL_EXPIRES_AT: "not-an-expiry" },
        fetchImpl: async () => { requests++; return { ok: true, json: async () => [] }; }
    });
    const response = await item.request("a");
    assert.equal(response.statusCode, 503);
    assert.equal(requests, 0);
    item.database.close();
});

test("Metered ICE cache refreshes on its TTL and refuses credentials at expiry", async () => {
    let now = Date.now();
    let requests = 0;
    const environment = { METERED_APP_DOMAIN: "cineora.metered.live", METERED_TURN_CREDENTIAL_API_KEY: "private-provider-key",
        METERED_TURN_CREDENTIAL_EXPIRES_AT: new Date(now + 60 * 60_000).toISOString() };
    const item = iceRouteFixture({ environment, now: () => now, fetchImpl: async () => {
        requests++;
        return { ok: true, json: async () => [{ urls: "turn:relay.metered.ca:443", username: "u", credential: "p" }] };
    } });
    assert.equal((await item.request("a")).statusCode, 200);
    assert.equal((await item.request("b")).statusCode, 200);
    assert.equal(requests, 1);
    now += 5 * 60_000 + 1;
    assert.equal((await item.request("a")).statusCode, 200);
    assert.equal(requests, 2);
    now = Date.parse(environment.METERED_TURN_CREDENTIAL_EXPIRES_AT);
    const expired = await item.request("b");
    assert.equal(expired.statusCode, 503);
    assert.deepEqual(expired.body, { error: "Call network configuration is unavailable." });
    assert.equal(requests, 2);
    item.database.close();
});

test("WebRTC client scopes the ICE config request to its active call", () => {
    const client = fs.readFileSync(path.join(__dirname, "..", "call-client.js"), "utf8");
    assert.ok(client.includes('const iceConfigUrl = `${api("/api/social/calls/ice-config")}?callId=${encodeURIComponent(state.call.id)}`;'));
});

test("browser call cleanup stops captured media, peer senders, timers, and the peer connection", () => {
    const client = fs.readFileSync(path.join(__dirname, "..", "call-client.js"), "utf8");
    assert.match(client, /state\.local\?\.getTracks\(\)\.forEach\(\(track\) => track\.stop\(\)\)/);
    assert.match(client, /state\.remote\?\.getTracks\(\)\.forEach\(\(track\) => track\.stop\(\)\)/);
    assert.match(client, /state\.pc\?\.getSenders\(\)\.forEach\(\(sender\) => sender\.track\?\.stop\(\)\)/);
    assert.match(client, /for \(const timer of state\.timers\) clearTimeout\(timer\)/);
    assert.match(client, /state\.pc\.close\(\)/);
    assert.match(client, /media\.srcObject = null/);
});

test("WSS call signaling authenticates peers, rejects unauthorized callers, and records completed calls", async (t) => {
    const database = fixture();
    const notices = [];
    const requireUser = (request, response, next) => {
        const id = request.headers.cookie?.match(/hf_user=([^;]+)/)?.[1];
        if (!["a", "b", "c"].includes(id)) return response.status(401).json({ error: "unauthorized" });
        request.user = { id }; next();
    };
    const authorizeDirectCall = (conversationId, userId) => {
        const row = database.prepare("SELECT * FROM conversations WHERE id = ? AND request_status = 'accepted'").get(conversationId);
        if (!row || ![row.participant_a, row.participant_b].includes(userId)) return null;
        const peerId = row.participant_a === userId ? row.participant_b : row.participant_a;
        return { conversation: row, peer: { id: peerId } };
    };
    const calls = createDirectCalls({ database, requireUser, authorizeDirectCall, notify: (...args) => notices.push(args),
        isTrustedOrigin: (origin) => origin === "https://cineora.example", ringTimeoutMs: 3000, reconnectGraceMs: 100 });
    const server = http.createServer((_request, response) => { response.end("ok"); });
    calls.install(server);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    t.after(async () => {
        for (const client of calls.wss?.clients || []) client.terminate();
        await new Promise((resolve) => server.close(resolve)); database.close();
    });
    const url = `ws://127.0.0.1:${server.address().port}/api/social/calls/socket`;
    const alice = await connect(url, "a");
    const bob = await connect(url, "b");
    const carol = await connect(url, "c");
    t.after(() => { for (const ws of [alice, bob, carol]) ws.terminate(); });
    await Promise.all([nextPacket(alice, (item) => item.type === "ready"), nextPacket(bob, (item) => item.type === "ready"), nextPacket(carol, (item) => item.type === "ready")]);
    await assert.rejects(connect(url, "intruder"), (error) => error.statusCode === 401);
    await assert.rejects(connect(url, "a", { Origin: "https://untrusted.example" }), (error) => error.statusCode === 403);

    alice.send(JSON.stringify({ type: "call:start", conversationId: "missing", mediaType: "video" }));
    assert.equal((await nextPacket(alice, (item) => item.type === "call:error")).code, "not_allowed");
    alice.send(JSON.stringify({ type: "call:start", conversationId: "ab", mediaType: "video" }));
    const ringing = await nextPacket(alice, (item) => item.type === "call:ringing");
    const incoming = await nextPacket(bob, (item) => item.type === "call:incoming");
    assert.equal(incoming.callId, ringing.callId);
    carol.send(JSON.stringify({ type: "call:offer", callId: ringing.callId, description: { type: "offer", sdp: "x" } }));
    assert.equal((await nextPacket(carol, (item) => item.type === "call:error")).code, "not_allowed");

    bob.send(JSON.stringify({ type: "call:accept", callId: ringing.callId }));
    assert.equal((await nextPacket(alice, (item) => item.type === "call:accept")).callId, ringing.callId);
    bob.send(JSON.stringify({ type: "call:offer", callId: ringing.callId, description: { type: "answer", sdp: "wrong-role" } }));
    assert.equal((await nextPacket(bob, (item) => item.type === "call:error")).code, "invalid_signal");
    const offer = { type: "offer", sdp: "valid-shaped-test" };
    alice.send(JSON.stringify({ type: "call:offer", callId: ringing.callId, description: offer }));
    assert.deepEqual((await nextPacket(bob, (item) => item.type === "call:offer")).description, offer);
    alice.send(JSON.stringify({ type: "call:connected", callId: ringing.callId }));
    assert.equal((await nextPacket(bob, (item) => item.type === "call:connected")).callId, ringing.callId);
    bob.send(JSON.stringify({ type: "call:end", callId: ringing.callId }));
    assert.equal((await nextPacket(alice, (item) => item.type === "call:ended")).status, "completed");
    assert.equal((await nextPacket(bob, (item) => item.type === "call:ended")).status, "completed");
    assert.equal(database.prepare("SELECT status FROM direct_calls WHERE id = ?").get(ringing.callId).status, "completed");

    alice.send(JSON.stringify({ type: "call:start", conversationId: "ab", mediaType: "audio" }));
    const declinedRing = await nextPacket(alice, (item) => item.type === "call:ringing");
    await nextPacket(bob, (item) => item.type === "call:incoming");
    bob.send(JSON.stringify({ type: "call:decline", callId: declinedRing.callId }));
    assert.equal((await nextPacket(alice, (item) => item.type === "call:ended")).status, "declined");
    assert.equal((await nextPacket(bob, (item) => item.type === "call:ended")).status, "declined");
    assert.equal(database.prepare("SELECT status FROM direct_calls WHERE id = ?").get(declinedRing.callId).status, "declined");

    alice.send(JSON.stringify({ type: "call:start", conversationId: "ab", mediaType: "audio" }));
    const cancelledRing = await nextPacket(alice, (item) => item.type === "call:ringing");
    await nextPacket(bob, (item) => item.type === "call:incoming");
    alice.send(JSON.stringify({ type: "call:cancel", callId: cancelledRing.callId }));
    assert.equal((await nextPacket(bob, (item) => item.type === "call:ended")).status, "cancelled");
    assert.equal(database.prepare("SELECT status FROM direct_calls WHERE id = ?").get(cancelledRing.callId).status, "cancelled");
});

test("missed ringing timeout updates history and notifies the recipient", async (t) => {
    const database = fixture();
    const notices = [];
    const requireUser = (request, response, next) => {
        const id = request.headers.cookie?.match(/hf_user=([^;]+)/)?.[1];
        if (!id) return response.status(401).json({}); request.user = { id }; next();
    };
    const authorizeDirectCall = (id, userId) => id === "ab" && ["a", "b"].includes(userId)
        ? { conversation: { id }, peer: { id: userId === "a" ? "b" : "a" } } : null;
    const calls = createDirectCalls({ database, requireUser, authorizeDirectCall, notify: (...args) => notices.push(args),
        isTrustedOrigin: () => true, ringTimeoutMs: 35, reconnectGraceMs: 100 });
    const server = http.createServer(); calls.install(server);
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    t.after(async () => { for (const client of calls.wss?.clients || []) client.terminate(); await new Promise((resolve) => server.close(resolve)); database.close(); });
    const alice = await connect(`ws://127.0.0.1:${server.address().port}/api/social/calls/socket`, "a");
    const bob = await connect(`ws://127.0.0.1:${server.address().port}/api/social/calls/socket`, "b");
    t.after(() => { alice.terminate(); bob.terminate(); });
    await Promise.all([nextPacket(alice, (item) => item.type === "ready"), nextPacket(bob, (item) => item.type === "ready")]);
    alice.send(JSON.stringify({ type: "call:start", conversationId: "ab", mediaType: "audio" }));
    const ring = await nextPacket(alice, (item) => item.type === "call:ringing");
    assert.equal((await nextPacket(bob, (item) => item.type === "call:incoming")).callId, ring.callId);
    assert.equal((await nextPacket(alice, (item) => item.type === "call:ended")).status, "missed");
    assert.equal(database.prepare("SELECT status FROM direct_calls WHERE id = ?").get(ring.callId).status, "missed");
    assert.equal(notices[0][0], "b"); assert.equal(notices[0][2], "missed_call");
});
