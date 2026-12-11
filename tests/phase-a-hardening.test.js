"use strict";

const test = require("node:test");
const { after } = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const express = require("express");
const { getMaxAudioBytes, readLimitedAudioResponse, DEFAULT_MAX_AUDIO_BYTES } = require("../backend/limited-audio");
const { installGracefulShutdown, installShutdownRequestGate } = require("../backend/graceful-shutdown");
const phaseATestRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cineora-phase-a-tests-"));
process.env.DATABASE_PATH = path.join(phaseATestRoot, "phase-a.sqlite");
const { database: phaseADatabase } = require("../backend/database");
const { createMohammadAiRoutes } = require("../backend/mohammad-ai");
const { resumeInterruptedJobs } = require("../backend/processor");
after(() => { phaseADatabase.close(); fs.rmSync(phaseATestRoot, { recursive: true, force: true }); });

async function createTtsTestServer(t, { fetcher = async () => { throw new Error("Unexpected remote request"); },
    execFileMock = null, makeTempDir = fs.promises.mkdtemp, requireUser = (_request, _response, next) => next(), remote = false } = {}) {
    const root = await fs.promises.mkdtemp(path.join(phaseATestRoot, "tts-case-"));
    const tempRoot = path.join(root, "temp");
    const pythonPath = path.join(root, "python-fixture");
    const inferPath = path.join(root, "infer-fixture.py");
    await fs.promises.writeFile(pythonPath, "test fixture");
    await fs.promises.writeFile(inferPath, "test fixture");
    await fs.promises.mkdir(tempRoot, { recursive: true });
    const previousKey = process.env.NAIJALINGO_API_KEY;
    const previousLimit = process.env.MOHAMMAD_TTS_MAX_AUDIO_BYTES;
    process.env.MOHAMMAD_TTS_MAX_AUDIO_BYTES = "65536";
    if (remote) process.env.NAIJALINGO_API_KEY = "isolated-test-key";
    else delete process.env.NAIJALINGO_API_KEY;
    const app = express(); app.use(express.json());
    createMohammadAiRoutes(app, {
        sameOrigin: (_request, _response, next) => next(), requireUser,
        requireAdmin: (_request, _response, next) => next(), requireOwner: (_request, _response, next) => next(),
        userActionLimit: () => (_request, _response, next) => next(), ttsFetch: fetcher, ttsMakeTempDir: makeTempDir,
        ttsPythonPath: pythonPath, ttsInferPath: inferPath, ttsTempRoot: tempRoot,
        ...(execFileMock ? { ttsExecFile: execFileMock } : {})
    });
    const server = app.listen(0, "127.0.0.1");
    await new Promise((resolve, reject) => { server.once("listening", resolve); server.once("error", reject); });
    t.after(async () => {
        await new Promise(resolve => server.close(resolve));
        await fs.promises.rm(root, { recursive: true, force: true });
        if (previousKey === undefined) delete process.env.NAIJALINGO_API_KEY; else process.env.NAIJALINGO_API_KEY = previousKey;
        if (previousLimit === undefined) delete process.env.MOHAMMAD_TTS_MAX_AUDIO_BYTES; else process.env.MOHAMMAD_TTS_MAX_AUDIO_BYTES = previousLimit;
    });
    return { url: `http://127.0.0.1:${server.address().port}/api/mohammad-ai/tts`, root, tempRoot };
}

function fakeAudioResponse(chunks, length = null) {
    return { ok: true, status: 200, headers: { get: name => name === "content-length" ? length : null },
        body: new ReadableStream({ start(controller) { for (const chunk of chunks) controller.enqueue(Buffer.from(chunk)); controller.close(); } }) };
}

async function waitForCondition(predicate, timeoutMs = 3000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) { const value = await predicate(); if (value) return value; await new Promise(resolve => setTimeout(resolve, 10)); }
    throw new Error("Timed out waiting for isolated TTS fixture state.");
}

function audioResponse(chunks, contentLength) {
    return {
        headers: { get: name => name === "content-length" ? contentLength : null },
        body: new ReadableStream({
            start(controller) { for (const chunk of chunks) controller.enqueue(Buffer.from(chunk)); controller.close(); }
        })
    };
}

