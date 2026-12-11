"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");

const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");

test("Mohammad answers remain text-first and Murivo voice is only started by voice controls", () => {
    const app = read("app.js");
    const html = read("index.html");
    assert.doesNotMatch(app, /speechSynthesis/);
    assert.match(app, /data-voice-action="speak"/);
    assert.match(app, /data-voice-action="pause"/);
    assert.match(app, /data-voice-action="replay"/);
    assert.match(app, /provider:\s*"murivo"/);
    assert.match(app, /window\.dispatchEvent\(new CustomEvent\("mohammad-audio-requested"\)\)/);
    assert.match(html, /aria-label="Play Murivo voice test"/);
    assert.doesNotMatch(app, /speakText\(answerText/);
});

test("avatar keeps the robot fallback and uses actual audio amplitude for VRM expressions", () => {
    const html = read("index.html");
    const avatar = read("assets/mohammad-3d.js");
    assert.match(html, /id="mohammadAvatar"/);
    assert.match(html, /\/assets\/mohammad-robot\.png/);
    assert.match(avatar, /mohammad-teacher\.vrm/);
    assert.match(avatar, /createMediaElementSource\(audio\)/);
    assert.match(avatar, /getByteTimeDomainData\(audioSamples\)/);
    assert.match(avatar, /expressions\.setValue\("aa", smoothedMouth\)/);
    assert.match(avatar, /expressions\.setValue\("blink"/);
    assert.match(avatar, /getNormalizedBoneNode\("head"\)/);
    assert.match(avatar, /getNormalizedBoneNode\("leftUpperArm"\)/);
    assert.match(avatar, /Robot portrait remains active/);
});
