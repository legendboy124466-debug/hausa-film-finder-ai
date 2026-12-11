/* Internationalization strings */
const i18n = {
    en: {
        welcome: 'WELCOME TO HAUSA FILM FINDER',
        selectLanguage: 'Choose your preferred language.',
        continueBtn: 'Continue',
        logout: 'Log out',
        serverSettings: 'Server Settings',
        backendUrl: 'HTTPS URL na backend',
        testServer: 'Test Server',
        saveSettings: 'Save Settings',
        // Add more English strings as needed
    },
    ha: {
        welcome: 'WELCOME TO HAUSA FILM FINDER',
        selectLanguage: 'Select your preferred language.',
        continueBtn: 'Continue',
        logout: 'Log Out',
        serverSettings: 'Server Connection',
        backendUrl: 'HTTPS URL na backend',
        testServer: 'Test Connection',
        saveSettings: 'Save URL',
        // Add more Hausa translations as needed
    }
};

/* Current language */
let currentLang = localStorage.getItem('userLanguage') || 'en';
/* End i18n */

/* Language switching functionality */
const languagePanel = document.getElementById('languagePanel');
const langButtons = document.querySelectorAll('.lang-btn');
const continueButton = document.getElementById('continueButton');

// Apply stored language or default to English
document.documentElement.lang = currentLang;
document.documentElement.dir = 'ltr'; // Hausa uses Latin script, always LTR

// Hide language panel after storing preference
if (currentLang) {
    if (languagePanel) languagePanel.style.display = 'none';
} else {
    if (languagePanel) languagePanel.style.display = 'block';
}

// Set English as default if no preference
if (!currentLang) {
    localStorage.setItem('userLanguage', 'en');
    currentLang = 'en';
    document.documentElement.lang = 'en';
}

// Internationalization helper
function i18nText(key) {
    return i18n[currentLang] && i18n[currentLang][key]
        ? i18n[currentLang][key]
        : i18n.en[key] || key;
}

// Language switch handler
langButtons.forEach(button => {
    button.addEventListener('click', () => {
        const lang = button.getAttribute('data-lang');
        localStorage.setItem('userLanguage', lang);
        currentLang = lang;
        document.documentElement.lang = lang;
        document.documentElement.dir = lang === 'ha' ? 'rtl' : 'ltr';
        // Update HTML lang attribute
        if (languagePanel) languagePanel.style.display = 'none';
    });
});

// Show language panel on first launch (no stored preference)
if (!currentLang) {
    if (languagePanel) languagePanel.style.display = 'block';
    // Set focus to first language button
    const firstButton = document.querySelector('.lang-btn');
    if (firstButton) firstButton.focus();
}

// Hide panel when continue is clicked
if (continueButton) {
    continueButton.addEventListener('click', () => {
        if (languagePanel) languagePanel.style.display = 'none';
        localStorage.setItem('userLanguage', 'en');
        currentLang = 'en';
        document.documentElement.lang = 'en';
    });
}
/* End language switching */

/* Logout handler */
const logoutButton = document.getElementById('logoutButton');

// Logout handler
if (logoutButton) {
    logoutButton.addEventListener('click', async () => {
        try {
            await adminRequest('/api/admin/logout', { method: 'POST' });
            // Clear any stored tokens
            clearNativeAdminToken();
            // Reset language on logout
            localStorage.removeItem('userLanguage');
            currentLang = 'en';
            document.documentElement.lang = 'en';
            document.documentElement.dir = 'ltr';
            // Redirect to login or home
            window.location.href = '/';
        } catch (error) {
            console.error('Logout failed:', error);
            alert(i18nText('logout') + '. Please try again.');
        }
    });
}
/* End logout handler */
const loginPanel = document.getElementById("loginPanel");
const dashboardPanel = document.getElementById("dashboardPanel");
const loginMessage = document.getElementById("loginMessage");
const formMessage = document.getElementById("formMessage");
const movieBulkForm = document.getElementById("movieBulkForm");
const movieBulkFiles = document.getElementById("movieBulkFiles");
const movieBulkProgress = document.getElementById("movieBulkProgress");
const movieBulkStatus = document.getElementById("movieBulkStatus");
const movieBulkUploadButton = document.getElementById("movieBulkUploadButton");

const studioMessage = document.getElementById("studioMessage");
const jobsList = document.getElementById("jobsList");
const adminMoviesList = document.getElementById("adminMoviesList");
const socialReportsList = document.getElementById("socialReportsList");
const socialUsersList = document.getElementById("socialUsersList");
const ownerAgentStatus = document.getElementById("ownerAgentStatus");

const ownerAgentSummary = document.getElementById("ownerAgentSummary");
const ownerAgentResult = document.getElementById("ownerAgentResult");
const ownerAgentHistory = document.getElementById("ownerAgentHistory");
const merlinSlots = document.getElementById("merlinSlots");
const merlinBulkForm = document.getElementById("merlinBulkForm");
const merlinBulkFiles = document.getElementById("merlinBulkFiles");
const merlinBulkButton = document.getElementById("merlinBulkButton");
const merlinBulkProgress = document.getElementById("merlinBulkProgress");
const merlinBulkStatus = document.getElementById("merlinBulkStatus");
const merlinMovieBulkForm = document.getElementById("merlinMovieBulkForm");
const merlinMovieFiles = document.getElementById("merlinMovieFiles");
const merlinMovieQueue = document.getElementById("merlinMovieQueue");
const merlinMovieUploadProgress = document.getElementById("merlinMovieUploadProgress");
const merlinMovieBulkStatus = document.getElementById("merlinMovieBulkStatus");
const merlinMovieUploadButton = document.getElementById("merlinMovieUploadButton");
const selectedMerlinMovieNames = document.getElementById("selectedMerlinMovieNames");
let merlinEpisodes = [];
let merlinMovieQueueEntries = [];

const nativeAdminSessionPlugin = window.Capacitor?.isNativePlatform?.() &&
    typeof window.Capacitor.registerPlugin === "function"
    ? window.Capacitor.registerPlugin("AdminSession")
    : null;
let nativeAdminToken = null;
let nativeAdminTokenLoaded = false;

async function loadNativeAdminToken() {
    if (!nativeAdminSessionPlugin) return null;
    if (nativeAdminTokenLoaded) return nativeAdminToken;
    const stored = await nativeAdminSessionPlugin.getToken();
    nativeAdminToken = typeof stored?.token === "string" && stored.expiresAt > Date.now()
        ? stored.token
        : null;
    nativeAdminTokenLoaded = true;
    return nativeAdminToken;
}

async function clearNativeAdminToken() {
    nativeAdminToken = null;
    nativeAdminTokenLoaded = true;
    if (nativeAdminSessionPlugin) await nativeAdminSessionPlugin.clearToken();
}

async function adminRequest(url, options = {}) {
    const isNativeLogin = Boolean(nativeAdminSessionPlugin) && url === "/api/admin/login";
    const headers = new Headers(options.headers || {});
    if (nativeAdminSessionPlugin && !isNativeLogin) {
        const token = await loadNativeAdminToken();
        if (token) headers.set(`Authorization`, `Bearer ${token}`);
    }
    const response = await fetch(window.hfApiUrl(url), {
        ...options,
        credentials: nativeAdminSessionPlugin ? "omit" : "include",
        headers
    });
    const payload = await response.json().catch(() => ({}));
    if (nativeAdminSessionPlugin && isNativeLogin && response.ok) {
        if (typeof payload.accessToken !== "string" || !Number.isFinite(payload.expiresAt)) {
            throw new Error("Backend bai bayar da Admin session token mai inganci ba.");
        }
        try {
            await nativeAdminSessionPlugin.setToken({
                token: payload.accessToken,
                expiresAt: payload.expiresAt
            });
            nativeAdminToken = payload.accessToken;
            nativeAdminTokenLoaded = true;
        } catch {
            const revokeHeaders = new Headers({ Authorization: `Bearer ${payload.accessToken}` });
            await fetch(window.hfApiUrl("/api/admin/logout"), {
                method: "POST",
                credentials: "omit",
                headers: revokeHeaders
            }).catch(() => {});
            throw new Error("Unable to securely save the admin session on this device. Ka sake gwadawa.");
        }
        delete payload.accessToken;
    }
    if (nativeAdminSessionPlugin && response.status === 401) {
        await clearNativeAdminToken();
    }
    if (nativeAdminSessionPlugin && url === "/api/admin/logout") {
        await clearNativeAdminToken();
    }
    if (!response.ok) throw new Error(payload.error || `Request failed (${response.status}).`);
    return payload;
}

function showMessage(element, text, isError = false) {
    element.textContent = text;
    element.className = `message${text ? (isError ? " error" : " success") : ""}`;
}

