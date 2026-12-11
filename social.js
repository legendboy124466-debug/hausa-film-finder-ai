// CINEORA i18n system integration
window.CINEORA = window.CINEORA || {};
window.CINEORA.i18n = window.CINEORA.i18n || {};
if (window.CINEORA.i18n.init) {
  window.CINEORA.i18n.init();
}
// Use English as default if no preference saved
if (!window.CINEORA.i18n.currentLanguage) {
  window.CINEORA.i18n.currentLanguage = "en";
}

// Helper function for translating strings in JS
function t(key, interpolation = {}) {
  return window.CINEORA.i18n.translate(key, interpolation);
}
const SOCIAL_API_TIMEOUT_MS = 30000;
const SOCIAL_API_MAX_RETRIES = 3;

async function socialFetchWithRetry(input, init) {
    let lastError;
    for (let attempt = 0; attempt <= SOCIAL_API_MAX_RETRIES; attempt++) {
        const controller = new AbortController();
        const externalSignal = init?.signal;
        const deadline = Date.now() + SOCIAL_API_TIMEOUT_MS;
        let timedOut = false;
        const abortFromCaller = () => controller.abort(externalSignal.reason);
        if (externalSignal?.aborted) abortFromCaller();
        else externalSignal?.addEventListener("abort", abortFromCaller, { once: true });
        const timeout = setTimeout(() => {
            timedOut = true;
            controller.abort();
        }, SOCIAL_API_TIMEOUT_MS);
        const cleanup = () => {
            clearTimeout(timeout);
            externalSignal?.removeEventListener("abort", abortFromCaller);
        };
        let response;
        try {
            response = await fetch(input, { ...init, signal: controller.signal });
        } catch (error) {
            cleanup();
            if (timedOut) throw new Error(t("player.timeout"));
            if (externalSignal?.aborted) throw error;
            lastError = error;
            if (error.name === "AbortError") {
                throw new Error(t("player.timeout"));
            }
            if (attempt < SOCIAL_API_MAX_RETRIES && error instanceof TypeError) {
                await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)));
                continue;
            }
            throw error;
        }
        try {
            const payload = await response.json().catch((error) => {
                if (controller.signal.aborted) throw error;
                return {};
            });
            if (timedOut || Date.now() >= deadline) throw new Error(t("player.timeout"));
            return { response, payload };
        } catch (error) {
            if (timedOut || Date.now() >= deadline) throw new Error(t("player.timeout"));
            if (externalSignal?.aborted) throw error;
            throw error;
        } finally {
            cleanup();
        }
    }
    throw lastError;
}

const authForms = document.getElementById("authForms");
const sessionInfo = document.getElementById("sessionInfo");
const sessionGreeting = document.getElementById("sessionGreeting");
const headerAccountLink = document.getElementById("headerAccountLink");
const socialSections = [...document.querySelectorAll("[data-auth-section]")];
const authNavLinks = [...document.querySelectorAll("[data-auth-nav]")];
const feedPosts = document.getElementById("feedPosts");
const feedStatus = document.getElementById("feedStatus");
const communityCommentsDialog = document.getElementById("communityCommentsDialog");
const communityCommentList = document.getElementById("communityCommentList");
const communityRepostDialog = document.getElementById("communityRepostDialog");
const communityComposerDialog = document.getElementById("communityComposerDialog");
const communityPublishProgress = document.getElementById("communityPublishProgress");
const communityPublishToast = document.getElementById("communityPublishToast");
const peopleResults = document.getElementById("peopleResults");
const conversationList = document.getElementById("conversationList");
const groupList = document.getElementById("groupList");
const socialChatMessages = document.getElementById("socialChatMessages");
const chatHeader = document.getElementById("chatHeader");
const chatSection = document.getElementById("chat");
const chatWelcome = document.getElementById("chatWelcome");
const chatListStatus = document.getElementById("chatListStatus");
const messageForm = document.getElementById("messageForm");
const messageStatus = document.getElementById("messageStatus");
const messageReplyPreview = document.getElementById("messageReplyPreview");
const messageReplyTitle = document.getElementById("messageReplyTitle");
const messageReplyText = document.getElementById("messageReplyText");
const profileStatus = document.getElementById("profileStatus");
const favoriteMovies = document.getElementById("favoriteMovies");
const reviewDialog = document.getElementById("reviewDialog");
let currentUser = null;
let currentMovies = [];
let currentMoviesLoaded = false;
let currentScope = "for-you";
let feedLoadGeneration = 0;
let feedIntersectionObserver = null;
let feedFallbackController = null;
let feedViewTimers = new Map();
const completedFeedViews = new Set();
const splashStartedAt = Date.now();
let splashDismissed = false;
let activeChat = null;
let chatFilter = "all";
let activeConnectionsView = "followers";
let socialGroups = [];
let replyToId = null;
let replyTargetMessage = null;
let renderedChatMessages = new Map();
let messagePressTimer = null;
let messageLongPressHandled = false;
let favoriteIds = new Set();
let refreshTimer = null;
let mediaRecorder = null;
let recordingStream = null;
let voiceRecordingPending = false;
let voiceStopWhenReady = false;
let voiceDiscardRecording = false;
let voiceRecordingLocked = false;
let voiceRecordingStartedAt = 0;
let voiceRecordingTimer = null;
let voicePointerStart = null;
let ignoreVoiceClick = false;
let voicePreviewUrl = null;
const CHAT_REACTIONS = [
    { emoji: "\u{1F44D}", value: "\u00c3\u00b0\u00c5\u00b8\u00e2\u20ac\u02dc\u00c2\u008d" },
    { emoji: "\u{2764}\u{FE0F}", value: "\u00c3\u00a2\u00c2\u009d\u00c2\u00a4\u00c3\u00af\u00c2\u00b8\u00c2\u008f" },
    { emoji: "\u{1F602}", value: "\u00c3\u00b0\u00c5\u00b8\u00cb\u0153\u00e2\u20ac\u0161" },
    { emoji: "\u{1F62E}", value: "\u00c3\u00b0\u00c5\u00b8\u00cb\u0153\u00c2\u00ae" },
    { emoji: "\u{1F622}", value: "\u00c3\u00b0\u00c5\u00b8\u00cb\u0153\u00c2\u00a2" },
    { emoji: "\u{1F3AC}", value: "\u00c3\u00b0\u00c5\u00b8\u00c5\u00bd\u00c2\u00ac" }
];

async function socialApi(url, options = {}) {
    const { response, payload } = await socialFetchWithRetry(window.hfApiUrl(url), { credentials: "include", ...options });
    if (!response.ok) throw new Error(payload.error || `The request failed (${response.status}).`);
    return payload;
}

function setStatus(element, text, isError = false) {
    element.textContent = text || "";
    element.classList.toggle("error", Boolean(text && isError));
}

function safeMediaUrl(url) {
    if (typeof url !== "string" || !url.startsWith("/api/social/media/")) return "";
    return window.hfApiUrl(url);
}

function makeButton(label, action, className = "") {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    if (action) button.dataset.action = action;
    if (className) button.className = className;
    return button;
}

function switchAuthentication(user) {
    currentUser = user;
    const isAuthenticated = Boolean(user);
    document.documentElement.classList.toggle("cineora-authenticated", isAuthenticated);
    authForms.hidden = isAuthenticated;
    sessionInfo.hidden = !isAuthenticated;
    const menuLogout = document.querySelector("[data-action='account-logout']");
    if (menuLogout) menuLogout.hidden = !isAuthenticated;
    socialSections.forEach((section) => {
        if (section.hasAttribute("data-more-destination")) {
            section.dataset.authenticated = String(isAuthenticated);
        } else {
            section.hidden = !isAuthenticated;
        }
    });
    authNavLinks.forEach((link) => { link.hidden = !isAuthenticated; });
    if (user) {
        sessionGreeting.textContent = `Hello, ${user.fullName} (@${user.username})`;
        headerAccountLink.textContent = `@${user.username}`;
        headerAccountLink.href = "#profile";
    } else {
        headerAccountLink.textContent = "Sign in";
        headerAccountLink.href = "#accountArea";
    }
    window.dispatchEvent(new CustomEvent("hf:auth", { detail: { authenticated: isAuthenticated } }));
    if (isAuthenticated) {
        void refreshSocialData();
    } else {
        clearInterval(refreshTimer);
        activeChat = null;
        socialChatMessages.replaceChildren();
        feedPosts.replaceChildren();
        chatSection?.classList.remove("is-conversation-open");
    }
}

async function loadSession() {
    try {
        const data = await socialApi("/api/social/me");
        switchAuthentication(data.user);
    } catch (error) {
        switchAuthentication(null);
        setStatus(document.getElementById("loginStatus"), error.message, true);
    } finally {
        if (!splashDismissed) {
            splashDismissed = true;
            window.setTimeout(() => {
                document.getElementById("cineoraSplash")?.classList.add("is-dismissed");
                document.documentElement.classList.remove("cineora-booting");
            }, Math.max(0, 1150 - (Date.now() - splashStartedAt)));
        }
    }
}

function updateCreditBalance(credits) {
    if (!Number.isSafeInteger(credits)) return;
    for (const id of ["aiCreditBalance", "profileCreditBalance", "upgradeCreditBalance"]) {
        const element = document.getElementById(id);
        if (element) element.textContent = String(Math.max(0, credits));
    }
}

function updateDailySearchBalance(usage) {
    if (!usage) return;
    const element = document.getElementById("profileDailySearches");
    if (element) element.textContent = `Daily Film Searches: ${usage.count}/${usage.limit}`;
}

async function loadCreditUsage() {
    try {
        const usage = await socialApi("/api/social/usage");
        updateCreditBalance(usage.credits);
        updateDailySearchBalance(usage.dailyFilmSearch);
        document.getElementById("aiCreditCard").hidden = false;
        document.getElementById("profileCreditCard").hidden = false;
        return usage;
    } catch {
        return null;
    }
}

window.addEventListener("cineora:credit-balance", event => {
    updateCreditBalance(event.detail?.credits);
    updateDailySearchBalance(event.detail?.dailyFilmSearch);
});
window.addEventListener("cineora:daily-search-usage", event => updateDailySearchBalance(event.detail));
window.addEventListener("hf:auth", event => {
    if (event.detail?.authenticated) void loadCreditUsage();
    else {
        document.getElementById("aiCreditCard").hidden = true;
        document.getElementById("profileCreditCard").hidden = true;
    }
});

async function updateAdminNavigation() {
    const adminLink = document.querySelector(".admin-link");
    if (!adminLink) return;
    try {
        const response = await fetch(window.hfApiUrl("/api/admin/me"), { credentials: "include" });
        adminLink.hidden = !response.ok;
    } catch {
        adminLink.hidden = true;
    }
}

document.getElementById("forgotPasswordButton")?.addEventListener("click", () => {
    const status = document.getElementById("forgotPasswordStatus");
    status.hidden = !status.hidden;
});

function renderMovieOptions(movies) {
    currentMovies = Array.isArray(movies) ? movies : [];
    currentMoviesLoaded = true;
    for (const select of document.querySelectorAll('select[name="movieId"]')) {
        const previous = select.value;
        select.replaceChildren(new Option("No movie attached", ""));
        for (const movie of currentMovies) {
            const option = new Option(
                `${movie.hausaTitle ? `${movie.hausaTitle} Â· ` : ""}${movie.title}`,
                movie.id
            );
            select.appendChild(option);
        }
        if ([...select.options].some((option) => option.value === previous)) select.value = previous;
    }
    renderComposerMovieSearch("");
}

function renderComposerMovieSearch(query = document.getElementById("postMovieSearch")?.value || "") {
    const results = document.getElementById("postMovieResults");
    const search = document.getElementById("postMovieSearch");
    const select = document.getElementById("postMovieSelect");
    const preview = document.getElementById("postMoviePreview");
    const clear = document.getElementById("clearPostMovie");
    const status = document.getElementById("postMovieStatus");
    if (!results || !search || !select || !preview || !clear || !status) return;
    const selected = currentMovies.find(movie => movie.id === select.value);
    preview.replaceChildren();
    if (selected) {
        const card = document.createElement("div"); card.className = "community-selected-movie";
        if (selected.posterUrl) {
            const poster = document.createElement("img"); poster.src = window.hfApiUrl(selected.posterUrl);
            poster.alt = `Poster for ${selected.title}`; poster.loading = "lazy"; card.appendChild(poster);
        }
        const text = document.createElement("span"); text.textContent = selected.hausaTitle
            ? `${selected.title} · ${selected.hausaTitle}` : selected.title;
        card.appendChild(text); preview.appendChild(card);
        search.value = text.textContent;
        clear.hidden = false;
        status.textContent = "Movie selected from the approved catalog.";
    } else {
        clear.hidden = true;
        status.textContent = currentMovies.length ? "Search the approved movie catalog."
            : currentMoviesLoaded ? "No approved movies are available yet." : "Loading approved movies…";
    }
    results.replaceChildren();
    const normalized = String(query).trim().toLocaleLowerCase();
    if (!normalized || selected) { results.hidden = true; return; }
    const matches = currentMovies.filter(movie => `${movie.title || ""} ${movie.hausaTitle || ""}`
        .toLocaleLowerCase().includes(normalized)).slice(0, 30);
    if (!matches.length) {
        const empty = document.createElement("p"); empty.className = "community-movie-empty";
        empty.textContent = currentMovies.length ? "No approved movie matches that search."
            : currentMoviesLoaded ? "No approved movies are available yet." : "Loading approved movies…";
        results.appendChild(empty);
    } else for (const movie of matches) {
        const option = document.createElement("button"); option.type = "button";
        option.className = "community-movie-option"; option.setAttribute("role", "option");
        option.setAttribute("aria-selected", "false"); option.dataset.movieId = movie.id;
        if (movie.posterUrl) {
            const poster = document.createElement("img"); poster.src = window.hfApiUrl(movie.posterUrl);
            poster.alt = ""; poster.loading = "lazy"; option.appendChild(poster);
        }
        const title = document.createElement("span"); title.textContent = movie.hausaTitle
            ? `${movie.title} · ${movie.hausaTitle}` : movie.title;
        option.appendChild(title); results.appendChild(option);
    }
    results.hidden = false;
}

async function loadFavoriteIds() {
    if (!currentUser) return;
    const data = await socialApi("/api/social/favorites");
    favoriteIds = new Set(data.movies.map((movie) => movie.id));
    for (const button of document.querySelectorAll("[data-favorite-movie]")) {
        const id = button.dataset.favoriteMovie;
        button.textContent = favoriteIds.has(id) ? "â™¥ An ajiye" : "â™¡ Ajiye a favorites";
        button.setAttribute("aria-pressed", String(favoriteIds.has(id)));
    }
    renderFavorites(data.movies);
}

async function loadMoviesForSocial() {
    try {
        const data = await socialApi("/api/movies");
        if (!window.hfCurrentMovies) renderMovieOptions(data.movies);
    } catch (error) {
        setStatus(document.getElementById("postStatus"), `Movie collection not found: ${error.message}`, true);
        currentMoviesLoaded = true;
        renderComposerMovieSearch("");
    }
}

async function refreshSocialData() {
    if (!currentUser) return;
    try {
        await Promise.all([
            loadFeed(currentScope),
            loadCurrentProfile(),
            loadFavoriteIds(),
            loadStudios(),
            loadConversations(),
            loadGroups(),
            loadBlockedUsers(),
            loadNotifications(),
            loadCreatorDashboard()
        ]);
    } catch (error) {
        setStatus(profileStatus, `Failed to update community profile: ${error.message}`, true);
    }
    clearInterval(refreshTimer);
    refreshTimer = window.setInterval(() => {
        if (!currentUser) return;
        void loadNotifications();
        void loadConversations();
        if (activeChat) void loadChatMessages();
    }, 15000);
}

function userPhoto(user) {
    return safeMediaUrl(user.photoUrl) ||
        (user.photoMediaId ? `/api/social/media/${encodeURIComponent(user.photoMediaId)}` : "");
}

function renderPerson(container, user, options = {}) {
    const card = document.createElement("article");
    card.className = "person-card";
    const info = document.createElement("div");
    info.className = "person-info";
    const photo = userPhoto(user);
    if (photo) {
        const image = document.createElement("img");
        image.src = window.hfApiUrl(photo);
        image.alt = "";
        image.loading = "lazy";
        info.appendChild(image);
    }
    const copy = document.createElement("div");
    const name = document.createElement("strong");
    name.textContent = user.fullName || user.username;
    const handle = document.createElement("p");
    handle.textContent = `@${user.username}${user.isPrivate ? " Â· Private" : ""}`;
    copy.append(name, handle);
    if (options.includeBio && user.bio) {
        const bio = document.createElement("p");
        bio.textContent = user.bio;
        copy.appendChild(bio);
    }
    info.appendChild(copy);
    const controls = document.createElement("div");
    controls.className = "person-controls";
    const view = makeButton("View Profile", "view-user", "secondary-button");
    view.dataset.username = user.username;
    controls.appendChild(view);
    if (user.id !== currentUser?.id && options.follow !== false) {
        const followed = Boolean(user.isFollowing);
        const pending = Boolean(user.requestPending);
        const follow = makeButton(
            followed ? "Following" : pending ? "Request sent" : "Follow",
            followed ? "unfollow-user" : "follow-user",
            followed || pending ? "secondary-button" : ""
        );
        follow.dataset.userId = user.id;
        follow.disabled = pending;
        controls.appendChild(follow);
    }
    if (options.message) {
            const message = makeButton("Send message", "message-user", "secondary-button");
        message.dataset.userId = user.id;
        controls.appendChild(message);
    }
    if (options.manage) {
        const block = makeButton("Block", "block-user", "secondary-button");
        block.dataset.userId = user.id;
        controls.appendChild(block);
        const report = makeButton("Report", "report-user", "secondary-button");
        report.dataset.userId = user.id;
        controls.appendChild(report);
    }
    card.append(info, controls);
    container.appendChild(card);
    return card;
}

async function searchPeople(query, container, options = {}) {
    container.replaceChildren();
    const data = await socialApi(`/api/social/users/search?q=${encodeURIComponent(query || "")}`);
    if (!data.users.length) {
        container.textContent = "User not found.";
        return;
    }
    for (const user of data.users) renderPerson(container, user, options);
}

async function openUserProfile(username) {
    try {
        const data = await socialApi(`/api/social/users/${encodeURIComponent(username)}`);
        const profile = data.profile;
        const container = document.getElementById("publicProfile");
        container.replaceChildren();
        const card = document.createElement("article");
        card.className = "profile-card";
        const photo = userPhoto(profile);
        if (photo) {
            const image = document.createElement("img");
            image.className = "profile-avatar";
            image.src = window.hfApiUrl(photo);
            image.alt = "";
            card.appendChild(image);
        }
        const content = document.createElement("div");
        const title = document.createElement("h3");
        title.textContent = `${profile.fullName} Â· @${profile.username}`;
        const bio = document.createElement("p");
        bio.textContent = profile.bio || (profile.isPrivate && !profile.isFollowing
            ? "This profile is private."
            : "");
        const counts = document.createElement("p");
        counts.textContent = `${profile.followersCount} followers ? ${profile.followingCount} following`;
        content.append(title, bio, counts);
        card.appendChild(content);
        const controls = document.createElement("div");
        controls.className = "person-controls";
        if (!profile.isFollowing && profile.id !== currentUser.id && !profile.requestPending) {
            const follow = makeButton("Follow", "follow-user", "secondary-button");
            follow.dataset.userId = profile.id;
            controls.appendChild(follow);
        } else if (profile.requestPending) {
            controls.appendChild(document.createTextNode("Follow request sent."));
        } else if (profile.isFollowing) {
            const unfollow = makeButton("Unfollow", "unfollow-user", "secondary-button");
            unfollow.dataset.userId = profile.id;
            controls.appendChild(unfollow);
        }
        if (profile.id !== currentUser.id) {
            const message = makeButton("Send message", "message-user", "secondary-button");
            message.dataset.userId = profile.id;
            const block = makeButton("Block", "block-user", "secondary-button");
            block.dataset.userId = profile.id;
            const report = makeButton("Report", "report-user", "secondary-button");
            report.dataset.userId = profile.id;
            controls.append(message, block, report);
        }
        card.appendChild(controls);
        container.appendChild(card);
        if (profile.id === currentUser?.id || !profile.isPrivate || profile.isFollowing) {
            const postHeading = document.createElement("h3"); postHeading.className = "public-posts-heading"; postHeading.textContent = "Public Posts";
            const postList = document.createElement("div"); postList.className = "public-profile-posts";
            postList.setAttribute("aria-live", "polite"); postList.textContent = "Loading posts…";
            container.append(postHeading, postList);
            try {
                const posts = await socialApi(`/api/social/feed?author=${encodeURIComponent(profile.username)}&limit=20`);
                postList.replaceChildren();
                if (!Array.isArray(posts.posts) || !posts.posts.length) {
                    postList.textContent = "No public posts yet.";
                } else for (const post of posts.posts) {
                    const item = document.createElement("article"); item.className = "public-profile-post";
                    if (post.attachmentUrl && safeMediaUrl(post.attachmentUrl)) {
                        const url = window.hfApiUrl(safeMediaUrl(post.attachmentUrl));
                        if ((post.attachmentMimeType || "").startsWith("video/")) {
                            const video = document.createElement("video"); video.src = url; video.controls = true; video.preload = "metadata"; video.playsInline = true;
                            item.appendChild(video);
                        } else if ((post.attachmentMimeType || "").startsWith("image/")) {
                            const image = document.createElement("img"); image.src = url; image.alt = `Post by ${profile.fullName}`; image.loading = "lazy"; item.appendChild(image);
                        } else {
                            const attachment = document.createElement("a"); attachment.href = url; attachment.textContent = "Open post attachment"; attachment.target = "_blank"; attachment.rel = "noopener noreferrer"; item.appendChild(attachment);
                        }
                    } else if (post.movieId && post.posterUrl) {
                        const poster = document.createElement("img"); poster.src = window.hfApiUrl(post.posterUrl); poster.alt = `Poster for ${post.movieTitle || "linked movie"}`; poster.loading = "lazy"; item.appendChild(poster);
                    }
                    const caption = document.createElement("p"); caption.textContent = post.content || "Shared a movie post.";
                    const counts = document.createElement("small"); counts.textContent = `${Number(post.likesCount || 0).toLocaleString()} likes · ${Number(post.commentsCount || 0).toLocaleString()} comments`;
                    item.append(caption, counts); postList.appendChild(item);
                }
            } catch (error) { postList.textContent = `Posts could not be loaded: ${error.message}`; }
        } else {
            const privateMessage = document.createElement("p"); privateMessage.className = "profile-private-message";
            privateMessage.textContent = "This profile is private."; container.appendChild(privateMessage);
        }
    } catch (error) {
        setStatus(profileStatus, error.message, true);
    }
}

