const { test } = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const { createEvidence, rankNexusCandidates } = require("../backend/nexus-search");
const {
    createRequestRateLimit,
    createConcurrentMediaLimit,
    boundedMediaUploadLimit
} = require("../backend/media-guards");
const {
    validateSampleDuration,
    validateImageDimensions,
    MAX_SAMPLE_IMAGE_PIXELS
} = require("../backend/media-validation");

test("NEXUS evidence keeps raw similarity and allowlisted provenance", () => {
    const evidence = createEvidence({
        source: "image", evidenceClass: "verified-fingerprint", rawSimilarity: 0.82,
        provenance: { algorithm: "phash-v2", recordId: "fp-1", secret: "should-not-survive" },
        timestampSeconds: 12
    });
    assert.equal(evidence.rawSimilarity, 0.82);
    assert.equal(evidence.scoreMeaning, "raw-similarity-not-probability");
    assert.deepEqual(evidence.provenance, { recordId: "fp-1", algorithm: "phash-v2" });
    assert.throws(() => createEvidence({ source: "image", evidenceClass: "verified-fingerprint", rawSimilarity: 82 }));
});

test("NEXUS fusion ranks approved candidates and avoids double counting image plus video", () => {
    const result = rankNexusCandidates([
        { source: "image", candidates: [
            { movieId: "A", title: "Film A", approved: true, rawSimilarity: 0.91 },
            { movieId: "hidden", title: "Unapproved", approved: false }
        ] },
        { source: "video", candidates: [{ movieId: "A", title: "Film A", approved: true, rawSimilarity: 0.88 }] },
        { source: "audio", candidates: [{ movieId: "B", title: "Film B", approved: true, rawSimilarity: 0.7 }] },
        { source: "story", candidates: [{ movieId: "A", title: "AI guess", approved: true, evidenceClass: "ai-interpretation" }] },
        { source: "dialogue", candidates: [{ movieId: "C", title: "AI-only invention", approved: true, evidenceClass: "ai-interpretation" }] }
    ], { reliableMovieIds: ["A"] });
    assert.deepEqual(result.candidates.map((item) => item.movieId), ["A", "B"]);
    assert.equal(result.candidates[0].status, "reliable-match");
    assert.equal(result.candidates[1].status, "possible-candidate");
    assert.equal(result.candidates[0].evidence.filter((item) => item.evidenceClass === "ai-interpretation").length, 1);
    assert.equal(result.candidates[0].fusionScore, 1 / 61);
    assert.equal(result.status, "matches");
});

test("NEXUS returns candidates as uncertain when no reliable ID is verified", () => {
    const result = rankNexusCandidates([
        { source: "metadata", candidates: [{ movieId: "A", title: "Possible", approved: true }] }
    ]);
    assert.equal(result.status, "no-reliable-match");
    assert.equal(result.candidates[0].status, "possible-candidate");
});

test("media request rate limit rejects requests after its configured window quota", () => {
    const limit = createRequestRateLimit({ limit: 2, windowMs: 60_000 });
    const statuses = [];
    for (let index = 0; index < 3; index += 1) {
        const request = { ip: "127.0.0.1" };
        const response = { status(code) { statuses.push(code); return this; }, json() {} };
        let called = false;
        limit(request, response, () => { called = true; });
        assert.equal(called, index < 2);
    }
    assert.deepEqual(statuses, [429]);
});

test("media concurrency gate bounds active work and aborts on disconnect", () => {
    const limit = createConcurrentMediaLimit(1);
    const firstRequest = new EventEmitter();
    const firstResponse = new EventEmitter();
    firstResponse.writableEnded = false;
    firstResponse.status = () => firstResponse;
    firstResponse.json = () => {};
    let firstContinued = false;
    limit(firstRequest, firstResponse, () => { firstContinued = true; });
    assert.equal(firstContinued, true);
    assert.equal(limit.activeCount(), 1);
    assert.equal(firstRequest.mediaSignal.aborted, false);

    const secondRequest = new EventEmitter();
    const denied = [];
    limit(secondRequest, { status(code) { denied.push(code); return this; }, json() {} }, () => assert.fail("must reject over-limit work"));
    assert.deepEqual(denied, [503]);

    firstRequest.emit("aborted");
    assert.equal(firstRequest.mediaSignal.aborted, true);
    firstResponse.writableEnded = true;
    firstResponse.emit("finish");
    assert.equal(limit.activeCount(), 0);
});

test("sample media bounds reject oversized content and accept boundary values", () => {
    assert.equal(boundedMediaUploadLimit(500 * 1024 * 1024), 150 * 1024 * 1024);
    assert.equal(boundedMediaUploadLimit(4 * 1024 * 1024), 4 * 1024 * 1024);
    assert.equal(validateSampleDuration({ duration: 120 }), 120);
    assert.throws(() => validateSampleDuration({ duration: 120.01 }), { code: "MEDIA_DURATION_LIMIT" });
    assert.deepEqual(validateImageDimensions(200, 200), { width: 200, height: 200, pixels: 40_000 });
    assert.equal(validateImageDimensions(MAX_SAMPLE_IMAGE_PIXELS, 1).pixels, MAX_SAMPLE_IMAGE_PIXELS);
    assert.throws(() => validateImageDimensions(MAX_SAMPLE_IMAGE_PIXELS + 1, 1), { code: "IMAGE_PIXEL_LIMIT" });
});