function formatTime(seconds) {
    if (!Number.isFinite(seconds)) return "Unverified";
    const total = Math.floor(seconds);
    return `${Math.floor(total / 3600)}:${String(Math.floor(total % 3600 / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

function displayDuration(seconds) {
    if (!Number.isFinite(seconds)) return "Calculating duration...";
    const minutes = Math.floor(seconds / 60);
    return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

function statusName(status) {
    return {
        waiting: "Pending",
        processing: "Processing",
        completed: "Completed",
        failed: "Failed",
        paused: "Paused"
    }[status] || status;
}

async function loadStudios() {
    const select = document.getElementById("movieBulkStudio");
    if (!select) return;
    const selected = select.value;
    try {
        const data = await adminRequest("/api/admin/studios");
        const studios = Array.isArray(data.studios) ? data.studios : [];
        select.replaceChildren(new Option("Select Dubbing Studio", ""));
        for (const studio of studios) {
            const name = typeof studio.name === "string" ? studio.name.trim() : "";
            if (name) select.add(new Option(name, name));
        }
        if (studios.some(studio => studio.name === selected)) {
            select.value = selected;
        }
    } catch (error) {
        showMessage(
            document.getElementById("movieBulkStatus"),
            error.message || "Could not load studios.",
            true
        );
    }
}

function appendJobAction(container, label, action, jobId, className = "secondary") {
    const button = document.createElement("button");
    button.type = "button";
    button.className = className;
    button.textContent = label;
    button.addEventListener("click", async () => {
        button.disabled = true;
        try {
            await adminRequest(`/api/admin/jobs/${encodeURIComponent(jobId)}/${action}`, {
                method: "POST"
            });
            await loadJobs();
        } catch (error) {
            alert(error.message);
        } finally {
            button.disabled = false;
        }
    });
    container.appendChild(button);
}

async function showSegments(jobId, container) {
    const output = document.createElement("div");
    output.className = "segments-list";
    output.textContent = "Loading segments...";
    container.appendChild(output);
    try {
        const data = await adminRequest(`/api/admin/jobs/${encodeURIComponent(jobId)}/segments`);
        output.replaceChildren();
        if (!data.segments.length) {
            output.textContent = "Segments have not been created yet.";
            return;
        }
        for (const segment of data.segments) {
            const line = document.createElement("p");
            line.textContent = `Segment ${segment.segmentNumber}: ${formatTime(segment.startSeconds)}–${formatTime(segment.endSeconds)} · ${statusName(segment.status)}${segment.error ? ` · ${segment.error}` : ""}`;
            output.appendChild(line);
        }
    } catch (error) {
        output.textContent = `Failed to load segments: ${error.message}`;
    }
}

function movieEditField(labelText, name, value, options = {}) {
    const label = document.createElement("label");
    label.textContent = labelText;
    const input = options.multiline ? document.createElement("textarea") : document.createElement("input");
    input.name = name;
    input.value = value ?? "";
    if (options.multiline) input.rows = options.rows || 3;
    else input.type = options.type || "text";
    if (options.maxLength) input.maxLength = options.maxLength;
    if (options.min !== undefined) input.min = options.min;
    if (options.max !== undefined) input.max = options.max;
    if (options.required) input.required = true;
    label.appendChild(input);
    return label;
}

function createMovieEditPanel(movie) {
    const details = document.createElement("details");
    const summary = document.createElement("summary");
    summary.textContent = "Edit Movie Details";
    const form = document.createElement("form");
    form.className = "form-grid movie-edit-form";
    const episodeList = Array.isArray(movie.episodes) ? movie.episodes : [];
    form.append(
        movieEditField("Movie Title", "title", movie.originalTitle, { required: true, maxLength: 200 }),
        movieEditField("Hausa Title", "hausaTitle", movie.hausaTitle, { maxLength: 200 }),
        movieEditField("Language", "language", movie.language, { maxLength: 100 }),
        movieEditField("Actors (comma-separated)", "actors", (movie.actors || []).join(", "), { maxLength: 1200 }),
        movieEditField("Dubbing studio", "studio", movie.studio, { required: true, maxLength: 200 }),
        movieEditField("Year", "year", movie.year, { type: "number", min: 1888, max: 2100 }),
        movieEditField("Country of Origin", "country", movie.country, { maxLength: 100 }),
        movieEditField("Categories (comma-separated)", "categories", (movie.categories || []).join(", "), { maxLength: 300 }),
        movieEditField("Season:Episode (misali 1:1, 1:2)", "episodes",
            episodeList.map((entry) => `${entry.seasonNumber}:${entry.episodeNumber}`).join(", "), { maxLength: 300 }),
        movieEditField("Description", "description", movie.description, { multiline: true, maxLength: 5000, rows: 4 })
    );
    const actions = document.createElement("div");
    actions.className = "job-actions wide-field";
    const save = document.createElement("button");
    save.type = "submit";
    save.textContent = "Save Changes";
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "delete-merlin-video";
    remove.textContent = "Delete Movie and Files";
    actions.append(save, remove);
    const feedback = document.createElement("p");
    feedback.className = "message wide-field";
    feedback.setAttribute("role", "status");
    form.append(actions, feedback);
    form.addEventListener("submit", async (event) => {
        event.preventDefault();
        save.disabled = true;
        const values = new FormData(form);
        const episodesText = String(values.get("episodes") || "").trim();
        const episodes = episodesText ? episodesText.split(",").map((item) => {
            const match = item.trim().match(/^(\d+)\s*:\s*(\d+)$/);
            return match ? { seasonNumber: Number(match[1]), episodeNumber: Number(match[2]) } : null;
        }) : [];
        if (episodes.some((episode) => !episode)) {
            showMessage(feedback, "Enter season and episode in this format: 1:1, 1:2.", true);
            save.disabled = false;
            return;
        }
        try {
            await adminRequest(`/api/admin/movies/${encodeURIComponent(movie.id)}`, {
                method: "PATCH",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    title: values.get("title"), hausaTitle: values.get("hausaTitle"),
                    language: values.get("language"),
                    actors: String(values.get("actors") || "").split(",").map((item) => item.trim()).filter(Boolean),
                    studio: values.get("studio"), year: values.get("year"),
                    country: values.get("country"), description: values.get("description"),
                    categories: String(values.get("categories") || "").split(",").map((item) => item.trim()).filter(Boolean),
                    episodes
                })
            });
            await loadAdminMovies();
        } catch (error) {
            showMessage(feedback, error.message, true);
            save.disabled = false;
        }
    });
    remove.addEventListener("click", async () => {
        if (!window.confirm(`Delete ${movie.originalTitle}, its video file, and its associated poster? This action cannot be undone.`)) return;
        remove.disabled = true;
        try {
            await adminRequest(`/api/admin/movies/${encodeURIComponent(movie.id)}`, { method: "DELETE" });
            await Promise.all([loadAdminMovies(), loadJobs()]);
        } catch (error) {
            showMessage(feedback, error.message, true);
            remove.disabled = false;
        }
    });
    details.append(summary, form);
    return details;
}

async function loadJobs() {
    try {
        const data = await adminRequest("/api/admin/jobs");
        jobsList.replaceChildren();
        if (!data.jobs.length) {
            jobsList.textContent = "No processing jobs yet.";
            return;
        }
        for (const job of data.jobs) {
            const card = document.createElement("article");
            card.className = "job-card";
            const heading = document.createElement("h3");
            heading.textContent = job.title;
            if (Number.isInteger(job.episode_number)) {
                heading.textContent += ` · Episode ${String(job.episode_number).padStart(2, "0")}`;
            }
            const meta = document.createElement("p");
            meta.className = "job-meta";
            meta.textContent = `Status: ${statusName(job.status)} · Movie Duration: ${displayDuration(job.duration_seconds)} · Segments: ${job.completed_segments}/${job.total_segments} · Failed: ${job.failed_segments}`;
            card.append(heading, meta);
            const totalSegments = Math.max(0, Number(job.total_segments) || 0);
            const completedSegments = Math.max(0, Number(job.completed_segments) || 0);
            const progressPercent = totalSegments
                ? Math.min(100, Math.floor((completedSegments / totalSegments) * 100))
                : 0;
            const stage = job.processing_stage || job.status;
            meta.textContent = `Upload: ${job.upload_status === "completed" ? "Completed" : "Failed"} · Fingerprint: ${statusName(job.status)} · Segments: ${completedSegments}/${totalSegments} · Failed: ${job.failed_segments} · Segment progress: ${progressPercent}% · Stage: ${stage}`;
            if (job.status !== "completed" && String(stage).toLowerCase() === "pending" && progressPercent === 100) {
                const note = document.createElement("p");
                note.className = "message admin-state-note job-progress-note";
                note.textContent = "All segments are marked complete, but this job's stage is still pending. Completion has not been assumed; review the segment details or refresh the job.";
                card.appendChild(note);
            }
            if (totalSegments > 0) {
                const progress = document.createElement("progress");
                progress.max = totalSegments;
                progress.value = Math.min(totalSegments, completedSegments);
                progress.setAttribute("aria-label", `Segment fingerprint progress for ${job.title}`);
                card.appendChild(progress);
            }
            if (job.error) {
                const error = document.createElement("p");
                error.className = "message error";
                error.textContent = job.error;
                card.appendChild(error);
            }
            const actions = document.createElement("div");
            actions.className = "job-actions";
            if (job.status === "waiting" || job.status === "processing") {
                appendJobAction(actions, "Pause", "pause", job.id);
            }
            if (job.status === "paused" || job.status === "failed") {
                appendJobAction(actions, job.failed_segments ? "Retry Failed" : "Ci gaba", "resume", job.id);
            }
            const segmentsButton = document.createElement("button");
            segmentsButton.type = "button";
            segmentsButton.className = "secondary";
            segmentsButton.textContent = "View Segments";
            segmentsButton.addEventListener("click", () => showSegments(job.id, card));
            actions.appendChild(segmentsButton);
            card.appendChild(actions);
            jobsList.appendChild(card);
        }
    } catch (error) {
        jobsList.textContent = `Failed to load processing job: ${error.message}`;
    }
}

async function loadNexusAnalysis() {
    const container = document.getElementById("nexusAnalysisJobs");
    if (!container) return;
    const summary = document.getElementById("nexusAnalysisSummary");
    try {
        const data = await adminRequest("/api/admin/nexus/analysis");
        const stats = data.stats || {};
        summary.textContent = `${stats.availableMoviesAwaitingAnalysis || 0} eligible movies awaiting analysis · ` +
            `${stats.awaitingProcessing || 0} queued · ${stats.processing || 0} processing · ` +
            `${stats.recoverable || 0} awaiting lease recovery · ${stats.completed || 0} completed · ` +
            `${stats.failed || 0} failed · ${stats.cancelled || 0} cancelled · ` +
            `${stats.aiDescriptionsAwaitingReview || 0} AI descriptions awaiting review · ` +
            `${stats.approvedDescriptions || 0} approved · ${stats.rejectedDescriptions || 0} rejected · ` +
            `${stats.dialogueRecords || 0} stored dialogue records`;
        container.replaceChildren();
        if (!data.jobs.length) container.textContent = "No analysis jobs yet.";
        for (const job of data.jobs) {
            const card = document.createElement("article"); card.className = "job-card";
            const title = document.createElement("h3"); title.textContent = job.title;
            const meta = document.createElement("p"); meta.className = "job-meta";
            meta.textContent = `${job.status} · ${job.stage} · ${job.progress}% · ${job.sceneCount} scenes · ` +
                `${job.aiDescriptionsAwaitingReview} AI descriptions awaiting review · ${job.approvedDescriptions} approved · ` +
                `${job.rejectedDescriptions} rejected · ${job.dialogueCount} dialogue records`;
            const progress = document.createElement("progress"); progress.max = 100; progress.value = Math.max(0, Math.min(100, Number(job.progress) || 0));
            progress.setAttribute("aria-label", `Film analysis progress for ${job.title}`);
            card.append(title, meta, progress);
            if (job.error) { const error = document.createElement("p"); error.className = "message error"; error.textContent = job.error; card.append(error); }
            if (["failed", "cancelled"].includes(job.status)) {
                const retry = document.createElement("button"); retry.type = "button"; retry.textContent = "Retry analysis";
                retry.addEventListener("click", async () => { retry.disabled = true; try { await adminRequest(`/api/admin/nexus/analysis/${encodeURIComponent(job.id)}/retry`, { method: "POST" }); await loadNexusAnalysis(); } catch (error) { retry.disabled = false; alert(error.message); } }); card.append(retry);
            } else if (job.status === "completed") {
                const rerun = document.createElement("button"); rerun.type = "button"; rerun.className = "secondary"; rerun.textContent = "Create new analysis version";
                rerun.addEventListener("click", async () => { rerun.disabled = true; try {
                    await adminRequest(`/api/admin/nexus/analysis/${encodeURIComponent(job.movieId)}/queue`, {
                        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reanalysis: true })
                    }); await loadNexusAnalysis();
                } catch (error) { rerun.disabled = false; alert(error.message); } }); card.append(rerun);
            } else if (["pending", "queued", "processing"].includes(job.status)) {
                const cancel = document.createElement("button"); cancel.type = "button"; cancel.className = "secondary"; cancel.textContent = "Cancel analysis";
                cancel.addEventListener("click", async () => { cancel.disabled = true; try { await adminRequest(`/api/admin/nexus/analysis/${encodeURIComponent(job.id)}/cancel`, { method: "POST" }); await loadNexusAnalysis(); } catch (error) { cancel.disabled = false; alert(error.message); } }); card.append(cancel);
            }
            container.append(card);
        }
        for (const item of data.pendingScenes || []) {
            const card = document.createElement("article"); card.className = "job-card";
            const title = document.createElement("h3"); title.textContent = `${item.title} · Scene ${item.sceneNumber} · ${Number(item.startSeconds).toFixed(1)}s`;
            const description = document.createElement("p"); description.textContent = item.description; card.append(title, description);
            appendReviewButtons(card, `/api/admin/nexus/analysis/scenes/${encodeURIComponent(item.id)}/review`);
            container.append(card);
        }
        for (const item of data.pendingStories || []) {
            const card = document.createElement("article"); card.className = "job-card";
            const title = document.createElement("h3"); title.textContent = `${item.title} · Story summary for review`;
            const summaryText = document.createElement("p"); summaryText.textContent = item.summary; card.append(title, summaryText);
            appendReviewButtons(card, `/api/admin/nexus/analysis/stories/${encodeURIComponent(item.id)}/review`);
            container.append(card);
        }
    } catch (error) { container.textContent = `Could not load analysis jobs: ${error.message}`; }
}

function appendReviewButtons(card, endpoint) {
    if (!hasAdminPermission("media.manage")) return;
    for (const decision of ["verified", "rejected"]) {
        const button = document.createElement("button"); button.type = "button";
        button.className = decision === "rejected" ? "secondary" : "";
        button.textContent = decision === "verified" ? "Approve as reviewed" : "Reject";
        button.addEventListener("click", async () => {
            button.disabled = true;
            try { await adminRequest(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ decision }) }); await loadNexusAnalysis(); }
            catch (error) { button.disabled = false; alert(error.message); }
        });
        card.append(button);
    }
}

async function loadAdminMovies() {
    try {
        const data = await adminRequest("/api/admin/movies");
        adminMoviesList.replaceChildren();
        if (!data.movies.length) {
            adminMoviesList.textContent = "No movies in the database yet.";
            return;
        }
        for (const movie of data.movies) {
            const card = document.createElement("article");
            card.className = "job-card";
            const title = document.createElement("h3");
            title.textContent = `${movie.hausaTitle ? `${movie.hausaTitle} · ` : ""}${movie.originalTitle}`;
            const state = document.createElement("p");
            state.className = "job-meta";
            state.textContent = `Studio: ${movie.studio} · Usage Permission: ${movie.permissionConfirmed ? "Confirmed" : "Not confirmed"} · Fingerprint: ${movie.fingerprintStatus || "Not processed"}`;
            card.append(title, state);
            if (movie.posterUrl) {
                const poster = document.createElement("img");
                poster.src = window.hfApiUrl(movie.posterUrl);
                poster.alt = `Poster: ${movie.originalTitle}`;
                poster.loading = "lazy";
                poster.style.maxWidth = "12rem";
                card.appendChild(poster);
            }
            if (movie.hasVideo && movie.permissionConfirmed) {
                const preview = document.createElement("video");
                preview.controls = true;
                preview.preload = "metadata";
                preview.playsInline = true;
                preview.src = window.hfApiUrl(`/api/movies/${encodeURIComponent(movie.id)}/video`);
                preview.setAttribute("aria-label", `Bidiyon ${movie.originalTitle}`);
                preview.style.maxWidth = "100%";
                preview.style.maxHeight = "24rem";
                card.appendChild(preview);
            }
            if (!movie.permissionConfirmed) {
                const button = document.createElement("button");
                button.type = "button";
                button.textContent = "Confirm Permission for This Movie";
                button.addEventListener("click", async () => {
                    if (!window.confirm("Do you confirm that you or the rights holders have authorized displaying this information and poster?")) return;
                    button.disabled = true;
                    try {
                        await adminRequest(`/api/admin/movies/${encodeURIComponent(movie.id)}/permission`, {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ permissionConfirmed: true })
                        });
                        await loadAdminMovies();
                    } catch (error) {
                        showMessage(formMessage, error.message, true);
                        button.disabled = false;
                    }
                });
                card.appendChild(button);
            }
            card.appendChild(createMovieEditPanel(movie));
            adminMoviesList.appendChild(card);
        }
    } catch (error) {
        adminMoviesList.textContent = `Could not load movie data: ${error.message}`;
    }
}

async function uploadGenericMovieBatch(files, metadata, onProgress) {
    const formData = new FormData();
    for (const file of files) {
        formData.append("movies", file, file.name);
    }
    formData.append("studio", metadata.studio);
    formData.append("language", metadata.language);
    formData.append("year", metadata.year);
    formData.append("country", metadata.country);
    formData.append("actors", metadata.actors);
    formData.append("categories", "");
    formData.append("permissionConfirmed", "true");
    let token = null;
    if (nativeAdminSessionPlugin) {
        token = await loadNativeAdminToken();
        if (!token) {
            throw new Error("Admin session expired. Please sign in again.");
        }
    }
    return new Promise((resolve, reject) => {
        const request = new XMLHttpRequest();
        request.open("POST", window.hfApiUrl("/api/admin/movies/bulk"));
        request.withCredentials = !nativeAdminSessionPlugin;
        if (nativeAdminSessionPlugin) {
            request.setRequestHeader("Authorization", `Bearer ${token}`);
        }
        request.upload.addEventListener("progress", (event) => {
            if (event.lengthComputable) {
                onProgress(event.loaded / event.total);
            }
        });
        request.addEventListener("load", () => {
            let payload;
            try {
                payload = request.responseText
                    ? JSON.parse(request.responseText)
                    : {};
            } catch {
                reject(new Error("Server ya dawo da amsa da ba ta dace ba."));
                return;
            }
            if (request.status < 200 || request.status >= 300) {
                reject(new Error(
                    payload.error || `Bulk upload ya gaza (${request.status}).`
                ));
                return;
            }
            resolve(payload);
        });
        request.addEventListener("error", () => {
            reject(new Error("Server connection was interrupted during upload."));
        });
        request.addEventListener("abort", () => {
            reject(new Error("Upload was cancelled."));
        });
        request.send(formData);
    });
}
function displayGenericBulkResults(results) {
    const container = document.getElementById("movieBulkResults");
    if (!container) return;
    container.replaceChildren();
    for (const result of results) {
        const row = document.createElement("p");
        const filename = document.createElement("strong");
        const detail = document.createElement("span");
        filename.textContent = result.filename || "Unknown file";
        const status = String(result.status || "unknown").toLowerCase();
        if (status === "waiting") {
            detail.textContent = " ? Waiting: video received; fingerprint processing is pending.";
        } else if (status === "duplicate") {
            detail.textContent = ` ? Duplicate: ${result.error || "This file has already been uploaded."}`;
        } else {
            detail.textContent = ` — Failed: ${result.error || "Video processing failed."}`;
        }
        row.append(filename, detail);
        container.appendChild(row);
    }
}
if (movieBulkForm) {
    movieBulkForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        const files = [...(movieBulkFiles?.files || [])];
        const permission = document.getElementById("movieBulkPermission");
        const studio = document.getElementById("movieBulkStudio")?.value || "";
        if (!files.length || files.length > 100 || !permission?.checked || !studio) {
            showMessage(
                movieBulkStatus,
                "Select 1 to 100 videos, choose a Dubbing Studio, and confirm usage permission.",
                true
            );
            return;
        }
        const metadata = {
            studio,
            language: document.getElementById("movieBulkLanguage").value.trim(),
            year: document.getElementById("movieBulkYear").value,
            country: document.getElementById("movieBulkCountry").value.trim(),
            actors: document.getElementById("movieBulkActors").value.trim()
        };
        movieBulkUploadButton.disabled = true;
        movieBulkProgress.hidden = false;
        movieBulkProgress.value = 0;
        const resultsContainer = document.getElementById("movieBulkResults");
        if (resultsContainer) resultsContainer.replaceChildren();
        showMessage(
            movieBulkStatus,
            `Uploading ${files.length} videos in a single request.`
        );
        try {
            const payload = await uploadGenericMovieBatch(files, metadata, (fraction) => {
                movieBulkProgress.value = Math.round(fraction * 100);
            });
            movieBulkProgress.value = 100;
            const results = Array.isArray(payload.results) ? payload.results : [];
            displayGenericBulkResults(results);
            await Promise.all([loadAdminMovies(), loadJobs()]);
            showMessage(
                movieBulkStatus,
                `Upload finished: ${payload.successful ?? 0} added; ` +
                `${payload.duplicates ?? 0} duplicates; ` +
                `${payload.failed ?? 0} failed. ` +
                "Fingerprint processing continues in the background.",
                Number(payload.failed || 0) > 0
            );
            movieBulkFiles.value = "";
        } catch (error) {
            showMessage(
                movieBulkStatus,
                error.message || "Bulk upload failed.",
                true
            );
        } finally {
            movieBulkUploadButton.disabled = false;
        }
    });
}

function merlinFormData(episode, videoFile = null) {
    const formData = new FormData();
    formData.append("title", episode.title);
    formData.append("description", episode.description);
    if (videoFile) formData.append("video", videoFile);
    return formData;
}

function uploadMerlinFile(url, formData, onProgress) {
    return new Promise((resolve, reject) => {
        const request = new XMLHttpRequest();
        request.open("PUT", url);
        request.withCredentials = true;
        request.upload.addEventListener("progress", (event) => {
            if (event.lengthComputable) onProgress(event.loaded / event.total);
        });
        request.addEventListener("load", () => {
            let payload;
            try {
                payload = request.responseText ? JSON.parse(request.responseText) : {};
            } catch {
                reject(new Error("Invalid server response."));
                return;
            }
            if (request.status < 200 || request.status >= 300) {
                reject(new Error(payload.error || `Upload failed (${request.status}).`));
                return;
            }
            resolve(payload);
        });
        request.addEventListener("error", () => reject(new Error("Could not connect to the server during upload.")));
        request.send(formData);
    });
}

function uploadMerlinEpisode(episodeNumber, formData, onProgress) {
    return uploadMerlinFile(`/api/admin/merlin/${episodeNumber}`, formData, onProgress);
}

function uploadMerlinPoster(episodeNumber, posterFile, onProgress) {
    const formData = new FormData();
    formData.append("poster", posterFile);
    return uploadMerlinFile(`/api/admin/merlin/${episodeNumber}/poster`, formData, onProgress);
}

function createMerlinSlotCard(episode) {
    const card = document.createElement("article");
    card.className = "merlin-slot-card";
    const heading = document.createElement("div");
    heading.className = "merlin-slot-heading";
    const title = document.createElement("h3");
    title.textContent = `Merlin ${String(episode.episodeNumber).padStart(2, "0")}`;
    const state = document.createElement("p");
    state.textContent = episode.hasVideo ? "Video uploaded" : "No video uploaded";
    heading.append(title, state);
    card.appendChild(heading);

    if (episode.posterUrl) {
        const poster = document.createElement("img");
        poster.className = "merlin-slot-poster";
        poster.src = window.hfApiUrl(episode.posterUrl);
        poster.alt = `Poster: ${episode.title}`;
        card.appendChild(poster);
    } else {
        const posterPlaceholder = document.createElement("div");
        posterPlaceholder.className = "merlin-slot-poster merlin-slot-poster-empty";
        posterPlaceholder.textContent = "No poster uploaded yet";
        card.appendChild(posterPlaceholder);
    }
    const posterSource = document.createElement("p");
    posterSource.className = "merlin-poster-source";
    posterSource.textContent = episode.posterSource === "episode"
        ? "Custom poster for this episode"
        : episode.posterSource === "shared"
            ? "Using shared Season 1 poster"
            : "No poster uploaded yet";
    card.appendChild(posterSource);

    if (episode.hasVideo) {
        const preview = document.createElement("video");
        preview.className = "merlin-slot-preview";
        preview.controls = true;
        preview.preload = "metadata";
        preview.playsInline = true;
        preview.src = episode.videoUrl;
        if (episode.posterUrl) preview.poster = episode.posterUrl;
        preview.setAttribute("aria-label", `Video: ${episode.title}`);
        card.appendChild(preview);
    }

    const form = document.createElement("form");
    form.className = "merlin-slot-form";
    const titleLabel = document.createElement("label");
    titleLabel.textContent = "Taken episode";
    const titleInput = document.createElement("input");
    titleInput.name = "title";
    titleInput.maxLength = 200;
    titleInput.required = true;
    titleInput.value = episode.title;
    titleLabel.appendChild(titleInput);
    const descriptionLabel = document.createElement("label");
    descriptionLabel.textContent = "Description";
    const descriptionInput = document.createElement("textarea");
    descriptionInput.name = "description";
    descriptionInput.maxLength = 5000;
    descriptionInput.rows = 3;
    descriptionInput.value = episode.description;
    descriptionLabel.appendChild(descriptionInput);
    const videoLabel = document.createElement("label");
    videoLabel.textContent = episode.hasVideo ? "Replace Video" : "Select Video";
    const videoInput = document.createElement("input");
    videoInput.name = "video";
    videoInput.type = "file";
    videoInput.accept = "video/*,.mkv,.mp4,.mov,.webm";
    videoLabel.appendChild(videoInput);
    const posterLabel = document.createElement("label");
    posterLabel.textContent = episode.episodePosterUrl
        ? "Replace poster for this episode"
        : "Upload a custom poster (replaces the shared poster)";
    const posterInput = document.createElement("input");
    posterInput.name = "poster";
    posterInput.type = "file";
    posterInput.accept = "image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp";
    posterLabel.appendChild(posterInput);
    const saveButton = document.createElement("button");
    saveButton.type = "submit";
    saveButton.textContent = "Save Details / Upload File";
    const progress = document.createElement("progress");
    progress.max = 100;
    progress.value = 0;
    progress.hidden = true;
    const status = document.createElement("p");
    status.className = "message";
    status.setAttribute("role", "status");
    const actions = document.createElement("div");
    actions.className = "job-actions";
    actions.appendChild(saveButton);
    if (episode.hasVideo) {
        const deleteButton = document.createElement("button");
        deleteButton.type = "button";
        deleteButton.className = "delete-merlin-video";
        deleteButton.textContent = "Delete Video";
        deleteButton.addEventListener("click", async () => {
            if (!window.confirm(`Are you sure you want to delete the video ${episode.title}?`)) return;
            deleteButton.disabled = true;
            try {
                await adminRequest(`/api/admin/merlin/${episode.episodeNumber}/video`, {
                    method: "DELETE"
                });
                await loadMerlinEpisodes(true);
            } catch (error) {
                showMessage(status, error.message, true);
                deleteButton.disabled = false;
            }
        });
        actions.appendChild(deleteButton);
    }
    form.append(
        titleLabel, descriptionLabel, videoLabel, posterLabel,
        actions, progress, status
    );
    form.addEventListener("submit", async (event) => {
        event.preventDefault();
        saveButton.disabled = true;
        progress.hidden = false;
        progress.value = 0;
        showMessage(status, "Preparing upload...");
        const details = {
            title: titleInput.value.trim(),
            description: descriptionInput.value.trim()
        };
        const videoFile = videoInput.files[0];
        const posterFile = posterInput.files[0];
        const videoProgressEnd = posterFile ? (videoFile ? 85 : 5) : 100;
        try {
            await uploadMerlinEpisode(
                episode.episodeNumber,
                merlinFormData(details, videoFile),
                (fraction) => {
                    progress.value = fraction * videoProgressEnd;
                    showMessage(status, `Uploading… ${Math.round(fraction * 100)}%`);
                }
            );
            if (posterFile) {
                await uploadMerlinPoster(episode.episodeNumber, posterFile, (fraction) => {
                    progress.value = videoProgressEnd + fraction * (100 - videoProgressEnd);
                    showMessage(status, `Uploading poster… ${Math.round(progress.value)}%`);
                });
            }
            await loadMerlinEpisodes(true);
        } catch (error) {
            await loadMerlinEpisodes();
            showMessage(merlinBulkStatus, `Merlin episode ${String(episode.episodeNumber).padStart(2, "0")} upload failed: ${error.message}`, true);
            showMessage(status, error.message, true);
        } finally {
            saveButton.disabled = false;
            progress.hidden = true;
        }
    });
    card.appendChild(form);
    return card;
}

async function loadMerlinEpisodes(announce = false) {
    try {
        const data = await adminRequest("/api/admin/merlin");
        merlinEpisodes = data.episodes;
        merlinSlots.replaceChildren(...merlinEpisodes.map(createMerlinSlotCard));
        if (announce) showMessage(merlinBulkStatus, "Merlin slots refreshed.");
    } catch (error) {
        merlinSlots.textContent = `Could not load Merlin slots: ${error.message}`;
    }
}

function episodeNumberFromFilename(filename) {
    return merlinEpisodeNumberFromFilename(filename);
}

merlinBulkForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const files = [...merlinBulkFiles.files];
    if (!files.length) {
        showMessage(merlinBulkStatus, "Select video files first.", true);
        return;
    }
    const mapped = files.map((file) => ({ file, episodeNumber: episodeNumberFromFilename(file.name) }));
    const episodeNumbers = mapped.map((item) => item.episodeNumber);
    const unparsed = mapped.filter((item) => !item.episodeNumber);
    if (unparsed.length) {
        showMessage(merlinBulkStatus,
            `Could not identify an episode number in: ${unparsed.map((item) => item.file.name).join(", ")}. Include episode numbers 1?10 in the filenames.`, true);
        return;
    }
    if (new Set(episodeNumbers).size !== episodeNumbers.length) {
        showMessage(merlinBulkStatus, "Each filename must contain a unique episode number, for example Merlin 01.mp4.", true);
        return;
    }
    const replacements = mapped.filter(({ episodeNumber }) =>
        merlinEpisodes.find((episode) => episode.episodeNumber === episodeNumber)?.hasVideo
    );
    if (replacements.length && !window.confirm(
        `The videos in these slots will be replaced: ${replacements.map((item) => String(item.episodeNumber).padStart(2, "0")).join(", ")}. Continue?`
    )) return;

    merlinBulkButton.disabled = true;
    merlinBulkProgress.hidden = false;
    merlinBulkProgress.value = 0;
    const failures = [];
    for (const [index, item] of mapped.entries()) {
        const slot = merlinEpisodes.find((episode) => episode.episodeNumber === item.episodeNumber);
        const details = {
            title: slot?.title || `Merlin ${String(item.episodeNumber).padStart(2, "0")}`,
            description: slot?.description || ""
        };
        showMessage(merlinBulkStatus, `Uploading ${item.file.name}…`);
        try {
            await uploadMerlinEpisode(item.episodeNumber, merlinFormData(details, item.file), (fraction) => {
                merlinBulkProgress.value = ((index + fraction) / mapped.length) * 100;
            });
        } catch (error) {
            failures.push(`${item.file.name}: ${error.message}`);
        }
        merlinBulkProgress.value = ((index + 1) / mapped.length) * 100;
    }
    merlinBulkFiles.value = "";
    await loadMerlinEpisodes();
    if (failures.length) {
        showMessage(merlinBulkStatus, `Errors occurred: ${failures.join(" · ")}`, true);
    } else {
        showMessage(merlinBulkStatus, `Successfully uploaded ${mapped.length} Merlin videos.`);
    }
    merlinBulkButton.disabled = false;
});

function merlinMovieEpisodeNumberFromFilename(filename) {
    return merlinEpisodeNumberFromFilename(filename);
}

function renderMerlinMovieQueue() {
    merlinMovieQueue.replaceChildren();
    for (const entry of merlinMovieQueueEntries) {
        const card = document.createElement("article");
        card.className = "merlin-movie-queue-card";
        const details = document.createElement("div");
        const title = document.createElement("h4");
        title.textContent = `Episode ${String(entry.episodeNumber).padStart(2, "0")} · ${entry.fileName}`;
        const upload = document.createElement("p");
        if (!Number.isInteger(entry.episodeNumber)) {
            title.textContent = `Episode number not recognized · ${entry.fileName}`;
        }
        upload.textContent = `Upload: ${entry.uploadStatus}${entry.uploadStatus === "Uploading" ? ` (${Math.round(entry.uploadPercent)}%)` : ""}`;
        const fingerprint = document.createElement("p");
        fingerprint.className = "queue-status";
        fingerprint.textContent = `Fingerprint: ${entry.fingerprintStatus}`;
        details.append(title, upload, fingerprint);
        const fingerprintPercent = entry.totalSegments
            ? Math.floor((entry.completedSegments / entry.totalSegments) * 100)
            : 0;
        fingerprint.textContent = `Fingerprint: ${entry.fingerprintStatus} · ${entry.completedSegments}/${entry.totalSegments} segments · Failed: ${entry.failedSegments} · ${fingerprintPercent}% · Stage: ${entry.processingStage || entry.fingerprintStatus}`;
        card.appendChild(details);

        if (entry.error) {
            const error = document.createElement("p");
            error.className = "message error";
            error.textContent = entry.error;
            card.appendChild(error);
        }

        if (entry.size > 0) {
            const uploadProgress = document.createElement("progress");
            uploadProgress.max = 100;
            uploadProgress.value = entry.uploadPercent || (entry.uploadStatus === "Completed" ? 100 : 0);
            uploadProgress.setAttribute("aria-label", `Upload progress for ${entry.fileName}`);
            card.appendChild(uploadProgress);
        }
        if (entry.totalSegments > 0) {
            const fingerprintProgress = document.createElement("progress");
            fingerprintProgress.max = entry.totalSegments;
            fingerprintProgress.value = entry.completedSegments;
            fingerprintProgress.setAttribute("aria-label", `Fingerprint progress for ${entry.fileName}`);
            card.appendChild(fingerprintProgress);
            const segments = document.createElement("p");
            segments.textContent = `Progress: ${fingerprintPercent}%`;
            card.appendChild(segments);
        }

        if (entry.jobId && entry.fingerprintStatus === "Failed") {
            const actions = document.createElement("div");
            actions.className = "job-actions";
            const retry = document.createElement("button");
            retry.type = "button";
            retry.className = "secondary";
            retry.textContent = "Sake gwada fingerprint job";
            retry.addEventListener("click", async () => {
                retry.disabled = true;
                try {
                    await adminRequest(`/api/admin/jobs/${encodeURIComponent(entry.jobId)}/resume`, {
                        method: "POST"
                    });
                    entry.fingerprintStatus = "Pending";
                    entry.error = "";
                    renderMerlinMovieQueue();
                    await refreshMerlinMovieJobs();
                } catch (error) {
                    entry.error = error.message;
                    renderMerlinMovieQueue();
                } finally {
                    retry.disabled = false;
                }
            });
            actions.appendChild(retry);
            card.appendChild(actions);
        }
        merlinMovieQueue.appendChild(card);
    }
}

function uploadMerlinMovie(file, episodeNumber, metadata, onProgress) {
    const formData = new FormData();
    formData.append("episodeNumber", String(episodeNumber));
    formData.append("seasonNumber", "1");
    formData.append("studio", metadata.studio);
    formData.append("year", metadata.year);
    formData.append("language", metadata.language);
    formData.append("actors", metadata.actors);
    formData.append("permissionConfirmed", "true");
    formData.append("movie", file, file.name);
    return new Promise((resolve, reject) => {
        const request = new XMLHttpRequest();
        request.open("POST", window.hfApiUrl("/api/admin/merlin-movies"));
        request.withCredentials = true;
        request.upload.addEventListener("progress", (event) => {
            if (event.lengthComputable) onProgress(event.loaded / event.total);
        });
        request.addEventListener("load", () => {
            let payload;
            try {
                payload = request.responseText ? JSON.parse(request.responseText) : {};
            } catch {
                reject(new Error("Invalid server response."));
                return;
            }
            if (request.status < 200 || request.status >= 300) {
                reject(new Error(payload.error || `Upload failed (${request.status}).`));
                return;
            }
            resolve(payload);
        });
        request.addEventListener("error", () => reject(new Error("Could not connect to the server during upload.")));
        request.addEventListener("abort", () => reject(new Error("Upload cancelled.")));
        request.send(formData);
    });
}

async function refreshMerlinMovieJobs() {
    if (!merlinMovieQueueEntries.some((entry) => entry.jobId)) return;
    try {
        const data = await adminRequest("/api/admin/jobs");
        const jobsById = new Map(data.jobs.map((job) => [job.id, job]));
        for (const entry of merlinMovieQueueEntries) {
            if (!entry.jobId) continue;
            const job = jobsById.get(entry.jobId);
            if (!job) continue;
            entry.totalSegments = job.total_segments || 0;
            entry.completedSegments = job.completed_segments || 0;
            entry.failedSegments = job.failed_segments || 0;
            entry.error = job.error || "";
            entry.processingStage = job.processing_stage || job.status;
            entry.fingerprintStatus = ({
                waiting: "Pending",
                processing: "Processing",
                completed: "Completed",
                failed: "Failed",
                paused: "Pending"
            })[job.status] || "Pending";
        }
        renderMerlinMovieQueue();
    } catch (error) {
        showMessage(merlinMovieBulkStatus, `Failed to refresh fingerprint progress: ${error.message}`, true);
    }
}

document.getElementById("selectMerlinMoviesButton").addEventListener("click", () => {
    merlinMovieFiles.click();
});

merlinMovieFiles.addEventListener("change", () => {
    const files = [...merlinMovieFiles.files];
    selectedMerlinMovieNames.textContent = files.length
        ? files.map((file) => file.name).join(" · ")
        : "No videos selected yet.";
    merlinMovieQueueEntries = files.map((file) => ({
        file,
        fileName: file.name,
        size: file.size,
        episodeNumber: merlinMovieEpisodeNumberFromFilename(file.name),
        uploadStatus: "Pending",
        uploadPercent: 0,
        fingerprintStatus: "Pending",
        processingStage: "pending",
        completedSegments: 0,
        totalSegments: 0,
        failedSegments: 0,
        jobId: null,
        error: ""
    }));
    renderMerlinMovieQueue();
    if (files.length > 10) {
        showMessage(merlinMovieBulkStatus, "Select up to 10 episodes from one season at a time.", true);
    } else {
        showMessage(merlinMovieBulkStatus, files.length ? `${files.length} videos selected.` : "");
    }
});

merlinMovieBulkForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const entries = merlinMovieQueueEntries;
    if (!entries.length || entries.some((entry) => !entry.file)) {
        showMessage(merlinMovieBulkStatus, "Click SELECT MOVIES and choose videos first.", true);
        return;
    }
    if (entries.length > 10) {
        showMessage(merlinMovieBulkStatus, "Select up to 10 episodes from one season at a time.", true);
        return;
    }
    const episodeNumbers = entries.map((entry) => entry.episodeNumber);
    const unparsed = entries.filter((entry) => !entry.episodeNumber);
    if (unparsed.length) {
        showMessage(merlinMovieBulkStatus,
            `Could not identify an episode number in: ${unparsed.map((entry) => entry.fileName).join(", ")}. Use Episode, Ep, or S01E01 in the filename.`, true);
        return;
    }
    if (new Set(episodeNumbers).size !== episodeNumbers.length) {
        showMessage(merlinMovieBulkStatus, "Each video filename must contain a unique episode number from 01 to 10, for example Merlin Season 1 Episode 01.mp4.", true);
        return;
    }
    const studio = document.getElementById("merlinMovieStudio").value.trim();
    const year = document.getElementById("merlinMovieYear").value.trim();
    const language = document.getElementById("merlinMovieLanguage").value.trim();
    const actors = document.getElementById("merlinMovieActors").value.trim();
    const permissionConfirmed = document.getElementById("merlinMoviePermission").checked;
    if (!studio || !permissionConfirmed) {
        showMessage(merlinMovieBulkStatus, "Enter a studio name and confirm usage permission before uploading.", true);
        return;
    }

    const totalBytes = entries.reduce((sum, entry) => sum + entry.size, 0);
    let completedBytes = 0;
    merlinMovieUploadProgress.hidden = false;
    merlinMovieUploadProgress.value = 0;
    merlinMovieUploadButton.disabled = true;
    const metadata = { studio, year, language, actors };
    for (const entry of entries) {
        entry.uploadStatus = "Uploading";
        entry.uploadPercent = 0;
        entry.error = "";
        renderMerlinMovieQueue();
        showMessage(merlinMovieBulkStatus, `Uploading ${entry.fileName}…`);
        try {
            const result = await uploadMerlinMovie(
                entry.file,
                entry.episodeNumber,
                metadata,
                (fraction) => {
                    entry.uploadPercent = fraction * 100;
                    merlinMovieUploadProgress.value = totalBytes
                        ? Math.min(100, ((completedBytes + entry.size * fraction) / totalBytes) * 100)
                        : 0;
                    renderMerlinMovieQueue();
                }
            );
            entry.jobId = result.jobId;
            entry.uploadStatus = "Completed";
            entry.uploadPercent = 100;
            entry.fingerprintStatus = "Pending";
            completedBytes += entry.size;
            merlinMovieUploadProgress.value = totalBytes ? (completedBytes / totalBytes) * 100 : 100;
            entry.file = null;
            renderMerlinMovieQueue();
            await refreshMerlinMovieJobs();
            void Promise.all([loadJobs(), loadAdminMovies()]);
        } catch (error) {
            entry.uploadStatus = "Failed";
            entry.fingerprintStatus = "Failed";
            entry.error = error.message;
            entry.file = null;
            renderMerlinMovieQueue();
        }
    }
    merlinMovieFiles.value = "";
    await loadMerlinEpisodes();
    merlinMovieUploadButton.disabled = false;
    const uploaded = entries.filter((entry) => entry.uploadStatus === "Completed").length;
    const failed = entries.length - uploaded;
    showMessage(
        merlinMovieBulkStatus,
        failed
            ? `Uploaded ${uploaded} of ${entries.length}; ${failed} failed. Check upload and fingerprint status below.`
            : `Uploaded ${uploaded} bidiyo; fingerprint jobs suna aiki a jere. Check their individual status below.`,
        failed > 0
    );
    await refreshMerlinMovieJobs();
    await loadJobs();
});

async function loadSocialReports() {
    try {
        const data = await adminRequest("/api/admin/social/reports");
        socialReportsList.replaceChildren();
        if (!data.reports.length) {
            socialReportsList.textContent = "No pending reports.";
            return;
        }
        for (const report of data.reports) {
            const card = document.createElement("article");
            card.className = "job-card";
            const title = document.createElement("h3");
            title.textContent = `${report.targetType}: ${report.targetUsername || report.targetId}`;
            const details = document.createElement("p");
            details.className = "job-meta";
            details.textContent = `Reported by @${report.reporterUsername} · ${report.reason}${report.details ? ` · ${report.details}` : ""}`;
            const actions = document.createElement("div");
            actions.className = "job-actions";
            const choices = [
                ["Resolve", "resolve"],
                ["Dismiss", "dismiss"]
            ];
            if (report.targetType !== "user") choices.push(["Remove Content", "remove-content"]);
            if (report.targetType === "user" || report.targetType === "post") {
                choices.push(["Suspend Account", "suspend-user"]);
            }
            for (const [label, action] of choices) {
                const button = document.createElement("button");
                button.type = "button";
                button.className = "secondary";
                button.textContent = label;
                button.addEventListener("click", async () => {
                    if ((action === "remove-content" || action === "suspend-user") &&
                        !window.confirm("Are you sure you want to perform this administrative action?")) return;
                    button.disabled = true;
                    try {
                        await adminRequest(`/api/admin/social/reports/${encodeURIComponent(report.id)}`, {
                            method: "PATCH",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ action })
                        });
                        await loadSocialReports();
                    } catch (error) {
                        showMessage(formMessage, error.message, true);
                        button.disabled = false;
                    }
                });
                actions.appendChild(button);
            }
            card.append(title, details, actions);
            socialReportsList.appendChild(card);
        }
    } catch (error) {
        socialReportsList.textContent = `Could not load reports: ${error.message}`;
    }
}

async function loadSocialUsers() {
    try {
        const userRequests = [adminRequest("/api/admin/social/users")];
        if (hasAdminPermission("media.read")) userRequests.push(adminRequest("/api/admin/studios"));
        const [userData, studioData = { studios: [] }] = await Promise.all(userRequests);
        const canManageUsers = hasAdminPermission("users.manage");
        const canManageStudios = hasAdminPermission("media.manage");
        const studios = Array.isArray(studioData.studios)
            ? studioData.studios
            : [];
        socialUsersList.replaceChildren();
        if (!userData.users.length) {
            socialUsersList.textContent = "No community accounts yet.";
            return;
        }
        for (const user of userData.users) {
            const card = document.createElement("article");
            card.className = "job-card";
            const heading = document.createElement("h3");
            heading.textContent = `${user.fullName} · @${user.username}`;
            const form = document.createElement("form");
            form.className = "moderation-user-form";
            const roleLabel = document.createElement("label");
            roleLabel.textContent = "Role";
            const role = document.createElement("select");
            role.name = "role";
            for (const [value, label] of [
                ["user", "User"],
                ["agent", "Agent"],
                ["studio", "Studio"],
                ["uploader", "Uploader"]
            ]) {
                const option = new Option(label, value);
                if (value === "uploader" && !canManageStudios) option.disabled = true;
                role.appendChild(option);
            }
            role.value = user.role;
            roleLabel.appendChild(role);
            const groupLabel = document.createElement("label");
            const group = document.createElement("input");
            group.name = "canCreateGroups";
            group.type = "checkbox";
            group.checked = Boolean(user.canCreateGroups);
            groupLabel.append(group, document.createTextNode(" Can Create Groups"));
            const suspendedLabel = document.createElement("label");
            const suspended = document.createElement("input");
            suspended.name = "suspended";
            suspended.type = "checkbox";
            suspended.checked = Boolean(user.isSuspended);
            suspendedLabel.append(suspended, document.createTextNode(" Suspended"));
            const studioSection = document.createElement("div");
            studioSection.className = "uploader-studio-permissions";
            const studioHeading = document.createElement("strong");
            studioHeading.textContent = "Assigned Studios";
            const studioHelp = document.createElement("p");
            studioHelp.textContent =
                "Select the studios this uploader is allowed to upload movies for.";
            const studioOptions = document.createElement("div");
            studioOptions.className = "uploader-studio-options";
            const assignedIds = new Set(
                Array.isArray(user.studioIds) ? user.studioIds : []
            );
            for (const studio of studios) {
                const label = document.createElement("label");
                label.className = "uploader-studio-option";
                const checkbox = document.createElement("input");
                checkbox.type = "checkbox";
                checkbox.name = "studioIds";
                checkbox.value = studio.id;
                checkbox.checked = assignedIds.has(studio.id);
                const name = document.createElement("span");
                name.textContent = studio.name;
                label.append(checkbox, name);
                studioOptions.appendChild(label);
            }
            if (!studios.length) {
                studioHelp.textContent = "No studios have been created yet.";
            }
            studioSection.append(studioHeading, studioHelp, studioOptions);
            function updateStudioVisibility() {
                studioSection.hidden = role.value !== "uploader";
            }
            role.addEventListener("change", updateStudioVisibility);
            updateStudioVisibility();
            const save = document.createElement("button");
            save.type = "submit";
            save.textContent = "Save Permissions";
            form.append(
                roleLabel,
                groupLabel,
                suspendedLabel,
                studioSection,
                save
            );
            form.addEventListener("submit", async (event) => {
                event.preventDefault();
                save.disabled = true;
                try {
                    const studioIds = role.value === "uploader" && canManageStudios
                        ? [...studioOptions.querySelectorAll(
                            'input[name="studioIds"]:checked'
                        )].map((checkbox) => checkbox.value)
                        : [];
                    await adminRequest(
                        `/api/admin/social/users/${encodeURIComponent(user.id)}`,
                        {
                            method: "PATCH",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({
                                role: role.value,
                                canCreateGroups: group.checked,
                                suspended: suspended.checked,
                                ...(canManageStudios ? { studioIds } : {})
                            })
                        }
                    );
                    showMessage(
                        formMessage,
                        `Permissions updated for @${user.username}.`
                    );
                    await loadSocialUsers();
                } catch (error) {
                    showMessage(formMessage, error.message, true);
                    save.disabled = false;
                }
            });
            if (!canManageUsers) {
                form.querySelectorAll("input, select, button").forEach((control) => { control.disabled = true; });
            }
            card.append(heading, form);
            socialUsersList.appendChild(card);
        }
    } catch (error) {
        socialUsersList.textContent =
            `Could not load community accounts: ${error.message}`;
    }
}

function addAgentSummaryCard(label, value) {
    const card = document.createElement("article");
    card.className = "owner-agent-card";
    const title = document.createElement("strong");
    title.textContent = label;
    const detail = document.createElement("p");
    detail.textContent = value;
    card.append(title, detail);
    ownerAgentSummary.appendChild(card);
}

async function loadOwnerAgentStatus() {
    showMessage(ownerAgentStatus, "Checking Agent status...");
    try {
        const data = await adminRequest("/api/admin/owner-agent/status");
        ownerAgentSummary.replaceChildren();
        addAgentSummaryCard(
            "Mohammad AI providers",
            Object.entries(data.providers || {})
                .map(([name, provider]) => `${name}: ${provider.status}`)
                .join(" · ") + ` · Overall: ${data.aiAvailability?.status || "not-tested"}`
        );
        addAgentSummaryCard(
            "SQLite",
            `${data.database.connected ? "Connected" : "Not connected"} · integrity: ${data.database.integrity}`
        );
        addAgentSummaryCard(
            "Merlin",
            `${data.merlin.totalEpisodeSlots}/${data.merlin.expectedEpisodeCount} episode slots · ` +
                `${data.merlin.episodesWithFilenames} filenames · ${data.merlin.videosPhysicallyPresent} files present · ` +
                `${data.merlin.missingVideoFiles} files missing · ${data.merlin.episodesLinkedToMovieUploads} linked uploads · ` +
                `${data.merlin.segmentsCompleteStagePending} complete segments with pending stage`
        );
        addAgentSummaryCard(
            "Fingerprinting",
            `${data.fingerprints.jobs.reduce((total, item) => total + item.count, 0)} jobs · ` +
                `${data.fingerprints.fingerprints.reduce((total, item) => total + item.count, 0)} records`
        );
        addAgentSummaryCard(
            "Media tools",
            data.mediaTools.map((tool) => `${tool.name}: ${tool.available ? "Available" : "Unavailable"}`).join(" · ")
        );
        const unavailableRoutes = [
            ...data.routes.backend.filter((route) => !route.available).map((route) => route.route),
            ...data.routes.frontend.filter((route) => !route.present).map((route) => route.route)
        ];
        addAgentSummaryCard(
            "Routes / Files",
            unavailableRoutes.length ? `Check: ${unavailableRoutes.join(", ")}` : "All tested routes are available."
        );
        if (data.recommendations.length) {
            addAgentSummaryCard("Next Steps", data.recommendations.map((item) => item.replace("Za?i kuma saita local AI model kafin a kunna amsoshin AI.", "Select and configure a local AI model before enabling AI responses.").replace("Merlin episodes ba su da ala?a da fingerprint processing jobs a database.", "Merlin episodes are not linked to fingerprint processing jobs in the database.")).join(" "));
        }
        showMessage(ownerAgentStatus, `${data.agentName} · ${data.mode}. Read-only checks; no data has been changed.`);
    } catch (error) {
        ownerAgentSummary.replaceChildren();
        showMessage(ownerAgentStatus, `Failed to check Agent: ${error.message}`, true);
    }
}

async function loadOwnerAgentHistory() {
    try {
        const data = await adminRequest("/api/admin/owner-agent/tasks");
        ownerAgentHistory.replaceChildren();
        if (!data.tasks.length && !data.audit.length) {
            ownerAgentHistory.textContent = "No Agent history yet.";
            return;
        }
        for (const task of data.tasks) {
            const card = document.createElement("article");
            card.className = "job-card";
            const title = document.createElement("h4");
            title.textContent = `${task.type} · ${task.status}`;
            const detail = document.createElement("p");
            detail.className = "job-meta";
            detail.textContent = `${task.createdAt}${task.error ? ` · ${task.error}` : ""}`;
            card.append(title, detail);
            ownerAgentHistory.appendChild(card);
        }
        for (const entry of data.audit) {
            const line = document.createElement("p");
            line.className = "job-meta";
            line.textContent = `${entry.createdAt} · ${entry.actor} · ${entry.action} · ${entry.outcome}`;
            ownerAgentHistory.appendChild(line);
        }
    } catch (error) {
        ownerAgentHistory.textContent = `Could not load Agent history: ${error.message}`;
    }
}

async function runOwnerAgentTask(type, button) {
    button.disabled = true;
    ownerAgentResult.textContent = `Running ${type} task...`;
    try {
        const data = await adminRequest("/api/admin/owner-agent/tasks", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ type })
        });
        ownerAgentResult.textContent = JSON.stringify(data.task.result, null, 2);
        await Promise.all([loadOwnerAgentHistory(), loadOwnerAgentStatus()]);
    } catch (error) {
        ownerAgentResult.textContent = `Failed to run check: ${error.message}`;
    } finally {
        button.disabled = false;
    }
}

/* CINEORA ADMIN OVERVIEW LOGIC */
async function loadAdminOverview() {
    const status = document.getElementById("adminOverviewStatus");
    if (!status) return;
    status.textContent = "Loading live CINEORA system information…";
    try {
        const data = await adminRequest("/api/admin/overview");
        const set = (id, value) => {
            const element = document.getElementById(id);
            if (element) element.textContent = String(value);
        };
        const stats = data.stats || {};
        const jobs = stats.jobsByStatus || {};
        const totalJobs = Object.values(jobs).reduce((sum, count) => sum + Number(count || 0), 0);
        set("overviewServerHealth", data.health?.server === "healthy" ? "Online" : "Attention");
        set("overviewDatabase", `Database: ${data.health?.database || "Unknown"} · Recognition: ${data.health?.recognition || "Unknown"}`);
        set("overviewMovieCount", Number(stats.movies || 0).toLocaleString());
        set("overviewStudioCount", Number(stats.studios || 0).toLocaleString());
        set("overviewJobCount", totalJobs.toLocaleString());
        set("overviewJobDetails", `Completed: ${jobs.completed || 0} · Failed: ${jobs.failed || 0} · Active: ${jobs.running || jobs.processing || 0}`);
        set("overviewUserCount", Number(stats.users || 0).toLocaleString());
        set("overviewSuspendedUsers", `${Number(stats.suspendedUsers || 0).toLocaleString()} suspended`);
        set("overviewReportCount", Number(stats.openReports || 0).toLocaleString());
        set("overviewEpisodeCount", Number(stats.merlinEpisodes || 0).toLocaleString());
        set("overviewFingerprintCount", `${Number(stats.fingerprints || 0).toLocaleString()} fingerprints`);
        const alerts = document.getElementById("adminOverviewAlerts");
        if (alerts) {
            alerts.replaceChildren();
            for (const alert of (Array.isArray(data.alerts) ? data.alerts : [])) {
                const item = document.createElement("p");
                item.className = `admin-alert admin-alert-${String(alert.type || "info")}`;
                item.textContent = `${alert.message} (${Number(alert.count || 0)})`;
                alerts.appendChild(item);
            }
            if (!alerts.childElementCount) alerts.textContent = "No pending alerts.";
        }
        status.textContent = `Overview updated · ${new Date(data.generatedAt || Date.now()).toLocaleTimeString()}`;
    } catch (error) {
        status.textContent = `Overview unavailable: ${error.message}`;
    }
}

/* Refresh Overview button */
const refreshAdminOverviewButton = document.getElementById("refreshAdminOverview");
if (refreshAdminOverviewButton) {
    refreshAdminOverviewButton.addEventListener("click", async () => {
        refreshAdminOverviewButton.disabled = true;
        try {
            await loadAdminOverview();
        } finally {
            refreshAdminOverviewButton.disabled = false;
        }
    });
}
/* END CINEORA ADMIN OVERVIEW LOGIC */
/* CINEORA GLOBAL SEARCH LOGIC */
let globalSearchIndex = null;
let globalSearchIndexPromise = null;
let globalSearchTimer = null;

function normalizeGlobalSearchText(value) {
    return String(value ?? "")
        .normalize("NFKC")
        .toLocaleLowerCase()
        .trim();
}

async function getGlobalSearchIndex() {
    if (globalSearchIndex) return globalSearchIndex;
    if (globalSearchIndexPromise) return globalSearchIndexPromise;

    globalSearchIndexPromise = (async () => {
        const [movieData, studioData, userData, jobData] = await Promise.all([
            adminRequest("/api/admin/movies"),
            adminRequest("/api/admin/studios"),
            adminRequest("/api/admin/social/users"),
            adminRequest("/api/admin/jobs")
        ]);

        const movies = Array.isArray(movieData.movies) ? movieData.movies : [];
        const studios = Array.isArray(studioData.studios) ? studioData.studios : [];
        const users = Array.isArray(userData.users) ? userData.users : [];
        const jobs = Array.isArray(jobData.jobs) ? jobData.jobs : [];

        const items = [];

        movies.forEach(movie => {
            const title = movie.hausaTitle || movie.originalTitle || movie.title || "Fim";
            const detail = [
                movie.originalTitle,
                movie.studio,
                movie.year
            ].filter(Boolean).join(" · ");

            items.push({
                kind: "Fim",
                title: String(title),
                detail,
                target: "#movieRegistry",
                haystack: [
                    movie.title,
                    movie.hausaTitle,
                    movie.originalTitle,
                    movie.studio,
                    movie.year,
                    movie.id
                ].join(" ")
            });
        });

        studios.forEach(studio => {
            items.push({
                kind: "Studio",
                title: String(studio.name || "Studio"),
                detail: String(studio.permission_status || ""),
                target: "#studioManagement",
                haystack: [
                    studio.name,
                    studio.id,
                    studio.permission_status
                ].join(" ")
            });
        });

        users.forEach(user => {
            const title = user.fullName || user.username || "User";
            items.push({
                kind: "User",
                title: String(title),
                detail: [
                    user.username,
                    user.role,
                    user.isSuspended ? "Suspended" : "Active"
                ].filter(Boolean).join(" · "),
                target: "#communityAccounts",
                haystack: [
                    user.fullName,
                    user.username,
                    user.id,
                    user.role,
                    user.isSuspended ? "suspended" : "active"
                ].join(" ")
            });
        });

        jobs.forEach(job => {
            const title = job.title || job.hausa_title || job.movie_title || "Processing job";
            items.push({
                kind: "Job",
                title: String(title),
                detail: [
                    job.status,
                    job.id
                ].filter(Boolean).join(" · "),
                target: "#processingJobs",
                haystack: [
                    job.title,
                    job.hausa_title,
                    job.movie_title,
                    job.status,
                    job.id
                ].join(" ")
            });
        });

        globalSearchIndex = items.map(item => ({
            ...item,
            searchText: normalizeGlobalSearchText(
                `${item.kind} ${item.title} ${item.detail} ${item.haystack}`
            )
        }));

        return globalSearchIndex;
    })();

    try {
        return await globalSearchIndexPromise;
    } catch (error) {
        globalSearchIndexPromise = null;
        throw error;
    }
}

function renderGlobalSearchResults(resultsContainer, results) {
    resultsContainer.replaceChildren();

    if (!results.length) {
        const empty = document.createElement("p");
        empty.className = "global-search-empty";
        empty.textContent = "Ba a sami sakamakon da ya dace ba.";
        resultsContainer.appendChild(empty);
        return;
    }

    results.slice(0, 30).forEach(item => {
        const link = document.createElement("a");
        link.className = "global-search-result";
        link.href = item.target;

        const title = document.createElement("strong");
        title.textContent = item.title;

        const detail = document.createElement("span");
        detail.textContent = item.detail || item.kind;

        const category = document.createElement("small");
        category.textContent = item.kind;

        link.append(title, detail, category);
        resultsContainer.appendChild(link);
    });
}

function initGlobalSearch() {
    const input = document.getElementById("adminGlobalSearchInput");
    const status = document.getElementById("adminGlobalSearchStatus");
    const results = document.getElementById("adminGlobalSearchResults");

    if (!input || !status || !results) return;

    input.addEventListener("input", () => {
        window.clearTimeout(globalSearchTimer);

        globalSearchTimer = window.setTimeout(async () => {
            const query = normalizeGlobalSearchText(input.value);

            if (!query) {
                results.replaceChildren();
                status.textContent = "Shigar da kalma domin fara bincike.";
                return;
            }

            status.textContent = "Ana bincike...";
            results.replaceChildren();

            try {
                const index = await getGlobalSearchIndex();
                const matches = index.filter(item =>
                    item.searchText.includes(query)
                );

                renderGlobalSearchResults(results, matches);
                status.textContent = `${matches.length} sakamako aka samu.`;
            } catch (error) {
                status.textContent = "An kasa ɗauko bayanan bincike. Ka sake gwadawa.";
                console.error("[CINEORA Global Search]", error);
            }
        }, 250);
    });
}
/* END CINEORA GLOBAL SEARCH LOGIC */

initGlobalSearch();
let adminAccess = null;

function hasAdminPermission(permission) {
    return adminAccess?.owner === true || adminAccess?.permissions?.includes(permission) === true;
}

function applyAdminAccess() {
    document.querySelectorAll("[data-permission]").forEach((element) => {
        element.hidden = !hasAdminPermission(element.dataset.permission);
    });
    document.querySelectorAll('[data-owner-only="true"]').forEach((element) => {
        element.hidden = adminAccess?.owner !== true;
    });
    const heading = document.querySelector(".dashboard-title .eyebrow");
    const title = document.querySelector(".dashboard-title h1");
    if (heading) heading.textContent = adminAccess?.owner ? "OWNER CONTROL CENTER" : "ADMIN CONTROL CENTER";
    if (title) title.textContent = adminAccess?.owner ? "CINEORA OWNER DASHBOARD" : "CINEORA ADMIN DASHBOARD";
    const homepageDraft = document.getElementById("homepageSaveDraftButton");
    const homepagePublish = document.getElementById("homepagePublishButton");
    if (homepageDraft) homepageDraft.disabled = !hasAdminPermission("settings.manage");
    if (homepagePublish) homepagePublish.disabled = !hasAdminPermission("settings.publish");
    for (const id of ["homepageHeroUploadButton", "homepagePromotionUploadButton"]) {
        const button = document.getElementById(id);
        if (button) button.disabled = !hasAdminPermission("settings.manage");
    }
    const visualSave = document.getElementById("mvdSaveButton");
    if (visualSave) visualSave.disabled = !hasAdminPermission("ai.configure");
    const visualPanel = document.getElementById("mohammadVisualDesigner");
    if (visualPanel && !hasAdminPermission("ai.configure")) {
        visualPanel.querySelectorAll("input, select, textarea, button").forEach((control) => {
            control.disabled = true;
        });
    }
    const aiControlForm = document.getElementById("aiControlForm");
    if (aiControlForm && !hasAdminPermission("ai.configure")) {
        aiControlForm.querySelectorAll("input, select, button").forEach((control) => { control.disabled = true; });
    }
}

const ADMIN_PERMISSION_LABELS = [
    ["overview.read", "Overview"], ["users.read", "View users"], ["users.manage", "Manage users"],
    ["media.read", "View media"], ["media.manage", "Manage media"], ["media.delete", "Delete media"],
    ["media.process", "Control processing"], ["community.read", "View community"],
    ["community.moderate", "Moderate community"], ["ai.read", "View AI status"],
    ["ai.configure", "Configure AI presentation"], ["settings.read", "View settings"],
    ["settings.manage", "Edit settings"], ["settings.publish", "Publish settings"],
    ["operations.read", "View operations"], ["operations.manage", "Manage operations"], ["audit.read", "View audit logs"]
];

function permissionCheckboxes(selected = [], name = "permissions") {
    const container = document.createElement("div");
    container.className = "admin-permission-options";
    for (const [value, label] of ADMIN_PERMISSION_LABELS) {
        const wrapper = document.createElement("label");
        const input = document.createElement("input");
        input.type = "checkbox";
        input.name = name;
        input.value = value;
        input.checked = selected.includes(value);
        wrapper.append(input, document.createTextNode(` ${label}`));
        container.appendChild(wrapper);
    }
    return container;
}

async function loadAdminAccounts() {
    const list = document.getElementById("adminAccountsList");
    const status = document.getElementById("adminAccountsStatus");
    if (!list) return;
    try {
        const { admins } = await adminRequest("/api/admin/admins");
        list.replaceChildren();
        if (!admins.length) {
            const empty = document.createElement("p");
            empty.className = "admin-empty-state";
            empty.textContent = "No managed Admin accounts yet. Create an Admin account above. The configured Owner account is not listed in this managed-accounts list.";
            list.appendChild(empty);
        }
        for (const admin of admins) {
            const card = document.createElement("article");
            card.className = "job-card admin-account-card";
            const title = document.createElement("h3");
            title.textContent = admin.username;
            const form = document.createElement("form");
            form.className = "admin-account-form";
            const permissions = permissionCheckboxes(admin.permissions);
            const suspendedLabel = document.createElement("label");
            const suspended = document.createElement("input");
            suspended.type = "checkbox";
            suspended.checked = admin.suspended;
            suspendedLabel.append(suspended, document.createTextNode(" Suspended"));
            const password = document.createElement("input");
            password.type = "password";
            password.minLength = 14;
            password.maxLength = 256;
            password.autocomplete = "new-password";
            password.placeholder = "Optional replacement password";
            const submit = document.createElement("button");
            submit.textContent = "Save Admin Access";
            form.append(permissions, suspendedLabel, password, submit);
            form.addEventListener("submit", async (event) => {
                event.preventDefault();
                submit.disabled = true;
                try {
                    const body = {
                        permissions: [...permissions.querySelectorAll("input:checked")].map((input) => input.value),
                        suspended: suspended.checked
                    };
                    if (password.value) body.password = password.value;
                    await adminRequest(`/api/admin/admins/${encodeURIComponent(admin.id)}`, {
                        method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
                    });
                    password.value = "";
                    if (status) status.textContent = `Access updated for ${admin.username}. Active sessions were revoked.`;
                    await loadAdminAccounts();
                } catch (error) {
                    if (status) status.textContent = error.message;
                    submit.disabled = false;
                }
            });
            card.append(title, form);
            list.appendChild(card);
        }
    } catch (error) {
        list.textContent = `Could not load Admin accounts: ${error.message}`;
    }
}

const createAdminAccountForm = document.getElementById("createAdminAccountForm");
if (createAdminAccountForm) {
    const choices = document.getElementById("newAdminPermissions");
    if (choices) choices.replaceWith(permissionCheckboxes());
    createAdminAccountForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        const status = document.getElementById("adminAccountsStatus");
        const form = event.currentTarget;
        const button = form.querySelector('button[type="submit"]');
        button.disabled = true;
        try {
            const permissions = [...form.querySelectorAll('input[name="permissions"]:checked')].map((input) => input.value);
            await adminRequest("/api/admin/admins", {
                method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ username: form.elements.username.value.trim(), password: form.elements.password.value, permissions })
            });
            form.reset();
            if (status) status.textContent = "Admin account created.";
            await loadAdminAccounts();
        } catch (error) {
            if (status) status.textContent = error.message;
        } finally {
            button.disabled = false;
        }
    });
}

async function loadAuditLogs() {
    const list = document.getElementById("auditLogsList");
    const status = document.getElementById("auditLogsStatus");
    if (!list) return;
    try {
        const { entries } = await adminRequest("/api/admin/audit-logs?limit=50");
        const recentActivity = document.getElementById("adminOverviewActivity");
        if (recentActivity) {
            recentActivity.replaceChildren();
            for (const entry of entries.slice(0, 5)) {
                const item = document.createElement("p");
                item.textContent = `${entry.actor} · ${entry.action} · ${entry.outcome} · ${new Date(entry.createdAt).toLocaleString()}`;
                recentActivity.appendChild(item);
            }
            if (!recentActivity.childElementCount) recentActivity.textContent = "No recent administrative activity.";
        }
        list.replaceChildren();
        if (!entries.length) list.textContent = "No administrative actions recorded yet.";
        for (const entry of entries) {
            const row = document.createElement("article");
            row.className = "job-card audit-log-entry";
            const title = document.createElement("strong");
            title.textContent = `${entry.action} · ${entry.outcome}`;
            const details = document.createElement("p");
            details.textContent = `${entry.actor} (${entry.role}) · ${entry.targetType || "system"}${entry.targetId ? ` ${entry.targetId}` : ""} · ${new Date(entry.createdAt).toLocaleString()}`;
            row.append(title, details);
            list.appendChild(row);
        }
        if (status) status.textContent = `Showing ${entries.length} recent actions.`;
    } catch (error) {
        if (status) status.textContent = error.message;
    }
}

async function loadMohammadAiStatus() {
    const status = document.getElementById("mohammadAiServiceStatus");
    if (!status) return;
    try {
        const [control, usage] = await Promise.all([
            adminRequest("/api/admin/ai/control"),
            adminRequest("/api/admin/ai/usage?days=30")
        ]);
        const providers = control.providers || {};
        const lines = [
            `Preferred runtime: ${control.settings.primaryProvider}`,
            `Provider fallback: ${control.settings.fallbackEnabled ? "enabled" : "disabled"}`,
            ...Object.entries(providers).map(([name, provider]) =>
                `${name}: ${provider.configured ? "credentials/model configured" : "not configured"}`)
        ];
        status.replaceChildren(...lines.map((line) => {
            const item = document.createElement("p");
            item.textContent = line;
            return item;
        }));
        const form = document.getElementById("aiControlForm");
        if (form) {
            form.elements.primaryProvider.value = control.settings.primaryProvider;
            form.elements.fallbackEnabled.checked = control.settings.fallbackEnabled;
            form.elements.geminiModel.value = control.settings.models.gemini;
            form.elements.openaiModel.value = control.settings.models.openai;
            form.elements.ollamaModel.value = control.settings.models.ollama;
        }
        const usageList = document.getElementById("aiUsageList");
        if (usageList) {
            usageList.replaceChildren();
            for (const row of usage.entries) {
                const item = document.createElement("article");
                item.className = "job-card";
                item.textContent = `${row.date} · ${row.provider} · ${row.requests} reported requests · ${row.inputTokens.toLocaleString()} input tokens · ${row.outputTokens.toLocaleString()} output tokens`;
                usageList.appendChild(item);
            }
            if (!usageList.childElementCount) usageList.textContent = "No provider-reported chat token counts are available yet.";
        }
        const costStatus = document.getElementById("aiCostStatus");
        if (costStatus) costStatus.textContent = usage.pricing.available
            ? "Cost is computed using the configured pricing schedule."
            : `Usage is recorded from provider token counts. Cost is unavailable: ${usage.pricing.reason}`;
    } catch (error) {
        status.textContent = `Mohammad AI status unavailable: ${error.message}`;
    }
}

const aiControlForm = document.getElementById("aiControlForm");
if (aiControlForm) aiControlForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = document.getElementById("saveAiControlButton");
    const status = document.getElementById("aiControlStatus");
    button.disabled = true;
    try {
        await adminRequest("/api/admin/ai/control", {
            method: "PATCH", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                primaryProvider: form.elements.primaryProvider.value,
                fallbackEnabled: form.elements.fallbackEnabled.checked,
                geminiModel: form.elements.geminiModel.value.trim(),
                openaiModel: form.elements.openaiModel.value.trim(),
                ollamaModel: form.elements.ollamaModel.value.trim()
            })
        });
        if (status) status.textContent = "AI provider selection and model identifiers saved. Credentials remain unchanged.";
        await loadMohammadAiStatus();
    } catch (error) {
        if (status) status.textContent = error.message;
    } finally {
        button.disabled = !hasAdminPermission("ai.configure");
    }
});

let actorRows = [];
async function loadActors() {
    const list = document.getElementById("actorsList");
    if (!list) return;
    try {
        const query = document.getElementById("actorSearch")?.value.trim() || "";
        const data = await adminRequest(`/api/admin/actors?limit=100&q=${encodeURIComponent(query)}`);
        actorRows = data.actors || [];
        const actorSelect = document.querySelector('#addCastForm select[name="actorId"]');
        if (actorSelect) {
            actorSelect.replaceChildren(...actorRows.map((actor) => new Option(actor.canonicalName, actor.id)));
        }
        list.replaceChildren();
        for (const actor of actorRows) {
            const card = document.createElement("article");
            card.className = "job-card actor-card";
            const form = document.createElement("form");
            form.className = "admin-account-form";
            const name = document.createElement("input"); name.name = "canonicalName"; name.maxLength = 160; name.value = actor.canonicalName;
            const biography = document.createElement("textarea"); biography.name = "biography"; biography.maxLength = 4000; biography.value = actor.biography || "";
            const country = document.createElement("input"); country.name = "country"; country.maxLength = 120; country.value = actor.country || "";
            const industry = document.createElement("input"); industry.name = "industry"; industry.maxLength = 120; industry.value = actor.industry || "";
            const review = document.createElement("select");
            for (const value of ["unverified", "pending_review", "verified", "rejected"]) review.appendChild(new Option(value.replaceAll("_", " "), value));
            review.value = actor.verificationStatus;
            for (const [label, control] of [["Actor name", name], ["Biography", biography], ["Country", country], ["Industry", industry], ["Verification", review]]) {
                const wrapper = document.createElement("label"); wrapper.append(document.createTextNode(label), control); form.appendChild(wrapper);
            }
            const save = document.createElement("button"); save.type = "submit"; save.textContent = "Save Actor"; form.appendChild(save);
            form.addEventListener("submit", async (event) => {
                event.preventDefault(); save.disabled = true;
                try {
                    await adminRequest(`/api/admin/actors/${encodeURIComponent(actor.id)}`, {
                        method: "PATCH", headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ canonicalName: name.value, biography: biography.value, country: country.value, industry: industry.value, verificationStatus: review.value })
                    });
                    await loadActors();
                } catch (error) { showMessage(document.getElementById("actorStatus"), error.message, true); save.disabled = false; }
            });
            const aliases = document.createElement("p");
            aliases.textContent = `Aliases: ${actor.aliases.map((entry) => entry.alias).join(", ") || "none"} · Cast links: ${actor.castCount}`;
            const aliasForm = document.createElement("form");
            const aliasInput = document.createElement("input"); aliasInput.name = "alias"; aliasInput.maxLength = 160; aliasInput.placeholder = "Add alias"; aliasInput.required = true;
            const aliasButton = document.createElement("button"); aliasButton.textContent = "Add Alias";
            aliasForm.append(aliasInput, aliasButton);
            aliasForm.addEventListener("submit", async (event) => {
                event.preventDefault(); aliasButton.disabled = true;
                try { await adminRequest(`/api/admin/actors/${encodeURIComponent(actor.id)}/aliases`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ alias: aliasInput.value }) }); await loadActors(); }
                catch (error) { showMessage(document.getElementById("actorStatus"), error.message, true); aliasButton.disabled = false; }
            });
            card.append(form, aliases, aliasForm); list.appendChild(card);
        }
        if (!actorRows.length) list.textContent = "No actor profiles are registered.";
    } catch (error) { list.textContent = `Actor data could not be loaded: ${error.message}`; }
}

const createActorForm = document.getElementById("createActorForm");
if (createActorForm) createActorForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    try {
        await adminRequest("/api/admin/actors", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
            canonicalName: form.elements.canonicalName.value, biography: form.elements.biography.value,
            country: form.elements.country.value, industry: form.elements.industry.value,
            languages: form.elements.languages.value.split(",").map((value) => value.trim()).filter(Boolean)
        }) });
        form.reset(); await loadActors(); showMessage(document.getElementById("actorStatus"), "Actor profile created.");
    } catch (error) { showMessage(document.getElementById("actorStatus"), error.message, true); }
});

const addCastForm = document.getElementById("addCastForm");
if (addCastForm) addCastForm.addEventListener("submit", async (event) => {
    event.preventDefault(); const form = event.currentTarget;
    try {
        await adminRequest(`/api/admin/movies/${encodeURIComponent(form.elements.movieId.value.trim())}/cast`, {
            method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ actorId: form.elements.actorId.value, characterName: form.elements.characterName.value, roleType: form.elements.roleType.value })
        });
        showMessage(document.getElementById("actorStatus"), "Cast link added for review.");
        await loadMovieCast(form.elements.movieId.value.trim());
    } catch (error) { showMessage(document.getElementById("actorStatus"), error.message, true); }
});

async function loadMovieCast(movieId) {
    const list = document.getElementById("movieCastList");
    if (!list || !movieId) return;
    try {
        const { cast } = await adminRequest(`/api/admin/movies/${encodeURIComponent(movieId)}/cast`);
        list.replaceChildren();
        if (!cast.length) list.textContent = "No linked actor profiles for this movie.";
        for (const entry of cast) {
            const row = document.createElement("article"); row.className = "admin-comment-item";
            const description = document.createElement("p"); description.textContent = `${entry.actorName} as ${entry.characterName} · ${entry.roleType} · ${entry.verificationStatus}`;
            const status = document.createElement("select");
            for (const value of ["pending_review", "verified", "rejected"]) status.appendChild(new Option(value.replaceAll("_", " "), value));
            status.value = entry.verificationStatus;
            const save = document.createElement("button"); save.type = "button"; save.textContent = "Save Review";
            if (!hasAdminPermission("media.manage")) { status.disabled = true; save.hidden = true; }
            save.addEventListener("click", async () => {
                save.disabled = true;
                try { await adminRequest(`/api/admin/cast/${encodeURIComponent(entry.id)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ verificationStatus: status.value }) }); await loadMovieCast(movieId); }
                catch (error) { description.textContent = error.message; save.disabled = false; }
            });
            const remove = document.createElement("button"); remove.type = "button"; remove.textContent = "Remove Cast Link";
            if (!hasAdminPermission("media.delete")) remove.hidden = true;
            remove.addEventListener("click", async () => {
                if (!window.confirm("Remove this actor-to-movie cast link?")) return;
                remove.disabled = true;
                try { await adminRequest(`/api/admin/cast/${encodeURIComponent(entry.id)}`, { method: "DELETE" }); await loadMovieCast(movieId); }
                catch (error) { description.textContent = error.message; remove.disabled = false; }
            });
            row.append(description, status, save, remove); list.appendChild(row);
        }
    } catch (error) { list.textContent = error.message; }
}