async function loadCurrentProfile() {
    const profile = currentUser;
    const form = document.getElementById("profileForm");
    form.elements.fullName.value = profile.fullName || "";
    form.elements.bio.value = profile.bio || "";
    form.elements.isPrivate.checked = Boolean(profile.isPrivate);
    form.elements.messagePolicy.value = profile.messagePolicy || "everyone";
    const card = document.getElementById("profileCard");
    card.replaceChildren();
    const photo = userPhoto(profile);
    if (photo) {
        const image = document.createElement("img");
        image.className = "profile-avatar";
        image.src = window.hfApiUrl(photo);
        image.alt = "Hoton profile";
        card.appendChild(image);
    }
    const text = document.createElement("div");
    const name = document.createElement("strong");
    name.textContent = `${profile.fullName} (@${profile.username})`;
    const bio = document.createElement("p");
    bio.textContent = profile.bio || "No bio added yet.";
    text.append(name, bio);
    card.appendChild(text);
    const counts = document.getElementById("profileCounts");
    counts.replaceChildren();
    for (const [label, count, action] of [
        ["Followers", profile.followersCount, "followers"],
        ["Following", profile.followingCount, "following"]
    ]) {
        const button = makeButton(`${count} ${label}`, action, "secondary-button");
        counts.appendChild(button);
    }
}

async function loadFeed(scope = currentScope) {
    currentScope = scope;
    const generation = ++feedLoadGeneration;
    feedPosts.setAttribute("aria-busy", "true");
    feedStatus.hidden = false;
    feedStatus.classList.remove("is-error");
    feedStatus.textContent = "Loading community posts…";
    if (feedIntersectionObserver) feedIntersectionObserver.disconnect();
    if (feedFallbackController) { feedFallbackController.abort(); feedFallbackController = null; }
    for (const timer of feedViewTimers.values()) window.clearTimeout(timer);
    feedViewTimers.clear();
    feedPosts.querySelectorAll("video").forEach(video => video.pause());
    try {
        const data = await socialApi(`/api/social/feed?scope=${encodeURIComponent(scope)}`);
        if (generation !== feedLoadGeneration) return;
        feedPosts.replaceChildren();
        for (const post of data.posts) renderPost(post);
        if (!data.posts.length) {
            showFeedState(scope === "following" ? "No posts from creators you follow yet." : "No community posts yet.",
                scope === "following" ? "Follow creators to see their posts here." : "When creators share a post, it will appear here.");
        } else {
            observeFeedCards();
            feedStatus.hidden = true;
            feedPosts.setAttribute("aria-busy", "false");
        }
        const activeTab = document.querySelector(`[data-feed-scope="${CSS.escape(scope)}"]`);
        document.querySelectorAll("[data-feed-scope]").forEach(tab => {
            const active = tab === activeTab;
            tab.setAttribute("aria-selected", String(active));
            tab.setAttribute("aria-pressed", String(active));
        });
    } catch (error) {
        if (generation !== feedLoadGeneration) return;
        feedPosts.replaceChildren();
        showFeedState("Could not load the community feed.", error.message || "Check your connection and try again.", true);
        feedPosts.setAttribute("aria-busy", "false");
    }
}

function showFeedState(title, description, isError = false) {
    const state = document.createElement("section");
    state.className = `community-feed-state${isError ? " is-error" : ""}`;
    state.setAttribute("role", isError ? "alert" : "status");
    const heading = document.createElement("h2"); heading.textContent = title;
    const message = document.createElement("p"); message.textContent = description;
    state.append(heading, message);
    if (isError) {
        const retry = makeButton("Try again", "retry-feed", "community-primary-action");
        state.appendChild(retry);
    }
    feedPosts.appendChild(state);
    feedPosts.setAttribute("aria-busy", "false");
    feedStatus.hidden = true;
}

async function loadCreatorDashboard() {
    const stats = document.getElementById("creatorStats");
    const posts = document.getElementById("creatorPostPerformance");
    const highlights = document.getElementById("creatorHighlights");
    const popular = document.getElementById("creatorMostPopular");
    const weekly = document.getElementById("creatorWeeklyGrowth");
    const status = document.getElementById("creatorDashboardStatus");
    if (!stats || !currentUser) return;
    const finite = (value) => value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value)) ? Number(value) : null;
    const count = (value) => { const number = finite(value); return number === null ? "Not enough data" : number.toLocaleString(); };
    try {
        const [response, highlightResponse] = await Promise.all([
            socialApi("/api/social/creator/analytics"), socialApi("/api/social/creator/highlights")
        ]);
        const summary = response?.summary && typeof response.summary === "object" ? response.summary : {};
        stats.replaceChildren();
        const growth = finite(summary.weeklyGrowthPercent);
        const watchMs = finite(summary.totalWatchDurationMs);
        const metrics = [
            ["Total Views", summary.displayedViews], ["Organic Views", summary.organicViews],
            ["Admin Boost Views", summary.adminBoostViews], ["Unique Viewers", summary.uniqueViewers],
            ["Likes", summary.likes], ["Comments", summary.comments], ["Shares", summary.shares],
            ["Followers", summary.followers], ["Weekly Organic Growth", growth === null ? null : `${growth}%`],
            ["Watch Time", watchMs === null ? null : `${Math.round(watchMs / 60000).toLocaleString()} min`]
        ];
        for (const [label, value] of metrics) {
            const card = document.createElement("div"); card.className = "creator-stat";
            const number = document.createElement("strong"); number.textContent = typeof value === "string" && value.endsWith("%") || typeof value === "string" && value.endsWith(" min") ? value : count(value);
            const name = document.createElement("span"); name.textContent = label;
            card.append(number, name); stats.appendChild(card);
        }
        const organic = finite(summary.organicViews);
        const badge = document.createElement("p"); badge.className = "creator-badge";
        badge.textContent = organic === null ? "Creator milestones will appear when analytics are available."
            : organic >= 10000 ? "CINEORA Icon · 10,000 organic views milestone"
                : organic >= 1000 ? "Rising Star · 1,000 organic views milestone"
                    : organic >= 100 ? "Rising Creator · 100 organic views milestone"
                        : "New Creator · Every post has a chance to be discovered";
        stats.appendChild(badge);

        weekly.replaceChildren();
        const weeklyEntries = Array.isArray(summary.weekly) ? summary.weekly : null;
        if (!weeklyEntries || finite(summary.weeklyOrganicViews) === null) {
            weekly.textContent = "Not enough data";
        } else {
            const byDay = new Map(weeklyEntries.filter((item) => item && typeof item.day === "string" && finite(item.views) !== null).map((item) => [item.day, finite(item.views)]));
            const max = Math.max(1, ...byDay.values());
            for (let ago = 6; ago >= 0; ago--) {
                const date = new Date(); date.setDate(date.getDate() - ago);
                const key = date.toISOString().slice(0, 10);
                const views = byDay.has(key) ? byDay.get(key) : 0;
                const day = document.createElement("div"); day.className = "creator-growth-day";
                const bar = document.createElement("span"); bar.className = "creator-growth-bar";
                bar.style.height = `${Math.max(4, views / max * 90)}px`; bar.title = `${views.toLocaleString()} organic views`;
                const label = document.createElement("span"); label.textContent = date.toLocaleDateString(undefined, { weekday: "short" });
                day.append(bar, label); weekly.appendChild(day);
            }
        }

        posts.replaceChildren();
        const postRows = Array.isArray(response?.posts) ? response.posts : [];
        for (const post of postRows) {
            const row = document.createElement("div"); row.className = "creator-post-row";
            const caption = document.createElement("span"); caption.textContent = post?.content || "Photo or video post";
            const detail = document.createElement("strong");
            detail.textContent = `${count(post?.displayedViews)} views · ${count(post?.organicViews)} organic + ${count(post?.adminBoostViews)} promoted · ${count(post?.likes)} likes · ${count(post?.comments)} comments`;
            row.append(caption, detail); posts.appendChild(row);
        }
        if (!posts.childElementCount) posts.textContent = "Your published posts will appear here.";

        popular.replaceChildren();
        const popularPost = response?.mostPopularPost;
        const popularCopy = document.createElement("span"); popularCopy.textContent = popularPost?.content || "Your top performing post will appear here.";
        const popularStats = document.createElement("strong");
        popularStats.textContent = popularPost ? `${count(popularPost.displayedViews)} views · ${count(popularPost.organicViews)} organic + ${count(popularPost.adminBoostViews)} promoted` : "No posts yet";
        popular.append(popularCopy, popularStats);

        highlights.replaceChildren();
        const creators = Array.isArray(highlightResponse?.creators) ? highlightResponse.creators : [];
        for (const creator of creators) {
            const row = document.createElement("div"); row.className = "creator-post-row";
            const name = document.createElement("span"); name.textContent = `#${count(creator?.rank)} ${creator?.fullName || "Creator"} (@${creator?.username || "creator"})`;
            const performance = document.createElement("strong"); performance.textContent = `${count(creator?.weeklyViews)} weekly views · ${count(creator?.likes)} likes · ${count(creator?.comments)} comments`;
            row.append(name, performance); highlights.appendChild(row);
        }
        if (!highlights.childElementCount) highlights.textContent = "Creator highlights will appear as posts receive genuine engagement.";
        if (status) status.textContent = "Creator analytics updated.";
    } catch (error) {
        if (status) status.textContent = `Creator analytics unavailable: ${error.message}`;
    }
}

function appendMovieShare(parent, movieId, title, posterUrl, rating) {
    const section = document.createElement("div");
    section.className = "post-movie";
    if (posterUrl) {
        const image = document.createElement("img");
        image.src = window.hfApiUrl(posterUrl);
        image.alt = `Poster: ${title || "fim"}`;
        image.loading = "lazy";
        section.appendChild(image);
    }
    const text = document.createElement("div");
    const name = document.createElement("strong");
    name.textContent = title || "Movie from collection";
    text.appendChild(name);
    if (rating) {
        const score = document.createElement("p");
        score.textContent = `Rating: ${rating}/5`;
        text.appendChild(score);
    }
    if (movieId) {
        const review = makeButton("Write a Review", "review-movie", "secondary-button");
        review.dataset.movieId = movieId;
        text.appendChild(review);
    }
    section.appendChild(text);
    parent.appendChild(section);
}

function communitySavedPostsKey() {
    return currentUser?.id ? `cineora:community:saved-posts:${currentUser.id}` : null;
}

function getSavedCommunityPostIds() {
    const key = communitySavedPostsKey();
    if (!key) return new Set();
    try {
        const parsed = JSON.parse(localStorage.getItem(key) || "[]");
        return new Set(Array.isArray(parsed) ? parsed.filter(id => typeof id === "string") : []);
    } catch {
        return new Set();
    }
}

function setCommunityPostSaved(postId, saved) {
    const key = communitySavedPostsKey();
    if (!key) throw new Error("Sign in to save Community posts.");
    const savedIds = getSavedCommunityPostIds();
    if (saved) savedIds.add(postId);
    else savedIds.delete(postId);
    localStorage.setItem(key, JSON.stringify([...savedIds]));
    return saved;
}

function communityAction(icon, label, action, post, count = null) {
    const item = document.createElement("div");
    item.className = "community-action-item";
    const button = makeButton("", action, "community-action-button");
    button.dataset.postId = post.id;
    if (post.author?.id) button.dataset.userId = post.author.id;
    button.setAttribute("aria-label", label);
    button.title = label;
    if (action === "like-post") button.setAttribute("aria-pressed", String(Boolean(post.likedByMe)));
    if (action === "follow-author") button.setAttribute("aria-pressed", String(Boolean(post.author?.isFollowing)));
    if (action === "save-post") button.setAttribute("aria-pressed", String(getSavedCommunityPostIds().has(post.id)));
    if (action === "toggle-sound") button.setAttribute("aria-pressed", "false");
    const glyph = document.createElement("span");
    glyph.className = "community-action-icon";
    glyph.setAttribute("aria-hidden", "true");
    const actionIcons = {
        "like-post": "<svg viewBox='0 0 24 24' aria-hidden='true'><path d='M20.8 4.8a5.5 5.5 0 0 0-7.8 0L12 5.9l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21l7.8-7.3 1.1-1.1a5.5 5.5 0 0 0-.1-7.8Z'/></svg>",
        "toggle-comments": "<svg viewBox='0 0 24 24' aria-hidden='true'><path d='M20 11.5a7.5 7.5 0 0 1-7.5 7.5H7l-4 2v-6.5A7.5 7.5 0 1 1 20 11.5Z'/><path d='M8 11h.01M12 11h.01M16 11h.01'/></svg>",
        "save-post": "<svg viewBox='0 0 24 24' aria-hidden='true'><path d='M6 3.5h12v18l-6-4-6 4z'/></svg>",
        "external-share": "<svg viewBox='0 0 24 24' aria-hidden='true'><path d='M14 4h6v6M20 4 10 14'/><path d='M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6'/></svg>",
        "toggle-sound": "<svg viewBox='0 0 24 24' aria-hidden='true'><path d='M4 10v4h4l5 4V6l-5 4H4Z'/><path d='M17 9a5 5 0 0 1 0 6m2.5-8.5a8.5 8.5 0 0 1 0 11'/></svg>"
    };
    glyph.innerHTML = actionIcons[action] || "<svg viewBox='0 0 24 24' aria-hidden='true'><circle cx='12' cy='12' r='8'/></svg>";
    button.appendChild(glyph);
    item.appendChild(button);
    if (count !== null) {
        const value = document.createElement("span");
        value.className = "community-action-count";
        value.dataset.countFor = action;
        value.textContent = Number(count || 0).toLocaleString();
        item.appendChild(value);
    }
    return item;
}

function updateCommunityActionIcon(button, action) {
    const icon = button.querySelector(".community-action-icon");
    if (!icon) return;
    const actionIcons = {
        "like-post": "<svg viewBox='0 0 24 24' aria-hidden='true'><path d='M20.8 4.8a5.5 5.5 0 0 0-7.8 0L12 5.9l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21l7.8-7.3 1.1-1.1a5.5 5.5 0 0 0-.1-7.8Z'/></svg>",
        "save-post": "<svg viewBox='0 0 24 24' aria-hidden='true'><path d='M6 3.5h12v18l-6-4-6 4z'/></svg>"
    };
    if (actionIcons[action]) icon.innerHTML = actionIcons[action];
}

// Keep the feed renderer's action factory reachable even when this script is
// wrapped by a loader or another classic-script scope.
window.communityAction = communityAction;

