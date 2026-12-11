const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { DatabaseSync } = require("node:sqlite");
const { permissionForAdminRequest } = require("../backend/admin-permissions");
const { recordAiUsage } = require("../backend/ai-admin");

const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "cineora-admin-control-test-"));
process.env.DATABASE_PATH = path.join(temporaryDirectory, "control-center.sqlite");
process.env.MOVIE_UPLOAD_DIR = path.join(temporaryDirectory, "movies");
process.env.POSTER_UPLOAD_DIR = path.join(temporaryDirectory, "posters");
process.env.MERLIN_UPLOAD_DIR = path.join(temporaryDirectory, "merlin");
process.env.ADMIN_USERNAME = "cineora-test-owner";
process.env.ADMIN_PASSWORD = "Owner-test-credential-14!";
process.env.SESSION_SECRET = crypto.randomBytes(32).toString("hex");
process.env.NODE_ENV = "test";
process.env.OPENAI_API_KEY = "";
process.env.GEMINI_API_KEY = "";

const originalLoadEnvFile = process.loadEnvFile;
process.loadEnvFile = () => {};
let createApp;
let database;
try {
    ({ createApp } = require("../backend/server"));
    ({ database } = require("../backend/database"));
} finally {
    process.loadEnvFile = originalLoadEnvFile;
}
const { streamOpenAIChat } = require("../backend/mohammad-ai");
const { streamLocalChat } = require("../backend/local-ai-provider");

let server;
let baseUrl;

async function request(pathname, options = {}) {
    return fetch(`${baseUrl}${pathname}`, options);
}

async function login(username, password) {
    const response = await request("/api/admin/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password })
    });
    return {
        response,
        cookie: response.headers.get("set-cookie")?.split(";")[0] || ""
    };
}

