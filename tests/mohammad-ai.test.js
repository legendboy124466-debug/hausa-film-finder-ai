const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");

const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "hausa-mohammad-tests-"));
process.env.DATABASE_PATH = path.join(temporaryDirectory, "test.sqlite");
process.env.MOVIE_UPLOAD_DIR = path.join(temporaryDirectory, "movies");
process.env.POSTER_UPLOAD_DIR = path.join(temporaryDirectory, "posters");
process.env.MERLIN_UPLOAD_DIR = path.join(temporaryDirectory, "merlin");
process.env.MOHAMMAD_AI_UPLOAD_DIR = path.join(temporaryDirectory, "mohammad-ai");
process.env.ADMIN_USERNAME = "mohammad-test-admin";
process.env.ADMIN_PASSWORD = "mohammad-test-password-long-enough";
process.env.SESSION_SECRET = crypto.randomBytes(32).toString("hex");
process.env.NODE_ENV = "test";
process.env.OPENAI_API_KEY = "";
const originalLoadEnvFile = process.loadEnvFile;
process.loadEnvFile = () => {};
let createApp;
try {
    ({ createApp } = require("../backend/server"));
} finally {
    process.loadEnvFile = originalLoadEnvFile;
}
const { database } = require("../backend/database");

const {
    normalizeVisibleText,
    extractVisibleTextBlock,
    matchAuthorizedMoviesFromVisibleText,
    answerFromApplicationKnowledge,
    getApplicationKnowledge,
    makeSystemPrompt,
    sanitizeHistory,
    streamChatWithFallback,
    checkGeminiModel,
    checkMerlinStatus,
    providerAvailability,
    summarizeProviderAvailability,
    safeProviderDiagnostic,
    getGroundedWebSources,
    shouldUseGeminiSearch,
    safeResponseError
} = require("../backend/mohammad-ai");

const { isPrivateAddress } = require("../backend/local-ai-provider");
let server;
let baseUrl;
let adminCookie;

async function registerUser(phoneNumber) {
    const response = await fetch(`${baseUrl}/api/social/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            phoneNumber,
            fullName: "Mohammad AI Test User",
            password: "mohammad-ai-test-password",
            confirmPassword: "mohammad-ai-test-password"
        })
    });
    assert.equal(response.status, 201);
    return response.headers.get("set-cookie").split(";")[0];
}

before(async () => {
    server = createApp().listen(0);
    await new Promise((resolve, reject) => {
        server.once("listening", resolve);
        server.once("error", reject);
    });
    baseUrl = `http://127.0.0.1:${server.address().port}`;
    const login = await fetch(`${baseUrl}/api/admin/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            username: process.env.ADMIN_USERNAME,
            password: process.env.ADMIN_PASSWORD
        })
    });
    assert.equal(login.status, 200);
    adminCookie = login.headers.get("set-cookie").split(";")[0];
});

after(async () => {
    if (server) await new Promise((resolve) => server.close(resolve));
    database.close();
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
});

test("requires user sign-in for Mohammad AI and Admin sign-in for owner-Agent APIs", async () => {
    const mohammadStatus = await fetch(`${baseUrl}/api/mohammad-ai/status`);
    assert.equal(mohammadStatus.status, 401, "/api/mohammad-ai/status should require a signed-in user");

    const mohammadChat = await fetch(`${baseUrl}/api/mohammad-ai/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: "Sannu" })
    });
    assert.equal(mohammadChat.status, 401, "/api/mohammad-ai/chat should require a signed-in user");
    const guestTts = await fetch(`${baseUrl}/api/mohammad-ai/tts`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: "hello" })
    });
    assert.equal(guestTts.status, 401, "/api/mohammad-ai/tts should require a signed-in user");

    const userCookie = await registerUser("+234 803 456 7890");
    const signedInStatus = await fetch(`${baseUrl}/api/mohammad-ai/status`, { headers: { Cookie: userCookie } });
    assert.equal(signedInStatus.status, 200);
    assert.match(signedInStatus.headers.get("cache-control") || "", /no-store/i);
    const statusPayload = await signedInStatus.json();
    assert.equal(statusPayload.providers.gemini.status, "not-configured");
    assert.equal(statusPayload.providers.openai.status, "not-configured");
    assert.equal(statusPayload.providers.ollama.status, "not-configured");
    assert.equal(statusPayload.availabilityStatus, "not-configured");
    const signedInChat = await fetch(`${baseUrl}/api/mohammad-ai/chat`, {
        method: "POST", headers: { Cookie: userCookie, "Content-Type": "application/json" },
        body: JSON.stringify({ message: "Sannu" })
    });
    assert.equal(signedInChat.status, 503, "authenticated chat still reports unavailable AI without a configured model");

    // Owner-Agent APIs still require admin authentication
    const ownerStatus = await fetch(`${baseUrl}/api/admin/owner-agent/status`);
    assert.equal(ownerStatus.status, 401, "/api/admin/owner-agent/status should require auth");

    const ownerTasks = await fetch(`${baseUrl}/api/admin/owner-agent/tasks`);
    assert.equal(ownerTasks.status, 401, "/api/admin/owner-agent/tasks should require auth");

    const forbidden = await fetch(`${baseUrl}/api/admin/owner-agent/status`, {
        headers: { Cookie: userCookie }
    });
    assert.equal(forbidden.status, 401);
});