function renderPost(post) {
    const card = document.createElement("article");
    card.className = "community-feed-item post-card"; card.dataset.postId = post.id;
    card.dataset.postType = post.sharedPostId ? "repost" : (post.type || "text");
    card.setAttribute("aria-label", `Post by ${post.author.fullName || post.author.username}`);
    const stage = document.createElement("div"); stage.className = "community-media-stage";
    const mediaUrl = safeMediaUrl(post.attachmentUrl);
    const mimeType = post.attachmentMimeType || "";
    if (mediaUrl) {
        const loading = document.createElement("p"); loading.className = "community-media-loading";
        loading.setAttribute("role", "status"); loading.textContent = "Loading media…"; stage.appendChild(loading);
        let media;
        if (mimeType.startsWith("video/")) {
            media = document.createElement("video"); media.className = "community-post-media community-post-video";
            media.autoplay = true; media.muted = true; media.loop = true; media.playsInline = true;
            media.controls = true; media.preload = "metadata";
            media.setAttribute("aria-label", `Video post by ${post.author.fullName || post.author.username}`);
            media.addEventListener("loadeddata", () => loading.remove(), { once: true });
        } else if (mimeType.startsWith("audio/")) {
            media = document.createElement("audio"); media.className = "community-post-audio";
            media.controls = true; media.preload = "metadata";
            media.setAttribute("aria-label", `Audio post by ${post.author.fullName || post.author.username}`);
            media.addEventListener("loadeddata", () => loading.remove(), { once: true });
        } else if (mimeType === "application/pdf") {
            media = document.createElement("a"); media.className = "community-post-document";
            media.href = window.hfApiUrl(mediaUrl); media.target = "_blank"; media.rel = "noopener noreferrer";
            media.textContent = "Open shared PDF"; loading.remove();
        } else {
            media = document.createElement("img"); media.className = "community-post-media community-post-image";
            media.alt = `Photo post by ${post.author.fullName || post.author.username}`;
            media.loading = "eager"; media.decoding = "async";
            media.addEventListener("load", () => loading.remove(), { once: true });
        }
        if (media.tagName !== "A") media.src = window.hfApiUrl(mediaUrl);
        media.addEventListener("error", () => { loading.textContent = "This media could not be loaded."; loading.classList.add("is-error"); }, { once: true });
        stage.appendChild(media);
    } else if (post.movieId && post.posterUrl) {
        const poster = document.createElement("img"); poster.className = "community-post-media community-post-image community-movie-poster";
        poster.src = window.hfApiUrl(post.posterUrl); poster.alt = `Poster for ${post.movieTitle || "linked movie"}`;
        poster.loading = "eager"; stage.appendChild(poster);
    } else {
        stage.classList.add("community-text-stage");
        const textCard = document.createElement("div"); textCard.className = "community-text-card";
        const mark = document.createElement("span"); mark.className = "community-text-mark";
        mark.setAttribute("aria-hidden", "true"); mark.textContent = "C";
        const text = document.createElement("p"); text.textContent = post.content || post.movieTitle || "A CINEORA Community post";
        textCard.append(mark, text); stage.appendChild(textCard);
    }
    if (post.sharedPost) {
        const reposted = document.createElement("span"); reposted.className = "community-repost-label";
        reposted.textContent = `↻ Reposted by @${post.sharedPost.username}`; stage.appendChild(reposted);
    }
    card.appendChild(stage);

    const rail = document.createElement("aside"); rail.className = "community-action-rail";
    rail.setAttribute("aria-label", "Post actions");
    const creatorActions = document.createElement("div"); creatorActions.className = "community-creator-actions";
    const profileButton = makeButton("", "view-user", "community-rail-avatar");
    profileButton.dataset.username = post.author.username || "";
    profileButton.setAttribute("aria-label", `View profile for ${post.author.fullName || post.author.username || "creator"}`);
    const profileImage = safeMediaUrl(post.author.photoUrl);
    if (profileImage) { const image = document.createElement("img"); image.src = window.hfApiUrl(profileImage); image.alt = ""; profileButton.appendChild(image); }
    else profileButton.textContent = (post.author.fullName || post.author.username || "C").trim().charAt(0).toUpperCase();
    creatorActions.append(profileButton);
    rail.append(
        creatorActions,
        window.communityAction(post.likedByMe ? "♥" : "♡", post.likedByMe ? "Unlike post" : "Like post", "like-post", post, post.likesCount),
        window.communityAction("▤", "Open comments", "toggle-comments", post, post.commentsCount),
        window.communityAction(getSavedCommunityPostIds().has(post.id) ? "▣" : "▢",
            getSavedCommunityPostIds().has(post.id) ? "Remove saved post" : "Save post", "save-post", post),
        window.communityAction("↗", "Share post", "external-share", post)
    );
    if (mimeType.startsWith("video/")) {
        rail.appendChild(window.communityAction("♪", "Turn video sound on", "toggle-sound", post));
    }
    const moreActions = document.createElement("details"); moreActions.className = "community-rail-more";
    const moreSummary = document.createElement("summary"); moreSummary.textContent = "•••"; moreSummary.setAttribute("aria-label", "More post actions");
    const repost = makeButton(post.sharedPostId && post.author.id === currentUser?.id ? "Undo repost" : "Repost",
        post.sharedPostId && post.author.id === currentUser?.id ? "delete-post" : "repost-post", "secondary-button"); repost.dataset.postId = post.id;
    const report = makeButton("Report post", "report-post", "secondary-button"); report.dataset.postId = post.id;
    const moreList = document.createElement("div"); moreList.className = "community-rail-more-list";
    moreList.append(repost, report);
    if ((post.attachmentMimeType || "").startsWith("video/") && safeMediaUrl(post.attachmentUrl)) {
        const download = document.createElement("a");
        download.className = "secondary-button community-download-video";
        download.href = safeMediaUrl(`${post.attachmentUrl}?download=1`);
        download.download = "";
        download.textContent = "Download video";
        moreList.appendChild(download);
    }
    moreActions.append(moreSummary, moreList);
    moreActions.classList.replace("community-rail-more", "community-post-more");
    card.appendChild(moreActions);
    card.appendChild(rail);

    const info = document.createElement("div"); info.className = "community-post-info";
    const authorRow = document.createElement("div"); authorRow.className = "community-author-row";
    const avatar = document.createElement("span"); avatar.className = "community-avatar";
    const photo = safeMediaUrl(post.author.photoUrl);
    if (photo) {
        const image = document.createElement("img"); image.src = window.hfApiUrl(photo); image.alt = ""; image.loading = "lazy"; avatar.appendChild(image);
    } else avatar.textContent = (post.author.fullName || post.author.username || "C").trim().charAt(0).toUpperCase();
    const identity = document.createElement("div"); identity.className = "community-author-identity";
    const name = makeButton(post.author.fullName || post.author.username || "CINEORA creator", "view-user", "community-author-profile-link");
    name.dataset.username = post.author.username || "";
    name.setAttribute("aria-label", `View profile for ${post.author.fullName || post.author.username || "creator"}`);
    const username = makeButton(`@${post.author.username || "creator"}`, "view-user", "community-author-profile-link");
    username.dataset.username = post.author.username || "";
    identity.append(name, username);
    const follow = makeButton(post.author.isFollowing ? "Following" : "Follow", "follow-author", "community-follow-cta");
    follow.dataset.postId = post.id; follow.dataset.userId = post.author.id;
    follow.setAttribute("aria-pressed", String(Boolean(post.author.isFollowing)));
    if (post.author.id === currentUser?.id) follow.hidden = true;
    const avatarLink = makeButton("", "view-user", "community-avatar-profile-link");
    avatarLink.dataset.username = post.author.username || "";
    avatarLink.setAttribute("aria-label", `View profile for ${post.author.fullName || post.author.username || "creator"}`);
    avatarLink.appendChild(avatar);
    authorRow.append(avatarLink, identity);
    const date = new Date(post.createdAt);
    const time = document.createElement("time"); time.className = "community-post-time"; time.dateTime = post.createdAt || "";
    time.textContent = Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
    authorRow.appendChild(time); info.appendChild(authorRow);
    if (post.content) {
        const caption = document.createElement("p"); caption.className = "post-content community-caption";
        caption.textContent = post.content;
        if (!mediaUrl && !post.movieId && !post.authorizedLink) caption.classList.add("community-caption-in-stage");
        else info.appendChild(caption);
    }
    if (mimeType.startsWith("video/")) {
        const sound = document.createElement("p"); sound.className = "community-sound-line";
        sound.textContent = `Original Sound · @${post.author.username || "creator"}`; info.appendChild(sound);
    }
    if (post.movieId) {
        const movie = document.createElement("div"); movie.className = "community-linked-movie";
        appendMovieShare(movie, post.movieId, post.movieTitle, post.posterUrl, post.rating); info.appendChild(movie);
    }
    if (post.authorizedLink) {
        const link = document.createElement("a"); link.className = "community-approved-link";
        link.href = post.authorizedLink; link.target = "_blank"; link.rel = "noopener noreferrer";
        link.textContent = "Open approved movie link"; info.appendChild(link);
    }
    const summary = document.createElement("p"); summary.className = "community-engagement-summary";
    summary.textContent = `${Number(post.displayedViews || 0).toLocaleString()} views · ${Number(post.likesCount || 0).toLocaleString()} likes · ${Number(post.commentsCount || 0).toLocaleString()} comments`;
    info.appendChild(summary);
    if (post.author.id === currentUser?.id) {
        const menu = document.createElement("details"); menu.className = "community-own-post-menu";
        const label = document.createElement("summary"); label.textContent = "Manage your post";
        const edit = makeButton("Edit caption", "edit-post", "secondary-button"); edit.dataset.postId = post.id;
        const remove = makeButton(post.sharedPostId ? "Undo repost" : "Delete post", "delete-post", "secondary-button"); remove.dataset.postId = post.id;
        menu.append(label, edit, remove); info.appendChild(menu);
    }
    card.appendChild(info); feedPosts.appendChild(card);
}

const feedVisibility = new Map();
function observeFeedCards() {
    feedVisibility.clear();
    if (feedIntersectionObserver) feedIntersectionObserver.disconnect();
    if (!("IntersectionObserver" in window)) {
        if (feedFallbackController) feedFallbackController.abort();
        feedFallbackController = new AbortController();
        const updateActiveFeedCard = () => {
            const bounds = feedPosts.getBoundingClientRect();
            const center = bounds.top + bounds.height / 2;
            const cards = [...feedPosts.querySelectorAll(".community-feed-item")];
            const active = cards.filter(card => {
                const rect = card.getBoundingClientRect();
                return rect.bottom > bounds.top && rect.top < bounds.bottom;
            }).sort((a, b) => {
                const aRect = a.getBoundingClientRect(); const bRect = b.getBoundingClientRect();
                return Math.abs((aRect.top + aRect.bottom) / 2 - center) - Math.abs((bRect.top + bRect.bottom) / 2 - center);
            })[0] || null;
            for (const card of cards) {
                const visible = card === active; card.classList.toggle("is-active", visible);
                const video = card.querySelector("video.community-post-video");
                if (!video) continue;
                if (visible) video.play().catch(() => card.classList.add("autoplay-blocked"));
                else video.pause();
            }
            if (active) schedulePostView(active);
        };
        feedPosts.addEventListener("scroll", updateActiveFeedCard, { passive: true, signal: feedFallbackController.signal });
        window.addEventListener("resize", updateActiveFeedCard, { passive: true, signal: feedFallbackController.signal });
        updateActiveFeedCard();
        return;
    }
    feedIntersectionObserver = new IntersectionObserver(entries => {
        for (const entry of entries) feedVisibility.set(entry.target, entry.isIntersecting ? entry.intersectionRatio : 0);
        const cards = [...feedPosts.querySelectorAll(".community-feed-item")];
        const active = cards.filter(card => (feedVisibility.get(card) || 0) >= .6)
            .sort((left, right) => feedVisibility.get(right) - feedVisibility.get(left))[0] || null;
        for (const card of cards) {
            const visible = card === active; card.classList.toggle("is-active", visible);
            const video = card.querySelector("video.community-post-video");
            if (!video) continue;
            if (visible) video.play().then(() => card.classList.remove("autoplay-blocked"))
                .catch(() => card.classList.add("autoplay-blocked"));
            else video.pause();
        }
        if (active) schedulePostView(active);
        for (const entry of entries) {
            if ((feedVisibility.get(entry.target) || 0) < .6) {
                const timer = feedViewTimers.get(entry.target.dataset.postId);
                if (timer) window.clearTimeout(timer);
                feedViewTimers.delete(entry.target.dataset.postId);
            }
        }
    }, { root: feedPosts, threshold: [.1, .6, .85] });
    feedPosts.querySelectorAll(".community-feed-item").forEach(card => feedIntersectionObserver.observe(card));
}

function schedulePostView(card) {
    const postId = card.dataset.postId;
    if (!postId || completedFeedViews.has(postId) || feedViewTimers.has(postId) || !currentUser) return;
    feedViewTimers.set(postId, window.setTimeout(async () => {
        feedViewTimers.delete(postId);
        if (!card.isConnected || !card.classList.contains("is-active")) return;
        try {
            const endpoint = `/api/social/posts/${encodeURIComponent(postId)}/view`;
            await socialApi(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ phase: "start" }) });
            await new Promise(resolve => window.setTimeout(resolve, 2100));
            if (!card.isConnected || !card.classList.contains("is-active")) return;
            await socialApi(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ phase: "complete" }) });
            completedFeedViews.add(postId);
        } catch { /* View tracking is best effort; it never blocks feed use. */ }
    }, 2000));
}

async function loadComments(postId, area) {
    const data = await socialApi(`/api/social/posts/${encodeURIComponent(postId)}/comments`);
    area.replaceChildren();
    for (const comment of data.comments) {
        const item = document.createElement("article");
        item.className = "comment-card";
        const author = document.createElement("strong");
        author.textContent = `${comment.fullName} Â· @${comment.username}`;
        const text = document.createElement("p");
        text.textContent = comment.content;
        item.append(author, text);
        if (comment.parentId) {
            const reply = document.createElement("small");
            reply.textContent = "Reply to another comment.";
            item.appendChild(reply);
        }
        const replyButton = makeButton("Reply", "reply-comment", "secondary-button");
        replyButton.dataset.commentId = comment.id;
        item.appendChild(replyButton);
        area.appendChild(item);
    }
    const form = document.createElement("form");
    form.className = "comment-form";
    form.dataset.postId = postId;
    form.innerHTML = "";
    const input = document.createElement("input");
    input.name = "content";
    input.maxLength = 1000;
    input.placeholder = "Write a comment...";
    input.required = true;
    const quickReactions = document.createElement("div");
    quickReactions.className = "community-quick-reactions";
    quickReactions.setAttribute("aria-label", "Quick emoji comments");
    for (const emoji of ["❤️", "😂", "👏"]) {
        const reaction = makeButton(emoji, "quick-comment-emoji", "community-quick-emoji");
        reaction.dataset.emoji = emoji;
        reaction.setAttribute("aria-label", `Post ${emoji} comment`);
        quickReactions.appendChild(reaction);
    }
    const button = document.createElement("button");
    button.type = "submit";
    button.textContent = "Send";
    form.append(quickReactions, input, button);
    area.appendChild(form);
}

function reportPrompt(targetType, targetId) {
    const reason = window.prompt("Why are you reporting this? (1 to 100 characters)");
    if (!reason?.trim()) return;
    void socialApi("/api/social/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ targetType, targetId, reason: reason.trim() })
    }).then(() => window.alert("Your report has been sent to the administrators."))
        .catch((error) => window.alert(error.message));
}

async function loadFollowRequests() {
    const data = await socialApi("/api/social/follow-requests");
    const list = document.getElementById("followRequestList");
    if (!list) return;
    list.replaceChildren();
    if (!Array.isArray(data.users) || !data.users.length) {
        list.textContent = "No follow requests right now.";
        return;
    }
    for (const user of data.users) {
        const card = document.createElement("article");
        card.className = "notification-card";
        card.dataset.followRequest = user.id;
        const text = document.createElement("p");
        text.textContent = `${user.fullName} (@${user.username}) sent you a follow request.`;
        const controls = document.createElement("div");
        controls.className = "message-actions";
        const accept = makeButton("Accept", "accept-follow", "secondary-button");
        accept.dataset.userId = user.id;
        const reject = makeButton("Decline", "reject-follow", "secondary-button");
        reject.dataset.userId = user.id;
        controls.append(accept, reject);
        card.append(text, controls);
        list.appendChild(card);
    }
}

async function loadNotifications() {
    const data = await socialApi("/api/social/notifications");
    const list = document.getElementById("notificationList");
    list.replaceChildren();
    for (const item of data.notifications) {
        const card = document.createElement("article");
        card.className = `notification-card${item.readAt ? "" : " unread"}`;
        const text = document.createElement("div");
        const actor = item.actorFullName
            ? `${item.actorFullName} (@${item.actorUsername})`
            : "Studio";
        const messages = {
            new_follower: `${actor} started following you.`,
            follow_request: `${actor} na son bin asusunka.`
                ,
            follow_accepted: `${actor} accepted your follow request.`,
            post_like: `${actor} ya so post É—inka.`,
            post_comment: `${actor} commented on your post É—inka.`,
            comment_reply: `${actor} replied to your comment.`,
            private_message: `${actor} sent you a message.`,
            private_message_request: `${actor} sent you a message request.`,
            group_message: `${actor} posted in a group you belong to.`,
            missed_call: `${actor} tried to call you.`,
            studio_movie: `${item.payload.studio || actor} ya fitar da fim mai suna "${item.payload.title || ""}".`
        };
        const message = document.createElement("p");
        message.textContent = messages[item.type] || "There is a new notification on your account.";
        const date = document.createElement("small");
        date.textContent = new Date(item.createdAt).toLocaleString("ha");
        text.append(message, date);
        const open = makeButton("View", "open-notification", "secondary-button");
        open.dataset.type = item.type;
        open.dataset.entityId = item.entityId || "";
        card.append(text, open);
        list.appendChild(card);
    }
    const mark = document.getElementById("markNotificationsRead");
    mark.textContent = data.unreadCount ? `Mark as read (${data.unreadCount})` : "Mark all as read";
    await loadFollowRequests();
}

function renderFavorites(movies) {
    favoriteMovies.replaceChildren();
    if (!movies.length) {
        favoriteMovies.textContent = "You have not saved any favorite movies yet.";
        return;
    }
    for (const movie of movies) {
        const item = document.createElement("article");
        item.className = "person-card";
        const title = document.createElement("strong");
        title.textContent = `${movie.hausaTitle ? `${movie.hausaTitle} Â· ` : ""}${movie.title}`;
        const remove = makeButton("Remove", "remove-favorite", "secondary-button");
        remove.dataset.movieId = movie.id;
        item.append(title, remove);
        favoriteMovies.appendChild(item);
    }
}

async function loadStudios() {
    const data = await socialApi("/api/social/studios");
    const list = document.getElementById("studioList");
    list.replaceChildren();
    for (const studio of data.studios) {
        const card = document.createElement("article");
        card.className = "person-card";
        const name = document.createElement("strong");
        name.textContent = `${studio.name} ? ${studio.followersCount} followers`;
        const button = makeButton(
            studio.isFollowing ? "Unfollow" : "Follow",
            studio.isFollowing ? "unfollow-studio" : "follow-studio",
            "secondary-button"
        );
        button.dataset.studioId = studio.id;
        card.append(name, button);
        list.appendChild(card);
    }
}

async function loadBlockedUsers() {
    const data = await socialApi("/api/social/blocks");
    const list = document.getElementById("blockedUsers");
    list.replaceChildren();
    if (!data.users.length) {
        list.textContent = "You have not blocked any accounts.";
        return;
    }
    for (const user of data.users) {
        const card = document.createElement("article");
        card.className = "person-card";
        const text = document.createElement("strong");
        text.textContent = `${user.fullName} (@${user.username})`;
        const unblock = makeButton("Unblock", "unblock-user", "secondary-button");
        unblock.dataset.userId = user.id;
        card.append(text, unblock);
        list.appendChild(card);
    }
}

async function loadConnections(which) {
    activeConnectionsView = which === "following" ? "following" : "followers";
    const data = await socialApi(`/api/social/users/${encodeURIComponent(currentUser.username)}/${which}`);
    const list = document.getElementById("connectionList");
    list.replaceChildren();
    if (!data.users.length) list.textContent = "The list is empty.";
    for (const user of data.users) renderPerson(list, user, { message: true });
}

function renderConversations(conversations) {
    conversationList.replaceChildren();
    if (!conversations.length) {
        applyChatListFilter();
        return;
    }
    for (const conversation of conversations) {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "conversation-row";
        button.dataset.openConversation = conversation.conversationId;
        button.dataset.peerId = conversation.peer.id;
        button.dataset.peerName = conversation.peer.fullName || conversation.peer.username || "Contact";
        button.dataset.peerUsername = conversation.peer.username || "";
        button.dataset.peerPhoto = conversation.peer.photoMediaId || "";
        button.dataset.requestTargetId = conversation.requestTargetId || "";
        button.dataset.chatKind = conversation.requestStatus === "pending" ? "request" : "direct";
        button.dataset.search = `${conversation.peer.fullName} ${conversation.peer.username} ${conversation.lastMessage || ""}`.toLocaleLowerCase();
        button.setAttribute("aria-current", String(activeChat?.id === conversation.conversationId));
        const avatar = document.createElement("span");
        avatar.className = "conversation-avatar";
        if (conversation.peer.photoMediaId) {
            const image = document.createElement("img");
            image.src = window.hfApiUrl(`/api/social/media/${encodeURIComponent(conversation.peer.photoMediaId)}`);
            image.alt = "";
            avatar.appendChild(image);
        } else {
            avatar.textContent = (conversation.peer.fullName || conversation.peer.username || "?").slice(0, 1).toUpperCase();
        }
        const copy = document.createElement("span");
        copy.className = "conversation-copy";
        const name = document.createElement("strong");
        name.textContent = conversation.peer.fullName || `@${conversation.peer.username}`;
        const preview = document.createElement("small");
        preview.textContent = conversation.requestStatus === "pending"
            ? "Message request pending"
            : (conversation.lastMessage?.trim() || (conversation.lastMessageAt ? "Shared content" : "No messages yet")).slice(0, 72);
        copy.append(name, preview);
        const meta = document.createElement("span");
        meta.className = "conversation-meta";
        if (conversation.lastMessageAt) {
            const time = document.createElement("time");
            time.dateTime = conversation.lastMessageAt;
            const date = new Date(conversation.lastMessageAt);
            time.textContent = Number.isNaN(date.getTime()) ? "" :
                date.toDateString() === new Date().toDateString()
                    ? date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
                    : date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
            meta.appendChild(time);
        }
        if (conversation.requestStatus === "pending") {
            const badge = document.createElement("span");
            badge.className = "conversation-request-badge";
            badge.textContent = "Request";
            meta.appendChild(badge);
        }
        button.append(avatar, copy, meta);
        conversationList.appendChild(button);
    }
    applyChatListFilter();
}

async function loadConversations() {
    chatListStatus.textContent = "Loading conversations…";
    try {
        const data = await socialApi("/api/social/conversations");
        renderConversations(data.conversations);
        chatListStatus.textContent = "";
    } catch (error) {
        chatListStatus.textContent = `Could not load conversations: ${error.message}`;
        throw error;
    }
}

async function loadGroups() {
    let data;
    try {
        data = await socialApi("/api/social/groups");
    } catch (error) {
        groupList.textContent = `Could not load groups: ${error.message}`;
        throw error;
    }
    groupList.replaceChildren();
    for (const group of data.groups) {
        const button = document.createElement("button");
        button.type = "button";
        button.dataset.groupId = group.id;
        button.dataset.groupName = group.name;
        button.dataset.memberCount = String(group.membersCount || 0);
        button.dataset.isMember = String(group.isMember);
        button.dataset.chatKind = "group";
        button.dataset.search = `${group.name} ${group.description || ""}`.toLocaleLowerCase();
        button.className = "conversation-row group-row";
        button.textContent = `${group.name} Â· ${group.membersCount} members${group.isMember ? "" : " Â· Join"}`;
        const avatar = document.createElement("span");
        avatar.className = "conversation-avatar group-avatar";
        avatar.setAttribute("aria-hidden", "true");
        avatar.textContent = (group.name || "G").trim().slice(0, 1).toUpperCase();
        const groupCopy = document.createElement("span");
        groupCopy.className = "conversation-copy";
        const groupName = document.createElement("strong");
        groupName.textContent = group.name;
        const groupInfo = document.createElement("small");
        groupInfo.textContent = group.isMember
            ? `${group.membersCount} members`
            : `${group.membersCount} members · Join group`;
        groupCopy.append(groupName, groupInfo);
        const groupMeta = document.createElement("span");
        groupMeta.className = "conversation-meta";
        groupMeta.textContent = group.isMember ? "Group" : "Join";
        button.replaceChildren(avatar, groupCopy, groupMeta);
        groupList.appendChild(button);
    }
    if (!data.groups.length) groupList.textContent = "No groups available yet.";
    applyChatListFilter();
}