before(async () => {
    server = createApp().listen(0);
    await new Promise((resolve, reject) => {
        server.once("listening", resolve);
        server.once("error", reject);
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    if (database) database.close();
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
});

test("configured Owner can provision least-privilege Admins and cannot expose credentials", async () => {
    const ownerLogin = await login(process.env.ADMIN_USERNAME, process.env.ADMIN_PASSWORD);
    assert.equal(ownerLogin.response.status, 200);
    assert.ok(ownerLogin.cookie.startsWith("hf_admin="));
    const ownerSession = await request("/api/admin/me", { headers: { Cookie: ownerLogin.cookie } });
    const owner = await ownerSession.json();
    assert.equal(owner.role, "owner");
    assert.equal(owner.owner, true);
    const overviewResponse = await request("/api/admin/overview", { headers: { Cookie: ownerLogin.cookie } });
    assert.equal(overviewResponse.status, 200);
    const overview = await overviewResponse.json();
    assert.equal(typeof overview.stats.users, "number");
    assert.equal(typeof overview.stats.openReports, "number");
    assert.ok(Array.isArray(overview.alerts));

    const created = await request("/api/admin/admins", {
        method: "POST",
        headers: { Cookie: ownerLogin.cookie, "Content-Type": "application/json" },
        body: JSON.stringify({
            username: "catalog-reviewer",
            password: "Catalog-reviewer-test-14!",
            permissions: ["media.read"]
        })
    });
    assert.equal(created.status, 201);
    const createdBody = await created.json();
    assert.deepEqual(createdBody.admin.permissions, ["media.read"]);
    assert.doesNotMatch(JSON.stringify(createdBody), /password_hash|password_salt|passwordHash|passwordSalt/i);

    const adminLogin = await login("catalog-reviewer", "Catalog-reviewer-test-14!");
    assert.equal(adminLogin.response.status, 200);
    const adminSession = await request("/api/admin/me", { headers: { Cookie: adminLogin.cookie } });
    const admin = await adminSession.json();
    assert.equal(admin.role, "admin");
    assert.deepEqual(admin.permissions, ["media.read"]);
    assert.equal(admin.owner, false);

    const mediaRead = await request("/api/admin/movies", { headers: { Cookie: adminLogin.cookie } });
    assert.equal(mediaRead.status, 200);
    const ownerOnly = await request("/api/admin/admins", { headers: { Cookie: adminLogin.cookie } });
    assert.equal(ownerOnly.status, 403);
    const deniedWrite = await request("/api/admin/studios", {
        method: "POST",
        headers: { Cookie: adminLogin.cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Denied studio", permissionStatus: "unverified", authorizedLinks: [] })
    });
    assert.equal(deniedWrite.status, 403);
});

test("Admin route permission mapping separates view, change, delete and Owner operations", () => {
    assert.equal(permissionForAdminRequest("GET", "/api/admin/movies"), "media.read");
    assert.equal(permissionForAdminRequest("POST", "/api/admin/movies"), "media.manage");
    assert.equal(permissionForAdminRequest("DELETE", "/api/admin/movies/movie-1"), "media.delete");
    assert.equal(permissionForAdminRequest("POST", "/api/admin/jobs/job-1/pause"), "media.process");
    assert.equal(permissionForAdminRequest("POST", "/api/admin/homepage-settings/draft"), "settings.manage");
    assert.equal(permissionForAdminRequest("POST", "/api/admin/homepage-settings/publish"), "settings.publish");
    assert.equal(permissionForAdminRequest("GET", "/api/admin/admins"), "owner.only");
    assert.equal(permissionForAdminRequest("POST", "/api/admin/owner-agent/tasks"), "owner.only");
});

test("Owner permission updates and suspension revoke existing Admin sessions", async () => {
    const ownerLogin = await login(process.env.ADMIN_USERNAME, process.env.ADMIN_PASSWORD);
    const created = await request("/api/admin/admins", {
        method: "POST",
        headers: { Cookie: ownerLogin.cookie, "Content-Type": "application/json" },
        body: JSON.stringify({
            username: "studio-manager",
            password: "Studio-manager-test-14!",
            permissions: ["media.read"]
        })
    });
    const adminId = (await created.json()).admin.id;
    const adminLogin = await login("studio-manager", "Studio-manager-test-14!");
    assert.equal(adminLogin.response.status, 200);

    const changed = await request(`/api/admin/admins/${encodeURIComponent(adminId)}`, {
        method: "PATCH",
        headers: { Cookie: ownerLogin.cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ permissions: ["media.read", "media.manage"] })
    });
    assert.equal(changed.status, 200);
    const expiredSession = await request("/api/admin/me", { headers: { Cookie: adminLogin.cookie } });
    assert.equal(expiredSession.status, 401);

    const reauthenticated = await login("studio-manager", "Studio-manager-test-14!");
    assert.equal(reauthenticated.response.status, 200);
    const permittedWrite = await request("/api/admin/studios", {
        method: "POST",
        headers: { Cookie: reauthenticated.cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Authorized studio", permissionStatus: "unverified", authorizedLinks: [] })
    });
    assert.equal(permittedWrite.status, 201);

    const suspended = await request(`/api/admin/admins/${encodeURIComponent(adminId)}`, {
        method: "PATCH",
        headers: { Cookie: ownerLogin.cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ suspended: true })
    });
    assert.equal(suspended.status, 200);
    const afterSuspension = await request("/api/admin/me", { headers: { Cookie: reauthenticated.cookie } });
    assert.equal(afterSuspension.status, 401);
});

test("Admin audit feed is permission-gated and contains sanitized changes only", async () => {
    const ownerLogin = await login(process.env.ADMIN_USERNAME, process.env.ADMIN_PASSWORD);
    const feed = await request("/api/admin/audit-logs?limit=20", { headers: { Cookie: ownerLogin.cookie } });
    assert.equal(feed.status, 200);
    const body = await feed.json();
    assert.ok(body.entries.some((entry) => entry.action.includes("/api/admin/admins")));
    assert.doesNotMatch(JSON.stringify(body), /password|passwordHash|passwordSalt|cookie|sessionId/i);

    const denied = await request("/api/admin/audit-logs");
    assert.equal(denied.status, 401);
});

test("AI controls never return secrets, enforce ai.configure, and report provider-reported usage", async () => {
    const ownerLogin = await login(process.env.ADMIN_USERNAME, process.env.ADMIN_PASSWORD);
    const unauthenticated = await request("/api/admin/ai/control");
    assert.equal(unauthenticated.status, 401);
    const initial = await request("/api/admin/ai/control", { headers: { Cookie: ownerLogin.cookie } });
    assert.equal(initial.status, 200);
    const initialBody = await initial.json();
    assert.doesNotMatch(JSON.stringify(initialBody), /api[_-]?key|secret|password/i);
    assert.equal(initialBody.pricing.available, false);

    const readOnlyCreated = await request("/api/admin/admins", {
        method: "POST", headers: { Cookie: ownerLogin.cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ username: "ai-read-reviewer", password: "AI-read-reviewer-test-14!", permissions: ["ai.read"] })
    });
    assert.equal(readOnlyCreated.status, 201);
    const readerLogin = await login("ai-read-reviewer", "AI-read-reviewer-test-14!");
    const deniedUpdate = await request("/api/admin/ai/control", {
        method: "PATCH", headers: { Cookie: readerLogin.cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ primaryProvider: "openai" })
    });
    assert.equal(deniedUpdate.status, 403);

    const saved = await request("/api/admin/ai/control", {
        method: "PATCH", headers: { Cookie: ownerLogin.cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ primaryProvider: "openai", fallbackEnabled: false, openaiModel: "gpt-safe-model" })
    });
    assert.equal(saved.status, 200);
    assert.equal((await saved.json()).settings.models.openai, "gpt-safe-model");
    const invalidModel = await request("/api/admin/ai/control", {
        method: "PATCH", headers: { Cookie: ownerLogin.cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ openaiModel: "https://provider.example/key" })
    });
    assert.equal(invalidModel.status, 400);

    assert.equal(recordAiUsage(database, "openai", { inputTokens: 23, outputTokens: 11 }), true);
    assert.equal(recordAiUsage(database, "openai", { inputTokens: -1, outputTokens: 11 }), false);
    const usage = await request("/api/admin/ai/usage?days=30", { headers: { Cookie: ownerLogin.cookie } });
    assert.equal(usage.status, 200);
    const usageBody = await usage.json();
    assert.ok(usageBody.entries.some((entry) => entry.provider === "openai" && entry.inputTokens === 23 && entry.outputTokens === 11));
    assert.equal(usageBody.pricing.available, false);
    assert.doesNotMatch(JSON.stringify(usageBody), /password|cookie|api[_-]?key/i);
});