test("TTS audio response is buffered only within the configured ceiling", async () => {
    assert.equal(getMaxAudioBytes(undefined), DEFAULT_MAX_AUDIO_BYTES);
    assert.equal(getMaxAudioBytes("65536"), 65536);
    assert.throws(() => getMaxAudioBytes(""), /between/);
    assert.throws(() => getMaxAudioBytes("12"), /between/);
    assert.deepEqual(await readLimitedAudioResponse(audioResponse(["abc"], "3"), 10), Buffer.from("abc"));
    await assert.rejects(readLimitedAudioResponse(audioResponse(["x"], "11"), 10), { code: "AUDIO_SIZE_LIMIT" });
    await assert.rejects(readLimitedAudioResponse(audioResponse(["123", "456"], null), 5), { code: "AUDIO_SIZE_LIMIT" });
    await assert.rejects(readLimitedAudioResponse(audioResponse(["abc"], "4"), 10), { code: "AUDIO_LENGTH_MISMATCH" });
});

test("TTS route rejects oversized remote audio and handles missing or inaccurate Content-Length", async t => {
    let localCalls = 0;
    const local = (python, args, _options, callback) => { localCalls++; callback(new Error("unexpected local fallback")); return { kill() {} }; };
    const oversized = await createTtsTestServer(t, { remote: true, execFileMock: local,
        fetcher: async () => fakeAudioResponse([Buffer.alloc(65537)], null) });
    const tooLarge = await fetch(oversized.url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: "hello" }) });
    assert.equal(tooLarge.status, 413);
    assert.equal(localCalls, 0, "oversized remote output must not fall back to local synthesis");

    const withoutLength = await createTtsTestServer(t, { remote: true,
        fetcher: async () => fakeAudioResponse([Buffer.from("small audio")], null) });
    const accepted = await fetch(withoutLength.url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: "hello" }) });
    assert.equal(accepted.status, 200);
    assert.equal(Buffer.from(await accepted.arrayBuffer()).toString(), "small audio");

    const inaccurate = await createTtsTestServer(t, { remote: true, execFileMock: local,
        fetcher: async () => fakeAudioResponse([Buffer.from("abc")], "4") });
    const mismatch = await fetch(inaccurate.url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: "hello" }) });
    assert.equal(mismatch.status, 503);
    assert.equal(localCalls, 0, "inaccurately sized remote audio must not be silently accepted or synthesized as fallback");
});

test("Mohammad voice requests explicitly select the local Murivo model", async t => {
    let remoteCalls = 0;
    let localCalls = 0;
    const server = await createTtsTestServer(t, {
        remote: true,
        fetcher: async () => { remoteCalls++; throw new Error("Murivo selection must not call 9jaLingo"); },
        execFileMock: (_python, args, _options, callback) => {
            localCalls++;
            const outputPath = args[args.indexOf("--out") + 1];
            fs.writeFileSync(outputPath, Buffer.from("verified local Murivo WAV"));
            callback();
            return { kill() {} };
        }
    });
    const response = await fetch(server.url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: "Sannu", provider: "murivo" })
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("content-type"), "audio/wav");
    assert.equal(Buffer.from(await response.arrayBuffer()).toString(), "verified local Murivo WAV");
    assert.equal(localCalls, 1);
    assert.equal(remoteCalls, 0);
});

test("TTS route honors client cancellation before the remote provider starts", async t => {
    let remoteCalls = 0; let localCalls = 0;
    const server = await createTtsTestServer(t, { remote: true,
        requireUser: (_request, _response, next) => setTimeout(next, 100),
        fetcher: async () => { remoteCalls++; throw new Error("provider should not run"); },
        execFileMock: () => { localCalls++; return { kill() {} }; }
    });
    const controller = new AbortController();
    const response = fetch(server.url, { method: "POST", signal: controller.signal,
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: "hello" }) }).catch(() => null);
    await new Promise(resolve => setTimeout(resolve, 15));
    controller.abort(); await response;
    await new Promise(resolve => setTimeout(resolve, 150));
    assert.equal(remoteCalls, 0);
    assert.equal(localCalls, 0);
});