function applyChatListFilter() {
    const query = document.getElementById("conversationFilterInput")?.value.trim().toLocaleLowerCase() || "";
    conversationList?.querySelectorAll("[data-open-conversation]").forEach((row) => {
        const kindMatches = chatFilter === "all" ||
            (chatFilter === "requests" && row.dataset.chatKind === "request") ||
            (chatFilter === "direct" && row.dataset.chatKind === "direct");
        row.hidden = !kindMatches || Boolean(query && !row.dataset.search?.includes(query));
    });
    groupList?.querySelectorAll("[data-group-id]").forEach((row) => {
        const kindMatches = chatFilter === "all" || chatFilter === "groups";
        row.hidden = !kindMatches || Boolean(query && !row.dataset.search?.includes(query));
    });
    document.getElementById("chatDirectTitle")?.classList.toggle(
        "is-filter-hidden", !(chatFilter === "all" || chatFilter === "direct")
    );
    document.getElementById("chatRequestsTitle")?.classList.toggle("is-filter-hidden", chatFilter !== "requests");
    document.getElementById("chatGroupsTitle")?.classList.toggle(
        "is-filter-hidden", !(chatFilter === "all" || chatFilter === "groups")
    );
    const directSection = document.querySelector('[data-chat-list-section="direct"]');
    const groupSection = document.querySelector('[data-chat-list-section="groups"]');
    if (directSection) directSection.hidden = !(chatFilter === "all" || chatFilter === "direct" || chatFilter === "requests");
    if (groupSection) groupSection.hidden = !(chatFilter === "all" || chatFilter === "groups");
    const directRows = [...(conversationList?.querySelectorAll("[data-open-conversation]") || [])];
    const visibleDirectRows = directRows.filter((row) => !row.hidden);
    let emptyLabel = conversationList?.querySelector("[data-chat-list-empty]");
    if (conversationList && visibleDirectRows.length === 0) {
        if (!emptyLabel) {
            emptyLabel = document.createElement("p");
            emptyLabel.dataset.chatListEmpty = "true";
            emptyLabel.className = "chat-list-empty";
            conversationList.appendChild(emptyLabel);
        }
        emptyLabel.textContent = chatFilter === "requests"
            ? "No message requests."
            : query ? "No conversations match your search." : "No conversations yet. Start a new chat.";
    } else {
        emptyLabel?.remove();
    }
}

async function openConversation(peerId, conversationId = null, requestTargetId = null, peer = null) {
    try {
        if (mediaRecorder?.state === "recording" || voiceRecordingPending) stopVoiceRecording({ discard: true });
        if (!conversationId) {
            const data = await socialApi(`/api/social/conversations/${encodeURIComponent(peerId)}`, {
                method: "POST"
            });
            conversationId = data.conversationId;
            if (data.requestPending) requestTargetId = peerId;
        }
        setReplyTarget(null);
        activeChat = { type: "direct", id: conversationId, peerId, requestTargetId, peer };
        chatSection?.classList.add("is-conversation-open");
        await loadChatMessages();
        await loadConversations();
    } catch (error) {
        setStatus(messageStatus, error.message, true);
    }
}

async function openGroup(groupId, name, group = null) {
    if (mediaRecorder?.state === "recording" || voiceRecordingPending) stopVoiceRecording({ discard: true });
    const details = group || socialGroups.find((item) => item.id === groupId) || {};
    setReplyTarget(null);
    activeChat = {
        type: "group", id: groupId, name,
        membersCount: details.membersCount || 0,
        isMember: details.isMember !== false
    };
    chatSection?.classList.add("is-conversation-open");
    await loadChatMessages();
}

function renderChatControls(data) {
    if (chatWelcome) chatWelcome.hidden = true;
    chatHeader.replaceChildren();
    const back = makeButton("Back to chats", "chat-back", "chat-back-button secondary-button");
    back.setAttribute("aria-label", "Back to conversations");
    chatHeader.appendChild(back);
    const title = document.createElement("strong");
    title.className = "chat-header-title";
    title.textContent = activeChat.type === "direct"
        ? (activeChat.peer?.fullName || (activeChat.peerUsername ? `@${activeChat.peerUsername}` : "Conversation"))
        : activeChat.name;
    const identity = document.createElement("div");
    identity.className = "chat-header-identity";
    const avatar = document.createElement("span");
    avatar.className = `conversation-avatar chat-header-avatar${activeChat.type === "group" ? " group-avatar" : ""}`;
    const photoId = activeChat.peer?.photoMediaId || activeChat.peerPhoto || "";
    if (activeChat.type === "direct" && photoId) {
        const image = document.createElement("img");
        image.src = window.hfApiUrl(`/api/social/media/${encodeURIComponent(photoId)}`);
        image.alt = "";
        avatar.appendChild(image);
    } else {
        const name = activeChat.type === "direct"
            ? (activeChat.peer?.fullName || activeChat.peerUsername || "C")
            : (activeChat.name || "G");
        avatar.textContent = name.trim().slice(0, 1).toUpperCase();
    }
    const identityDetails = document.createElement("span");
    identityDetails.className = "chat-header-copy";
    const subtitle = document.createElement("small");
    subtitle.textContent = activeChat.type === "direct"
        ? (activeChat.peerUsername ? `@${activeChat.peerUsername}` : "Private conversation")
        : `${activeChat.membersCount} members`;
    identityDetails.append(title, subtitle);
    identity.append(avatar, identityDetails);
    chatHeader.appendChild(identity);
    if (activeChat.type === "direct") {
        if (data.requestStatus === "pending" && data.requestTargetId === currentUser.id) {
            const accept = makeButton("Accept request", "accept-message-request");
            const reject = makeButton("Decline request", "reject-message-request", "secondary-button");
            chatHeader.append(accept, reject);
            messageForm.hidden = true;
        } else if (data.requestStatus === "pending" && data.messages.length > 0) {
            const notice = document.createElement("p");
            notice.textContent = "One message request has been sent. Wait for the recipient to accept.";
            chatHeader.appendChild(notice);
            messageForm.hidden = true;
        } else {
            messageForm.hidden = false;
            const callActions = document.createElement("div");
            callActions.className = "chat-call-actions";
            const voiceCall = makeButton("", "start-voice-call", "secondary-button");
            voiceCall.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3h3l2 5-2.5 1.5a14 14 0 0 0 5 5L16 12l5 2v3a3 3 0 0 1-3 3C10.3 20 4 13.7 4 6a3 3 0 0 1 3-3Z"/></svg>';
            const videoCall = makeButton("", "start-video-call", "secondary-button");
            videoCall.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="6" width="13" height="12" rx="2"/><path d="m16 10 5-3v10l-5-3z"/></svg>';
            voiceCall.setAttribute("aria-label", "Start voice call");
            videoCall.setAttribute("aria-label", "Start video call");
            callActions.append(voiceCall, videoCall);
            chatHeader.appendChild(callActions);
        }
        const menu = document.createElement("details");
        menu.className = "chat-header-menu";
        const menuToggle = document.createElement("summary");
        menuToggle.setAttribute("aria-label", "Conversation options");
        menuToggle.textContent = "⋮";
        const block = makeButton("Block", "block-chat-user", "secondary-button");
        block.dataset.userId = data.peerId;
        const report = makeButton("Report", "report-chat-user", "secondary-button");
        report.dataset.userId = data.peerId;
        menu.append(menuToggle, block, report);
        chatHeader.appendChild(menu);
    } else {
        messageForm.hidden = false;
        const menu = document.createElement("details");
        menu.className = "chat-header-menu";
        const menuToggle = document.createElement("summary");
        menuToggle.setAttribute("aria-label", "Group options");
        menuToggle.textContent = "⋮";
        const leave = makeButton("Leave group", "leave-group", "secondary-button");
        leave.disabled = !activeChat.isMember;
        menu.append(menuToggle, leave);
        chatHeader.appendChild(menu);
    }
    messageReplyPreview.hidden = !replyToId;
}

chatHeader?.addEventListener("click", async (event) => {
    const action = event.target.closest("[data-action]")?.dataset.action;
    if (!["start-voice-call", "start-video-call"].includes(action)) return;
    if (activeChat?.type !== "direct") return;
    try {
        await window.CineoraCalls.start({
            conversationId: activeChat.id,
            peerName: activeChat.peer?.fullName || activeChat.peer?.username || "Contact",
            mediaType: action === "start-video-call" ? "video" : "audio"
        });
    } catch (error) {
        setStatus(messageStatus, error.message, true);
    }
});

function messagePreviewText(message) {
    if (!message) return "Original message";
    if (message.deletedAt || message.removedAt) return "Deleted message";
    if (message.content?.trim()) return message.content.trim().slice(0, 180);
    if (message.attachmentMimeType?.startsWith("audio/")) {
        return /^voice-message\./i.test(message.attachmentOriginalName || "") ? "Voice message" : "Audio attachment";
    }
    if (message.attachmentMimeType?.startsWith("image/")) return "Photo";
    if (message.attachmentMimeType === "application/pdf") return "PDF attachment";
    if (message.movieTitle) return `Movie: ${message.movieTitle}`;
    if (message.authorizedLink) return "Shared link";
    return "Message";
}

function messageSenderLabel(message) {
    if (!message) return "";
    if (message.senderId === currentUser?.id) return "You";
    if (message.fullName) return message.fullName;
    if (message.username) return `@${message.username}`;
    if (activeChat?.type === "direct" && message.senderId === activeChat.peerId) {
        return activeChat.peer?.fullName || (activeChat.peer?.username ? `@${activeChat.peer.username}` : "Contact");
    }
    return "Message";
}

function setReplyTarget(message) {
    replyTargetMessage = message;
    replyToId = message?.id || null;
    messageReplyPreview.hidden = !message;
    if (!message) {
        messageReplyTitle.textContent = "Replying to message";
        messageReplyText.textContent = "";
        return;
    }
    const sender = message.senderId === currentUser?.id ? "your message" : messageSenderLabel(message);
    messageReplyTitle.textContent = `Replying to ${sender}`;
    let preview = messagePreviewText(message);
    if (message.attachmentMimeType?.startsWith("audio/") && /^voice-message\./i.test(message.attachmentOriginalName || "")) {
        const audio = [...socialChatMessages.querySelectorAll(".message-bubble")]
            .find((bubble) => bubble.dataset.messageId === message.id)
            ?.querySelector("audio.chat-audio-element");
        if (audio && Number.isFinite(audio.duration)) preview += ` · ${formatAudioDuration(audio.duration)}`;
    }
    messageReplyText.textContent = preview;
    messageForm.elements.content.focus();
}

function formatAudioDuration(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
    const whole = Math.floor(seconds);
    return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

function renderAudioMessage(url) {
    const player = document.createElement("div");
    player.className = "chat-audio-message";
    const audio = document.createElement("audio");
    audio.className = "chat-audio-element";
    audio.preload = "metadata";
    audio.src = window.hfApiUrl(url);
    audio.setAttribute("aria-label", "Voice message audio");
    const play = makeButton("Play", "toggle-audio", "chat-audio-play");
    play.setAttribute("aria-label", "Play voice message");
    const details = document.createElement("span");
    details.className = "chat-audio-details";
    const label = document.createElement("strong");
    label.textContent = "Voice message";
    const controls = document.createElement("span");
    controls.className = "chat-audio-controls";
    const elapsed = document.createElement("time");
    elapsed.className = "chat-audio-elapsed";
    elapsed.textContent = "0:00";
    const progress = document.createElement("input");
    progress.type = "range";
    progress.className = "chat-audio-progress";
    progress.min = "0";
    progress.max = "1000";
    progress.value = "0";
    progress.setAttribute("aria-label", "Voice message playback position");
    const duration = document.createElement("time");
    duration.className = "chat-audio-duration";
    duration.textContent = "0:00";
    controls.append(elapsed, progress, duration);
    details.append(label, controls);
    player.append(play, details, audio);
    audio.addEventListener("loadedmetadata", () => {
        duration.textContent = formatAudioDuration(audio.duration);
        progress.disabled = !Number.isFinite(audio.duration) || audio.duration <= 0;
    });
    audio.addEventListener("timeupdate", () => {
        elapsed.textContent = formatAudioDuration(audio.currentTime);
        if (Number.isFinite(audio.duration) && audio.duration > 0 && !progress.matches(":active")) {
            progress.value = String(Math.round(audio.currentTime / audio.duration * 1000));
        }
    });
    audio.addEventListener("play", () => {
        play.textContent = "Pause";
        play.setAttribute("aria-label", "Pause voice message");
    });
    audio.addEventListener("pause", () => {
        play.textContent = "Play";
        play.setAttribute("aria-label", "Play voice message");
    });
    audio.addEventListener("ended", () => {
        audio.currentTime = 0;
        progress.value = "0";
    });
    progress.addEventListener("input", () => {
        if (Number.isFinite(audio.duration) && audio.duration > 0) {
            audio.currentTime = Number(progress.value) / 1000 * audio.duration;
        }
    });
    return player;
}

function renderChatMessage(message, type) {
    const bubble = document.createElement("article");
    bubble.className = `message-bubble${message.senderId === currentUser.id ? " mine" : ""}`;
    bubble.dataset.messageId = message.id;
    if (message.replyToId) {
        const parent = renderedChatMessages.get(message.replyToId);
        const excerpt = parent ? messagePreviewText(parent) : (message.replyContent || "Original message");
        const quote = makeButton(`${parent?.fullName || parent?.username || "Reply"} · ${excerpt}`, "jump-to-message", "chat-quoted-message");
        quote.dataset.targetMessageId = message.replyToId;
        quote.setAttribute("aria-label", `Go to replied message: ${excerpt}`);
        bubble.appendChild(quote);
    } else if (message.replyContent) {
        const quote = document.createElement("small");
        quote.className = "message-meta";
        quote.textContent = `Reply: ${message.replyContent}`;
        bubble.appendChild(quote);
    }
    if (message.deletedAt || message.removedAt) {
        const deleted = document.createElement("p");
        deleted.textContent = "This message was deleted.";
        bubble.appendChild(deleted);
    } else if (message.content) {
        const content = document.createElement("p");
        content.textContent = message.content;
        bubble.appendChild(content);
    }
    if (message.movieId) appendMovieShare(bubble, message.movieId, message.movieTitle, message.posterUrl);
    if (message.authorizedLink) {
        const link = document.createElement("a");
        link.href = message.authorizedLink;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent = "BuÉ—e hanyar fim";
        bubble.appendChild(link);
    }
    if (message.attachmentUrl) {
        const url = safeMediaUrl(message.attachmentUrl);
        if (url) {
            const mimeType = message.attachmentMimeType || "";
            const media = document.createElement(mimeType === "application/pdf" ? "a"
                : mimeType.startsWith("audio/") ? "audio" : "img");
            media.className = "post-attachment";
            if (media.tagName === "A") {
                media.href = window.hfApiUrl(url);
                media.textContent = "BuÉ—e PDF";
                media.target = "_blank";
                media.rel = "noopener noreferrer";
                bubble.appendChild(media);
            } else if (media.tagName === "AUDIO") {
                if (/^voice-message\./i.test(message.attachmentOriginalName || "")) {
                    bubble.appendChild(renderAudioMessage(url));
                } else {
                    media.src = window.hfApiUrl(url);
                    media.controls = true;
                    media.preload = "metadata";
                    media.setAttribute("aria-label", "Audio attachment");
                    media.classList.add("ordinary-audio-attachment");
                    bubble.appendChild(media);
                }
            } else {
                media.src = window.hfApiUrl(url);
                media.alt = "Image attachment";
                media.loading = "lazy";
                bubble.appendChild(media);
            }
        }
    }
    const sentAt = new Date(message.createdAt);
    if (!Number.isNaN(sentAt.getTime())) {
        const time = document.createElement("time");
        time.className = "message-time";
        time.dateTime = message.createdAt;
        time.textContent = sentAt.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
        bubble.appendChild(time);
    }
    if (message.senderId === currentUser.id && type === "direct") {
        const status = document.createElement("small");
        status.className = "message-meta";
        status.textContent = message.readAt ? "Read" : message.deliveredAt ? "Delivered" : "Sent";
        bubble.appendChild(status);
    }
    if (message.reactions?.length) {
        const row = document.createElement("div");
        row.className = "chat-reaction-list";
        for (const reaction of message.reactions) {
            const emoji = CHAT_REACTIONS.find((entry) => entry.value === reaction.reaction)?.emoji || reaction.reaction;
            const item = makeButton(emoji + " " + reaction.count, "react-message", "chat-reaction-chip");
            item.dataset.messageId = message.id;
            item.dataset.messageType = type;
            item.dataset.reaction = reaction.reaction;
            item.disabled = Boolean(message.deletedAt || message.removedAt);
            item.setAttribute("aria-pressed", String(Boolean(reaction.reactedByMe)));
            item.setAttribute("aria-label", emoji + ", " + reaction.count + " reactions" + (reaction.reactedByMe ? ", selected by you" : ""));
            row.appendChild(item);
        }
        bubble.appendChild(row);
    }
    const trigger = makeButton("More", "toggle-message-menu", "chat-message-menu-trigger");
    trigger.setAttribute("aria-label", "Message actions");
    trigger.setAttribute("aria-expanded", "false");
    const actions = document.createElement("div");
    actions.className = "chat-message-action-menu";
    actions.hidden = true;
    actions.setAttribute("role", "group");
    actions.setAttribute("aria-label", "Message actions");
    const reply = makeButton("Reply", "reply-message", "chat-message-action");
    reply.dataset.messageId = message.id;
    actions.appendChild(reply);
    const react = makeButton("React", "toggle-reaction-picker", "chat-message-action");
    react.dataset.messageId = message.id;
    react.disabled = Boolean(message.deletedAt || message.removedAt);
    actions.appendChild(react);
    const copy = makeButton("Copy", "copy-message", "chat-message-action");
    copy.dataset.messageId = message.id;
    actions.appendChild(copy);
    const report = makeButton("Report", "report-message", "chat-message-action");
    report.dataset.messageId = message.id;
    report.dataset.targetType = type === "direct" ? "message" : "group";
    if (type !== "direct") report.dataset.targetId = activeChat.id;
    actions.appendChild(report);
    if (message.senderId === currentUser.id && type === "direct" && !message.deletedAt) {
        const remove = makeButton("Delete", "delete-message", "chat-message-action chat-message-action-danger");
        remove.dataset.messageId = message.id;
        actions.appendChild(remove);
    }
    const picker = document.createElement("div");
    picker.className = "chat-emoji-picker";
    picker.hidden = true;
    picker.setAttribute("role", "group");
    picker.setAttribute("aria-label", "Choose a reaction");
    for (const reaction of CHAT_REACTIONS) {
        const option = makeButton(reaction.emoji, "react-message", "chat-emoji-option");
        option.dataset.messageId = message.id;
        option.dataset.messageType = type;
        option.dataset.reaction = reaction.value;
        option.setAttribute("aria-label", "React " + reaction.emoji);
        picker.appendChild(option);
    }
    actions.appendChild(picker);
    bubble.append(trigger, actions);
    socialChatMessages.appendChild(bubble);
}

async function loadChatMessages() {
    if (!activeChat || !currentUser) return;
    const route = activeChat.type === "direct"
        ? `/api/social/conversations/${encodeURIComponent(activeChat.id)}/messages`
        : `/api/social/groups/${encodeURIComponent(activeChat.id)}/messages`;
    try {
        const data = await socialApi(route);
        if (activeChat.type === "direct") {
            activeChat.peerId = data.peerId;
            activeChat.requestTargetId = data.requestTargetId;
            const peer = await socialApi(`/api/social/conversations`);
            const current = peer.conversations.find((conversation) => conversation.conversationId === activeChat.id);
            activeChat.peerUsername = current?.peer.username;
            if (current) {
                activeChat.peerId = current.peer.id;
                activeChat.peer = current.peer;
            }
        }
        socialChatMessages.replaceChildren();
        renderedChatMessages = new Map(data.messages.map((message) => [message.id, message]));
        renderChatControls(data);
        let previousDate = "";
        for (const message of data.messages) {
            const date = new Date(message.createdAt);
            const dateKey = Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString();
            if (dateKey && dateKey !== previousDate) {
                const separator = document.createElement("div");
                separator.className = "chat-date-separator";
                const label = document.createElement("time");
                label.dateTime = date.toISOString();
                label.textContent = date.toLocaleDateString([], {
                    weekday: "short", month: "short", day: "numeric",
                    year: date.getFullYear() === new Date().getFullYear() ? undefined : "numeric"
                });
                separator.appendChild(label);
                socialChatMessages.appendChild(separator);
                previousDate = dateKey;
            }
            renderChatMessage(message, activeChat.type);
        }
        if (!data.messages.length) {
            const empty = document.createElement("p");
            empty.className = "chat-timeline-empty";
            empty.textContent = "No messages here yet. Send the first message.";
            socialChatMessages.appendChild(empty);
        }
        socialChatMessages.scrollTop = socialChatMessages.scrollHeight;
        setStatus(messageStatus, "");
    } catch (error) {
        setStatus(messageStatus, error.message, true);
    }
}

async function toggleFavorite(movieId, button) {
    const isFavorite = favoriteIds.has(movieId);
    await socialApi(`/api/social/favorites/${encodeURIComponent(movieId)}`, {
        method: isFavorite ? "DELETE" : "POST"
    });
    if (isFavorite) favoriteIds.delete(movieId);
    else favoriteIds.add(movieId);
    button.textContent = isFavorite ? "â™¡ Ajiye a favorites" : "â™¥ An ajiye";
    button.setAttribute("aria-pressed", String(!isFavorite));
    await loadFavoriteIds();
}

document.getElementById("loginForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const status = document.getElementById("loginStatus");
    setStatus(status, "Signing in...");
    try {
        const data = await socialApi("/api/social/login", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(Object.fromEntries(new FormData(form)))
        });
        form.reset();
        switchAuthentication(data.user);
    } catch (error) {
        setStatus(status, error.message, true);
    }
});