test("AI usage callbacks accept provider token counts without network access", async () => {
    const previousKey = process.env.OPENAI_API_KEY;
    const previousModel = process.env.MOHAMMAD_AI_MODEL;
    const originalFetch = global.fetch;
    process.env.OPENAI_API_KEY = "test-only-placeholder-key";
    process.env.MOHAMMAD_AI_MODEL = "test-local-model";
    const encoder = new TextEncoder();
    try {
        global.fetch = async (url, options) => {
            if (String(url).includes("api.openai.com")) {
                assert.equal(options.headers.Authorization, "Bearer test-only-placeholder-key");
                const events = [
                    { choices: [{ delta: { content: "hello" } }] },
                    { choices: [], usage: { prompt_tokens: 9, completion_tokens: 3 } }
                ];
                const body = new ReadableStream({ start(controller) {
                    for (const event of events) controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
                    controller.enqueue(encoder.encode("data: [DONE]\n\n")); controller.close();
                } });
                return new Response(body, { status: 200 });
            }
            const chunks = [
                { message: { content: "local" }, done: false },
                { message: { content: "" }, done: true, prompt_eval_count: 8, eval_count: 2 }
            ].map((entry) => `${JSON.stringify(entry)}\n`).join("");
            return new Response(chunks, { status: 200 });
        };
        const openAiUsage = [];
        await streamOpenAIChat({ messages: [{ role: "system", content: "s" }, { role: "user", content: "u" }], onToken() {}, onUsage: (usage) => openAiUsage.push(usage) });
        assert.deepEqual(openAiUsage, [{ inputTokens: 9, outputTokens: 3 }]);
        const localUsage = [];
        await streamLocalChat({ messages: [{ role: "user", content: "u" }], onToken() {}, onUsage: (usage) => localUsage.push(usage) });
        assert.deepEqual(localUsage, [{ inputTokens: 8, outputTokens: 2 }]);
    } finally {
        global.fetch = originalFetch;
        if (previousKey === undefined) delete process.env.OPENAI_API_KEY;
        else process.env.OPENAI_API_KEY = previousKey;
        if (previousModel === undefined) delete process.env.MOHAMMAD_AI_MODEL;
        else process.env.MOHAMMAD_AI_MODEL = previousModel;
    }
});

