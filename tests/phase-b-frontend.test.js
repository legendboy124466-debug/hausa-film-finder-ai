"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const projectRoot = path.join(__dirname, "..");

function extractFunction(source, name) {
    const asyncMarker = `async function ${name}(`;
    const regularMarker = `function ${name}(`;
    const asyncStart = source.indexOf(asyncMarker);
    const regularStart = source.indexOf(regularMarker);
    const start = asyncStart !== -1 && (regularStart === -1 || asyncStart < regularStart)
        ? asyncStart
        : regularStart;
    assert.notEqual(start, -1, `Could not find ${name}`);
    const signatureEnd = source.indexOf(") {", start);
    assert.notEqual(signatureEnd, -1, `Could not find ${name} body`);
    const open = signatureEnd + 2;
    let depth = 0;
    let quote = null;
    let lineComment = false;
    let blockComment = false;
    for (let index = open; index < source.length; index++) {
        const char = source[index];
        const next = source[index + 1];
        if (lineComment) {
            if (char === "\n") lineComment = false;
            continue;
        }
        if (blockComment) {
            if (char === "*" && next === "/") { blockComment = false; index++; }
            continue;
        }
        if (quote) {
            if (char === "\\") { index++; continue; }
            if (char === quote) quote = null;
            continue;
        }
        if (char === "/" && next === "/") { lineComment = true; index++; continue; }
        if (char === "/" && next === "*") { blockComment = true; index++; continue; }
        if (["'", '"', "`"] .includes(char)) { quote = char; continue; }
        if (char === "{") depth++;
        if (char === "}" && --depth === 0) return source.slice(start, index + 1);
    }
    throw new Error(`Could not find end of ${name}`);
}

function loadFunction(file, name, prelude, globals = {}) {
    const source = fs.readFileSync(path.join(projectRoot, file), "utf8");
    const body = `${prelude}\n${extractFunction(source, name)}\nglobalThis.subject = ${name};`;
    const context = vm.createContext({
        AbortController, Date, Error, Promise, TypeError, setTimeout, clearTimeout,
        ...globals
    });
    vm.runInContext(body, context, { filename: file });
    return context.subject;
}

function abortableJson(signal) {
    return new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () => {
            const error = new Error("The operation was aborted.");
            error.name = "AbortError";
            reject(error);
        }, { once: true });
    });
}

test("app API request deadline remains active while JSON body is pending", async () => {
    let requestSignal;
    const fetchWithRetry = loadFunction(
        "app.js",
        "fetchWithRetry",
        "const API_TIMEOUT_MS = 25; const API_MAX_RETRIES = 0;",
        { fetch: async (_url, options) => {
            requestSignal = options.signal;
            return { json: () => abortableJson(requestSignal) };
        } }
    );
    await assert.rejects(
        fetchWithRetry("/fixture", {}, (response, signal) => response.json().catch((error) => {
            if (signal.aborted) throw error;
            return {};
        })),
        /timeout/i
    );
    assert.equal(requestSignal.aborted, true);
});

test("social API request deadline remains active while JSON body is pending", async () => {
    let requestSignal;
    const socialFetchWithRetry = loadFunction(
        "social.js",
        "socialFetchWithRetry",
        "const SOCIAL_API_TIMEOUT_MS = 25; const SOCIAL_API_MAX_RETRIES = 0;",
        {
            t: () => "request timed out",
            fetch: async (_url, options) => {
                requestSignal = options.signal;
                return { json: () => abortableJson(requestSignal) };
            }
        }
    );
    await assert.rejects(socialFetchWithRetry("/fixture", {}), /timed out/i);
    assert.equal(requestSignal.aborted, true);
});

test("app request helper preserves caller cancellation and does not retry it", async () => {
    let attempts = 0;
    const fetchWithRetry = loadFunction(
        "app.js",
        "fetchWithRetry",
        "const API_TIMEOUT_MS = 1000; const API_MAX_RETRIES = 3;",
        { fetch: async (_url, options) => {
            attempts++;
            return { json: () => abortableJson(options.signal) };
        } }
    );
    const caller = new AbortController();
    const pending = fetchWithRetry("/fixture", { signal: caller.signal }, (response, signal) =>
        response.json().catch((error) => { if (signal.aborted) throw error; return {}; })
    );
    setTimeout(() => caller.abort(), 10);
    await assert.rejects(pending, { name: "AbortError" });
    assert.equal(attempts, 1);
});

test("authentication route policy permits public pages and redirects protected pages", () => {
    const helper = loadFunction("app.js", "cineoraUnauthenticatedRoute", "", {});
    assert.equal(helper("home", "home", true, false), null);
    assert.equal(helper("movies", "movieDetailSection", true, false), null);
    assert.equal(helper("mohammad", "mohammad", true, false), null);
    assert.equal(helper("more", "accountArea", true, false), null);
    assert.deepEqual(
        JSON.parse(JSON.stringify(helper("community", "community", true, false))),
        { name: "more", routeId: "accountArea" }
    );
    assert.equal(helper("profile", "profile", true, true), null);
    assert.equal(helper("chat", "chat", false, false), null);
});

test("router applies the access policy to clicks, history, hash changes, and auth resolution", () => {
    const source = fs.readFileSync(path.join(projectRoot, "app.js"), "utf8");
    assert.match(source, /const redirect = cineoraUnauthenticatedRoute\(name, routeId, authResolved, routeAuthenticated\)/);
    assert.match(source, /document\.addEventListener\("click"/);
    assert.match(source, /window\.addEventListener\("popstate"/);
    assert.match(source, /window\.addEventListener\("hashchange"/);
    assert.match(source, /window\.addEventListener\("hf:auth"/);
    assert.match(source, /history\.pushState\(null, "", "#" \+ newHash\)/);
    assert.match(source, /history\.replaceState\(null, "", `#\$\{routeId\}`\)/);
    const social = fs.readFileSync(path.join(projectRoot, "social.js"), "utf8");
    assert.doesNotMatch(social, /window\.addEventListener\("hashchange",\s*\(\)\s*=>\s*\{\s*if\s*\(!currentUser/);
    assert.match(social, /new CustomEvent\("hf:auth", \{ detail: \{ authenticated: isAuthenticated \} \}\)/);
});