document.getElementById("registerForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const status = document.getElementById("registerStatus");
    setStatus(status, t("auth.registering"));
    try {
        const data = await socialApi("/api/social/register", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(Object.fromEntries(new FormData(form)))
        });
        form.reset();
        switchAuthentication(data.user);
    } catch (error) {
        setStatus(status, error.message, true);
    }
});

async function logoutSocialUser() {
    try {
        await socialApi("/api/social/logout", { method: "POST" });
        switchAuthentication(null);
    } catch (error) {
        setStatus(profileStatus, error.message, true);
    }
}
document.getElementById("logoutButton").addEventListener("click", () => { void logoutSocialUser(); });
document.querySelector("[data-action='account-logout']")?.addEventListener("click", () => { void logoutSocialUser(); });

document.getElementById("peopleSearchForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    try {
        await searchPeople(event.currentTarget.elements.q.value.trim(), peopleResults, {
            message: true,
            manage: true
        });
    } catch (error) {
        peopleResults.textContent = error.message;
    }
});

document.getElementById("chatSearchForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const target = document.getElementById("chatPeopleResults");
    try {
        await searchPeople(event.currentTarget.elements.q.value.trim(), target, { follow: false, message: true });
    } catch (error) {
        target.textContent = error.message;
    }
});

peopleResults.addEventListener("click", (event) => { void handleSocialAction(event); });
document.getElementById("chatPeopleResults").addEventListener("click", (event) => { void handleSocialAction(event); });
document.getElementById("publicProfile").addEventListener("click", (event) => { void handleSocialAction(event); });
document.getElementById("profileCounts").addEventListener("click", async (event) => {
    const action = event.target.closest("[data-action]")?.dataset.action;
    if (action === "followers" || action === "following") {
        try { location.hash = "connections"; await loadConnections(action); } catch (error) { setStatus(profileStatus, error.message, true); }
    }
});
document.getElementById("showFollowers").addEventListener("click", () => { void loadConnections("followers"); });
document.getElementById("showFollowing").addEventListener("click", () => { void loadConnections("following"); });

document.querySelectorAll("[data-feed-scope]").forEach((button) => {
    button.addEventListener("click", async () => {
        await loadFeed(button.dataset.feedScope);
    });
});

feedPosts.addEventListener("keydown", event => {
    if (!(["ArrowDown", "ArrowUp", "PageDown", "PageUp"].includes(event.key))) return;
    if (event.target.closest("button, a, input, textarea, select, video, audio, summary")) return;
    const cards = [...feedPosts.querySelectorAll(".community-feed-item")];
    if (!cards.length) return;
    event.preventDefault();
    const current = Math.max(0, cards.findIndex(card => card.classList.contains("is-active")));
    const direction = event.key === "ArrowDown" || event.key === "PageDown" ? 1 : -1;
    cards[Math.max(0, Math.min(cards.length - 1, current + direction))].scrollIntoView({ behavior: "smooth", block: "start" });
});

document.getElementById("postForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    if (form.dataset.publishing === "true") return;
    const attachment = form.elements.attachment.files[0];
    if (attachment && attachment.size > 150 * 1024 * 1024) {
        setStatus(document.getElementById("postStatus"), "This file is larger than the 150 MB upload limit.", true);
        return;
    }
    form.dataset.publishing = "true";
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    setStatus(document.getElementById("postStatus"), "Publishing post...");
    try {
        const data = new FormData(form);
        if (!form.elements.attachment.files.length) data.delete("attachment");
        await publishCommunityPost(data);
        clearComposerAttachment();
        communityComposerDialog.close();
        communityPublishToast.textContent = "Your post was published.";
        window.setTimeout(() => { communityPublishToast.textContent = ""; }, 5000);
        form.reset();
        setStatus(document.getElementById("postStatus"), "An wallafa post É—inka.");
        await loadFeed(currentScope);
        document.getElementById("community").scrollIntoView({ behavior: "smooth" });
    } catch (error) {
        communityPublishProgress.hidden = true;
        setStatus(document.getElementById("postStatus"), error.message, true);
    } finally {
        delete form.dataset.publishing;
        button.disabled = false;
    }
});

let composerAttachmentUrl = null;
function clearComposerAttachment() {
    if (composerAttachmentUrl) URL.revokeObjectURL(composerAttachmentUrl);
    composerAttachmentUrl = null;
    document.getElementById("postAttachment").value = "";
    document.getElementById("postAttachmentPreview").replaceChildren();
}

function publishCommunityPost(data) {
    communityPublishProgress.hidden = false;
    communityPublishProgress.removeAttribute("value");
    return new Promise((resolve, reject) => {
        const request = new XMLHttpRequest();
        request.open("POST", window.hfApiUrl("/api/social/posts"));
        request.withCredentials = true;
        request.upload.addEventListener("progress", event => {
            if (!event.lengthComputable) return;
            communityPublishProgress.value = Math.round(event.loaded / event.total * 100);
            setStatus(document.getElementById("postStatus"), `Uploading and publishing… ${communityPublishProgress.value}%`);
        });
        request.addEventListener("load", () => {
            let result = request.response;
            if (!result || typeof result !== "object") {
                try { result = JSON.parse(request.responseText || "{}"); } catch { result = {}; }
            }
            if (request.status >= 200 && request.status < 300) resolve(result);
            else reject(new Error(result.error || `The post could not be published (${request.status}).`));
        }, { once: true });
        request.addEventListener("error", () => reject(new Error("Network error while publishing. Check your connection and try again.")), { once: true });
        request.addEventListener("abort", () => reject(new Error("Publishing was interrupted. Please try again.")), { once: true });
        request.send(data);
    });
}

document.getElementById("postAttachment")?.addEventListener("change", (event) => {
    const preview = document.getElementById("postAttachmentPreview");
    preview.replaceChildren();
    const file = event.target.files?.[0];
    if (!file) return;
    if (file.size > 150 * 1024 * 1024) {
        event.target.value = "";
        setStatus(document.getElementById("postStatus"), "This file is larger than the 150 MB upload limit.", true);
        return;
    }
    if (composerAttachmentUrl) URL.revokeObjectURL(composerAttachmentUrl);
    composerAttachmentUrl = URL.createObjectURL(file);
    const media = document.createElement(file.type.startsWith("video/") ? "video"
        : file.type.startsWith("audio/") ? "audio" : file.type === "application/pdf" ? "a" : "img");
    media.src = composerAttachmentUrl;
    if (media.tagName === "VIDEO" || media.tagName === "AUDIO") { media.controls = true; if (media.tagName === "VIDEO") media.playsInline = true; }
    else if (media.tagName === "A") { media.href = media.src; media.textContent = `Preview ${file.name}`; }
    else media.alt = `Preview of ${file.name}`;
    const details = document.createElement("div"); details.className = "community-attachment-details";
    const name = document.createElement("strong"); name.textContent = file.name;
    const size = document.createElement("span"); size.textContent = file.size >= 1024 * 1024
        ? `${(file.size / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(file.size / 1024))} KB`;
    const remove = document.createElement("button"); remove.type = "button"; remove.textContent = "Remove attachment";
    remove.addEventListener("click", clearComposerAttachment);
    details.append(name, size, remove); preview.append(media, details);
});

const creatorDialog = document.getElementById("communityCreatorDialog");
const creatorVideo = document.getElementById("creatorLivePreview");
const creatorImage = document.getElementById("creatorPhotoPreview");
const creatorCanvas = document.getElementById("creatorFrameCanvas");
let creatorStream = null;
let creatorAnimationFrame = 0;
let creatorRecorder = null;
let creatorChunks = [];
let creatorSourceUrl = null;
let creatorFile = null;
let creatorMode = "";
let creatorRecording = false;
let creatorMuted = false;
let creatorShowingOriginal = false;
let creatorDiscardRecording = false;
let creatorFacingMode = "user";
let creatorTimerSeconds = 0;
let creatorFlashOn = false;

function creatorFilterString() {
    const amount = Number(document.getElementById("creatorFilterStrength").value) / 100;
    const brightness = 1 + (Number(document.getElementById("creatorBrightness").value) - 100) / 100;
    const contrast = 1 + (Number(document.getElementById("creatorContrast").value) - 100) / 100;
    const preset = document.getElementById("creatorFilter").value;
    const values = {
        none: [0, 1], soft: [0.04, 1.08], warm: [0.25, 1.16], cinematic: [0, 0.86],
        cool: [0, 0.96], vintage: [0.32, 0.9], vivid: [0, 1.4], mono: [0, 1]
    }[preset] || [0, 1];
    const grayscale = preset === "mono" ? amount : 0;
    const sepia = values[0] * amount;
    const saturation = 1 + (values[1] - 1) * amount;
    const smoothing = Number(document.getElementById("creatorSmoothing").value) / 100;
    const blur = Math.min(1.2, smoothing * 1.2);
    return `brightness(${brightness}) contrast(${contrast}) saturate(${saturation}) sepia(${sepia}) grayscale(${grayscale}) blur(${blur}px)`;
}

function applyCreatorPreviewFilter() {
    const filter = creatorShowingOriginal ? "none" : creatorFilterString();
    creatorVideo.style.filter = filter;
    creatorImage.style.filter = filter;
}

function stopCreatorStream() {
    if (creatorAnimationFrame) cancelAnimationFrame(creatorAnimationFrame);
    creatorAnimationFrame = 0;
    creatorStream?.getTracks().forEach(track => track.stop());
    creatorStream = null;
    creatorVideo.srcObject = null;
}

function drawCreatorFrames() {
    creatorAnimationFrame = 0;
    const video = creatorVideo;
    if (!video.videoWidth || !video.videoHeight) {
        creatorAnimationFrame = requestAnimationFrame(drawCreatorFrames);
        return;
    }
    if (creatorCanvas.width !== video.videoWidth || creatorCanvas.height !== video.videoHeight) {
        creatorCanvas.width = video.videoWidth;
        creatorCanvas.height = video.videoHeight;
    }
    const context = creatorCanvas.getContext("2d");
    context.filter = creatorFilterString();
    context.drawImage(video, 0, 0, creatorCanvas.width, creatorCanvas.height);
    creatorAnimationFrame = requestAnimationFrame(drawCreatorFrames);
}

function startCreatorFrameLoop() {
    if (!creatorAnimationFrame) creatorAnimationFrame = requestAnimationFrame(drawCreatorFrames);
}

function showCreatorEditor(mode) {
    creatorMode = mode;
    creatorFile = null;
    document.getElementById("creatorChoices").hidden = true;
    document.getElementById("creatorEditor").hidden = false;
    document.getElementById("creatorPreviewEmpty").hidden = true;
    document.getElementById("creatorStatus").textContent = "Choose a real color look and adjust its strength. Face-aware effects are not available in this browser build.";
    document.getElementById("creatorCameraStatus").textContent = "Starting camera…";
    document.getElementById("creatorRecordButton").hidden = mode !== "video";
    document.getElementById("creatorCaptureButton").hidden = mode !== "photo";
    document.getElementById("creatorMuteButton").hidden = mode !== "video";
    document.getElementById("creatorContinueButton").disabled = true;
    creatorVideo.hidden = true;
    creatorImage.hidden = true;
}

function resetCreatorStudio() {
    if (creatorRecorder?.state === "recording") { creatorDiscardRecording = true; creatorRecorder.stop(); }
    creatorRecorder = null;
    creatorRecording = false;
    stopCreatorStream();
    if (creatorSourceUrl) URL.revokeObjectURL(creatorSourceUrl);
    creatorSourceUrl = null;
    creatorFile = null;
    creatorVideo.pause();
    creatorVideo.removeAttribute("src");
    creatorVideo.load();
    creatorImage.removeAttribute("src");
    creatorDialog.close();
    document.getElementById("creatorChoices").hidden = false;
    document.getElementById("creatorEditor").hidden = true;
    document.getElementById("creatorPreviewEmpty").hidden = false;
    document.getElementById("creatorGalleryInput").value = "";
    creatorTimerSeconds = 0;
    creatorFlashOn = false;
}

document.querySelector(".bottom-nav")?.addEventListener("click", event => {
    if (!event.target.closest("[data-open-creator]")) return;
    if (location.hash !== "#community") location.hash = "community";
    document.getElementById("community").scrollIntoView({ behavior: "smooth" });
    window.setTimeout(() => {
        if (!creatorDialog.open) creatorDialog.showModal();
        document.querySelector('[data-creator-mode="video"]')?.click();
    }, 80);
});
document.querySelectorAll("[data-close-creator]").forEach(button => button.addEventListener("click", resetCreatorStudio));
creatorDialog.addEventListener("click", event => { if (event.target === creatorDialog) resetCreatorStudio(); });
creatorDialog.addEventListener("close", () => { resetCreatorStudio(); });
document.getElementById("creatorBeforeAfterButton").addEventListener("click", event => {
    creatorShowingOriginal = !creatorShowingOriginal;
    event.currentTarget.textContent = creatorShowingOriginal ? "Show effects" : "Show original";
    applyCreatorPreviewFilter();
});
document.getElementById("creatorMuteButton").addEventListener("click", event => {
    creatorMuted = !creatorMuted;
    creatorVideo.muted = creatorMuted || (creatorMode === "video" && creatorVideo.srcObject === creatorStream);
    event.currentTarget.textContent = `Original sound: ${creatorMuted ? "off" : "on"}`;
    event.currentTarget.setAttribute("aria-pressed", String(!creatorMuted));
    if (creatorStream) document.getElementById("creatorCameraStatus").textContent = creatorMuted
        ? "The microphone will not be included in the recording."
        : "Original camera sound will be included in the recording.";
});
document.getElementById("creatorUploadButton").addEventListener("click", () => {
    creatorMode = "gallery";
    stopCreatorStream();
    document.getElementById("creatorRecordButton").hidden = true;
    document.getElementById("creatorCaptureButton").hidden = true;
    document.getElementById("creatorMuteButton").hidden = true;
    document.getElementById("creatorCameraStatus").textContent = "Choose a photo or video from this device.";
    document.getElementById("creatorGalleryInput").click();
});
document.getElementById("creatorTextPostButton").addEventListener("click", () => {
    resetCreatorStudio();
    communityComposerDialog.showModal();
    document.getElementById("communityPostCaption").focus();
});
document.getElementById("creatorVideoModeButton").addEventListener("click", event => {
    creatorMode = "video";
    document.getElementById("creatorRecordButton").hidden = false;
    document.getElementById("creatorCaptureButton").hidden = true;
    document.getElementById("creatorMuteButton").hidden = false;
    document.getElementById("creatorVideoModeButton").classList.add("is-active");
    document.getElementById("creatorVideoModeButton").setAttribute("aria-pressed", "true");
    document.getElementById("creatorPhotoModeButton").classList.remove("is-active");
    document.getElementById("creatorPhotoModeButton").setAttribute("aria-pressed", "false");
    event.currentTarget.blur();
});
document.getElementById("creatorPhotoModeButton").addEventListener("click", event => {
    creatorMode = "photo";
    document.getElementById("creatorRecordButton").hidden = true;
    document.getElementById("creatorCaptureButton").hidden = false;
    document.getElementById("creatorMuteButton").hidden = true;
    document.getElementById("creatorVideoModeButton").classList.remove("is-active");
    document.getElementById("creatorVideoModeButton").setAttribute("aria-pressed", "false");
    document.getElementById("creatorPhotoModeButton").classList.add("is-active");
    document.getElementById("creatorPhotoModeButton").setAttribute("aria-pressed", "true");
    document.getElementById("creatorCameraStatus").textContent = "Photo mode";
    event.currentTarget.blur();
});
document.getElementById("creatorFlipButton").addEventListener("click", async () => {
    if (!navigator.mediaDevices?.getUserMedia) return;
    const nextFacing = creatorFacingMode === "user" ? "environment" : "user";
    try {
        const nextStream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: nextFacing } }, audio: creatorMode === "video" && !creatorMuted
        });
        const previousStream = creatorStream;
        creatorFacingMode = nextFacing;
        creatorStream = nextStream;
        creatorVideo.srcObject = nextStream;
        previousStream?.getTracks().forEach(track => track.stop());
        await creatorVideo.play();
        startCreatorFrameLoop();
        document.getElementById("creatorCameraStatus").textContent = nextFacing === "user" ? "Front camera" : "Back camera";
    } catch (error) {
        document.getElementById("creatorCameraStatus").textContent = error.name === "NotAllowedError"
            ? "Allow camera access to switch cameras." : "The other camera is unavailable on this device.";
    }
});
document.getElementById("creatorBeautyButton").addEventListener("click", () => {
    document.getElementById("creatorFilter").value = "soft";
    document.getElementById("creatorSmoothing").value = "10";
    applyCreatorPreviewFilter();
    document.getElementById("creatorCameraStatus").textContent = "Soft beauty look applied.";
});
document.getElementById("creatorFiltersButton").addEventListener("click", () => {
    const panel = document.getElementById("creatorEffectsPanel");
    panel.hidden = false;
    document.getElementById("creatorEffectsToggle").setAttribute("aria-expanded", "true");
    document.getElementById("creatorFilter").focus();
});
document.getElementById("creatorEffectsToggle").addEventListener("click", event => {
    const panel = document.getElementById("creatorEffectsPanel");
    panel.hidden = !panel.hidden;
    event.currentTarget.textContent = panel.hidden ? "Show" : "Hide";
    event.currentTarget.setAttribute("aria-expanded", String(!panel.hidden));
});
document.getElementById("creatorTimerButton").addEventListener("click", event => {
    creatorTimerSeconds = creatorTimerSeconds === 0 ? 3 : creatorTimerSeconds === 3 ? 10 : 0;
    event.currentTarget.setAttribute("aria-pressed", String(creatorTimerSeconds > 0));
    event.currentTarget.querySelector("small").textContent = creatorTimerSeconds ? `Timer ${creatorTimerSeconds}s` : "Timer off";
});
document.getElementById("creatorFlashButton").addEventListener("click", async event => {
    const track = creatorStream?.getVideoTracks()[0];
    if (!track?.getCapabilities?.().torch) {
        document.getElementById("creatorCameraStatus").textContent = "Flash is not available on this camera.";
        return;
    }
    creatorFlashOn = !creatorFlashOn;
    try {
        await track.applyConstraints({ advanced: [{ torch: creatorFlashOn }] });
        event.currentTarget.setAttribute("aria-pressed", String(creatorFlashOn));
        event.currentTarget.querySelector("small").textContent = creatorFlashOn ? "Flash on" : "Flash off";
    } catch {
        creatorFlashOn = false;
        document.getElementById("creatorCameraStatus").textContent = "This camera could not turn on its flash.";
    }
});
document.getElementById("creatorFilter").addEventListener("change", applyCreatorPreviewFilter);
for (const id of ["creatorFilterStrength", "creatorBrightness", "creatorContrast", "creatorSmoothing"]) {
    document.getElementById(id).addEventListener("input", applyCreatorPreviewFilter);
}
document.getElementById("creatorResetButton").addEventListener("click", () => {
    document.getElementById("creatorFilter").value = "none";
    document.getElementById("creatorFilterStrength").value = "100";
    document.getElementById("creatorBrightness").value = "100";
    document.getElementById("creatorContrast").value = "100";
    document.getElementById("creatorSmoothing").value = "0";
    creatorShowingOriginal = false;
    document.getElementById("creatorBeforeAfterButton").textContent = "Show original";
    applyCreatorPreviewFilter();
});
document.querySelectorAll("[data-creator-mode]").forEach(button => button.addEventListener("click", async () => {
    const mode = button.dataset.creatorMode;
    if (mode === "text") {
        resetCreatorStudio();
        communityComposerDialog.showModal();
        document.getElementById("communityPostCaption").focus();
        return;
    }
    showCreatorEditor(mode);
    if (mode === "gallery") { document.getElementById("creatorGalleryInput").click(); return; }
    if (!navigator.mediaDevices?.getUserMedia) {
        document.getElementById("creatorStatus").textContent = "Live camera is unavailable here. Use Upload from gallery; camera access needs HTTPS or localhost and device support.";
        document.getElementById("creatorCameraStatus").textContent = "Camera unavailable · use Upload";
        return;
    }
    try {
        creatorStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: creatorFacingMode } }, audio: mode === "video" && !creatorMuted });
        creatorVideo.srcObject = creatorStream;
        creatorVideo.hidden = false;
        creatorVideo.controls = false;
        applyCreatorPreviewFilter();
        void creatorVideo.play();
        startCreatorFrameLoop();
        document.getElementById("creatorCameraStatus").textContent = creatorFacingMode === "user" ? "Front camera ready" : "Back camera ready";
        if (mode === "video" && (!window.MediaRecorder || !creatorCanvas.captureStream)) {
            document.getElementById("creatorStatus").textContent = "This device can preview the camera, but filtered recording is unsupported. Try Upload from gallery or record with the device camera.";
        }
    } catch (error) {
        document.getElementById("creatorCameraStatus").textContent = error.name === "NotAllowedError" ? "Camera permission denied · use Upload" : "Camera unavailable · use Upload";
        document.getElementById("creatorStatus").textContent = error.name === "NotAllowedError"
            ? "Camera permission was denied. Allow camera access in the browser or choose media from the gallery."
            : "Camera is unavailable. Use Upload from gallery or check camera permissions.";
    }
}));
document.getElementById("creatorGalleryInput").addEventListener("change", event => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/") && !file.type.startsWith("video/")) {
        document.getElementById("creatorStatus").textContent = "Choose an image or video file."; return;
    }
    creatorFile = file;
    if (creatorSourceUrl) URL.revokeObjectURL(creatorSourceUrl);
    creatorSourceUrl = URL.createObjectURL(file);
    document.getElementById("creatorPreviewEmpty").hidden = true;
    if (file.type.startsWith("video/")) {
        creatorVideo.hidden = false;
        creatorVideo.controls = true;
        creatorVideo.muted = true;
        creatorVideo.src = creatorSourceUrl;
        creatorVideo.onloadedmetadata = () => {
            document.getElementById("creatorContinueButton").disabled = false;
            document.getElementById("creatorStatus").textContent = "Video preview ready. Color effects and sound export depend on browser capture support.";
        };
    } else {
        creatorImage.hidden = false;
        creatorImage.src = creatorSourceUrl;
        document.getElementById("creatorContinueButton").disabled = false;
        document.getElementById("creatorStatus").textContent = "Photo ready. Selected color and tone adjustments will be applied to the uploaded copy.";
    }
    applyCreatorPreviewFilter();
});