const loadMovieCastForm = document.getElementById("loadMovieCastForm");
if (loadMovieCastForm) loadMovieCastForm.addEventListener("submit", async (event) => {
    event.preventDefault(); await loadMovieCast(event.currentTarget.elements.movieId.value.trim());
});

const refreshActorsButton = document.getElementById("refreshActorsButton");
if (refreshActorsButton) refreshActorsButton.addEventListener("click", loadActors);

async function loadAdminPosts() {
    const list = document.getElementById("communityPostsList");
    const status = document.getElementById("communityContentStatus");
    if (!list) return;
    try {
        const query = document.getElementById("communityPostSearch")?.value.trim() || "";
        const { posts } = await adminRequest(`/api/admin/social/posts?limit=50&q=${encodeURIComponent(query)}`);
        list.replaceChildren();
        if (!posts.length) list.textContent = "No community posts match this search.";
        for (const post of posts) {
            const card = document.createElement("article"); card.className = "job-card";
            const title = document.createElement("h3"); title.textContent = `${post.authorFullName || post.authorUsername} (@${post.authorUsername}) · ${post.postType}`;
            const content = document.createElement("p"); content.textContent = post.content;
            if (post.attachmentUrl) {
                const preview = document.createElement(post.attachmentMimeType?.startsWith("video/") ? "video" : "img");
                preview.src = post.attachmentUrl;
                if (preview.tagName === "VIDEO") { preview.controls = true; preview.playsInline = true; preview.preload = "metadata"; }
                else preview.alt = "Community post preview";
                preview.style.cssText = "display:block;max-width:min(100%,420px);max-height:360px;border-radius:12px;margin:.5rem 0";
                card.appendChild(preview);
            }
            const info = document.createElement("p"); info.textContent = `${post.createdAt} · ${post.commentCount} comments · ${post.likeCount} likes${post.removedAt ? " · Removed" : ""}`;
            const views = document.createElement("p"); views.textContent = `Organic views: ${post.organicViews} · Admin boost views: ${post.adminBoostViews} · Total displayed views: ${post.displayedViews}`;
            const actions = document.createElement("div"); actions.className = "admin-inline-actions";
            const commentsButton = document.createElement("button"); commentsButton.type = "button"; commentsButton.textContent = "View Comments";
            const moderation = document.createElement("button"); moderation.type = "button"; moderation.textContent = post.removedAt ? "Restore Post" : "Remove Post";
            if (!hasAdminPermission("community.moderate")) moderation.hidden = true;
            const boostAmount = document.createElement("select");
            for (const [label, value] of [["Add 100 Views", "100"], ["Add 500 Views", "500"], ["Add 1,000 Views", "1000"], ["Custom Amount", "custom"]]) boostAmount.add(new Option(label, value));
            const customAmount = document.createElement("input"); customAmount.type = "number"; customAmount.min = "1"; customAmount.max = "1000000"; customAmount.placeholder = "Custom amount"; customAmount.hidden = true;
            const boostNote = document.createElement("input"); boostNote.type = "text"; boostNote.maxLength = 500; boostNote.placeholder = "Reason or note (optional)";
            const applyBoost = document.createElement("button"); applyBoost.type = "button"; applyBoost.textContent = "Apply Boost";
            const canBoost = hasAdminPermission("community.moderate") && !post.removedAt;
            for (const control of [boostAmount, customAmount, boostNote, applyBoost]) control.hidden = !canBoost;
            boostAmount.addEventListener("change", () => { customAmount.hidden = boostAmount.value !== "custom" || !canBoost; });
            applyBoost.addEventListener("click", async () => {
                const amount = boostAmount.value === "custom" ? Number(customAmount.value) : Number(boostAmount.value);
                applyBoost.disabled = true;
                try {
                    await adminRequest(`/api/admin/social/posts/${encodeURIComponent(post.id)}/boost`, {
                        method: "POST", headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ amount, note: boostNote.value.trim() })
                    });
                    await loadAdminPosts(); await loadBoostHistory();
                } catch (error) { if (status) status.textContent = error.message; applyBoost.disabled = false; }
            });
            const commentsList = document.createElement("div"); commentsList.className = "admin-post-comments";
            commentsButton.addEventListener("click", async () => {
                commentsButton.disabled = true;
                try {
                    const data = await adminRequest(`/api/admin/social/posts/${encodeURIComponent(post.id)}/comments`);
                    commentsList.replaceChildren();
                    for (const comment of data.comments) {
                        const item = document.createElement("div"); item.className = "admin-comment-item";
                        const text = document.createElement("p"); text.textContent = `${comment.authorFullName || comment.authorUsername} (@${comment.authorUsername}): ${comment.content}${comment.removedAt ? " · Removed" : ""}`;
                        item.appendChild(text);
                        if (hasAdminPermission("community.moderate")) {
                            const button = document.createElement("button"); button.type = "button"; button.textContent = comment.removedAt ? "Restore Comment" : "Remove Comment";
                            button.addEventListener("click", async () => {
                                button.disabled = true;
                                try { await adminRequest(`/api/admin/social/comments/${encodeURIComponent(comment.id)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: comment.removedAt ? "restore" : "remove" }) }); await loadAdminPosts(); }
                                catch (error) { if (status) status.textContent = error.message; button.disabled = false; }
                            });
                            item.appendChild(button);
                        }
                        commentsList.appendChild(item);
                    }
                    if (!commentsList.childElementCount) commentsList.textContent = "No comments on this post.";
                } catch (error) { commentsList.textContent = error.message; }
                finally { commentsButton.disabled = false; }
            });
            moderation.addEventListener("click", async () => {
                moderation.disabled = true;
                try { await adminRequest(`/api/admin/social/posts/${encodeURIComponent(post.id)}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: post.removedAt ? "restore" : "remove" }) }); await loadAdminPosts(); }
                catch (error) { if (status) status.textContent = error.message; moderation.disabled = false; }
            });
            actions.append(commentsButton, moderation, boostAmount, customAmount, boostNote, applyBoost); card.append(title, content, info, views, actions, commentsList); list.appendChild(card);
        }
        if (status) status.textContent = `Loaded ${posts.length} posts.`;
    } catch (error) { if (status) status.textContent = error.message; }
}