test("reports Gemini transport failure as unavailable with a safe retryable error", async () => {
    const variableNames = ["GEMINI_API_KEY", "GEMINI_MODEL", "OPENAI_API_KEY", "MOHAMMAD_AI_BASE_URL", "MOHAMMAD_AI_MODEL"];
    const previous = Object.fromEntries(variableNames.map((name) => [name, process.env[name]]));
    const originalFetch = global.fetch;
    Object.assign(process.env, {
        GEMINI_API_KEY: "test-gemini-key-never-sent",
        GEMINI_MODEL: "gemini-3.5-flash-lite",
        OPENAI_API_KEY: "",
        MOHAMMAD_AI_BASE_URL: "",
        MOHAMMAD_AI_MODEL: ""
    });
    const userCookie = await registerUser("+234 803 456 7891");
    global.fetch = async (input, options) => {
        if (String(input).includes("generativelanguage.googleapis.com")) {
            throw new TypeError("fetch failed");
        }
        return originalFetch(input, options);
    };
    try {
        const status = await fetch(`${baseUrl}/api/mohammad-ai/status`, { headers: { Cookie: userCookie } });
        assert.equal(status.status, 200);
        const statusPayload = await status.json();
        assert.equal(statusPayload.providers.gemini.status, "unavailable");
        assert.equal(statusPayload.availabilityStatus, "unavailable");

        const chat = await fetch(`${baseUrl}/api/mohammad-ai/chat`, {
            method: "POST",
            headers: { Cookie: userCookie, "Content-Type": "application/json" },
            body: JSON.stringify({ message: "Reply briefly." })
        });
        assert.equal(chat.status, 503);
        const payload = await chat.json();
        assert.match(payload.error, /Gemini transport-failed.*fetch failed/i);
        assert.doesNotMatch(payload.error, /test-gemini-key-never-sent/i);
    } finally {
        global.fetch = originalFetch;
        for (const name of variableNames) {
            if (previous[name] === undefined) delete process.env[name];
            else process.env[name] = previous[name];
        }
    }
});

test("runs only allowlisted read-only owner-Agent tasks and audits them", async () => {
    const denied = await fetch(`${baseUrl}/api/admin/owner-agent/tasks`, {
        method: "POST",
        headers: { Cookie: adminCookie, "Content-Type": "application/json" },
        body: JSON.stringify({ type: "shell", command: "whoami" })
    });
    assert.equal(denied.status, 400);

    const response = await fetch(`${baseUrl}/api/admin/owner-agent/tasks`, {
        method: "POST",
        headers: { Cookie: adminCookie, "Content-Type": "application/json" },
        body: JSON.stringify({ type: "activity-report" })
    });
    assert.equal(response.status, 201);
    const payload = await response.json();
    assert.equal(payload.task.status, "completed");
    assert.ok(payload.task.result.authorizedMovies >= 0);
    assert.ok(database.prepare(`
        SELECT 1 FROM owner_agent_audit
        WHERE action = 'owner-agent-task' AND outcome = 'completed'
    `).get());
});