function creatorCanvasBlob(type = "image/jpeg", quality = 0.92) {
    return new Promise((resolve, reject) => creatorCanvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("Could not export this preview.")), type, quality));
}

document.getElementById("creatorCaptureButton").addEventListener("click", async () => {
    try {
        if (creatorTimerSeconds) {
            const status = document.getElementById("creatorStatus");
            const captureButton = document.getElementById("creatorCaptureButton");
            captureButton.disabled = true;
            for (let remaining = creatorTimerSeconds; remaining > 0; remaining--) {
                status.textContent = `Photo in ${remaining}…`;
                await new Promise(resolve => window.setTimeout(resolve, 1000));
            }
            captureButton.disabled = false;
        }
        if (!creatorVideo.videoWidth) throw new Error("Wait for the camera preview before taking a photo.");
        startCreatorFrameLoop();
        const blob = await creatorCanvasBlob();
        creatorFile = new File([blob], `cineora-photo-${Date.now()}.jpg`, { type: "image/jpeg" });
        creatorSourceUrl && URL.revokeObjectURL(creatorSourceUrl);
        creatorSourceUrl = URL.createObjectURL(creatorFile);
        creatorImage.src = creatorSourceUrl; creatorImage.hidden = false;
        document.getElementById("creatorContinueButton").disabled = false;
        document.getElementById("creatorStatus").textContent = "Photo captured with the selected color and tone effects.";
        stopCreatorStream(); creatorVideo.hidden = true;
    } catch (error) { document.getElementById("creatorStatus").textContent = error.message; }
});

document.getElementById("creatorRecordButton").addEventListener("click", async () => {
    const status = document.getElementById("creatorStatus");
    if (creatorRecording) { creatorRecorder?.stop(); return; }
    if (creatorTimerSeconds) {
        const recordButton = document.getElementById("creatorRecordButton");
        recordButton.disabled = true;
        for (let remaining = creatorTimerSeconds; remaining > 0; remaining--) {
            status.textContent = `Recording starts in ${remaining}…`;
            await new Promise(resolve => window.setTimeout(resolve, 1000));
        }
        recordButton.disabled = false;
    }
    try {
        if (!creatorStream || !creatorCanvas.captureStream || !window.MediaRecorder) throw new Error("Filtered camera recording is unsupported on this device.");
        const output = creatorCanvas.captureStream(30);
        if (!creatorMuted) creatorStream.getAudioTracks().forEach(track => output.addTrack(track.clone()));
        const mimeType = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"]
            .find(type => MediaRecorder.isTypeSupported(type));
        creatorChunks = [];
        creatorRecorder = new MediaRecorder(output, mimeType ? { mimeType } : undefined);
        creatorRecorder.addEventListener("dataavailable", event => { if (event.data.size) creatorChunks.push(event.data); });
        creatorRecorder.addEventListener("stop", () => {
            output.getTracks().forEach(track => track.stop());
            if (creatorDiscardRecording) { creatorDiscardRecording = false; return; }
            const blob = new Blob(creatorChunks, { type: creatorRecorder.mimeType || "video/webm" });
            creatorFile = new File([blob], `cineora-video-${Date.now()}.webm`, { type: blob.type });
            creatorVideo.pause(); creatorVideo.srcObject = null;
            stopCreatorStream();
            if (creatorSourceUrl) URL.revokeObjectURL(creatorSourceUrl);
            creatorSourceUrl = URL.createObjectURL(creatorFile);
            creatorVideo.src = creatorSourceUrl; creatorVideo.controls = true; creatorVideo.muted = true;
            creatorVideo.hidden = false; void creatorVideo.play();
            document.getElementById("creatorContinueButton").disabled = !blob.size;
            document.getElementById("creatorRecordButton").textContent = "Record again";
            status.textContent = blob.size ? "Recording ready with the selected color effects. Preview it, then continue to publish." : "Recording was empty. Try again.";
            creatorRecording = false;
        });
        creatorRecorder.start(250);
        creatorRecording = true;
        document.getElementById("creatorRecordButton").textContent = "Stop recording";
        status.textContent = "Recording… tap Stop recording when finished.";
    } catch (error) { status.textContent = `${error.message} You can upload a clip from the gallery instead.`; }
});

document.getElementById("creatorContinueButton").addEventListener("click", async () => {
    if (!creatorFile) return;
    const input = document.getElementById("postAttachment");
    const continueButton = document.getElementById("creatorContinueButton");
    try {
        continueButton.disabled = true;
        if (creatorFile.type.startsWith("image/") && creatorMode === "gallery") {
            const bitmap = await createImageBitmap(creatorFile);
            creatorCanvas.width = bitmap.width; creatorCanvas.height = bitmap.height;
            const context = creatorCanvas.getContext("2d"); context.filter = creatorFilterString();
            context.drawImage(bitmap, 0, 0); bitmap.close();
            const blob = await creatorCanvasBlob();
            creatorFile = new File([blob], `cineora-photo-${Date.now()}.jpg`, { type: "image/jpeg" });
        } else if (creatorFile.type.startsWith("video/") && creatorMode === "gallery") {
            const capture = creatorVideo.captureStream || creatorVideo.mozCaptureStream;
            if (capture && window.MediaRecorder && creatorCanvas.captureStream) {
                const sourceStream = capture.call(creatorVideo);
                const output = creatorCanvas.captureStream(30);
                sourceStream.getAudioTracks().forEach(track => output.addTrack(track));
                const mimeType = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"]
                    .find(type => MediaRecorder.isTypeSupported(type));
                const chunks = [];
                const recorder = new MediaRecorder(output, mimeType ? { mimeType } : undefined);
                recorder.addEventListener("dataavailable", event => { if (event.data.size) chunks.push(event.data); });
                const finished = new Promise((resolve, reject) => {
                    recorder.addEventListener("stop", () => resolve(new Blob(chunks, { type: recorder.mimeType || "video/webm" })), { once: true });
                    recorder.addEventListener("error", () => reject(new Error("The browser could not render the filtered video.")), { once: true });
                });
                creatorVideo.muted = creatorMuted;
                creatorVideo.currentTime = 0;
                await creatorVideo.play();
                startCreatorFrameLoop(); recorder.start(250);
                await new Promise(resolve => creatorVideo.addEventListener("ended", resolve, { once: true }));
                recorder.stop(); output.getTracks().forEach(track => track.stop());
                const blob = await finished;
                creatorVideo.pause(); creatorVideo.muted = true;
                if (blob.size) creatorFile = new File([blob], `cineora-video-${Date.now()}.webm`, { type: blob.type });
            } else {
                document.getElementById("creatorStatus").textContent = "Filtered video export is unsupported here. The original video will be kept, with the preview-only look.";
            }
        }
        const transfer = new DataTransfer(); transfer.items.add(creatorFile); input.files = transfer.files;
        input.dispatchEvent(new Event("change", { bubbles: true }));
        resetCreatorStudio();
        communityPublishToast.textContent = "Preview your caption and media before publishing.";
        communityComposerDialog.showModal();
        document.getElementById("communityPostCaption").focus();
    } catch {
        document.getElementById("creatorStatus").textContent = "This browser could not pass the media to the publisher. Choose a file in the post composer instead.";
        continueButton.disabled = false;
    }
});

document.querySelectorAll("[data-open-post-composer]").forEach(button => button.addEventListener("click", () => {
    document.querySelector(".community-more-menu")?.removeAttribute("open");
    document.querySelector("[data-open-creator]")?.click();
}));
document.getElementById("closeCommunityComposer").addEventListener("click", () => communityComposerDialog.close());
document.querySelector("[data-close-post-composer]").addEventListener("click", () => communityComposerDialog.close());
communityComposerDialog.addEventListener("click", event => {
    if (event.target === communityComposerDialog) communityComposerDialog.close();
});
document.getElementById("postMovieSearch").addEventListener("input", event => {
    document.getElementById("postMovieSelect").value = "";
    renderComposerMovieSearch(event.target.value);
});
document.getElementById("postMovieResults").addEventListener("click", event => {
    const option = event.target.closest("[data-movie-id]");
    if (!option) return;
    document.getElementById("postMovieSelect").value = option.dataset.movieId;
    renderComposerMovieSearch("");
    document.getElementById("clearPostMovie").focus();
});
document.getElementById("clearPostMovie").addEventListener("click", () => {
    document.getElementById("postMovieSelect").value = "";
    document.getElementById("postMovieSearch").value = "";
    renderComposerMovieSearch("");
    document.getElementById("postMovieSearch").focus();
});
document.addEventListener("click", event => {
    if (!event.target.closest(".community-movie-picker")) document.getElementById("postMovieResults").hidden = true;
});
const communityUploadDropzone = document.getElementById("communityUploadDropzone");
communityUploadDropzone.addEventListener("click", event => {
    if (event.target.closest("button") || event.target.id === "postAttachment" || event.target.id === "communityCameraInput") return;
    document.getElementById("postAttachment").click();
});
communityUploadDropzone.addEventListener("keydown", event => {
    if (event.target !== communityUploadDropzone || !["Enter", " "].includes(event.key)) return;
    event.preventDefault(); document.getElementById("postAttachment").click();
});
document.getElementById("communityChooseMedia").addEventListener("click", () => document.getElementById("postAttachment").click());
document.getElementById("communityRecordVideo").addEventListener("click", () => document.getElementById("communityCameraInput").click());
document.getElementById("communityCameraInput").addEventListener("change", event => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
        const transfer = new DataTransfer(); transfer.items.add(file);
        const attachment = document.getElementById("postAttachment");
        attachment.files = transfer.files;
        attachment.dispatchEvent(new Event("change", { bubbles: true }));
        event.target.value = "";
    } catch {
        setStatus(document.getElementById("postStatus"), "This browser could not transfer the camera video. Choose a video file instead.", true);
    }
});
for (const name of ["dragenter", "dragover"]) communityUploadDropzone.addEventListener(name, event => {
    event.preventDefault(); communityUploadDropzone.classList.add("is-dragging");
});
for (const name of ["dragleave", "drop"]) communityUploadDropzone.addEventListener(name, event => {
    event.preventDefault(); communityUploadDropzone.classList.remove("is-dragging");
});
communityUploadDropzone.addEventListener("drop", event => {
    const file = event.dataTransfer?.files?.[0];
    if (!file) return;
    try {
        const transfer = new DataTransfer(); transfer.items.add(file);
        document.getElementById("postAttachment").files = transfer.files;
        document.getElementById("postAttachment").dispatchEvent(new Event("change", { bubbles: true }));
    } catch { setStatus(document.getElementById("postStatus"), "Use Choose file to attach media in this browser.", true); }
});
document.getElementById("refreshCreatorDashboard")?.addEventListener("click", () => { void loadCreatorDashboard(); });

feedPosts.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    const { action, postId, userId } = button.dataset;
    try {
        if (action === "retry-feed") {
            await loadFeed(currentScope);
            return;
        }
        if (action === "view-user") {
            await openUserProfile(button.dataset.username);
            location.hash = "profile";
            return;
        }
        if (action === "like-post") {
            const result = await socialApi(`/api/social/posts/${encodeURIComponent(postId)}/like`, { method: "POST" });
            const card = button.closest(".community-feed-item");
            const wasLiked = button.getAttribute("aria-pressed") === "true";
            const liked = typeof result.liked === "boolean" ? result.liked : !wasLiked;
            button.setAttribute("aria-pressed", String(liked));
            button.setAttribute("aria-label", liked ? "Unlike post" : "Like post");
            button.title = liked ? "Unlike post" : "Like post";
            updateCommunityActionIcon(button, "like-post");
            const count = card.querySelector('[data-count-for="like-post"]');
            const nextCount = Number(count.textContent.replace(/[^0-9]/g, "")) + (liked ? 1 : -1);
            count.textContent = Math.max(0, nextCount).toLocaleString();
            const summary = card.querySelector(".community-engagement-summary");
            if (summary) summary.textContent = `${card.querySelector(".community-view-count").textContent} · ${count.textContent} likes · ${card.querySelector('[data-count-for="toggle-comments"]').textContent} comments`;
        } else if (action === "toggle-comments") {
            document.getElementById("communityCommentsTitle").textContent = `Comments · ${button.closest(".community-action-item").querySelector(".community-action-count").textContent}`;
            communityCommentList.replaceChildren();
            const loading = document.createElement("p"); loading.className = "community-comments-loading";
            loading.setAttribute("role", "status"); loading.textContent = "Loading comments…"; communityCommentList.appendChild(loading);
            communityCommentsDialog.showModal();
            await loadComments(postId, communityCommentList);
        } else if (action === "repost-post") {
            document.getElementById("communityRepostId").value = postId;
            document.getElementById("communityRepostNote").value = "";
            setStatus(document.getElementById("communityRepostStatus"), "");
            communityRepostDialog.showModal();
            document.getElementById("communityRepostNote").focus();
        } else if (action === "external-share") {
            await shareCommunityPost(postId);
        } else if (action === "toggle-sound") {
            const video = button.closest(".community-feed-item")?.querySelector("video.community-post-video");
            if (!video) throw new Error("Sound controls are available on video posts.");
            video.muted = !video.muted;
            button.setAttribute("aria-pressed", String(!video.muted));
            button.setAttribute("aria-label", video.muted ? "Turn video sound on" : "Mute video");
            button.title = video.muted ? "Turn video sound on" : "Mute video";
            if (!video.muted) await video.play().catch(() => {});
        } else if (action === "save-post") {
            const saved = setCommunityPostSaved(postId, button.getAttribute("aria-pressed") !== "true");
            button.setAttribute("aria-pressed", String(saved));
            const label = saved ? "Remove saved post" : "Save post";
            button.setAttribute("aria-label", label);
            button.title = label;
            updateCommunityActionIcon(button, "save-post");
            communityPublishToast.textContent = saved ? "Post saved on this device." : "Post removed from saved posts.";
            window.setTimeout(() => { communityPublishToast.textContent = ""; }, 3500);
        } else if (action === "report-post") {
            reportPrompt("post", postId);
        } else if (action === "follow-author") {
            const isFollowing = button.getAttribute("aria-pressed") === "true";
            const result = await socialApi(`/api/social/users/${encodeURIComponent(userId)}/follow`, { method: isFollowing ? "DELETE" : "POST" });
            const pending = result.status === "requested";
            const following = result.status === "following" ? true : result.status === "unfollowed" ? false : isFollowing;
            for (const followButton of feedPosts.querySelectorAll(`[data-action="follow-author"][data-user-id="${CSS.escape(userId)}"]`)) {
                followButton.setAttribute("aria-pressed", String(following));
                if (followButton.classList.contains("community-follow-cta")) followButton.textContent = pending ? "Requested" : following ? "Following" : "Follow";
                else {
                    const followIcon = followButton.querySelector(".community-action-icon");
                    if (followIcon) followIcon.textContent = pending ? "·" : following ? "✓" : "+";
                    else followButton.textContent = pending ? "·" : following ? "✓" : "+";
                    followButton.setAttribute("aria-label", pending ? "Follow request sent" : following ? "Unfollow creator" : "Follow creator");
                    followButton.title = pending ? "Follow request sent" : following ? "Unfollow creator" : "Follow creator";
                }
            }
        } else if (action === "edit-post") {
            const current = button.closest(".community-feed-item")?.querySelector(".post-content")?.textContent || "";
            const content = window.prompt("Edit your caption", current);
            if (content === null) return;
            const data = new FormData(); data.append("content", content);
            await socialApi(`/api/social/posts/${encodeURIComponent(postId)}`, { method: "PATCH", body: data });
            await loadFeed(currentScope); await loadCreatorDashboard();
        } else if (action === "delete-post") {
            const undoingRepost = button.closest(".community-feed-item")?.dataset.postType === "repost";
            if (!window.confirm(undoingRepost ? "Undo your repost?" : "Delete this post?")) return;
            await socialApi(`/api/social/posts/${encodeURIComponent(postId)}`, { method: "DELETE" });
            await loadFeed(currentScope); await loadCreatorDashboard();
        } else if (action === "review-movie") {
            openReview(button.dataset.movieId);
        } else if (action === "reply-comment") {
            const area = button.closest(".comments");
            const input = area.querySelector(".comment-form input");
            input.placeholder = "Reply to comment...";
            input.dataset.parentId = button.dataset.commentId;
            input.focus();
        }
    } catch (error) {
        if (action === "toggle-comments") {
            communityCommentList.textContent = `Comments are unavailable: ${error.message}`;
        } else if (action === "repost-post") {
            setStatus(document.getElementById("communityRepostStatus"), error.message, true);
        } else window.alert(error.message);
    }
});

communityCommentList.addEventListener("click", event => {
    const emojiButton = event.target.closest('[data-action="quick-comment-emoji"]');
    if (emojiButton) {
        const form = communityCommentList.querySelector(".comment-form");
        const input = form?.elements.content;
        if (!form || !input) return;
        delete input.dataset.parentId;
        input.value = emojiButton.dataset.emoji || "❤️";
        form.requestSubmit();
        return;
    }
    const button = event.target.closest('[data-action="reply-comment"]');
    if (!button) return;
    const input = communityCommentList.querySelector(".comment-form input");
    if (!input) return;
    input.placeholder = "Reply to comment...";
    input.dataset.parentId = button.dataset.commentId;
    input.focus();
});

communityCommentList.addEventListener("submit", async (event) => {
    const form = event.target.closest(".comment-form");
    if (!form) return;
    event.preventDefault();
    const input = form.elements.content;
    try {
        await socialApi(`/api/social/posts/${encodeURIComponent(form.dataset.postId)}/comments`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                content: input.value.trim(),
                parentId: input.dataset.parentId || null
            })
        });
        input.value = "";
        delete input.dataset.parentId;
        input.placeholder = "Write a comment...";
        await loadComments(form.dataset.postId, communityCommentList);
        const count = feedPosts.querySelector(`[data-post-id="${CSS.escape(form.dataset.postId)}"] [data-count-for="toggle-comments"]`);
        if (count) {
            const next = Number(count.textContent.replace(/[^0-9]/g, "")) + 1;
            count.textContent = next.toLocaleString();
            const card = count.closest(".community-feed-item");
            const summary = card?.querySelector(".community-engagement-summary");
            if (summary) summary.textContent = `${card.querySelector(".community-view-count").textContent} · ${card.querySelector('[data-count-for="like-post"]').textContent} likes · ${count.textContent} comments`;
        }
    } catch (error) {
        window.alert(error.message);
    }
});

async function shareCommunityPost(postId) {
    const url = new URL(window.location.href);
    url.searchParams.set("post", postId);
    url.hash = "community";
    try {
        if (navigator.share) {
            await navigator.share({ title: "CINEORA Community post", url: url.toString() });
            return;
        }
        if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(url.toString());
            window.alert("Post link copied.");
            return;
        }
        window.prompt("Copy this post link", url.toString());
    } catch (error) {
        if (error.name !== "AbortError") window.alert("Could not share this post right now.");
    }
}

document.getElementById("closeCommunityComments").addEventListener("click", () => communityCommentsDialog.close());
communityCommentsDialog.addEventListener("click", event => {
    if (event.target === communityCommentsDialog) communityCommentsDialog.close();
});
document.getElementById("closeCommunityRepost").addEventListener("click", () => communityRepostDialog.close());
communityRepostDialog.addEventListener("click", event => {
    if (event.target === communityRepostDialog) communityRepostDialog.close();
});
document.getElementById("communityRepostForm").addEventListener("submit", async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const submit = form.querySelector('[type="submit"]');
    submit.disabled = true;
    try {
        await socialApi(`/api/social/posts/${encodeURIComponent(form.elements.postId.value)}/share`, {
            method: "POST", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ content: form.elements.content.value.trim() })
        });
        communityRepostDialog.close();
        await loadFeed(currentScope);
    } catch (error) {
        setStatus(document.getElementById("communityRepostStatus"), error.message, true);
    } finally { submit.disabled = false; }
});

