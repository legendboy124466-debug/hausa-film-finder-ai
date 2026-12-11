"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const projectRoot = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(projectRoot, file), "utf8");
process.env.DATABASE_PATH = ":memory:";
const { createApp } = require("../backend/server");

test("responsive navigation exposes the requested public and account destinations", () => {
    const app = read("app.js");
    const html = read("index.html");
    const css = read("style.css");

    for (const route of ["home", "movies", "history", "profile", "community", "chat", "mohammad", "more"]) {
        assert.match(app, new RegExp(`^\\s*${route}:`, "m"), `${route} has a navigation label`);
    }
    assert.match(app, /history:\s*\{\s*en:\s*"History",\s*ha:\s*"Tarihi"/);
    assert.match(app, /profile:\s*\{\s*en:\s*"Profile",\s*ha:\s*"Bayanan Asusu"/);
    assert.match(app, /history:\s*"more"/);
    assert.match(app, /screenAliases\[id\]/);
    assert.match(html, /id="headerAccountLink"[^>]*href="#accountArea"|id="headerAccountLink"[^>]*href="#profile"/);
    assert.match(html, /class="admin-link" href="\/admin\/admin\.html"/);
    assert.match(app, /language === "ha" \? "Gudanarwa" : "Admin"/);
    const navLabels = app.match(/const labels = \{([\s\S]*?)\n    \};/)?.[1] || "";
    const navOrder = [...navLabels.matchAll(/^\s*([a-z]+):/gm)].map((match) => match[1]);
    assert.deepEqual(navOrder, ["home", "movies", "history", "community", "create", "chat", "mohammad", "profile", "more"]);
    assert.match(css, /@media \(min-width: 900px\)[\s\S]*?\.site-header > nav[\s\S]*?display: flex/);
    assert.match(css, /@media \(max-width: 899px\)[\s\S]*?\.bottom-nav[\s\S]*?position: fixed/);
    assert.match(css, /grid-template-columns: repeat\(9, minmax\(0, 1fr\)\)/);
    assert.doesNotMatch(css, /html:not\(\.cineora-authenticated\) body > \.site-header\s*\{\s*display:\s*none/);
    assert.doesNotMatch(css, /html:not\(\.cineora-authenticated\) body > main > section/);
    assert.match(html, /class="admin-link"[^>]*hidden/);
    assert.match(read("social.js"), /async function updateAdminNavigation\([\s\S]*?\/api\/admin\/me[\s\S]*?adminLink\.hidden = !response\.ok/);
    assert.match(css, /main \{ padding-bottom: calc\(76px \+ env\(safe-area-inset-bottom\)\)/);
});

test("Community creator offers camera, photo, gallery, and text publishing with compact sound and emoji controls", () => {
    const html = read("index.html");
    const social = read("social.js");
    const css = read("style.css");
    for (const mode of ["video", "photo", "gallery", "text"]) {
        assert.match(html, new RegExp(`data-creator-mode="${mode}"`));
    }
    for (const id of ["creatorCameraStatus", "creatorFlipButton", "creatorBeautyButton", "creatorFiltersButton", "creatorTimerButton", "creatorFlashButton", "creatorUploadButton", "creatorTextPostButton"]) {
        assert.match(html, new RegExp(`id="${id}"`));
    }
    assert.match(html, /id="creatorChoices"[^>]*hidden/);
    assert.match(social, /document\.querySelector\('\[data-creator-mode="video"\]'\)\?\.click\(\)/);
    assert.match(social, /if \(mode === "text"\)[\s\S]*?communityComposerDialog\.showModal\(\)/);
    assert.match(social, /querySelector\("\.bottom-nav"\)\?\.addEventListener\("click", event => \{[\s\S]*?event\.target\.closest\("\[data-open-creator\]"\)/);
    assert.match(social, /window\.communityAction\("♪", "Turn video sound on", "toggle-sound", post\)/);
    assert.match(social, /quickReactions[\s\S]*?\["❤️", "😂", "👏"\]/);
    assert.match(css, /community-action-button\[data-action="toggle-sound"\][\s\S]*?animation: none/);
});

test("Chat camera switches front and back, captures a photo, and releases its stream", () => {
    const html = read("index.html");
    const social = read("social.js");
    assert.match(html, /id="messageCameraDialog"/);
    assert.match(html, /id="flipMessageCamera"/);
    assert.match(html, /id="captureMessagePhoto"/);
    assert.doesNotMatch(html, /id="messageCameraInput"/);
    assert.match(social, /getUserMedia\([\s\S]*?facingMode:\s*\{\s*exact:\s*facing\s*\}/);
    assert.match(social, /messageCameraFacing === "environment" \? "user" : "environment"/);
    assert.match(social, /messageCameraStream\?\.getTracks\(\)\.forEach\(\(track\) => track\.stop\(\)\)/);
    assert.match(social, /messageCameraDialog\.addEventListener\("close", stopMessageCamera\)/);
    assert.match(social, /window\.addEventListener\("hashchange"[\s\S]*?messageCameraDialog\.close\(\)/);
    assert.match(social, /new File\(\[blob\], `chat-photo-/);
});

test("Mohammad AI keeps real chat, media analysis, auth, and voice flows in the redesigned workspace", () => {
    const app = read("app.js");
    const html = read("index.html");
    const backend = read("backend/mohammad-ai.js");

    for (const id of [
        "assistantHistorySidebar", "assistantNewConversation", "assistantHistoryList",
        "assistantHistoryToggle", "assistantForm", "chatMessages", "chatInput",
        "assistantMediaInput", "assistantSendButton", "assistantRetryButton", "assistantMicButton"
    ]) {
        assert.equal((html.match(new RegExp(`id="${id}"`, "g")) || []).length, 1, `${id} is present once`);
    }
    assert.match(html, /role="log"[^>]*aria-busy="false"/);
    assert.match(app, /async function sendAssistantMessage\(/);
    assert.match(app, /\/api\/mohammad-ai\/chat/);
    assert.match(app, /\/api\/mohammad-ai\/media/);
    assert.match(app, /formData\.append\("media", mediaFile, mediaFile\.name\)/);
    assert.match(app, /assistantRetryRequest = \{ question, mediaFile \}/);
    assert.match(app, /window\.SpeechRecognition \|\| window\.webkitSpeechRecognition/);
    assert.match(app, /\/api\/mohammad-ai\/tts/);
    assert.match(backend, /app\.post\(\s*"\/api\/mohammad-ai\/media"/);
    assert.match(backend, /app\.post\(\s*"\/api\/mohammad-ai\/chat"/);
    assert.match(backend, /getGeminiConfiguration\(\)/);
    assert.match(backend, /getOpenAIConfiguration\(\)/);
});

test("call-client.js is served as JavaScript by the existing app and Android asset pipeline", () => {
    const html = read("index.html");
    const server = read("backend/server.js");
    const android = read("scripts/prepare-android-web.js");
    const assetPath = path.join(projectRoot, "call-client.js");

    assert.equal(fs.existsSync(assetPath), true);
    assert.match(html, /<script src="call-client\.js" defer><\/script>/);
    assert.match(server, /app\.get\("\/call-client\.js", \(request, response\) => \{\s*response\.type\("application\/javascript"\)\.sendFile\(path\.join\(root, "call-client\.js"\)\);\s*\}\);/);
    assert.ok(server.indexOf('app.get("/call-client.js"') < server.indexOf("app.use((request, response) =>"), "asset route is registered before the JSON fallback");
    assert.match(android, /\["call-client\.js", "call-client\.js"\]/);
});

test("frontend routes return the active root assets and call-client has JavaScript MIME", async (t) => {
    const server = createApp().listen(0, "127.0.0.1");
    await new Promise((resolve, reject) => {
        server.once("listening", resolve);
        server.once("error", reject);
    });
    t.after(() => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())));
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    for (const [route, file, contentType] of [
        ["/", "index.html", "text/html"],
        ["/app.js", "app.js", "javascript"],
        ["/style.css", "style.css", "text/css"],
        ["/call-client.js", "call-client.js", "application/javascript"]
    ]) {
        const response = await fetch(`${baseUrl}${route}`);
        assert.equal(response.status, 200, `${route} returns HTTP 200`);
        assert.match(response.headers.get("content-type") || "", new RegExp(contentType));
        assert.equal(await response.text(), read(file), `${route} returns the active root ${file}`);
    }
});