async function loadBoostHistory() {
    const list = document.getElementById("boostHistoryList");
    if (!list) return;
    try {
        const { boosts } = await adminRequest("/api/admin/social/boost-history");
        list.replaceChildren();
        if (!boosts.length) { list.textContent = "No Admin view boosts have been recorded."; return; }
        for (const boost of boosts) {
            const row = document.createElement("p");
            row.textContent = `${boost.createdAt} · ${boost.amount.toLocaleString()} promotional views · @${boost.authorUsername} · ${boost.adminUsername}${boost.note ? ` · ${boost.note}` : ""}`;
            list.appendChild(row);
        }
    } catch (error) { list.textContent = error.message; }
}

const refreshCommunityPosts = document.getElementById("refreshCommunityPosts");
if (refreshCommunityPosts) refreshCommunityPosts.addEventListener("click", loadAdminPosts);
document.getElementById("refreshBoostHistory")?.addEventListener("click", loadBoostHistory);
const communitySearch = document.getElementById("communityPostSearch");
if (communitySearch) communitySearch.addEventListener("input", () => {
    window.clearTimeout(communitySearch.timer);
    communitySearch.timer = window.setTimeout(loadAdminPosts, 300);
});

async function loadOwnerOperations() {
    const details = document.getElementById("ownerOperationsDetails");
    const status = document.getElementById("ownerOperationsStatus");
    if (!details) return;
    try {
        const data = await adminRequest("/api/admin/operations");
        details.replaceChildren();
        const cards = [
            ["Database", data.maintenance.database],
            ["Active Media Jobs", data.maintenance.activeMediaJobs],
            ["Failed Media Jobs", data.maintenance.failedMediaJobs],
            ["Backup Root", data.backups.configured ? "Configured outside project" : "Not configured"],
            ["Newest Backup", !data.backups.configured ? "Not checked" : data.backups.latest?.createdAt || (data.backups.latest ? "Timestamp unavailable" : "No backup found")],
            ["Last Backup Check", !data.backups.configured ? "Not checked" : data.backups.latest?.verified ? `Passed ${data.backups.latest.verifiedAt || ""}` : data.backups.latest ? "Needs verification" : "No backup found"],
            ...Object.entries(data.integrations).filter(([, value]) => !Array.isArray(value)).map(([name, value]) => [name, value.configured ? "Configured" : "Not configured"]),
            ...data.integrations.mediaTools.map((tool) => [tool.name, tool.available ? "Available" : "Unavailable"])
        ];
        for (const [label, value] of cards) {
            const card = document.createElement("article"); card.className = "admin-stat-card";
            const title = document.createElement("span"); title.textContent = label;
            const result = document.createElement("strong"); result.textContent = String(value);
            card.append(title, result); details.appendChild(card);
        }
        const verify = document.getElementById("verifyLatestBackup");
        if (verify) verify.disabled = !data.backups.configured;
        if (status) {
            const updated = `Operations status updated ${new Date(data.generatedAt).toLocaleTimeString()}. `;
            status.textContent = !data.backups.configured
                ? `${updated}Backup monitoring is not configured on the server. No backup search or verification was performed; configure a separate CINEORA_BACKUP_DIR to enable checks.`
                : !data.backups.latest
                    ? `${updated}No timestamped backup was found in the configured backup location.`
                    : data.backups.latest.verified
                        ? `${updated}The newest backup passed verification at ${new Date(data.backups.latest.verifiedAt).toLocaleString()}. Click Verify Latest Backup to recheck current file hashes.`
                        : `${updated}The newest backup has not passed verification, or its manifest changed. Use Verify Latest Backup to check it.`;
        }
    } catch (error) { if (status) status.textContent = error.message; }
}