document.getElementById("profileForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    setStatus(profileStatus, "Saving settings...");
    try {
        const values = {
            fullName: form.elements.fullName.value.trim(),
            bio: form.elements.bio.value.trim(),
            isPrivate: form.elements.isPrivate.checked,
            messagePolicy: form.elements.messagePolicy.value
        };
        const data = await socialApi("/api/social/profile", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(values)
        });
        currentUser = data.profile;
        if (form.elements.photo.files[0]) {
            const photoData = new FormData();
            photoData.append("photo", form.elements.photo.files[0]);
            await socialApi("/api/social/profile/photo", { method: "POST", body: photoData });
        }
        const me = await socialApi("/api/social/me");
        currentUser = me.user;
        await loadCurrentProfile();
        setStatus(profileStatus, "An sabunta profile É—inka.");
    } catch (error) {
        setStatus(profileStatus, error.message, true);
    } finally {
        button.disabled = false;
    }
});

document.getElementById("favoriteMovies").addEventListener("click", async (event) => {
    const button = event.target.closest("[data-action='remove-favorite']");
    if (!button) return;
    try {
        await socialApi(`/api/social/favorites/${encodeURIComponent(button.dataset.movieId)}`, { method: "DELETE" });
        await loadFavoriteIds();
    } catch (error) {
        window.alert(error.message);
    }
});

document.getElementById("studioList").addEventListener("click", async (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    try {
        const following = button.dataset.action === "unfollow-studio";
        await socialApi(`/api/social/studios/${encodeURIComponent(button.dataset.studioId)}/follow`, {
            method: following ? "DELETE" : "POST"
        });
        await loadStudios();
    } catch (error) {
        window.alert(error.message);
    }
});

document.getElementById("blockedUsers").addEventListener("click", async (event) => {
    const button = event.target.closest("[data-action='unblock-user']");
    if (!button) return;
    try {
        await socialApi(`/api/social/blocks/${encodeURIComponent(button.dataset.userId)}`, { method: "DELETE" });
        await loadBlockedUsers();
    } catch (error) {
        window.alert(error.message);
    }
});

groupList.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-group-id]");
    if (!button) return;
    try {
        if (button.dataset.isMember !== "true") {
            await socialApi(`/api/social/groups/${encodeURIComponent(button.dataset.groupId)}/join`, {
                method: "POST"
            });
            await loadGroups();
        }
        await openGroup(button.dataset.groupId, button.dataset.groupName);
    } catch (error) {
        window.alert(error.message);
    }
});

conversationList.addEventListener("click", (event) => {
    const button = event.target.closest("[data-open-conversation]");
    if (button) void openConversation(
        button.dataset.peerId,
        button.dataset.openConversation,
        button.dataset.requestTargetId,
        { fullName: button.dataset.peerName, username: button.dataset.peerUsername, photoMediaId: button.dataset.peerPhoto }
    );
});

document.getElementById("conversationFilterInput")?.addEventListener("input", (event) => {
    applyChatListFilter();
});

document.querySelectorAll("[data-chat-filter]").forEach((button) => {
    button.addEventListener("click", () => {
        chatFilter = button.dataset.chatFilter;
        document.querySelectorAll("[data-chat-filter]").forEach((tab) => {
            tab.setAttribute("aria-pressed", String(tab === button));
        });
        applyChatListFilter();
        chatListStatus.textContent = "";
    });
});

document.getElementById("newChatButton")?.addEventListener("click", () => {
    const discovery = document.querySelector(".chat-discovery-tools");
    if (discovery) discovery.open = true;
    document.getElementById("chatSearchInput")?.focus();
});

chatHeader.addEventListener("click", async (event) => {
    const action = event.target.closest("[data-action]")?.dataset.action;
    if (action === "chat-back") {
        if (mediaRecorder?.state === "recording" || voiceRecordingPending) stopVoiceRecording({ discard: true });
        chatSection?.classList.remove("is-conversation-open");
        setReplyTarget(null);
        if (chatWelcome) chatWelcome.hidden = false;
        chatHeader.replaceChildren();
        socialChatMessages.replaceChildren();
        messageForm.hidden = true;
        return;
    }
    if (!action || !activeChat) return;
    try {
        if (action === "accept-message-request" || action === "reject-message-request") {
            const decision = action === "accept-message-request" ? "accept" : "reject";
            await socialApi(`/api/social/conversations/${encodeURIComponent(activeChat.id)}/${decision}`, {
                method: "POST"
            });
            await loadChatMessages();
            await loadConversations();
        } else if (action === "block-chat-user") {
            if (window.confirm("Block this user?")) {
                await socialApi(`/api/social/blocks/${encodeURIComponent(event.target.dataset.userId)}`, { method: "POST" });
                activeChat = null;
                chatSection?.classList.remove("is-conversation-open");
                socialChatMessages.replaceChildren();
                messageForm.hidden = true;
                await loadConversations();
                await loadBlockedUsers();
            }
        } else if (action === "report-chat-user") {
            reportPrompt("user", event.target.dataset.userId);
        } else if (action === "leave-group") {
            if (window.confirm("Leave this group?")) {
                await socialApi(`/api/social/groups/${encodeURIComponent(activeChat.id)}/join`, { method: "DELETE" });
                activeChat = null;
                chatSection?.classList.remove("is-conversation-open");
                if (chatWelcome) chatWelcome.hidden = false;
                chatHeader.replaceChildren();
                socialChatMessages.replaceChildren();
                messageForm.hidden = true;
                await loadGroups();
            }
        }
    } catch (error) {
        setStatus(messageStatus, error.message, true);
    }
});

function closeMessageMenus(except = null) {
    socialChatMessages.querySelectorAll(".chat-message-action-menu").forEach((menu) => {
        if (menu === except) return;
        menu.hidden = true;
        const picker = menu.querySelector(".chat-emoji-picker");
        if (picker) picker.hidden = true;
        menu.closest(".message-bubble")?.querySelector(".chat-message-menu-trigger")?.setAttribute("aria-expanded", "false");
    });
}

function toggleMessageMenu(bubble) {
    if (!bubble) return;
    const menu = bubble.querySelector(".chat-message-action-menu");
    const trigger = bubble.querySelector(".chat-message-menu-trigger");
    if (!menu) return;
    const shouldOpen = menu.hidden;
    closeMessageMenus(menu);
    menu.hidden = !shouldOpen;
    trigger?.setAttribute("aria-expanded", String(shouldOpen));
}

socialChatMessages.addEventListener("pointerdown", (event) => {
    if (event.pointerType === "mouse") return;
    const bubble = event.target.closest(".message-bubble");
    if (!bubble || event.target.closest("button, a, input, audio")) return;
    clearTimeout(messagePressTimer);
    messagePressTimer = setTimeout(() => {
        messageLongPressHandled = true;
        toggleMessageMenu(bubble);
    }, 550);
});
["pointerup", "pointercancel", "pointerleave"].forEach((name) => {
    socialChatMessages.addEventListener(name, () => clearTimeout(messagePressTimer));
});

socialChatMessages.addEventListener("contextmenu", (event) => {
    const bubble = event.target.closest(".message-bubble");
    if (!bubble) return;
    event.preventDefault();
    toggleMessageMenu(bubble);
});

socialChatMessages.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
        const bubble = event.target.closest(".message-bubble");
        closeMessageMenus();
        bubble?.querySelector(".chat-message-menu-trigger")?.focus();
    }
});

document.addEventListener("click", (event) => {
    if (!event.target.closest(".chat-message-action-menu, .chat-message-menu-trigger, .message-bubble")) closeMessageMenus();
});

socialChatMessages.addEventListener("click", async (event) => {
    const bubble = event.target.closest(".message-bubble");
    const button = event.target.closest("[data-action]");
    if (!button) {
        if (messageLongPressHandled) {
            messageLongPressHandled = false;
            event.preventDefault();
            return;
        }
        if (bubble && !event.target.closest("a, input, audio, button")) toggleMessageMenu(bubble);
        return;
    }
    const { action, messageId } = button.dataset;
    const message = renderedChatMessages.get(messageId || bubble?.dataset.messageId);
    try {
        if (action === "toggle-message-menu") {
            toggleMessageMenu(bubble);
            return;
        }
        if (action === "toggle-reaction-picker") {
            const picker = bubble?.querySelector(".chat-emoji-picker");
            if (picker) picker.hidden = !picker.hidden;
            return;
        }
        if (action === "reply-message") {
            setReplyTarget(message);
        } else if (action === "jump-to-message") {
            const targetId = button.dataset.targetMessageId;
            const target = [...socialChatMessages.querySelectorAll(".message-bubble")]
                .find((item) => item.dataset.messageId === targetId);
            if (target) {
                target.scrollIntoView({ behavior: "smooth", block: "center" });
                target.classList.add("is-message-highlighted");
                setTimeout(() => target.classList.remove("is-message-highlighted"), 1400);
            } else {
                setStatus(messageStatus, "The original message is outside the loaded history.");
            }
        } else if (action === "toggle-audio") {
            const audio = bubble?.querySelector("audio.chat-audio-element");
            if (audio) {
                if (audio.paused) await audio.play();
                else audio.pause();
            }
        } else if (action === "copy-message") {
            const text = message?.content?.trim() || messagePreviewText(message);
            if (!navigator.clipboard?.writeText) throw new Error("Copy is unavailable in this browser context.");
            await navigator.clipboard.writeText(text);
            setStatus(messageStatus, "Message copied.");
        } else if (action === "react-message") {
            if (!message || button.disabled) return;
            button.disabled = true;
            const isGroup = (button.dataset.messageType || activeChat?.type) === "group";
            const route = isGroup ? "group-messages" : "messages";
            await socialApi("/api/social/" + route + "/" + encodeURIComponent(messageId || message.id) + "/reactions", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ reaction: button.dataset.reaction })
            });
            await loadChatMessages();
        } else if (action === "delete-message") {
            if (message?.senderId === currentUser.id && activeChat?.type === "direct" && window.confirm("Delete this message?")) {
                await socialApi("/api/social/messages/" + encodeURIComponent(messageId), { method: "DELETE" });
                await loadChatMessages();
            }
        } else if (action === "report-message") {
            reportPrompt(button.dataset.targetType, button.dataset.targetId || messageId);
        }
        if (action !== "toggle-reaction-picker") closeMessageMenus();
    } catch (error) {
        setStatus(messageStatus, error.message, true);
    } finally {
        if (button) button.disabled = false;
    }
});
messageForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!activeChat) return;
    const button = messageForm.querySelector('button[type="submit"]');
    button.disabled = true;
    setStatus(messageStatus, "Sending message...");
    try {
        const data = new FormData(messageForm);
        if (!messageForm.elements.attachment.files.length) data.delete("attachment");
        if (replyToId) data.set("replyToId", replyToId);
        const route = activeChat.type === "direct"
            ? `/api/social/conversations/${encodeURIComponent(activeChat.id)}/messages`
            : `/api/social/groups/${encodeURIComponent(activeChat.id)}/messages`;
        await socialApi(route, { method: "POST", body: data });
        messageForm.elements.content.value = "";
        messageForm.elements.movieId.value = "";
        messageForm.elements.authorizedLink.value = "";
        messageForm.elements.attachment.value = "";
        clearVoiceRecordingPreview();
        document.querySelector("#messageForm .message-extra-fields details").open = false;
        document.getElementById("messageExtrasToggle").setAttribute("aria-expanded", "false");
        updateMessageComposerState();
        setReplyTarget(null);
        document.getElementById("cancelReplyButton").hidden = true;
        await loadChatMessages();
        await loadConversations();
    } catch (error) {
        setStatus(messageStatus, error.message, true);
    } finally {
        button.disabled = false;
    }
});

const messageInput = document.getElementById("messageInput");
const messageAttachment = document.getElementById("messageAttachment");
const messageComposer = document.querySelector("#messageForm .chat-composer");
const messageSendButton = document.getElementById("messageSendButton");
const recordVoiceButton = document.getElementById("recordVoiceButton");
const voiceRecordControls = document.getElementById("voiceRecordControls");
const voiceRecordingPreview = document.getElementById("voiceRecordingPreview");
const voiceMessagePreview = document.getElementById("voiceMessagePreview");
const voiceRecordTimer = document.getElementById("voiceRecordTimer");
const voiceRecordHint = document.getElementById("voiceRecordHint");
const lockVoiceRecordButton = document.getElementById("lockVoiceRecord");
const finishVoiceRecordButton = document.getElementById("finishVoiceRecord");

function clearVoiceRecordingPreview() {
    voiceMessagePreview.pause();
    voiceMessagePreview.removeAttribute("src");
    voiceMessagePreview.load();
    voiceRecordingPreview.hidden = true;
    if (voicePreviewUrl) URL.revokeObjectURL(voicePreviewUrl);
    voicePreviewUrl = null;
}

function updateMessageComposerState() {
    const hasPayload = Boolean(messageInput.value.trim() || messageAttachment.files.length);
    messageComposer.classList.toggle("has-content", hasPayload);
    messageSendButton.hidden = !hasPayload;
    recordVoiceButton.hidden = hasPayload;
}
updateMessageComposerState();

messageInput.addEventListener("input", updateMessageComposerState);
messageAttachment.addEventListener("change", (event) => {
    const file = event.currentTarget.files?.[0];
    clearVoiceRecordingPreview();
    setStatus(messageStatus, file ? `Attached: ${file.name}` : "");
    updateMessageComposerState();
});

const messageCameraDialog = document.getElementById("messageCameraDialog");
const messageCameraPreview = document.getElementById("messageCameraPreview");
const messageCameraStatus = document.getElementById("messageCameraStatus");
let messageCameraStream = null;
let messageCameraFacing = "environment";

function stopMessageCamera() {
    messageCameraStream?.getTracks().forEach((track) => track.stop());
    messageCameraStream = null;
    messageCameraPreview.srcObject = null;
    document.getElementById("captureMessagePhoto").disabled = true;
}

async function startMessageCamera(facing = messageCameraFacing) {
    stopMessageCamera();
    messageCameraFacing = facing;
    messageCameraStatus.textContent = "Opening camera…";
    const flipButton = document.getElementById("flipMessageCamera");
    flipButton.disabled = true;
    if (!navigator.mediaDevices?.getUserMedia) {
        messageCameraStatus.textContent = "Camera is unavailable here. Choose a photo with the attachment button.";
        return;
    }
    try {
        let stream;
        try {
            stream = await navigator.mediaDevices.getUserMedia({
                audio: false,
                video: { facingMode: { exact: facing } }
            });
        } catch (error) {
            if (error.name !== "OverconstrainedError" && error.name !== "ConstraintNotSatisfiedError") throw error;
            stream = await navigator.mediaDevices.getUserMedia({
                audio: false,
                video: { facingMode: { ideal: facing } }
            });
        }
        if (!messageCameraDialog.open) {
            stream.getTracks().forEach((track) => track.stop());
            return;
        }
        messageCameraStream = stream;
        messageCameraPreview.srcObject = stream;
        await messageCameraPreview.play();
        const actualFacing = stream.getVideoTracks()[0]?.getSettings?.().facingMode || facing;
        const isFront = actualFacing === "user";
        messageCameraFacing = isFront ? "user" : "environment";
        flipButton.textContent = isFront ? "Switch to back camera" : "Switch to front camera";
        messageCameraStatus.textContent = `${isFront ? "Front" : "Back"} camera ready.`;
        document.getElementById("captureMessagePhoto").disabled = false;
    } catch (error) {
        const message = error.name === "NotAllowedError" || error.name === "PermissionDeniedError"
            ? "Camera permission was denied. Allow camera access in Android settings, then try again."
            : error.name === "NotFoundError" || error.name === "DevicesNotFoundError"
                ? "No camera was found on this device. Use the attachment button to choose a photo."
                : error.name === "NotReadableError" || error.name === "TrackStartError"
                    ? "The camera is busy in another app. Close that app and try again."
                    : "Camera could not start. Choose a photo with the attachment button.";
        messageCameraStatus.textContent = message;
        setStatus(messageStatus, message, true);
        stopMessageCamera();
    } finally {
        flipButton.disabled = false;
    }
}

document.getElementById("openMessageCamera").addEventListener("click", () => {
    if (!activeChat) {
        setStatus(messageStatus, "Open a conversation before taking a photo.", true);
        return;
    }
    messageCameraDialog.showModal();
    void startMessageCamera("environment");
});
document.getElementById("flipMessageCamera").addEventListener("click", () => {
    void startMessageCamera(messageCameraFacing === "environment" ? "user" : "environment");
});
document.getElementById("closeMessageCamera").addEventListener("click", () => messageCameraDialog.close());
messageCameraDialog.addEventListener("close", stopMessageCamera);
document.getElementById("captureMessagePhoto").addEventListener("click", () => {
    if (!messageCameraPreview.videoWidth || !messageCameraPreview.videoHeight) {
        messageCameraStatus.textContent = "Wait for the camera preview before taking a photo.";
        return;
    }
    const canvas = document.createElement("canvas");
    canvas.width = messageCameraPreview.videoWidth;
    canvas.height = messageCameraPreview.videoHeight;
    canvas.getContext("2d").drawImage(messageCameraPreview, 0, 0);
    canvas.toBlob((blob) => {
        if (!blob) {
            messageCameraStatus.textContent = "Could not create the photo. Please try again.";
            return;
        }
        const photo = new File([blob], `chat-photo-${Date.now()}.jpg`, { type: "image/jpeg" });
        const transfer = new DataTransfer();
        transfer.items.add(photo);
        clearVoiceRecordingPreview();
        messageAttachment.files = transfer.files;
        messageAttachment.dispatchEvent(new Event("change", { bubbles: true }));
        setStatus(messageStatus, `Attached: ${photo.name}`);
        updateMessageComposerState();
        messageCameraDialog.close();
    }, "image/jpeg", 0.92);
});
window.addEventListener("hashchange", () => {
    if (location.hash !== "#chat" && messageCameraDialog.open) messageCameraDialog.close();
});
window.addEventListener("pagehide", stopMessageCamera);

document.getElementById("messageEmojiToggle").addEventListener("click", (event) => {
    const tray = document.getElementById("messageEmojiTray");
    tray.hidden = !tray.hidden;
    event.currentTarget.setAttribute("aria-expanded", String(!tray.hidden));
});

document.getElementById("messageExtrasToggle").addEventListener("click", (event) => {
    const extras = document.querySelector("#messageForm .message-extra-fields details");
    extras.open = !extras.open;
    event.currentTarget.setAttribute("aria-expanded", String(extras.open));
    if (extras.open) extras.querySelector("select, input")?.focus();
});

document.getElementById("messageEmojiTray").addEventListener("click", (event) => {
    const choice = event.target.closest("[data-message-emoji]");
    if (!choice) return;
    const start = messageInput.selectionStart ?? messageInput.value.length;
    const end = messageInput.selectionEnd ?? start;
    const emoji = choice.dataset.messageEmoji;
    messageInput.setRangeText(emoji, start, end, "end");
    messageInput.dispatchEvent(new Event("input", { bubbles: true }));
    document.getElementById("messageEmojiTray").hidden = true;
    document.getElementById("messageEmojiToggle").setAttribute("aria-expanded", "false");
    messageInput.focus();
});

document.getElementById("cancelReplyButton").addEventListener("click", () => {
    setReplyTarget(null);
    setStatus(messageStatus, "");
});

function setVoiceRecordingUi(active) {
    voiceRecordControls.hidden = !active;
    messageComposer.classList.toggle("is-recording", active);
    recordVoiceButton.classList.toggle("is-active", active);
    recordVoiceButton.setAttribute("aria-label", active ? "Recording voice message" : "Record a voice message");
    recordVoiceButton.title = active ? "Recording voice message" : "Record a voice message";
    if (!active) {
        clearInterval(voiceRecordingTimer);
        voiceRecordingTimer = null;
        voiceRecordingLocked = false;
        lockVoiceRecordButton.setAttribute("aria-pressed", "false");
        finishVoiceRecordButton.hidden = true;
    }
}

function stopVoiceRecording({ discard = false } = {}) {
    if (discard) voiceDiscardRecording = true;
    voiceStopWhenReady = true;
    if (mediaRecorder?.state === "recording") mediaRecorder.stop();
}

