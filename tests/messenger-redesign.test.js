"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const js = fs.readFileSync(path.join(root, "social.js"), "utf8");
const css = fs.readFileSync(path.join(root, "style.css"), "utf8");

test("CINEORA Messages has mobile messenger emoji, camera, send and recording controls", () => {
    assert.match(html, /id="chat"[^>]*class="social-section chat-app"/);
    assert.match(html, /id="messageEmojiToggle"/);
    assert.match(html, /id="openMessageCamera"/);
    assert.match(html, /id="messageCameraDialog"/);
    assert.match(html, /id="flipMessageCamera"/);
    assert.match(html, /id="captureMessagePhoto"/);
    assert.match(html, /id="recordVoiceButton"/);
    assert.match(html, /id="lockVoiceRecord"/);
    assert.match(html, /id="cancelVoiceRecord"/);
    assert.match(html, /id="finishVoiceRecord"/);
    assert.match(html, /id="voiceMessagePreview" controls/);
    assert.match(html, /id="discardVoicePreview"/);
    assert.match(html, /id="messageSendButton"/);
});

test("voice notes support cancel and lock gestures without bypassing the existing message submit flow", () => {
    assert.match(js, /dx < -85[\s\S]*?stopVoiceRecording\(\{ discard: true \}\)/);
    assert.match(js, /dy < -75[\s\S]*?voiceRecordingLocked = true/);
    assert.match(js, /messageAttachment\.files = transfer\.files/);
    assert.match(js, /socialApi\(route, \{ method: "POST", body: data \}\)/);
    assert.match(js, /stopVoiceRecording\(\{ discard: true \}\)/);
});

test("messenger keeps CINEORA identity while using the chat wallpaper and mobile composer layout", () => {
    assert.match(html, /CINEORA MESSENGER/);
    assert.match(css, /#chat \.social-messages[\s\S]*?background-image: url\("data:image\/svg\+xml/);
    assert.match(css, /#chat \.message-bubble\.mine[\s\S]*?background: #d9fdd3/);
    assert.match(css, /@media \(max-width: 899px\)[\s\S]*?#chat \.chat-panel/);
});