const refreshOperationsButton = document.getElementById("refreshOwnerOperations");
if (refreshOperationsButton) refreshOperationsButton.addEventListener("click", loadOwnerOperations);
const verifyBackupButton = document.getElementById("verifyLatestBackup");
if (verifyBackupButton) verifyBackupButton.addEventListener("click", async () => {
    const status = document.getElementById("backupVerificationStatus");
    verifyBackupButton.disabled = true;
    try {
        const result = await adminRequest("/api/admin/operations/backup/verify", { method: "POST" });
        if (status) status.textContent = `Verified ${result.name}: ${result.fileCount} files passed manifest, SHA-256, and SQLite integrity checks.`;
        await loadOwnerOperations();
    } catch (error) { if (status) status.textContent = error.message; }
    finally { verifyBackupButton.disabled = false; }
});

const refreshAuditButton = document.getElementById("refreshAuditLogs");
if (refreshAuditButton) refreshAuditButton.addEventListener("click", loadAuditLogs);

function creditDate(value) {
    if (!value) return "—";
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? "—" : parsed.toLocaleString();
}

async function loadCreditUserDetails(userId) {
    const panel = document.getElementById("creditUserDetails");
    if (!panel) return;
    panel.hidden = false;
    panel.textContent = "Loading user usage…";
    try {
        const data = await adminRequest(`/api/admin/credits/users/${encodeURIComponent(userId)}`);
        panel.replaceChildren();
        const heading = document.createElement("h3");
        heading.textContent = `${data.user.username} · ${data.credits} credits`;
        const summary = document.createElement("p");
        summary.textContent = `Film searches: ${data.dailyFilmSearch.count}/${data.dailyFilmSearch.limit}; resets: ${creditDate(data.dailyFilmSearch.resetAt)}.`;
        const resetSearch = document.createElement("button");
        resetSearch.type = "button"; resetSearch.className = "secondary"; resetSearch.textContent = "Reset film search usage";
        resetSearch.dataset.permission = "credits.manage";
        resetSearch.addEventListener("click", async () => {
            resetSearch.disabled = true;
            try {
                await adminRequest(`/api/admin/credits/users/${encodeURIComponent(userId)}/reset-search`, { method: "POST" });
                await Promise.all([loadCreditsControl(), loadCreditUserDetails(userId)]);
            } catch (error) { summary.textContent = error.message; }
            finally { resetSearch.disabled = false; }
        });
        const adjustment = document.createElement("form");
        adjustment.className = "admin-account-form";
        adjustment.dataset.permission = "credits.manage";
        adjustment.innerHTML = '<h4>Adjust balance</h4><label>Credits to add or remove<input name="amount" type="number" step="1" min="-1000000" max="1000000" required></label><label>Audit note<input name="note" maxlength="160" required></label><button type="submit">Apply Adjustment</button><p class="message" role="status"></p>';
        adjustment.addEventListener("submit", async event => {
            event.preventDefault();
            const form = new FormData(adjustment);
            const status = adjustment.querySelector(".message");
            const submit = adjustment.querySelector("button[type=submit]");
            submit.disabled = true;
            try {
                const result = await adminRequest(`/api/admin/credits/users/${encodeURIComponent(userId)}/adjust`, {
                    method: "POST", headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ amount: Number(form.get("amount")), note: form.get("note") })
                });
                status.textContent = `Updated balance: ${result.balance} credits.`;
                await Promise.all([loadCreditsControl(), loadCreditUserDetails(userId)]);
            } catch (error) { status.textContent = error.message; }
            finally { submit.disabled = false; }
        });
        const ledgerTitle = document.createElement("h4"); ledgerTitle.textContent = "Credit and search history";
        const ledger = document.createElement("pre");
        ledger.textContent = data.ledger.map(entry => `${creditDate(entry.createdAt)} · ${entry.eventType} · ${entry.delta > 0 ? "+" : ""}${entry.delta} · ${entry.note || ""}`).join("\n") || "No credit events yet.";
        const aiTitle = document.createElement("h4"); aiTitle.textContent = "Mohammad AI requests";
        const ai = document.createElement("pre");
        ai.textContent = data.aiRequests.map(request => `${creditDate(request.createdAt)} · ${request.status} · ${request.credits} credits · ${request.provider || "provider pending"}`).join("\n") || "No AI requests yet.";
        panel.append(heading, summary, resetSearch, adjustment, ledgerTitle, ledger, aiTitle, ai);
        applyAdminAccess();
    } catch (error) { panel.textContent = error.message; }
}