test("community post and comment moderation is permission-gated, reversible, and audited", async () => {
    const ownerLogin = await login(process.env.ADMIN_USERNAME, process.env.ADMIN_PASSWORD);
    const timestamp = new Date().toISOString();
    database.prepare(`INSERT INTO users (id, username, phone_number, password_hash, password_salt, role, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 'user', ?, ?)`).run("moderation-author", "moderation-author", "+15555550124", "test-hash", "test-salt", timestamp, timestamp);
    database.prepare("INSERT INTO profiles (user_id, full_name, updated_at) VALUES (?, ?, ?)")
        .run("moderation-author", "Community Author", timestamp);
    database.prepare(`INSERT INTO posts (id, author_id, content, created_at) VALUES (?, ?, ?, ?)`)
        .run("moderation-post", "moderation-author", "A public moderation fixture post", timestamp);
    database.prepare(`INSERT INTO comments (id, post_id, author_id, content, created_at) VALUES (?, ?, ?, ?, ?)`)
        .run("moderation-comment", "moderation-post", "moderation-author", "A comment for moderation", timestamp);

    const readOnlyCreated = await request("/api/admin/admins", {
        method: "POST", headers: { Cookie: ownerLogin.cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ username: "community-reader", password: "Community-reader-test-14!", permissions: ["community.read"] })
    });
    assert.equal(readOnlyCreated.status, 201);
    const readerLogin = await login("community-reader", "Community-reader-test-14!");
    const readPosts = await request("/api/admin/social/posts", { headers: { Cookie: readerLogin.cookie } });
    assert.equal(readPosts.status, 200);
    const postData = await readPosts.json();
    assert.ok(postData.posts.some((post) => post.id === "moderation-post"));
    assert.doesNotMatch(JSON.stringify(postData), /\+15555550124|phone_number|authorId/i);
    const readComments = await request("/api/admin/social/posts/moderation-post/comments", { headers: { Cookie: readerLogin.cookie } });
    assert.equal(readComments.status, 200);
    assert.equal((await readComments.json()).comments[0].id, "moderation-comment");
    const readBoostHistory = await request("/api/admin/social/boost-history", { headers: { Cookie: readerLogin.cookie } });
    assert.equal(readBoostHistory.status, 200);
    const deniedBoost = await request("/api/admin/social/posts/moderation-post/boost", {
        method: "POST", headers: { Cookie: readerLogin.cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ amount: 500, note: "should be denied" })
    });
    assert.equal(deniedBoost.status, 403);
    const denied = await request("/api/admin/social/posts/moderation-post", {
        method: "PATCH", headers: { Cookie: readerLogin.cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ action: "remove" })
    });
    assert.equal(denied.status, 403);

    const removedPost = await request("/api/admin/social/posts/moderation-post", {
        method: "PATCH", headers: { Cookie: ownerLogin.cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ action: "remove" })
    });
    assert.equal(removedPost.status, 200);
    assert.ok(database.prepare("SELECT removed_at FROM posts WHERE id = ?").get("moderation-post").removed_at);
    const restoredPost = await request("/api/admin/social/posts/moderation-post", {
        method: "PATCH", headers: { Cookie: ownerLogin.cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ action: "restore" })
    });
    assert.equal(restoredPost.status, 200);
    assert.equal(database.prepare("SELECT removed_at FROM posts WHERE id = ?").get("moderation-post").removed_at, null);
    const boost = await request("/api/admin/social/posts/moderation-post/boost", {
        method: "POST", headers: { Cookie: ownerLogin.cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ amount: 500, note: "Outstanding community post" })
    });
    assert.equal(boost.status, 201);
    assert.equal(database.prepare("SELECT SUM(amount) AS amount FROM admin_post_boosts WHERE post_id = ?").get("moderation-post").amount, 500);
    const removedComment = await request("/api/admin/social/comments/moderation-comment", {
        method: "PATCH", headers: { Cookie: ownerLogin.cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ action: "remove" })
    });
    assert.equal(removedComment.status, 200);
    const restoredComment = await request("/api/admin/social/comments/moderation-comment", {
        method: "PATCH", headers: { Cookie: ownerLogin.cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ action: "restore" })
    });
    assert.equal(restoredComment.status, 200);
    const audit = await request("/api/admin/audit-logs?limit=100", { headers: { Cookie: ownerLogin.cookie } });
    const auditText = JSON.stringify(await audit.json());
    assert.match(auditText, /social\/posts/);
    assert.match(auditText, /social\/comments/);
});