test("Merlin status counts slots once across both storage directories and reports linked processing state", () => {
    const legacyDirectory = path.join(temporaryDirectory, "merlin-legacy");
    const movieDirectory = path.join(temporaryDirectory, "merlin-movie");
    fs.mkdirSync(legacyDirectory, { recursive: true });
    fs.mkdirSync(movieDirectory, { recursive: true });
    fs.writeFileSync(path.join(legacyDirectory, "legacy.mp4"), "temporary-test-video");
    fs.writeFileSync(path.join(movieDirectory, "movie-upload.mp4"), "temporary-test-video");
    fs.writeFileSync(path.join(legacyDirectory, "shared.mp4"), "temporary-test-video");
    fs.writeFileSync(path.join(movieDirectory, "shared.mp4"), "temporary-test-video");
    const now = new Date().toISOString();
    database.prepare("UPDATE merlin_episodes SET video_filename = NULL WHERE episode_number BETWEEN 1 AND 4").run();
    database.prepare("UPDATE merlin_episodes SET video_filename = ? WHERE episode_number = 1").run("legacy.mp4");
    database.prepare("UPDATE merlin_episodes SET video_filename = ? WHERE episode_number = 2").run("movie-upload.mp4");
    database.prepare("UPDATE merlin_episodes SET video_filename = ? WHERE episode_number = 3").run("shared.mp4");
    database.prepare("UPDATE merlin_episodes SET video_filename = ? WHERE episode_number = 4").run("missing.mp4");
    database.prepare(`
        INSERT INTO movies (id, title, original_title, studio, permission_confirmed, created_at, updated_at)
        VALUES (?, ?, ?, ?, 1, ?, ?)
    `).run("merlin-status-test-movie", "Merlin Status Test", "Merlin Status Test", "Test Studio", now, now);
    database.prepare(`
        INSERT INTO merlin_movie_uploads (movie_id, season_number, episode_number, sha256, created_at)
        VALUES (?, 1, 2, ?, ?)
    `).run("merlin-status-test-movie", "merlin-status-test-hash", now);
    database.prepare(`
        INSERT INTO processing_jobs (id, movie_id, status, processing_stage, total_segments,
            completed_segments, failed_segments, created_at, updated_at)
        VALUES (?, ?, 'completed', 'pending', 1, 1, 0, ?, ?)
    `).run("merlin-status-test-job", "merlin-status-test-movie", now, now);
    try {
        const result = checkMerlinStatus({ merlinUploads: legacyDirectory, merlinMovieUploads: movieDirectory });
        assert.equal(result.totalEpisodeSlots, 10);
        assert.equal(result.episodesWithFilenames, 4);
        assert.equal(result.videosPhysicallyPresent, 3);
        assert.equal(result.missingVideoFiles, 1);
        assert.equal(result.episodesLinkedToMovieUploads, 1);
        assert.equal(result.episodes.find((episode) => episode.episodeNumber === 1).videoFileStatus, "present");
        assert.equal(result.episodes.find((episode) => episode.episodeNumber === 2).videoFileStatus, "present");
        assert.equal(result.episodes.find((episode) => episode.episodeNumber === 3).videoFileStatus, "present");
        assert.equal(result.episodes.find((episode) => episode.episodeNumber === 4).videoFileStatus, "missing");
        const linked = result.episodes.find((episode) => episode.episodeNumber === 2);
        assert.equal(linked.processingStatus, "completed");
        assert.equal(linked.processingStage, "pending");
        assert.equal(linked.completedSegments, 1);
        assert.equal(linked.processingState, "segments-complete-stage-pending");
        assert.equal(result.segmentsCompleteStagePending, 1);
        assert.equal(linked.approvalStatus, "approved");
    } finally {
        database.prepare("DELETE FROM fingerprints WHERE movie_id = ?").run("merlin-status-test-movie");
        database.prepare("DELETE FROM processing_jobs WHERE movie_id = ?").run("merlin-status-test-movie");
        database.prepare("DELETE FROM merlin_movie_uploads WHERE movie_id = ?").run("merlin-status-test-movie");
        database.prepare("DELETE FROM movies WHERE id = ?").run("merlin-status-test-movie");
        database.prepare("UPDATE merlin_episodes SET video_filename = NULL WHERE episode_number BETWEEN 1 AND 4").run();
    }
});

test("provider status keeps Gemini availability independent from unavailable Ollama", () => {
    const providers = {
        gemini: providerAvailability(true, true),
        openai: providerAvailability(false, false),
        ollama: providerAvailability(true, false)
    };
    assert.equal(providers.gemini.status, "available");
    assert.equal(providers.ollama.status, "unavailable");
    assert.deepEqual(summarizeProviderAvailability(providers), { available: true, status: "available" });
});

test("Gemini transport failures get a safe diagnostic and actionable user message", () => {
    const error = Object.assign(new TypeError("fetch failed: private endpoint details"), {
        code: "ECONNRESET"
    });
    assert.deepEqual(safeProviderDiagnostic(error), {
        provider: "gemini",
        failureType: "transport-failed",
        status: null,
        code: "ECONNRESET",
        message: "fetch failed: private endpoint details"
    });
    const message = safeResponseError(new Error("provider-connection-failed"));
    assert.match(message, /HTTPS/);
    assert.doesNotMatch(message, /private endpoint details|GEMINI_API_KEY|api key/i);
    const providerError = Object.assign(new Error("403 Permission denied for key=AIza01234567890123456789012345678901234"), { status: 403 });
    const apiError = Object.assign(new Error("gemini-api-unavailable"), { providerDiagnostic: safeProviderDiagnostic(providerError) });
    assert.match(safeResponseError(apiError), /HTTP 403.*Permission denied/);
    assert.doesNotMatch(safeResponseError(apiError), /AIza01234567890123456789012345678901234/);
});