async function loadCreditsControl() {
    const table = document.getElementById("creditUsersList");
    if (!table) return;
    try {
        const { settings, users } = await adminRequest("/api/admin/credits");
        const settingsForm = document.getElementById("creditSettingsForm");
        if (settingsForm) for (const name of ["startingCredits", "aiResponseCost", "dailyFilmSearchLimit"]) {
            settingsForm.elements[name].value = settings[name];
        }
        table.replaceChildren();
        for (const user of users) {
            const row = document.createElement("tr");
            const values = [user.username, user.balance, user.successfulAiResponses, user.creditsUsed,
                `${user.dailySearchCount}/${settings.dailyFilmSearchLimit}`, creditDate(user.searchWindowStartedAt)];
            for (const value of values) { const cell = document.createElement("td"); cell.textContent = String(value ?? "—"); row.append(cell); }
            const actionCell = document.createElement("td");
            const review = document.createElement("button"); review.type = "button"; review.className = "secondary"; review.textContent = "Review";
            review.addEventListener("click", () => loadCreditUserDetails(user.userId)); actionCell.append(review); row.append(actionCell); table.append(row);
        }
        if (!users.length) { const row = document.createElement("tr"); const cell = document.createElement("td"); cell.colSpan = 7; cell.textContent = "No community accounts yet."; row.append(cell); table.append(row); }
    } catch (error) {
        table.replaceChildren(); const row = document.createElement("tr"); const cell = document.createElement("td"); cell.colSpan = 7; cell.textContent = error.message; row.append(cell); table.append(row);
    }
}