test("TTS route checks cancellation before starting local synthesis", async t => {
    let localCalls = 0; let tempPreparationStarted;
    const preparing = new Promise(resolve => { tempPreparationStarted = resolve; });
    let releaseTempPreparation;
    const tempGate = new Promise(resolve => { releaseTempPreparation = resolve; });
    const server = await createTtsTestServer(t, {
        makeTempDir: async prefix => { tempPreparationStarted(); await tempGate; return fs.promises.mkdtemp(prefix); },
        execFileMock: () => { localCalls++; return { kill() {} }; }
    });
    const controller = new AbortController();
    const response = fetch(server.url, { method: "POST", signal: controller.signal,
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: "hello" }) }).catch(() => null);
    await preparing; controller.abort(); releaseTempPreparation(); await response;
    await waitForCondition(async () => (await fs.promises.readdir(server.tempRoot)).length === 0);
    assert.equal(localCalls, 0);
});

test("TTS route enforces local output limits and cleans its temporary directory", async t => {
    let localCalls = 0;
    let generatedPath = "";
    const server = await createTtsTestServer(t, { execFileMock: (python, args, _options, callback) => {
        localCalls++;
        const outputPath = args[args.indexOf("--out") + 1];
        generatedPath = outputPath;
        fs.writeFileSync(outputPath, Buffer.alloc(65537));
        callback(null, "", ""); return { kill() {} };
    } });
    const response = await fetch(server.url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: "hello" }) });
    assert.equal(response.status, 413);
    assert.equal(localCalls, 1);
    assert.ok(generatedPath);
    await waitForCondition(async () => (await fs.promises.readdir(server.tempRoot)).length === 0);
    assert.deepEqual(await fs.promises.readdir(server.tempRoot), []);
});

test("TTS route cancels remote streaming and never invokes local fallback after disconnect", async t => {
    let fetchStarted; const started = new Promise(resolve => { fetchStarted = resolve; });
    let remoteAborted = false; let localCalls = 0;
    const server = await createTtsTestServer(t, { remote: true, execFileMock: () => { localCalls++; return { kill() {} }; },
        fetcher: (_url, options) => new Promise((_resolve, reject) => {
            fetchStarted();
            options.signal.addEventListener("abort", () => { remoteAborted = true; reject(Object.assign(new Error("aborted"), { name: "AbortError" })); }, { once: true });
        })
    });
    const controller = new AbortController();
    const response = fetch(server.url, { method: "POST", signal: controller.signal,
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: "hello" }) }).catch(() => null);
    await started; controller.abort(); await response;
    await waitForCondition(() => remoteAborted);
    assert.equal(localCalls, 0);
});

test("TTS route terminates local synthesis and cleans temp files on client disconnect", async t => {
    let localStarted; const started = new Promise(resolve => { localStarted = resolve; });
    let localKilled = false; let callback;
    const server = await createTtsTestServer(t, { execFileMock: (_python, _args, _options, done) => {
        callback = done; localStarted();
        return { kill() { if (!localKilled) { localKilled = true; setTimeout(() => callback(Object.assign(new Error("terminated"), { code: "ABORT_ERR" })), 10); } } };
    } });
    const controller = new AbortController();
    const response = fetch(server.url, { method: "POST", signal: controller.signal,
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: "hello" }) }).catch(() => null);
    await started; controller.abort(); await response;
    await waitForCondition(() => localKilled && fs.existsSync(server.tempRoot));
    await waitForCondition(async () => (await fs.promises.readdir(server.tempRoot)).length === 0);
    assert.equal(localKilled, true);
});