test("Gemini status preserves the sanitized SDK cause chain without exposing an API key", async () => {
    const oldKey = process.env.GEMINI_API_KEY;
    const oldModel = process.env.GEMINI_MODEL;
    const originalFetch = global.fetch;
    process.env.GEMINI_API_KEY = "test-gemini-key-never-sent";
    process.env.GEMINI_MODEL = "gemini-3.5-flash-lite";
    global.fetch = async () => {
        const cause = Object.assign(new Error("connect ECONNRESET 10.0.0.4:443"), { code: "ECONNRESET" });
        throw Object.assign(new TypeError("fetch failed", { cause }), {});
    };
    try {
        const status = await checkGeminiModel();
        assert.equal(status.configured, true);
        assert.equal(status.runtimeAvailable, false);
        assert.equal(status.diagnostic.code, "ECONNRESET");
        assert.match(status.diagnostic.message, /fetch failed <- connect ECONNRESET/);
        assert.doesNotMatch(JSON.stringify(status), /test-gemini-key-never-sent/i);
    } finally {
        global.fetch = originalFetch;
        if (oldKey === undefined) delete process.env.GEMINI_API_KEY;
        else process.env.GEMINI_API_KEY = oldKey;
        if (oldModel === undefined) delete process.env.GEMINI_MODEL;
        else process.env.GEMINI_MODEL = oldModel;
    }
});

test("Gemini quota failures are diagnosed distinctly from transport failures", () => {
    const error = Object.assign(new Error("RESOURCE_EXHAUSTED"), { status: 429 });
    assert.equal(safeProviderDiagnostic(error).failureType, "rate-limited");
    assert.match(safeResponseError(new Error("rate-limited")), /quota/i);
});

test("only real HTTP(S) Google grounding citations are returned as sources", () => {
    assert.deepEqual(getGroundedWebSources({ candidates: [{ groundingMetadata: { groundingChunks: [
        { web: { title: "Film source", uri: "https://example.com/movie" } },
        { web: { title: "duplicate", uri: "https://example.com/movie" } },
        { web: { title: "unsafe", uri: "javascript:alert(1)" } },
        { web: { title: "malformed", uri: "not a URL" } }
    ] } }] }), [{ title: "Film source", uri: "https://example.com/movie" }]);
});

test("Google Search grounding runs for movie recognition and external research prompts", () => {
    assert.equal(shouldUseGeminiSearch([{ role: "user", content: "Gano sunan fim daga wannan poster" }]), true);
    assert.equal(shouldUseGeminiSearch([{ role: "user", content: "What is the latest news today?" }]), true);
    assert.equal(shouldUseGeminiSearch([{ role: "user", content: "Sannu, ya kake?" }]), false);
});

test("Mohammad AI prompt requires evidence for Hausa dubbed and original titles", () => {
    const prompt = makeSystemPrompt(getApplicationKnowledge());
    assert.match(prompt, /tabbatacciyar fassarar Hausa/);
    assert.match(prompt, /grounding metadata/);
    assert.match(prompt, /ƙirƙiri citations|grounding metadata.*Gemini ya dawo/i);
});

test("provider aggregate reports unavailable only when every configured provider is unavailable", () => {
    const providers = {
        gemini: providerAvailability(true, false),
        openai: providerAvailability(true, false),
        ollama: providerAvailability(false, false)
    };
    assert.deepEqual(summarizeProviderAvailability(providers), { available: false, status: "unavailable" });
    const untestedRemote = {
        gemini: providerAvailability(true, false, false),
        ollama: providerAvailability(true, false)
    };
    assert.deepEqual(summarizeProviderAvailability(untestedRemote), { available: false, status: "not-tested" });
});

