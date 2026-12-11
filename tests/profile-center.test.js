const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "cineora-profile-center-"));
process.env.DATABASE_PATH = path.join(tempDir, "profile-center.sqlite");
process.env.MOVIE_UPLOAD_DIR = path.join(tempDir, "movies");
process.env.POSTER_UPLOAD_DIR = path.join(tempDir, "posters");
process.env.MERLIN_UPLOAD_DIR = path.join(tempDir, "merlin");
process.env.SOCIAL_UPLOAD_DIR = path.join(tempDir, "social");
process.env.SAMPLE_UPLOAD_DIR = path.join(tempDir, "samples");
process.env.ADMIN_USERNAME = "profile-center-test-admin";
process.env.ADMIN_PASSWORD = "profile-center-test-password-long";
process.env.SESSION_SECRET = crypto.randomBytes(32).toString("hex");
process.env.OPENAI_API_KEY = "";
process.env.NODE_ENV = "test";
const originalLoadEnvFile = process.loadEnvFile;
process.loadEnvFile = () => {};
const { createApp } = require("../backend/server");
const { database } = require("../backend/database");
process.loadEnvFile = originalLoadEnvFile;

let server;
let baseUrl;
before(async () => {
    server = createApp().listen(0);
    await new Promise((resolve, reject) => {
        server.once("listening", resolve);
        server.once("error", reject);
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
    if (server?.listening) await new Promise((resolve) => server.close(resolve));
    if (database.open) database.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
});

async function register(phoneNumber, fullName) {
    const response = await fetch(`${baseUrl}/api/social/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phoneNumber, fullName, password: "profile-center-test-password", confirmPassword: "profile-center-test-password" })
    });
    assert.equal(response.status, 201);
    const user = (await response.json()).user;
    return { user, cookie: response.headers.get("set-cookie").split(";")[0] };
}

test("creator profile feed uses existing privacy rules and only returns that creator's posts", async () => {
    const creator = await register("+234 801 234 5011", "Public Creator");
    const viewer = await register("+234 801 234 5012", "Community Viewer");
    const postForm = new FormData();
    postForm.append("content", "Public creator profile post");
    const published = await fetch(`${baseUrl}/api/social/posts`, {
        method: "POST", headers: { Cookie: creator.cookie }, body: postForm
    });
    assert.ok([200, 201].includes(published.status), `post create returned ${published.status}`);

    const publicFeed = await fetch(`${baseUrl}/api/social/feed?author=${encodeURIComponent(creator.user.username)}&limit=20`, {
        headers: { Cookie: viewer.cookie }
    });
    assert.equal(publicFeed.status, 200);
    const publicPosts = (await publicFeed.json()).posts;
    assert.ok(publicPosts.some((post) => post.content === "Public creator profile post"), JSON.stringify({ published: await published.clone().json(), publicPosts }));
    assert.ok(publicPosts.every((post) => post.author.username === creator.user.username));

    const analyticsResponse = await fetch(`${baseUrl}/api/social/creator/analytics`, { headers: { Cookie: creator.cookie } });
    assert.equal(analyticsResponse.status, 200);
    const analytics = await analyticsResponse.json();
    assert.equal(analytics.summary.weeklyGrowthPercent, null);
    assert.equal(analytics.summary.totalWatchDurationMs, 0);

    const makePrivate = await fetch(`${baseUrl}/api/social/profile`, {
        method: "PUT", headers: { Cookie: creator.cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ fullName: creator.user.fullName, bio: "", isPrivate: true, messagePolicy: "everyone" })
    });
    assert.equal(makePrivate.status, 200);
    const privateFeed = await fetch(`${baseUrl}/api/social/feed?author=${encodeURIComponent(creator.user.username)}`, {
        headers: { Cookie: viewer.cookie }
    });
    assert.equal(privateFeed.status, 404);
});

test("account center keeps Community focused and formats unavailable analytics safely", () => {
    const fs = require("node:fs");
    const path = require("node:path");
    const app = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");
    const social = fs.readFileSync(path.join(__dirname, "..", "social.js"), "utf8");
    assert.match(app, /community: \["#community"\]/);
    assert.match(app, /"creator-studio": "more"/);
    assert.match(app, /"upload-center": "more"/);
    assert.match(social, /Not enough data/);
    assert.match(social, /Number\.isFinite\(Number\(value\)\)/);
    assert.match(social, /\/api\/social\/feed\?author=/);
});