function formatVoiceTimer(milliseconds) {
    const seconds = Math.floor(milliseconds / 1000);
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

async function beginVoiceRecording() {
    if (voiceRecordingPending || mediaRecorder?.state === "recording") return;
    if (!activeChat) return;
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
        setStatus(messageStatus, "This browser does not support voice recording.", true);
        return;
    }
    voiceRecordingPending = true;
    voiceStopWhenReady = false;
    voiceDiscardRecording = false;
    try {
        recordingStream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (voiceDiscardRecording) {
            recordingStream.getTracks().forEach((track) => track.stop());
            recordingStream = null;
            voiceRecordingPending = false;
            return;
        }
        const recordingTypes = ["audio/mp4", "audio/webm;codecs=opus", "audio/ogg;codecs=opus"];
        const recordingType = typeof MediaRecorder.isTypeSupported === "function"
            ? recordingTypes.find((type) => MediaRecorder.isTypeSupported(type))
            : "";
        const recorder = recordingType
            ? new MediaRecorder(recordingStream, { mimeType: recordingType })
            : new MediaRecorder(recordingStream);
        mediaRecorder = recorder;
        const chunks = [];
        recorder.addEventListener("dataavailable", (eventData) => {
            if (eventData.data.size) chunks.push(eventData.data);
        });
        recorder.addEventListener("stop", () => {
            const mimeType = recorder.mimeType || chunks[0]?.type || "audio/webm";
            const blob = new Blob(chunks, { type: mimeType });
            recordingStream?.getTracks().forEach((track) => track.stop());
            recordingStream = null;
            mediaRecorder = null;
            voiceRecordingPending = false;
            voiceStopWhenReady = false;
            setVoiceRecordingUi(false);
            if (voiceDiscardRecording) {
                voiceDiscardRecording = false;
                voiceRecordTimer.textContent = "0:00";
                setStatus(messageStatus, "Voice recording cancelled.");
                return;
            }
            if (!blob.size) {
                setStatus(messageStatus, "No audio was captured. Try recording again.", true);
                return;
            }
            const extension = {
                "audio/mp4": "m4a",
                "audio/ogg": "ogg",
                "audio/webm": "webm"
            }[mimeType.split(";")[0].toLowerCase()] || "webm";
            const file = new File([blob], `voice-message.${extension}`, { type: blob.type });
            const transfer = new DataTransfer();
            transfer.items.add(file);
            messageAttachment.files = transfer.files;
            clearVoiceRecordingPreview();
            voicePreviewUrl = URL.createObjectURL(blob);
            voiceMessagePreview.src = voicePreviewUrl;
            voiceRecordingPreview.hidden = false;
            setStatus(messageStatus, "Voice message ready. Tap send to share it.");
            updateMessageComposerState();
        }, { once: true });
        recorder.start(250);
        voiceRecordingStartedAt = Date.now();
        voiceRecordTimer.textContent = "0:00";
        voiceRecordHint.textContent = "Slide left to cancel · Swipe up to lock";
        setVoiceRecordingUi(true);
        voiceRecordingTimer = setInterval(() => {
            voiceRecordTimer.textContent = formatVoiceTimer(Date.now() - voiceRecordingStartedAt);
        }, 250);
        setStatus(messageStatus, "Recording voice message…");
        voiceRecordingPending = false;
        if (voiceStopWhenReady) setTimeout(() => stopVoiceRecording({ discard: voiceDiscardRecording }), 0);
    } catch (error) {
        recordingStream?.getTracks().forEach((track) => track.stop());
        recordingStream = null;
        mediaRecorder = null;
        voiceRecordingPending = false;
        setVoiceRecordingUi(false);
        setStatus(messageStatus, `Could not access the microphone: ${error.message}`, true);
    }
}

recordVoiceButton.addEventListener("pointerdown", (event) => {
    if (event.button !== undefined && event.button !== 0) return;
    event.preventDefault();
    ignoreVoiceClick = true;
    setTimeout(() => { ignoreVoiceClick = false; }, 0);
    if (mediaRecorder?.state === "recording" && voiceRecordingLocked) {
        stopVoiceRecording();
        return;
    }
    if (mediaRecorder?.state === "recording") {
        stopVoiceRecording();
        return;
    }
    voicePointerStart = { x: event.clientX, y: event.clientY, time: Date.now() };
    try { recordVoiceButton.setPointerCapture(event.pointerId); } catch {}
    void beginVoiceRecording();
});

recordVoiceButton.addEventListener("pointermove", (event) => {
    if (!voicePointerStart) return;
    const dx = event.clientX - voicePointerStart.x;
    const dy = event.clientY - voicePointerStart.y;
    if (dx < -85) {
        voicePointerStart = null;
        stopVoiceRecording({ discard: true });
    } else if (dy < -75) {
        voicePointerStart = null;
        voiceRecordingLocked = true;
        lockVoiceRecordButton.setAttribute("aria-pressed", "true");
        finishVoiceRecordButton.hidden = false;
        voiceRecordHint.textContent = "Recording locked · tap the check to finish";
    }
});

recordVoiceButton.addEventListener("pointerup", (event) => {
    if (!voicePointerStart) return;
    const elapsed = Date.now() - voicePointerStart.time;
    voicePointerStart = null;
    if (!voiceRecordingLocked && elapsed >= 250) stopVoiceRecording();
    try { recordVoiceButton.releasePointerCapture(event.pointerId); } catch {}
});

recordVoiceButton.addEventListener("pointercancel", () => {
    if (!voicePointerStart) return;
    voicePointerStart = null;
    stopVoiceRecording({ discard: true });
});

recordVoiceButton.addEventListener("click", () => {
    if (ignoreVoiceClick) return;
    if (mediaRecorder?.state === "recording") stopVoiceRecording();
    else void beginVoiceRecording();
});

lockVoiceRecordButton.addEventListener("click", () => {
    voiceRecordingLocked = true;
    lockVoiceRecordButton.setAttribute("aria-pressed", "true");
    finishVoiceRecordButton.hidden = false;
    voiceRecordHint.textContent = "Recording locked · tap the check to finish";
});
finishVoiceRecordButton.addEventListener("click", () => stopVoiceRecording());
document.getElementById("cancelVoiceRecord").addEventListener("click", () => stopVoiceRecording({ discard: true }));
document.getElementById("discardVoicePreview").addEventListener("click", () => {
    clearVoiceRecordingPreview();
    messageAttachment.value = "";
    setStatus(messageStatus, "Voice message removed.");
    updateMessageComposerState();
});

document.getElementById("markNotificationsRead").addEventListener("click", async () => {
    try {
        await socialApi("/api/social/notifications/read", { method: "POST" });
        await loadNotifications();
    } catch (error) {
        window.alert(error.message);
    }
});

document.getElementById("notificationList").addEventListener("click", async (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    const { action, userId, type, entityId } = button.dataset;
    try {
        if (action === "accept-follow" || action === "reject-follow") {
            const decision = action === "accept-follow" ? "accept" : "reject";
            await socialApi(`/api/social/follow-requests/${encodeURIComponent(userId)}/${decision}`, { method: "POST" });
            await loadNotifications();
            await loadFollowRequests();
        } else if (action === "open-notification" && type === "private_message_request") {
            await openConversation(null, entityId);
        } else if (action === "open-notification" && type === "private_message") {
            const data = await socialApi("/api/social/conversations");
            const conversation = data.conversations.find((item) => item.conversationId === entityId);
            if (conversation) await openConversation(conversation.peer.id, entityId, conversation.requestTargetId);
        } else if (action === "open-notification" && type === "group_message") {
            const groupData = await socialApi("/api/social/groups");
            const group = groupData.groups.find((item) => item.id === entityId);
            if (group?.isMember) {
                document.getElementById("chat").scrollIntoView({ behavior: "smooth" });
                await openGroup(group.id, group.name);
            }
        } else if (action === "open-notification" && type === "missed_call") {
            const data = await socialApi("/api/social/calls");
            const call = data.calls.find((item) => item.id === entityId);
            if (call) {
                document.getElementById("chat").scrollIntoView({ behavior: "smooth" });
                await openConversation(call.peerId, call.conversationId, null, {
                    id: call.peerId, username: call.peerName, fullName: call.peerName,
                    photoMediaId: call.peerPhotoMediaId
                });
            }
        } else if (action === "open-notification" && type === "studio_movie") {
            document.getElementById("movies").scrollIntoView({ behavior: "smooth" });
        }
    } catch (error) {
        window.alert(error.message);
    }
});

document.getElementById("reviewForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    try {
        await socialApi(`/api/social/movies/${encodeURIComponent(form.elements.movieId.value)}/reviews`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                rating: Number(form.elements.rating.value),
                body: form.elements.body.value.trim()
            })
        });
        reviewDialog.close();
        form.reset();
        await loadFeed(currentScope);
    } catch (error) {
        setStatus(document.getElementById("reviewStatus"), error.message, true);
    }
});

function openReview(movieId) {
    if (!currentUser) {
        document.getElementById("accountArea").scrollIntoView({ behavior: "smooth" });
        return;
    }
    const form = document.getElementById("reviewForm");
    form.elements.movieId.value = movieId;
    reviewDialog.showModal();
}

document.getElementById("closeReviewDialog").addEventListener("click", () => reviewDialog.close());

document.addEventListener("click", async (event) => {
    const favorite = event.target.closest("[data-favorite-movie]");
    if (favorite) {
        if (!currentUser) {
            document.getElementById("accountArea").scrollIntoView({ behavior: "smooth" });
            return;
        }
        try { await toggleFavorite(favorite.dataset.favoriteMovie, favorite); }
        catch (error) { window.alert(error.message); }
        return;
    }
    const review = event.target.closest("[data-review-movie]");
    if (review) openReview(review.dataset.reviewMovie);
});

async function handleSocialAction(event) {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    const { action, userId, username } = button.dataset;
    try {
        if (action === "view-user") {
            await openUserProfile(username);
            location.hash = "profile";
        } else if (action === "follow-user" || action === "unfollow-user") {
            const following = action === "follow-user";
            const result = await socialApi(`/api/social/users/${encodeURIComponent(userId)}/follow`, {
                method: following ? "POST" : "DELETE"
            });
            if (result.status === "requested") {
                window.alert("Your follow request has been sent.");
            }
            await searchPeople(document.getElementById("peopleSearchInput").value.trim(), peopleResults, {
                message: true,
                manage: true
            });
            if (username) await openUserProfile(username);
            const me = await socialApi("/api/social/me");
            currentUser = me.user;
            await loadCurrentProfile();
        } else if (action === "message-user") {
            await openConversation(userId);
            document.getElementById("chat").scrollIntoView({ behavior: "smooth" });
        } else if (action === "block-user") {
            if (window.confirm("Block this user?")) {
                await socialApi(`/api/social/blocks/${encodeURIComponent(userId)}`, { method: "POST" });
                await loadBlockedUsers();
                await searchPeople(document.getElementById("peopleSearchInput").value.trim(), peopleResults, {
                    message: true,
                    manage: true
                });
            }
        } else if (action === "report-user") {
            reportPrompt("user", userId);
        }
    } catch (error) {
        window.alert(error.message);
    }
}

document.getElementById("profile").addEventListener("click", async (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    const { action } = button.dataset;
    try {
        if (action === "preview-own-profile") {
            if (!currentUser) return;
            await openUserProfile(currentUser.username);
            document.getElementById("publicProfile")?.scrollIntoView({ behavior: "smooth", block: "start" });
        }
    } catch (error) {
        window.alert(error.message);
    }
});

document.getElementById("connectionsPanel")?.addEventListener("click", async (event) => {
    const button = event.target.closest("[data-action]");
    if (!button) return;
    const { action } = button.dataset;
    try {
        if (action === "view-user") {
            await openUserProfile(button.dataset.username);
            location.hash = "profile";
        } else if (action === "follow-user" || action === "unfollow-user") {
            const following = action === "follow-user";
            const result = await socialApi(`/api/social/users/${encodeURIComponent(button.dataset.userId)}/follow`, { method: following ? "POST" : "DELETE" });
            if (result.status === "requested") window.alert("Your follow request has been sent.");
            await loadConnections(activeConnectionsView);
        } else if (action === "message-user") {
            await openConversation(button.dataset.userId);
            location.hash = "chat";
        } else if (action === "block-user") {
            if (!window.confirm("Block this user?")) return;
            await socialApi(`/api/social/blocks/${encodeURIComponent(button.dataset.userId)}`, { method: "POST" });
            await Promise.all([loadBlockedUsers(), loadConnections(activeConnectionsView)]);
        } else if (action === "report-user") {
            reportPrompt("user", button.dataset.userId);
        } else if (action === "accept-follow" || action === "reject-follow") {
            const decision = action === "accept-follow" ? "accept" : "reject";
            await socialApi(`/api/social/follow-requests/${encodeURIComponent(button.dataset.userId)}/${decision}`, { method: "POST" });
            const latest = await socialApi("/api/social/me");
            currentUser = latest.user;
            await Promise.all([loadCurrentProfile(), loadFollowRequests(), loadNotifications(), loadConnections("followers")]);
        } else if (action === "follow-studio" || action === "unfollow-studio") {
            const method = action === "follow-studio" ? "POST" : "DELETE";
            await socialApi(`/api/social/studios/${encodeURIComponent(button.dataset.studioId)}/follow`, { method });
            await loadStudios();
        } else if (action === "unblock-user") {
            await socialApi(`/api/social/blocks/${encodeURIComponent(button.dataset.userId)}`, { method: "DELETE" });
            await loadBlockedUsers();
        }
    } catch (error) {
        window.alert(error.message);
    }
});

document.getElementById("groupForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const form = event.currentTarget;
    const name = form.elements.name.value.trim();
    try {
        const data = await socialApi("/api/social/groups", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ name, description: form.elements.description.value.trim() })
        });
        form.reset();
        await loadGroups();
        await openGroup(data.groupId, name);
    } catch (error) {
        window.alert(error.message);
    }
});

window.addEventListener("hf:movies", (event) => renderMovieOptions(event.detail.movies));
window.addEventListener("hf:server-config-changed", () => {
    void loadMoviesForSocial();
    void loadSession();
});
if (Array.isArray(window.hfCurrentMovies)) renderMovieOptions(window.hfCurrentMovies);
else void loadMoviesForSocial();
void loadSession();
void updateAdminNavigation();

// Password toggle functionality
document.querySelectorAll(".toggle-password").forEach((button) => {
    button.addEventListener("click", () => {
        const passwordField = button.closest(".password-field");
        const input = passwordField?.querySelector('input[type="password"], input[type="text"]');
        if (!input) return;
        const isPassword = input.type === "password";
        input.type = isPassword ? "text" : "password";
        button.setAttribute("aria-label", isPassword ? "Hide password" : "Show password");
    });
});

// Format phone number input
document.querySelectorAll('input[name="phoneNumber"]').forEach((input) => {
    input.addEventListener("input", (event) => {
        let value = event.target.value.replace(/[^\d+]/g, "");
        if (value.startsWith("+234")) {
            value = "+234 " + value.slice(4).replace(/(\d{3})(\d{3})(\d{4})/, "$1 $2 $3").trim();
        } else if (value.startsWith("234")) {
            value = "+234 " + value.slice(3).replace(/(\d{3})(\d{3})(\d{4})/, "$1 $2 $3").trim();
        } else if (value.startsWith("0")) {
            value = value.replace(/(\d{4})(\d{3})(\d{4})/, "$1 $2 $3").trim();
        }
        event.target.value = value;
    });
});
// ===== STUDIO UPLOADER =====
const studioUploaderSection = document.getElementById("studioUploaderSection");
const studioUploaderForm = document.getElementById("studioUploaderForm");
const uploaderStudioSelect = document.getElementById("uploaderStudioSelect");
const uploaderMovieFiles = document.getElementById("uploaderMovieFiles");
const uploaderSubmitButton = document.getElementById("uploaderSubmitButton");
const uploaderProgress = document.getElementById("uploaderProgress");
const uploaderStatus = document.getElementById("uploaderStatus");
const uploaderResults = document.getElementById("uploaderResults");
function setUploaderStatus(message, isError = false) {
    if (!uploaderStatus) return;
    uploaderStatus.textContent = message || "";
    uploaderStatus.classList.toggle("error", Boolean(message && isError));
}
function showUploaderResults(results) {
    if (!uploaderResults) return;
    uploaderResults.replaceChildren();
    for (const result of results) {
        const row = document.createElement("p");
        const filename = document.createElement("strong");
        const detail = document.createElement("span");
        const status = String(result.status || "unknown").toLowerCase();
        filename.textContent = result.filename || "Unknown file";
        if (status === "waiting") {
            detail.textContent = " — Received; fingerprint processing is pending.";
        } else if (status === "duplicate") {
            detail.textContent = ` — Duplicate: ${result.error || "Already uploaded."}`;
        } else {
            detail.textContent = ` — Failed: ${result.error || "Processing failed."}`;
        }
        row.append(filename, detail);
        uploaderResults.appendChild(row);
    }
}
async function loadUploaderStudios() {
    if (!currentUser || currentUser.role !== "uploader" || !uploaderStudioSelect) return;
    uploaderStudioSelect.replaceChildren(
        new Option("Loading assigned studios...", "")
    );
    uploaderSubmitButton.disabled = true;
    try {
        const data = await socialApi("/api/social/uploader/studios");
        const studios = Array.isArray(data.studios) ? data.studios : [];
        uploaderStudioSelect.replaceChildren(
            new Option("Choose an assigned studio", "")
        );
        for (const studio of studios) {
            uploaderStudioSelect.appendChild(
                new Option(studio.name, studio.id)
            );
        }
        if (!studios.length) {
            uploaderStudioSelect.replaceChildren(
                new Option("No studio has been assigned to you", "")
            );
            setUploaderStatus("Contact the administrator to assign a studio.", true);
            return;
        }
        setUploaderStatus(`${studios.length} assigned studio(s) available.`);
        uploaderSubmitButton.disabled = false;
    } catch (error) {
        uploaderStudioSelect.replaceChildren(
            new Option("Could not load assigned studios", "")
        );
        setUploaderStatus(error.message || "Could not load assigned studios.", true);
    }
}
function uploadUploaderBatch(files, metadata, studioId, onProgress) {
    const formData = new FormData();
    for (const file of files) {
        formData.append("movies", file, file.name);
    }
    formData.append("language", metadata.language);
    formData.append("year", metadata.year);
    formData.append("country", metadata.country);
    formData.append("actors", metadata.actors);
    formData.append("categories", "");
    formData.append("permissionConfirmed", "true");
    return new Promise((resolve, reject) => {
        const request = new XMLHttpRequest();
        const route = `/api/social/uploader/studios/${encodeURIComponent(studioId)}/movies/bulk`;
        request.open("POST", window.hfApiUrl(route));
        request.withCredentials = true;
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
                reject(new Error("Server returned an invalid response."));
                return;
            }
            if (request.status < 200 || request.status >= 300) {
                reject(new Error(payload.error || `Upload failed (${request.status}).`));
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
if (studioUploaderForm) {
    studioUploaderForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        const files = [...(uploaderMovieFiles?.files || [])];
        const studioId = uploaderStudioSelect?.value || "";
        const permission = document.getElementById("uploaderPermission");
        if (!currentUser || currentUser.role !== "uploader") {
            setUploaderStatus("Uploader access is required.", true);
            return;
        }
        if (!studioId || !files.length || files.length > 100 || !permission?.checked) {
            setUploaderStatus(
                "Choose an assigned studio, select 1–100 videos, and confirm upload permission.",
                true
            );
            return;
        }
        const year = document.getElementById("uploaderYear").value;
        if (year && (!Number.isInteger(Number(year)) || Number(year) < 1888 || Number(year) > 2100)) {
            setUploaderStatus("Enter a valid year between 1888 and 2100.", true);
            return;
        }
        const metadata = {
            language: document.getElementById("uploaderLanguage").value.trim() || "Hausa",
            year,
            country: document.getElementById("uploaderCountry").value.trim(),
            actors: document.getElementById("uploaderActors").value.trim()
        };
        uploaderSubmitButton.disabled = true;
        uploaderProgress.hidden = false;
        uploaderProgress.value = 0;
        uploaderResults.replaceChildren();
        setUploaderStatus(`Uploading ${files.length} video(s)...`);
        try {
            const payload = await uploadUploaderBatch(
                files,
                metadata,
                studioId,
                (fraction) => {
                    uploaderProgress.value = Math.round(fraction * 100);
                }
            );
            uploaderProgress.value = 100;
            const results = Array.isArray(payload.results) ? payload.results : [];
            showUploaderResults(results);
            setUploaderStatus(
                `Upload finished: ${payload.successful ?? 0} added; ` +
                `${payload.duplicates ?? 0} duplicates; ` +
                `${payload.failed ?? 0} failed. Fingerprint processing continues in the background.`,
                Number(payload.failed || 0) > 0
            );
            uploaderMovieFiles.value = "";
        } catch (error) {
            setUploaderStatus(error.message || "Bulk upload failed.", true);
        } finally {
            uploaderSubmitButton.disabled = false;
        }
    });
}
window.addEventListener("hf:auth", () => {
    const isUploader = Boolean(currentUser && currentUser.role === "uploader");
    if (studioUploaderSection) {
        studioUploaderSection.dataset.uploadAuthorized = String(isUploader);
    }
    const uploadLink = document.getElementById("moreUploadCenterLink");
    if (uploadLink) uploadLink.hidden = !isUploader;
    if (isUploader) {
        void loadUploaderStudios();
    } else {
        if (uploaderStudioSelect) {
            uploaderStudioSelect.replaceChildren(
                new Option("Uploader access is not active", "")
            );
        }
        if (uploaderResults) uploaderResults.replaceChildren();
        setUploaderStatus("");
    }
});