test("fingerprint startup recovers shutdown pauses and preserves administrator pauses", () => {
    const timestamp = new Date().toISOString();
    for (const [movieId, jobId] of [["shutdown-movie", "shutdown-paused-job"], ["admin-movie", "admin-paused-job"],
        ["shutdown-processing-movie", "shutdown-processing-job"], ["admin-processing-movie", "admin-processing-job"]]) {
        phaseADatabase.prepare(`INSERT INTO movies(id,title,original_title,studio,movie_path,permission_confirmed,review_status,created_at,updated_at)
            VALUES (?, ?, ?, 'Test Studio', '', 0, 'pending', ?, ?)`).run(movieId, movieId, movieId, timestamp, timestamp);
        phaseADatabase.prepare(`INSERT INTO processing_jobs(id,movie_id,status,processing_stage,pause_requested,created_at,updated_at)
            VALUES (?,?,?, ?,?,?,?)`).run(jobId, movieId,
            jobId.startsWith("shutdown") ? "paused" : "paused",
            jobId.startsWith("shutdown") ? "shutdown paused" : "paused",
            jobId.startsWith("shutdown") ? 1 : 1, timestamp, timestamp);
    }
    phaseADatabase.prepare("UPDATE processing_jobs SET status='processing',processing_stage='shutdown requested',pause_requested=1 WHERE id='shutdown-processing-job'").run();
    phaseADatabase.prepare("UPDATE processing_jobs SET status='processing',processing_stage='pause requested',pause_requested=1 WHERE id='admin-processing-job'").run();
    phaseADatabase.prepare(`INSERT INTO segments(movie_id,segment_number,start_seconds,end_seconds,status,updated_at)
        VALUES ('shutdown-processing-movie',1,0,1,'processing',?)`).run(timestamp);
    resumeInterruptedJobs();
    assert.equal(phaseADatabase.prepare("SELECT status FROM processing_jobs WHERE id='shutdown-paused-job'").get().status, "waiting");
    assert.equal(phaseADatabase.prepare("SELECT status FROM processing_jobs WHERE id='admin-paused-job'").get().status, "paused");
    assert.equal(phaseADatabase.prepare("SELECT status FROM processing_jobs WHERE id='shutdown-processing-job'").get().status, "waiting");
    assert.equal(phaseADatabase.prepare("SELECT status FROM processing_jobs WHERE id='admin-processing-job'").get().status, "paused");
    assert.equal(phaseADatabase.prepare("SELECT status FROM segments WHERE movie_id='shutdown-processing-movie'").get().status, "waiting");
});

test("graceful shutdown is idempotent, rejects new requests, and closes SQLite last", async () => {
    const signals = new EventEmitter();
    const order = [];
    let closeCallback;
    const server = {
        listening: true,
        close(callback) { order.push("http-close-start"); closeCallback = callback; },
        closeIdleConnections() { order.push("idle-close"); },
        closeAllConnections() { order.push("force-http-close"); }
    };
    const app = { locals: { shuttingDown: false } };
    const controller = installGracefulShutdown({
        server, app, workers: [{ async stop() { order.push("nexus-stop"); } }],
        fingerprintWorker: {
            stopAcceptingJobs() { order.push("fingerprint-stop"); },
            async waitForIdle() { order.push("fingerprint-idle"); return true; }
        },
        database: { close() { order.push("database-close"); } }, processRef: signals, graceMs: 1500
    });
    signals.emit("SIGTERM");
    const pending = controller.shutdown("SIGINT");
    assert.equal(app.locals.shuttingDown, true);
    assert.equal(signals.listenerCount("SIGTERM"), 1);
    closeCallback();
    assert.equal(await pending, true);
    assert.ok(order.indexOf("database-close") > order.indexOf("fingerprint-idle"));
    assert.ok(order.indexOf("database-close") > order.indexOf("http-close-start"));
    controller.dispose();
    assert.equal(signals.listenerCount("SIGTERM"), 0);
});

test("shutdown request gate returns 503 after shutdown begins", async t => {
    const app = express();
    installShutdownRequestGate(app);
    app.get("/work", (_request, response) => response.json({ accepted: true }));
    const server = app.listen(0, "127.0.0.1");
    t.after(() => new Promise(resolve => server.close(resolve)));
    await new Promise(resolve => server.once("listening", resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    assert.equal((await fetch(`${base}/work`)).status, 200);
    app.locals.shuttingDown = true;
    const response = await fetch(`${base}/work`);
    assert.equal(response.status, 503);
    assert.match((await response.json()).error, /shutting down/i);
});

test("shutdown forces process exit when an in-flight connection exceeds its deadline", async () => {
    const signals = new EventEmitter();
    let exitCode;
    const controller = installGracefulShutdown({
        server: { listening: true, close() {}, closeAllConnections() {} }, app: { locals: {} }, workers: [],
        fingerprintWorker: { stopAcceptingJobs() {}, async waitForIdle() { return true; } },
        database: { close() { assert.fail("Database must stay open while HTTP work is undrained."); } },
        processRef: Object.assign(signals, { exit(code) { exitCode = code; } }), graceMs: 1000
    });
    assert.equal(await controller.shutdown("SIGTERM"), false);
    assert.equal(exitCode, 1);
    controller.dispose();
});