const refreshCreditsButton = document.getElementById("refreshCreditsButton");
if (refreshCreditsButton) refreshCreditsButton.addEventListener("click", loadCreditsControl);
const creditSettingsForm = document.getElementById("creditSettingsForm");
if (creditSettingsForm) creditSettingsForm.addEventListener("submit", async event => {
    event.preventDefault();
    const status = document.getElementById("creditSettingsStatus");
    const submit = creditSettingsForm.querySelector("button[type=submit]");
    submit.disabled = true;
    try {
        const values = Object.fromEntries(["startingCredits", "aiResponseCost", "dailyFilmSearchLimit"].map(name => [name, Number(creditSettingsForm.elements[name].value)]));
        await adminRequest("/api/admin/credits/settings", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(values) });
        status.textContent = "Usage settings saved.";
        await loadCreditsControl();
    } catch (error) { status.textContent = error.message; }
    finally { submit.disabled = false; }
});

async function enterDashboard() {
    adminAccess = await adminRequest("/api/admin/me");
    loginPanel.hidden = true;
    dashboardPanel.hidden = false;
    applyAdminAccess();
    const tasks = [];
    if (hasAdminPermission("media.read")) tasks.push(loadStudios(), loadJobs(), loadNexusAnalysis(), loadAdminMovies(), loadMerlinEpisodes());
    if (hasAdminPermission("community.read")) tasks.push(loadSocialReports(), loadAdminPosts(), loadBoostHistory());
    if (hasAdminPermission("users.read")) tasks.push(loadSocialUsers());
    if (adminAccess.owner) tasks.push(loadOwnerAgentStatus(), loadOwnerAgentHistory(), loadAdminAccounts());
    if (hasAdminPermission("audit.read")) tasks.push(loadAuditLogs());
    if (hasAdminPermission("overview.read")) tasks.push(loadAdminOverview());
    if (hasAdminPermission("ai.read")) tasks.push(loadMohammadAiStatus());
    if (hasAdminPermission("credits.read")) tasks.push(loadCreditsControl());
    if (hasAdminPermission("settings.read") && window.CineoraHomepageDesigner?.load) tasks.push(window.CineoraHomepageDesigner.load());
    await Promise.allSettled(tasks);
}

