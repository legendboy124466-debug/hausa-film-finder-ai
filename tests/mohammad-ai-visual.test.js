"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const app = fs.readFileSync(path.join(root, "app.js"), "utf8");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const css = fs.readFileSync(path.join(root, "style.css"), "utf8");
const visualRuntime = fs.readFileSync(path.join(root, "mohammad-visual-runtime.js"), "utf8");

test("Mohammad AI empty state keeps the welcome artwork and removes the requested copy", () => {
    assert.match(html, /id="mohammadWelcome"/);
    assert.match(html, /class="mohammad-welcome-art"/);
    assert.doesNotMatch(html, /Barka da zuwa ga Mohammad AI|Ina nan don taimaka maka da tambayoyi|Neman fim da shirin kallon|Tarihin fina-finan Hausa|Shawarwarin rubutu da labari|Shawarwarin fina-finai/);
    assert.doesNotMatch(html, /data-mohammad-prompt/);
    assert.match(app, /assistantWelcomeTemplate\?\.cloneNode/);
});

test("assistant messages offer click-to-play Murivo controls without autoplay", () => {
    assert.match(app, /data-voice-action="speak"/);
    assert.match(app, /data-voice-action="pause"/);
    assert.match(app, /data-voice-action="replay"/);
    assert.match(app, /fetch\(window\.hfApiUrl\("\/api\/mohammad-ai\/tts"\)/);
    assert.doesNotMatch(app, /speakText\(answerText\)/);
    assert.doesNotMatch(app, /speechSynthesis/);
});

test("Mohammad AI avatar animates only while Murivo audio is playing", () => {
    assert.match(app, /audio\.onplay = \(\) => \{\s*window\.dispatchEvent\(new CustomEvent\("mohammad-audio-state"/);
    assert.match(app, /audio\.onplay = \(\) => \{[\s\S]*?if \(assistantAudio === audio\) setAssistantSpeaking\(true, message\)/);
    assert.match(app, /audio\.onpause = \(\) => \{\s*window\.dispatchEvent\(new CustomEvent\("mohammad-audio-state"/);
    assert.match(app, /audio\.onpause = \(\) => \{[\s\S]*?if \(assistantAudio === audio && !audio\.ended\) setAssistantSpeaking\(false\)/);
    assert.match(app, /\.mohammad-banner-robot/);
    assert.match(css, /\.mohammad-banner-robot\.speaking img \{ animation: mohammadAvatarTalk/);
    assert.match(css, /\.chat-message\.is-speaking::before \{ animation: mohammadAvatarPulse/);
});

test("Mohammad AI redesign includes mobile prompt and message styling", () => {
    assert.match(css, /\.mohammad-welcome/);
    assert.match(css, /\.mohammad-message-actions/);
    assert.match(css, /@media \(max-width: 899px\)[\s\S]*?main > #mohammad\.mohammad-chat-layout \{ display: flex !important; flex: 1 1 0/);
    assert.match(css, /#mohammad \.mohammad-workspace \{ display: flex !important; flex: 1 1 0/);
    assert.match(css, /#mohammad \.mohammad-chat-panel \{ position: relative !important; inset: auto !important; display: flex !important; flex: 1 1 0/);
});

test("Mohammad AI dashboard follows the supplied CINEORA layout reference", () => {
    assert.match(html, /class="mohammad-sidebar-brand"/);
    assert.match(html, /class="mohammad-shortcuts"/);
    assert.match(html, /class="mohammad-banner-copy"/);
    assert.match(html, /class="mohammad-welcome-art"/);
    assert.match(css, /\.mohammad-chat-header[\s\S]*?linear-gradient/);
    assert.match(css, /\.mohammad-shortcuts a\.is-current/);
    assert.match(css, /@media \(max-width: 560px\)[\s\S]*?\.mohammad-welcome \{ grid-template-columns: minmax\(0,1fr\)/);
});

test("Mohammad AI composer controls stay compact with admin visual settings", () => {
    const routes = read("backend/mohammad-visual-routes.js");
    const admin = read("admin/admin.html");
    const designer = read("admin/mohammad-visual-designer.js");
    assert.match(html, /id="assistantMicButton"[^>]*>\s*<svg/);
    assert.match(html, /id="assistantSoundToggle"[^>]*>\s*<svg/);
    assert.match(html, /id="assistantSendButton"[^>]*>\s*<span class="mohammad-send-label">Aika<\/span><svg/);
    assert.match(visualRuntime, /Math\.min\(48, Math\.max\(44/);
    assert.match(visualRuntime, /contrastRatio\(configuredText, configuredBackground\) >= 4\.5/);
    assert.match(visualRuntime, /const controls = \[\s*root\.querySelector\("#assistantStopSound"\)/);
    assert.doesNotMatch(visualRuntime, /root\.querySelector\("#assistantSoundToggle"\)/);
    assert.match(visualRuntime, /const testVoice = root\.querySelector\("#assistantTestVoice"\)/);
    assert.match(routes, /visualNumber\(buttons\.size, fallback\.buttons\.size, 40, 48\)/);
    assert.match(admin, /id="mvdButtonSize"[^>]*min="40" max="48"/);
    assert.match(designer, /buttonSize = Math\.min\(48, Math\.max\(40/);
});