test("Actor and cast management reuses Film Intelligence tables without replacing legacy cast data", async () => {
    const ownerLogin = await login(process.env.ADMIN_USERNAME, process.env.ADMIN_PASSWORD);
    const timestamp = new Date().toISOString();
    database.prepare(`INSERT INTO movies (id, title, original_title, studio, actors_json, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)`).run("actor-fixture-movie", "Actor Fixture Film", "Actor Fixture Film", "Test Studio", '["Legacy Cast Name"]', timestamp, timestamp);
    const unauthenticated = await request("/api/admin/actors");
    assert.equal(unauthenticated.status, 401);
    const created = await request("/api/admin/actors", {
        method: "POST", headers: { Cookie: ownerLogin.cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ canonicalName: "Test Actor Profile", biography: "Test-only profile", country: "Nigeria", industry: "Hausa", languages: ["Hausa"] })
    });
    assert.equal(created.status, 201);
    const actorId = (await created.json()).actor.id;
    const alias = await request(`/api/admin/actors/${actorId}/aliases`, {
        method: "POST", headers: { Cookie: ownerLogin.cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ alias: "Actor Alias" })
    });
    assert.equal(alias.status, 201);
    const cast = await request("/api/admin/movies/actor-fixture-movie/cast", {
        method: "POST", headers: { Cookie: ownerLogin.cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ actorId, characterName: "Test Character", roleType: "lead" })
    });
    assert.equal(cast.status, 201);
    const castId = (await cast.json()).castMember.id;
    const castList = await request("/api/admin/movies/actor-fixture-movie/cast", { headers: { Cookie: ownerLogin.cookie } });
    assert.equal((await castList.json()).cast[0].id, castId);
    const updatedActor = await request(`/api/admin/actors/${actorId}`, {
        method: "PATCH", headers: { Cookie: ownerLogin.cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ verificationStatus: "verified" })
    });
    assert.equal(updatedActor.status, 200);
    const updatedCast = await request(`/api/admin/cast/${castId}`, {
        method: "PATCH", headers: { Cookie: ownerLogin.cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ verificationStatus: "verified" })
    });
    assert.equal(updatedCast.status, 200);
    const actorList = await request("/api/admin/actors?q=Alias", { headers: { Cookie: ownerLogin.cookie } });
    assert.equal((await actorList.json()).actors[0].canonicalName, "Test Actor Profile");
    assert.equal(database.prepare("SELECT actors_json FROM movies WHERE id = ?").get("actor-fixture-movie").actors_json, '["Legacy Cast Name"]');
    const deleteCast = await request(`/api/admin/cast/${castId}`, { method: "DELETE", headers: { Cookie: ownerLogin.cookie } });
    assert.equal(deleteCast.status, 200);
    const audit = await request("/api/admin/audit-logs?limit=100", { headers: { Cookie: ownerLogin.cookie } });
    assert.match(JSON.stringify(await audit.json()), /actors/);
});