document.getElementById("loginForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    showMessage(loginMessage, "Signing in...");
    const form = new FormData(event.currentTarget);
    try {
        await adminRequest("/api/admin/login", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                username: form.get("username"),
                password: form.get("password")
            })
        });
        await enterDashboard();
    } catch (error) {
        showMessage(loginMessage, error.message, true);
    }
});

document.getElementById("logoutButton").addEventListener("click", async () => {
    try {
        await adminRequest("/api/admin/logout", { method: "POST" });
        dashboardPanel.hidden = true;
        loginPanel.hidden = false;
        showMessage(loginMessage, "You have logged out of the dashboard.");
    } catch (error) {
        if (nativeAdminSessionPlugin) await clearNativeAdminToken();
        showMessage(formMessage, error.message, true);
    }
});

document.getElementById("movieForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = document.getElementById("processButton");
    button.disabled = true;
    showMessage(formMessage, "Uploading files and creating processing job...");
    try {
        const data = await adminRequest("/api/admin/movies", {
            method: "POST",
            body: new FormData(form)
        });
        form.reset();
        showMessage(formMessage, `An ajiye fim. Rolen farko: ${statusName(data.status)}.`);
        await Promise.all([loadJobs(), loadStudios(), loadAdminMovies()]);
    } catch (error) {
        showMessage(formMessage, error.message, true);
    } finally {
        button.disabled = false;
    }
});

document.getElementById("studioForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const authorizedLinks = form.elements.authorizedLinks.value
        .split(/\r?\n/)
        .map((link) => link.trim())
        .filter(Boolean);
    try {
        await adminRequest("/api/admin/studios", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                name: form.elements.name.value.trim(),
                permissionStatus: form.elements.permissionStatus.value,
                authorizedLinks
            })
        });
        form.reset();
        showMessage(studioMessage, "Studio saved successfully.");
        await loadStudios();
    } catch (error) {
        showMessage(studioMessage, error.message, true);
    }
});

document.getElementById("refreshJobsButton").addEventListener("click", loadJobs);
document.getElementById("refreshNexusAnalysisButton")?.addEventListener("click", loadNexusAnalysis);
document.getElementById("refreshMoviesButton").addEventListener("click", loadAdminMovies);
document.getElementById("refreshMerlinButton").addEventListener("click", () => loadMerlinEpisodes(true));
document.getElementById("refreshReportsButton").addEventListener("click", loadSocialReports);
document.getElementById("refreshSocialUsersButton").addEventListener("click", loadSocialUsers);
document.getElementById("refreshOwnerAgentButton").addEventListener("click", loadOwnerAgentStatus);
document.getElementById("refreshOwnerAgentHistoryButton").addEventListener("click", loadOwnerAgentHistory);
document.querySelectorAll("[data-agent-task]").forEach((button) => {
    button.addEventListener("click", () => {
        void runOwnerAgentTask(button.dataset.agentTask, button);
    });
});

function loadAdminSession() {
    adminRequest("/api/admin/me")
        .then(enterDashboard)
        .catch((error) => {
            if (error.message !== "Dole ne mai gudanarwa ya fara shiga.") {
                showMessage(loginMessage, error.message, true);
            }
        });
}

loadAdminSession();
window.addEventListener("hf:server-config-changed", loadAdminSession);

window.setInterval(() => {
    if (!dashboardPanel.hidden) {
        void loadJobs();
        void refreshMerlinMovieJobs();
    }
}, 5000);

async function checkAIAuthAndChat() {
    try {
        const token = getCookie("hf_admin");
        if (!token) {
            showMessage(formMessage, "Sign in to your account to get started.", true);
            aiChatSection.hidden = true;
            return;
        }

        const response = await fetch(window.hfApiUrl("/api/ai/chat"), {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                ...(nativeAdminSessionPlugin ? {} : { "Cookie": `hf_admin=${token}` })
            },
            body: JSON.stringify({ message: "" }),
            credentials: "include"
        });

        const data = await response.json();

        if (data.requiresAuth) {
            showMessage(formMessage, "Sign in to your account to get started.", true);
            aiChatSection.hidden = true;
        } else if (data.success) {
            aiChatSection.hidden = false;
            showMessage(formMessage, "", false);
            // Add chat message to UI
            addAIMessage(data.response);
        } else {
            showMessage(formMessage, data.error || "An AI error occurred.", true);
        }
    } catch (error) {
        showMessage(formMessage, error.message, true);
    }
}

function getCookie(name) {
    const value = `; ${document.cookie}`;
    const parts = value.split(`; ${name}=`);
    if (parts.length === 2) return parts.pop().split(`;`).shift();
    return null;
}

function addAIMessage(text) {
    const messagesDiv = document.getElementById("aiChatMessages");
    const messageDiv = document.createElement("div");
    messageDiv.className = "message ai-message";
    messageDiv.textContent = text;
    messagesDiv.appendChild(messageDiv);
    messagesDiv.scrollTop = messagesDiv.scrollHeight;
}

function initAIChat() {
    aiChatSection.hidden = true;
    const chatButton = document.getElementById("aiChatButton");
    const chatInput = document.getElementById("aiChatInput");
    const sendButton = document.getElementById("aiChatSend");

    sendButton.addEventListener("click", async () => {
        const message = chatInput.value.trim();
        if (!message) return;

        showMessage(formMessage, "Sending message...", true);

        const token = getCookie("hf_admin");
        const response = await fetch(window.hfApiUrl("/api/ai/chat"), {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                ...(nativeAdminSessionPlugin ? {} : { "Cookie": `hf_admin=${token}` })
            },
            body: JSON.stringify({ message }),
            credentials: "include"
        });

        const data = await response.json();

        if (data.requiresAuth) {
            showMessage(formMessage, "Sign in to your account to get started.", true);
            aiChatSection.hidden = true;
        } else if (data.success) {
            aiChatSection.hidden = false;
            showMessage(formMessage, "", false);
            addAIMessage(data.response);
            chatInput.value = "";
        } else {
            showMessage(formMessage, data.error || "An AI error occurred.", true);
        }
    });

    // Allow pressing Enter to send
    chatInput.addEventListener("keypress", (e) => {
        if (e.key === "Enter") {
            sendButton.click();
        }
    });
}

// Initialize AI chat section
const aiChatSection = document.createElement("section");
aiChatSection.id = "aiChatSection";
aiChatSection.className = "panel";
aiChatSection.innerHTML = `
    <h2>Mohammad AI</h2>
    <div class="message" id="formMessage" role="status" aria-live="polite"></div>
    <div id="aiChatMessages" style="height: 300px; overflow-y: auto; margin: 10px 0; padding: 10px; background: #f5f5f5; border-radius: 4px;"></div>
    <div style="display: flex; gap: 10px; margin-top: 10px;">
        <input type="text" id="aiChatInput" placeholder="Karba da ranar Hausa..." style="flex: 1; padding: 8px; border: 1px solid #ddd; border-radius: 4px;" />
        <button id="aiChatSend" style="padding: 8px 16px; background: #007bff; color: white; border: none; border-radius: 4px;">Gurasa</button>
    </div>
`;
document.querySelector(".admin-shell").appendChild(aiChatSection);

initAIChat();
// CINEORA COMMAND CENTER - SIDEBAR ACTIVE STATE
(function initAdminSidebar() {
    const sidebar = document.getElementById("adminSidebar");
    if (!sidebar) return;
    const links = Array.from(sidebar.querySelectorAll("a[href^='#']"));
    function updateActiveLink() {
        const currentHash = window.location.hash;
        links.forEach(link => {
            const isActive = link.getAttribute("href") === currentHash;
            link.classList.toggle("active", isActive);
            if (isActive) {
                link.setAttribute("aria-current", "location");
            } else {
                link.removeAttribute("aria-current");
            }
        });
    }
    links.forEach(link => {
        link.addEventListener("click", () => {
            window.setTimeout(updateActiveLink, 0);
        });
    });
    window.addEventListener("hashchange", updateActiveLink);
    updateActiveLink();
})();