test("shares only authorized movie data and reports unlinked Merlin fingerprints honestly", () => {
    const now = new Date().toISOString();
    database.prepare(`
        INSERT INTO movies (id, title, original_title, hausa_title, description, studio,
            year, permission_confirmed, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run("ai-authorized-test", "Test Film", "Original Test Film", "Fim Gwaji",
        "A known test description.", "Test Studio", 2024, 1, now, now);
    database.prepare(`
        INSERT INTO movies (id, title, original_title, studio, permission_confirmed, created_at, updated_at)
        VALUES (?, ?, ?, ?, 0, ?, ?)
    `).run("ai-private-test", "Private Test Film", "Private Test Film", "Private Studio", now, now);
    try {
        const knowledge = getApplicationKnowledge();
        assert.ok(knowledge.catalogue.movies.some((movie) => movie.title === "Test Film"));
        assert.ok(!knowledge.catalogue.movies.some((movie) => movie.title === "Private Test Film"));
        assert.equal(knowledge.merlinSeason1.episodeCount, 10);
        assert.ok(knowledge.merlinSeason1.episodes.every((episode) =>
            episode.processingStatus === "not-linked-to-movie" &&
            episode.videoFingerprintCount === 0 &&
            episode.audioFingerprintCount === 0
        ));
        const prompt = makeSystemPrompt(knowledge);
        assert.match(prompt, /Ka yi magana da Hausa/);
        assert.doesNotMatch(prompt, /Private Test Film/);
    } finally {
        database.prepare("DELETE FROM movies WHERE id IN (?, ?)").run(
            "ai-authorized-test", "ai-private-test"
        );
    }
});

test("OCR normalization supports Tamil and Unicode text", () => {
    assert.equal(
        normalizeVisibleText("  TEST-FILM  "),
        "testfilm"
    );
    assert.equal(
        normalizeVisibleText("காவலன் திரைப்படம்"),
        normalizeVisibleText("காவலன்-திரைப்படம்")
    );
    assert.notEqual(
        normalizeVisibleText("காவலன்"),
        normalizeVisibleText("திரைப்படம்")
    );
});
test("extracts OCR text and removes the machine-readable block", () => {
    const answer = [
        '<VISIBLE_TEXT_JSON>{"texts":["காவலன் திரைப்படம்"],"transliterations":["Kaavalan Thiraippadam"]}</VISIBLE_TEXT_JSON>',
        "An bayyana hoton."
    ].join("\n");
    const extracted = extractVisibleTextBlock(answer);
    assert.deepEqual(extracted.visibleTexts, [
        "காவலன் திரைப்படம்",
        "Kaavalan Thiraippadam"
    ]);
    assert.equal(extracted.cleanAnswer, "An bayyana hoton.");
    assert.doesNotMatch(extracted.cleanAnswer, /VISIBLE_TEXT_JSON/);
});
test("OCR movie matching includes only authorized exact title aliases", () => {
    const now = new Date().toISOString();
    const insert = database.prepare(`
        INSERT INTO movies (
            id, title, original_title, hausa_title, studio,
            year, permission_confirmed, created_at, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insert.run(
        "ocr-tamil-authorized",
        "காவலன் திரைப்படம்",
        "காவலன் திரைப்படம்",
        "Fim Gwajin Tamil",
        "OCR Test Studio",
        2024,
        1,
        now,
        now
    );
    insert.run(
        "ocr-tamil-private",
        "காவலன் திரைப்படம்",
        "காவலன் திரைப்படம்",
        "Fim Sirri",
        "Private Studio",
        2024,
        0,
        now,
        now
    );
    insert.run(
        "ocr-substring-authorized",
        "OCR Sample Movie",
        "Original OCR Sample Movie",
        "Fim Gwaji",
        "OCR Test Studio",
        2025,
        1,
        now,
        now
    );
    try {
        const tamilMatches = matchAuthorizedMoviesFromVisibleText([
            "சிறப்பு காட்சி: காவலன் திரைப்படம்"
        ]);
        assert.equal(tamilMatches.length, 1);
        assert.equal(tamilMatches[0].id, "ocr-tamil-authorized");
        const aliasMatches = matchAuthorizedMoviesFromVisibleText([
            "Now showing: Original OCR Sample Movie tonight"
        ]);
        assert.equal(aliasMatches.length, 1);
        assert.equal(aliasMatches[0].id, "ocr-substring-authorized");
        assert.deepEqual(
            matchAuthorizedMoviesFromVisibleText(["ABC"]),
            []
        );
    } finally {
        database.prepare(`
            DELETE FROM movies
            WHERE id IN (?, ?, ?)
        `).run(
            "ocr-tamil-authorized",
            "ocr-tamil-private",
            "ocr-substring-authorized"
        );
    }
});
test("OCR matching reports multiple authorized movies instead of choosing one", () => {
    const now = new Date().toISOString();
    const insert = database.prepare(`
        INSERT INTO movies (
            id, title, original_title, studio,
            permission_confirmed, created_at, updated_at
        )
        VALUES (?, ?, ?, ?, 1, ?, ?)
    `);
    insert.run(
        "ocr-ambiguous-one",
        "Ambiguous OCR Movie",
        "Ambiguous OCR Movie",
        "Studio One",
        now,
        now
    );
    insert.run(
        "ocr-ambiguous-two",
        "Ambiguous OCR Movie",
        "Ambiguous OCR Movie",
        "Studio Two",
        now,
        now
    );
    try {
        const matches = matchAuthorizedMoviesFromVisibleText([
            "Ambiguous OCR Movie"
        ]);
        assert.equal(matches.length, 2);
        assert.deepEqual(
            matches.map(movie => movie.id).sort(),
            ["ocr-ambiguous-one", "ocr-ambiguous-two"]
        );
    } finally {
        database.prepare(`
            DELETE FROM movies WHERE id IN (?, ?)
        `).run(
            "ocr-ambiguous-one",
            "ocr-ambiguous-two"
        );
    }
});test("answers verified movie and Merlin Season 1 database questions directly", () => {
    const knowledge = {
        catalogue: {
            movies: [{
                title: "JAILER 2",
                hausaTitle: "JAILER 2 IN HAUSA",
                studio: "SULTAN MASTER KANO",
                processingStatus: "completed",
                totalSegments: 43,
                completedSegments: 43,
                failedSegments: 0,
                videoFingerprintCount: 337,
                audioFingerprintCount: 85
            }]
        },
        series: {
            merlinSeason1: {
                title: "MERLIN SEASON 1",
                alternateTitle: "MALIN",
                studio: "Algaita Dub Studio",
                episodeCount: 10,
                totalVideoFingerprintCount: 1759,
                totalAudioFingerprintCount: 445,
                processingStatus: "completed",
                episodes: [{
                    title: "Merlin Season 01 Episode 01",
                    studio: "Algaita Dub Studio"
                }]
            }
        }
    };

    assert.match(
        answerFromApplicationKnowledge(
            "Wane studio ne ya yi JAILER 2 IN HAUSA?",
            knowledge
        ),
        /SULTAN MASTER KANO/
    );

    assert.match(
        answerFromApplicationKnowledge(
            "Merlin Season 1 tana da kashi nawa?",
            knowledge
        ),
        /10/
    );

    assert.match(
        answerFromApplicationKnowledge(
            "Nawa ne jimillar video fingerprints na Merlin Season 1?",
            knowledge
        ),
        /1759/
    );

    assert.match(
        answerFromApplicationKnowledge(
            "Nawa ne jimillar audio fingerprints na Merlin Season 1?",
            knowledge
        ),
        /445/
    );

    assert.match(
        answerFromApplicationKnowledge(
            "Nawa ne video fingerprints na JAILER 2?",
            knowledge
        ),
        /337/
    );

    assert.match(
        answerFromApplicationKnowledge(
            "Nawa ne audio fingerprints na JAILER 2?",
            knowledge
        ),
        /85/
    );

    assert.equal(
        answerFromApplicationKnowledge("Sannu Mohammad AI", knowledge),
        null
    );
});
test("bounds conversation history and rejects public Ollama URLs", () => {
    const history = sanitizeHistory([
        { role: "system", content: "must not be accepted" },
        ...Array.from({ length: 10 }, (_, index) => ({
            role: index % 2 ? "assistant" : "user",
            content: "x".repeat(1200)
        }))
    ]);
    assert.equal(history.length, 8);
    assert.ok(history.every((message) => message.content.length === 1000));
    assert.equal(isPrivateAddress("127.0.0.1"), true);
    assert.equal(isPrivateAddress("192.168.1.20"), true);
    assert.equal(isPrivateAddress("example.com"), false);
    assert.equal(isPrivateAddress("8.8.8.8"), false);
});

test("fallback tries OpenAI when Gemini fails before emitting tokens", async () => {
    const calls = [];
    const controller = new AbortController();

    const result = await streamChatWithFallback({
        messages: [],
        signal: controller.signal,
        providers: [
            {
                name: "gemini",
                async stream() {
                    calls.push("gemini");
                    throw new Error("gemini-api-unavailable");
                }
            },
            {
                name: "openai",
                async stream({ onToken }) {
                    calls.push("openai");
                    onToken("OpenAI response");
                }
            }
        ],
        onToken() {}
    });

    assert.deepEqual(calls, ["gemini", "openai"]);
    assert.equal(result.provider, "openai");
});

test("fallback tries Ollama when Gemini and OpenAI fail before emitting tokens", async () => {
    const calls = [];
    const controller = new AbortController();

    const result = await streamChatWithFallback({
        messages: [],
        signal: controller.signal,
        providers: [
            {
                name: "gemini",
                async stream() {
                    calls.push("gemini");
                    throw new Error("gemini-api-unavailable");
                }
            },
            {
                name: "openai",
                async stream() {
                    calls.push("openai");
                    throw new Error("openai-api-unavailable");
                }
            },
            {
                name: "ollama",
                async stream({ onToken }) {
                    calls.push("ollama");
                    onToken("Local response");
                }
            }
        ],
        onToken() {}
    });

    assert.deepEqual(calls, ["gemini", "openai", "ollama"]);
    assert.equal(result.provider, "ollama");
});

test("does not fall back when Gemini fails after emitting a token", async () => {
    const calls = [];
    const tokens = [];
    const controller = new AbortController();

    await assert.rejects(
        streamChatWithFallback({
            messages: [],
            signal: controller.signal,
            providers: [
                {
                    name: "gemini",
                    async stream({ onToken }) {
                        calls.push("gemini");
                        onToken("Partial Gemini response");
                        throw new Error("gemini-api-unavailable");
                    }
                },
                {
                    name: "openai",
                    async stream() {
                        calls.push("openai");
                    }
                },
                {
                    name: "ollama",
                    async stream() {
                        calls.push("ollama");
                    }
                }
            ],
            onToken(token) {
                tokens.push(token);
            }
        }),
        /gemini-api-unavailable/
    );

    assert.deepEqual(calls, ["gemini"]);
    assert.deepEqual(tokens, ["Partial Gemini response"]);
});

test("does not fall back to Ollama when OpenAI fails after emitting a token", async () => {
    const calls = [];
    const tokens = [];
    const controller = new AbortController();

    await assert.rejects(
        streamChatWithFallback({
            messages: [],
            signal: controller.signal,
            providers: [
                {
                    name: "openai",
                    async stream({ onToken }) {
                        calls.push("openai");
                        onToken("Partial OpenAI response");
                        throw new Error("openai-api-unavailable");
                    }
                },
                {
                    name: "ollama",
                    async stream() {
                        calls.push("ollama");
                    }
                }
            ],
            onToken(token) {
                tokens.push(token);
            }
        }),
        /openai-api-unavailable/
    );

    assert.deepEqual(calls, ["openai"]);
    assert.deepEqual(tokens, ["Partial OpenAI response"]);
});
test("streams a local-model response without sending requests to a paid provider", async () => {
    const previousModel = process.env.MOHAMMAD_AI_MODEL;
    const previousBaseUrl = process.env.MOHAMMAD_AI_BASE_URL;
    const originalFetch = global.fetch;
    process.env.MOHAMMAD_AI_MODEL = "test-local-model";
    process.env.MOHAMMAD_AI_BASE_URL = "http://127.0.0.1:11434";
    const userCookie = await registerUser("+234 804 567 8901");
    const requestedUrls = [];
    global.fetch = async (url, options) => {
        requestedUrls.push(String(url));
        if (url === "http://127.0.0.1:11434/api/tags") {
            return Response.json({ models: [{ name: "test-local-model:latest" }] });
        }
        if (url === "http://127.0.0.1:11434/api/chat") {
            return new Response(
                '{"message":{"content":"Sannu!"}}\n{"message":{"content":" Zan taimaka."}}\n{"done":true}\n',
                { headers: { "Content-Type": "application/x-ndjson" } }
            );
        }
        return originalFetch(url, options);
    };
    try {
        const response = await fetch(`${baseUrl}/api/mohammad-ai/chat`, {
            method: "POST",
            headers: { Cookie: userCookie, "Content-Type": "application/json" },
            body: JSON.stringify({ message: "Ka taimake ni." })
        });
        assert.equal(response.status, 200);
        assert.match(response.headers.get("content-type"), /application\/x-ndjson/);
        const lines = (await response.text()).trim().split("\n").map((line) => JSON.parse(line));
        assert.deepEqual(lines.slice(0, 2), [
            { token: "Sannu!" },
            { token: " Zan taimaka." }
        ]);
        assert.deepEqual(lines.at(-1), { done: true, credits: 9 });
        const usage = await fetch(`${baseUrl}/api/social/usage`, { headers: { Cookie: userCookie } });
        assert.equal(usage.status, 200);
        assert.equal((await usage.json()).credits, lines.at(-1).credits,
            "the usage/Upgrade balance must match the balance returned by Mohammad AI");
        const providerRequests = requestedUrls.filter((url) => url.startsWith("http://127.0.0.1:11434/"));
        assert.equal(providerRequests.length, 2);
        assert.ok(providerRequests.every((url) => url.startsWith("http://127.0.0.1:11434/")));
    } finally {
        global.fetch = originalFetch;
        if (previousModel === undefined) delete process.env.MOHAMMAD_AI_MODEL;
        else process.env.MOHAMMAD_AI_MODEL = previousModel;
        if (previousBaseUrl === undefined) delete process.env.MOHAMMAD_AI_BASE_URL;
        else process.env.MOHAMMAD_AI_BASE_URL = previousBaseUrl;
    }
});

test("reports a missing local model without falling back to an external provider", async () => {
    const previousModel = process.env.MOHAMMAD_AI_MODEL;
    const previousBaseUrl = process.env.MOHAMMAD_AI_BASE_URL;
    const originalFetch = global.fetch;
    process.env.MOHAMMAD_AI_MODEL = "missing-local-model";
    process.env.MOHAMMAD_AI_BASE_URL = "http://127.0.0.1:11434";
    const userCookie = await registerUser("+234 805 678 9012");
    global.fetch = async (url, options) => {
        if (url === "http://127.0.0.1:11434/api/tags") {
            return Response.json({ models: [] });
        }
        return originalFetch(url, options);
    };
    try {
        const status = await fetch(`${baseUrl}/api/mohammad-ai/status`, {
            headers: { Cookie: userCookie }
        });
        assert.equal(status.status, 200);
        assert.equal((await status.json()).modelAvailable, false);

        const chat = await fetch(`${baseUrl}/api/mohammad-ai/chat`, {
            method: "POST",
            headers: { Cookie: userCookie, "Content-Type": "application/json" },
            body: JSON.stringify({ message: "Sannu" })
        });
        assert.equal(chat.status, 503);
        assert.match((await chat.json()).error, /model.*Ollama/);
    } finally {
        global.fetch = originalFetch;
        if (previousModel === undefined) delete process.env.MOHAMMAD_AI_MODEL;
        else process.env.MOHAMMAD_AI_MODEL = previousModel;
        if (previousBaseUrl === undefined) delete process.env.MOHAMMAD_AI_BASE_URL;
        else process.env.MOHAMMAD_AI_BASE_URL = previousBaseUrl;
    }
});

// Mohammad AI media upload security tests
test("rejects unsupported media extensions and MIME types", async () => {
    const userCookie = await registerUser("+234 809 111 0001");
    const form = new FormData();
    form.append(
        "media",
        new Blob(["not an image"], { type: "text/plain" }),
        "malicious.txt"
    );

    const response = await fetch(`${baseUrl}/api/mohammad-ai/media`, {
        method: "POST",
        headers: { Cookie: userCookie },
        body: form
    });

    assert.equal(response.status, 400);
    const payload = await response.json();
    assert.match(payload.error, /Ba a yarda/);
});

test("rejects image uploads with invalid file signatures", async () => {
    const userCookie = await registerUser("+234 809 111 0004");
    const form = new FormData();

    form.append(
        "media",
        new Blob(["this is not a PNG image"], { type: "image/png" }),
        "fake.png"
    );

    const response = await fetch(`${baseUrl}/api/mohammad-ai/media`, {
        method: "POST",
        headers: { Cookie: userCookie },
        body: form
    });

    assert.equal(response.status, 400);
    const payload = await response.json();
    assert.match(payload.error, /valid supported image/i);
});

test("rejects video uploads that do not contain a valid video stream", async () => {
    const userCookie = await registerUser("+234 809 111 0005");
    const form = new FormData();

    form.append(
        "media",
        new Blob(["this is not a real video"], { type: "video/mp4" }),
        "fake.mp4"
    );

    const response = await fetch(`${baseUrl}/api/mohammad-ai/media`, {
        method: "POST",
        headers: { Cookie: userCookie },
        body: form
    });

    assert.equal(response.status, 400);
    const payload = await response.json();
    assert.match(payload.error, /Bidiyon/);
});

test("rejects media uploads when Gemini API key is missing without provider fallback", async () => {
    const userCookie = await registerUser("+234 809 111 0002");
    const previousGeminiKey = process.env.GEMINI_API_KEY;
    const originalFetch = global.fetch;
    const externalRequests = [];

    process.env.GEMINI_API_KEY = "";

    global.fetch = async (url, options) => {
        externalRequests.push(String(url));
        return originalFetch(url, options);
    };

    try {
        const validImagePath = path.join(temporaryDirectory, "valid-image.png");
        execFileSync(process.env.FFMPEG_PATH || "ffmpeg", [
            "-hide_banner", "-loglevel", "error", "-nostdin", "-y",
            "-f", "lavfi", "-i", "color=c=black:s=16x16:d=0.1", "-frames:v", "1", validImagePath
        ], { windowsHide: true, timeout: 30000 });
        const form = new FormData();
        form.append(
            "media",
            new Blob([fs.readFileSync(validImagePath)], { type: "image/png" }),
            "test.png"
        );
        form.append("message", "Me ke cikin hoton?");

        const response = await fetch(`${baseUrl}/api/mohammad-ai/media`, {
            method: "POST",
            headers: { Cookie: userCookie },
            body: form
        });

        assert.equal(response.status, 503);
        const payload = await response.json();
        assert.match(payload.error, /GEMINI_API_KEY/);
        assert.equal(externalRequests.filter((url) => !url.startsWith(baseUrl)).length, 0);
    } finally {
        global.fetch = originalFetch;

        if (previousGeminiKey === undefined) {
            delete process.env.GEMINI_API_KEY;
        } else {
            process.env.GEMINI_API_KEY = previousGeminiKey;
        }
    }
});

test("rejects media requests without an uploaded file", async () => {
    const userCookie = await registerUser("+234 809 111 0003");
    const form = new FormData();

    const response = await fetch(`${baseUrl}/api/mohammad-ai/media`, {
        method: "POST",
        headers: { Cookie: userCookie },
        body: form
    });

    assert.equal(response.status, 400);
    const payload = await response.json();
    assert.match(payload.error, /Za/);
});