test("Owner Operations exposes safe status and verifies only the latest external backup", async () => {
    const ownerLogin = await login(process.env.ADMIN_USERNAME, process.env.ADMIN_PASSWORD);
    const previousBackupRoot = process.env.CINEORA_BACKUP_DIR;
    const backupRoot = path.join(temporaryDirectory, "external-backups");
    const backupFolder = path.join(backupRoot, "hausa-film-finder-20261203T120000Z");
    fs.mkdirSync(path.join(backupFolder, "database"), { recursive: true });
    const backupDatabasePath = path.join(backupFolder, "database", "hausa-film-finder.sqlite");
    const backupDatabase = new DatabaseSync(backupDatabasePath);
    backupDatabase.exec("CREATE TABLE preserved (id TEXT PRIMARY KEY); INSERT INTO preserved VALUES ('ok');");
    backupDatabase.close();
    const bytes = fs.readFileSync(backupDatabasePath);
    const manifest = {
        format: "hausa-film-finder-backup", version: 1,
        created_at: new Date().toISOString(), database: "database/hausa-film-finder.sqlite",
        media_roots: [], files: [{
            path: "database/hausa-film-finder.sqlite", bytes: bytes.length,
            sha256: crypto.createHash("sha256").update(bytes).digest("hex")
        }]
    };
    fs.writeFileSync(path.join(backupFolder, "manifest.json"), JSON.stringify(manifest));
    process.env.CINEORA_BACKUP_DIR = backupRoot;
    try {
        const denied = await request("/api/admin/operations");
        assert.equal(denied.status, 401);
        const readOnlyCreated = await request("/api/admin/admins", {
            method: "POST", headers: { Cookie: ownerLogin.cookie, "Content-Type": "application/json" },
            body: JSON.stringify({ username: "ops-reader", password: "Operations-reader-14!", permissions: ["operations.read"] })
        });
        assert.equal(readOnlyCreated.status, 201);
        const readerLogin = await login("ops-reader", "Operations-reader-14!");
        const deniedOwnerData = await request("/api/admin/operations", { headers: { Cookie: readerLogin.cookie } });
        assert.equal(deniedOwnerData.status, 403);
        const initial = await request("/api/admin/operations", { headers: { Cookie: ownerLogin.cookie } });
        assert.equal(initial.status, 200);
        const initialData = await initial.json();
        assert.equal(initialData.backups.latest.verified, false);
        assert.doesNotMatch(JSON.stringify(initialData), /external-backups|[A-Z]:\\\\/);
        const verified = await request("/api/admin/operations/backup/verify", { method: "POST", headers: { Cookie: ownerLogin.cookie } });
        assert.equal(verified.status, 200);
        assert.equal((await verified.json()).verified, true);
        const after = await request("/api/admin/operations", { headers: { Cookie: ownerLogin.cookie } });
        assert.equal((await after.json()).backups.latest.verified, true);
        const audit = await request("/api/admin/audit-logs?limit=100", { headers: { Cookie: ownerLogin.cookie } });
        assert.match(JSON.stringify(await audit.json()), /backup\/verify/);
    } finally {
        if (previousBackupRoot === undefined) delete process.env.CINEORA_BACKUP_DIR;
        else process.env.CINEORA_BACKUP_DIR = previousBackupRoot;
    }
});
