const catalogStatus = document.getElementById("catalogStatus");
const moviesContainer = document.getElementById("moviesContainer");
const categoryFilters = document.getElementById("categoryFilters");
const identificationResult = document.getElementById("identificationResult");
const catalogSection = document.getElementById("movies");
const movieDetailSection = document.getElementById("movieDetailSection");
const movieDetailPoster = document.getElementById("movieDetailPoster");
const movieDetailStatus = document.getElementById("movieDetailStatus");
const movieDetailTitle = document.getElementById("movieDetailTitle");
const movieDetailMeta = document.getElementById("movieDetailMeta");
const movieDetailEpisode = document.getElementById("movieDetailEpisode");
const movieDetailDescription = document.getElementById("movieDetailDescription");
const playMovieButton = document.getElementById("playMovieButton");
const moviePlaybackStatus = document.getElementById("moviePlaybackStatus");
const movieVideoPlayer = document.getElementById("movieVideoPlayer");
const merlinEpisodesContainer = document.getElementById("merlinEpisodes");
const merlinStatus = document.getElementById("merlinStatus");
const merlinPlayerDialog = document.getElementById("merlinPlayerDialog");
const merlinVideoPlayer = document.getElementById("merlinVideoPlayer");
const merlinPlayerTitle = document.getElementById("merlinPlayerTitle");
const merlinPlayerStatus = document.getElementById("merlinPlayerStatus");
const homeFeaturedPoster = document.getElementById("homeFeaturedPoster");
const homeFeaturedFallback = document.getElementById("homeFeaturedFallback");
const homeFeaturedTitle = document.getElementById("homeFeaturedTitle");
const homeFeaturedMeta = document.getElementById("homeFeaturedMeta");
const homeFeaturedDescription = document.getElementById("homeFeaturedDescription");
const homeFeaturedWatch = document.getElementById("homeFeaturedWatch");
const homeFeaturedDetails = document.getElementById("homeFeaturedDetails");
const homeSpotlightRail = document.getElementById("homeSpotlightRail");
const homeLatestRail = document.getElementById("homeLatestRail");
const homeHausaRail = document.getElementById("homeHausaRail");
const homeMerlinRail = document.getElementById("homeMerlinRail");
const homeStudioRail = document.getElementById("homeStudioRail");
const homeCategoryRail = document.getElementById("homeCategoryRail");
let movies = [];
let homeMovies = [];
let merlinEpisodes = [];
let selectedCategory = "";
let selectedMovie = null;
let merlinLoadError = false;
let merlinLoaded = false;
let homeCatalogErrorMessage = "";
const merlinSeasonOnePosterUrl = "/legacy-merlin-poster";
const merlinSeasonOneDetailsUrl = "/merlin-poster.html";

const homeCopy = {
    en: {
        spotlight: "CINEORA Spotlight", latest: "Recently Added", hausa: "Hausa Movie Collection",
        continue: "Continue Watching", history: "View history", browse: "Browse movies", merlin: "Merlin Collection",
        allEpisodes: "All episodes", studios: "Browse by Studio", aiTitle: "Meet Mohammad AI",
        aiDescription: "Ask about movies and discover your next watch with CINEORA’s existing AI assistant.",
        openAi: "Open Mohammad AI", communityTitle: "Join the CINEORA Community",
        communityDescription: "Connect with movie lovers, share posts, and join conversations.",
        joinCommunity: "Explore Community", categories: "Browse Categories", seeAll: "Explore all movies",
        catalogOrder: "Recently added titles from the live movie catalog.", loading: "Loading movies…",
        unavailable: "The movie catalog could not be loaded. Try again from Discover.",
        noMovies: "No movies are available in the catalog yet.", noPosterTitles: "Movie posters are not available in the catalog yet.", noHausa: "No Hausa-language titles are available in the current catalog.",
        noMerlin: "No Merlin episodes are available right now.", loadingMerlin: "Loading Merlin episodes…", noStudios: "Studio information is not available in the current catalog.",
        noCategories: "Categories will appear when they are included with catalog titles.",
        continueEmpty: "The current app does not store catalog playback progress. Browse the movie catalog to choose a title.",
        movieCount: "movie", moviesCount: "movies",
        noPoster: "Poster unavailable", noDescription: "Explore this title in the CINEORA movie catalog.",
        more: "More details", watch: "Watch now", noVideo: "Video not available"
    },
    ha: {
        spotlight: "Zaɓaɓɓun fina-finai na CINEORA", latest: "Sabbin fina-finai", hausa: "Tarin Fina-finan Hausa",
        continue: "Ci gaba da kallo", history: "Duba tarihi", browse: "Duba fina-finai", merlin: "Tarin Merlin",
        allEpisodes: "Dukkan episodes", studios: "Duba ta studio", aiTitle: "Haɗu da Mohammad AI",
        aiDescription: "Yi tambaya game da fina-finai, ka gano abin da za ka kalla tare da AI na CINEORA.",
        openAi: "Buɗe Mohammad AI", communityTitle: "Shiga Al'ummar CINEORA",
        communityDescription: "Haɗu da masu son fina-finai, ka wallafa ra'ayi, ka shiga tattaunawa.",
        joinCommunity: "Duba Al'umma", categories: "Duba rukunan fina-finai", seeAll: "Duba duk fina-finai",
        catalogOrder: "Sabbin fina-finai daga kundin CINEORA.", loading: "Ana ɗauko fina-finai…",
        unavailable: "An kasa ɗauko kundin fina-finai. Sake gwadawa daga Bincike.",
        noMovies: "Babu fina-finai a kundin tukuna.", noPosterTitles: "Babu poster na fina-finai a kundin yanzu.", noHausa: "Babu fim ɗin Hausa a kundin yanzu.",
        noMerlin: "Babu episodes na Merlin a yanzu.", loadingMerlin: "Ana ɗauko episodes na Merlin…", noStudios: "Babu bayanin studio a kundin yanzu.",
        noCategories: "Rukunan za su bayyana idan an saka su tare da bayanan fina-finai.",
        continueEmpty: "App ɗin ba ya adana inda aka tsaya yayin kallon fim. Duba kundin fina-finai don zaɓar fim.",
        movieCount: "fim", moviesCount: "fina-finai",
        noPoster: "Ba a samu poster ba", noDescription: "Duba wannan fim a kundin fina-finai na CINEORA.",
        more: "Ƙarin bayani", watch: "Kalli yanzu", noVideo: "Ba a samu bidiyo ba"
    }
};
let homeCatalogError = false;

function currentHomeLanguage() {
    return window.CINEORA?.i18n?.currentLanguage === "ha" ? "ha" : "en";
}

function setHomeCopy() {
    const text = homeCopy[currentHomeLanguage()];
    document.querySelectorAll("[data-home-copy]").forEach((element) => {
        const value = text[element.dataset.homeCopy];
        if (typeof value !== "string") return;
        const arrow = element.querySelector("[aria-hidden='true']");
        if (arrow && element.firstChild?.nodeType === Node.TEXT_NODE) {
            element.firstChild.nodeValue = value + " ";
        } else {
            element.textContent = value;
        }
    });
}

homeFeaturedPoster?.addEventListener("error", () => {
    homeFeaturedPoster.hidden = true;
    homeFeaturedFallback.hidden = false;
});

function isMerlinSeasonOne(movie) {
    const titles = [movie.title, movie.originalTitle, movie.hausaTitle]
        .filter((title) => typeof title === "string")
        .map((title) => title.trim().toLowerCase());
    return titles.some((title) => title.includes("merlin") || title === "malin");
}

function createMerlinPosterLink(poster, label) {
    const link = document.createElement("a");
    link.className = "movie-poster-link";
    link.href = merlinSeasonOneDetailsUrl;
    link.setAttribute("aria-label", label);
    link.appendChild(poster);
    return link;
}

async function apiRequest(url, options = {}) {
    if (window.CINEORA_DEBUG_API === true) {
        console.debug("[HF] API request", { url, method: options.method || "GET" });
    }
    const { response, payload } = await fetchWithRetry(
        window.hfApiUrl(url),
        { credentials: "include", ...options },
        (result, signal) => result.json().catch((error) => {
            if (signal.aborted) throw error;
            return {};
        })
    );
    if (window.CINEORA_DEBUG_API === true) {
        console.debug("[HF] API response", { url, status: response.status });
    }
    if (!response.ok) throw new Error(payload.error || `Buƙatar ta gaza (${response.status}).`);
    return payload;
}

const API_TIMEOUT_MS = 30000;
const API_MAX_RETRIES = 3;

async function fetchWithRetry(input, init = {}, readResponse = (response) => response.json()) {
    let lastError;
    for (let attempt = 0; attempt <= API_MAX_RETRIES; attempt++) {
        const controller = new AbortController();
        const externalSignal = init.signal;
        const deadline = Date.now() + API_TIMEOUT_MS;
        let timedOut = false;
        const abortFromCaller = () => controller.abort(externalSignal.reason);
        if (externalSignal?.aborted) abortFromCaller();
        else externalSignal?.addEventListener("abort", abortFromCaller, { once: true });
        const cleanup = () => {
            clearTimeout(timeout);
            externalSignal?.removeEventListener("abort", abortFromCaller);
        };
        const timeout = setTimeout(() => {
            timedOut = true;
            controller.abort();
        }, API_TIMEOUT_MS);
        let response;
        try {
            response = await fetch(input, { ...init, signal: controller.signal });
        } catch (error) {
            cleanup();
            if (timedOut) {
                throw new Error("Server ƙara ta ɗauki lokaci (timeout). Gwada sake aikawa.");
            }
            if (externalSignal?.aborted) throw error;
            lastError = error;
            if (error.name === "AbortError") {
                throw new Error("Server ƙara ta ɗauki lokaci (timeout). Gwada sake aikawa.");
            }
            if (attempt < API_MAX_RETRIES && error instanceof TypeError) {
                await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)));
                continue;
            }
            throw error;
        }
        try {
            const payload = await readResponse(response, controller.signal);
            if (timedOut || Date.now() >= deadline) {
                throw new Error("Server ƙara ta ɗauki lokaci (timeout). Gwada sake aikawa.");
            }
            return { response, payload };
        } catch (error) {
            if (timedOut || Date.now() >= deadline) {
                throw new Error("Server ƙara ta ɗauki lokaci (timeout). Gwada sake aikawa.");
            }
            if (externalSignal?.aborted) throw error;
            throw error;
        } finally {
            cleanup();
        }
    }
    throw lastError;
}

function formatDuration(seconds) {
    if (!Number.isFinite(seconds)) return "Ba a tantance ba";
    const totalMinutes = Math.floor(seconds / 60);
    return `${Math.floor(totalMinutes / 60)}h ${totalMinutes % 60}m`;
}

function movieStatusName(status) {
    return {
        waiting: "Pending · Ana jira",
        processing: "Processing · Ana sarrafawa",
        completed: "Completed · An kammala",
        failed: "Failed · An kasa"
    }[status] || "Pending · Ana jira";
}

function createMovieCard(movie) {
    const isMerlin = isMerlinSeasonOne(movie);
    const card = document.createElement("article");
    card.className = isMerlin
        ? "movie-card featured-movie-card"
        : "movie-card";
    card.tabIndex = 0;
    card.setAttribute("role", "link");
    card.setAttribute("aria-label", `Duba bayanan fim ɗin ${movie.title}`);
    card.addEventListener("click", (event) => {
        if (event.target.closest("button, a, summary")) return;
        void openMovieDetails(movie.id);
    });
    card.addEventListener("keydown", (event) => {
        if (event.key === "Enter" && !event.target.closest("button, a, summary")) {
            event.preventDefault();
            void openMovieDetails(movie.id);
        }
    });

    if (movie.posterUrl || isMerlin) {
        const poster = document.createElement("img");
        poster.className = "movie-poster";
        poster.src = window.hfApiUrl(movie.posterUrl || (isMerlin ? merlinSeasonOnePosterUrl : ""));
        poster.alt = `Poster: ${movie.title}`;
        poster.loading = "lazy";
        poster.onerror = () => {
            const fallback = document.createElement("div");
            fallback.className = "movie-poster poster-missing";
            fallback.textContent = isMerlin ? "MERLIN SEASON 1" : "BA A SAMU POSTER BA";
            poster.replaceWith(fallback);
        };
        card.appendChild(isMerlin
            ? createMerlinPosterLink(poster, "Duba bayanan fim ɗin MERLIN")
            : poster);
    } else {
        const fallback = document.createElement("div");
        fallback.className = "movie-poster poster-missing";
        fallback.textContent = "BA A SAMU POSTER BA";
        card.appendChild(fallback);
    }

    const copy = document.createElement("div");
    copy.className = "movie-copy";
    const title = document.createElement("h3");
    title.textContent = movie.hausaTitle
        ? `${movie.hausaTitle} · ${movie.originalTitle || movie.title}`
        : movie.title;
    copy.appendChild(title);

    const detailsText = [
        movie.studio,
        movie.language,
        movie.country,
        movie.year,
        movie.durationSeconds ? formatDuration(movie.durationSeconds) : null
    ].filter(Boolean).join(" · ");
    const details = document.createElement("p");
    details.textContent = detailsText || "Ba a saka cikakkun bayanai ba tukuna.";
    copy.appendChild(details);
    if (movie.actors?.length) {
        const cast = document.createElement("p");
        cast.textContent = `Jarumai: ${movie.actors.join(" · ")}`;
        copy.appendChild(cast);
    }

    const status = document.createElement("p");
    status.className = "movie-status";
    status.textContent = movieStatusName(movie.processingStatus);
    copy.appendChild(status);

    if (movie.description) {
        const description = document.createElement("p");
        description.textContent = movie.description;
        copy.appendChild(description);
    }
    if (movie.categories?.length) {
        const categories = document.createElement("p");
        categories.textContent = movie.categories.join(" · ");
        copy.appendChild(categories);
    }
    if (movie.episodes?.length) {
        const list = document.createElement("details");
        const summary = document.createElement("summary");
        summary.textContent = "Jerin episodes";
        const episodes = document.createElement("ul");
        for (const episode of movie.episodes) {
            const item = document.createElement("li");
            item.textContent = typeof episode === "string"
                ? episode
                : episode.title || [
                    episode.seasonNumber ? `Season ${episode.seasonNumber}` : null,
                    episode.episodeNumber ? `Episode ${episode.episodeNumber}` : null
                ].filter(Boolean).join(" · ") || `Episode ${episode.number || ""}`;
            episodes.appendChild(item);
        }
        list.append(summary, episodes);
        copy.appendChild(list);
    }
    card.appendChild(copy);
    const actions = document.createElement("div");
    actions.className = "movie-social-actions";
    const favorite = document.createElement("button");
    favorite.type = "button";
    favorite.dataset.favoriteMovie = movie.id;
    favorite.textContent = "♡ Ajiye a favorites";
    const review = document.createElement("button");
    review.type = "button";
    review.dataset.reviewMovie = movie.id;
    review.textContent = "Rubuta review";
    actions.append(favorite, review);
    card.appendChild(actions);
    return card;
}

function renderMovies(list) {
    moviesContainer.replaceChildren();
    window.hfCurrentMovies = movies;
    window.dispatchEvent(new CustomEvent("hf:movies", { detail: { movies } }));
    const filtered = selectedCategory
        ? list.filter((movie) => movie.categories?.includes(selectedCategory))
        : list;
    if (filtered.length === 0) {
        const empty = document.createElement("p");
        empty.className = "empty-state";
        empty.textContent = list.length
            ? "Babu fim a wannan rukuni."
            : "Babu fim a kundin tukuna. Mai gudanarwa zai ƙara bayanai bayan tabbatar da izinin amfani.";
        moviesContainer.appendChild(empty);
        return;
    }
    let merlinCardAdded = false;
    for (const movie of filtered) {
        if (isMerlinSeasonOne(movie)) {
            if (merlinCardAdded) continue;
            merlinCardAdded = true;
        }
        moviesContainer.appendChild(createMovieCard(movie));
    }
}

function createHomeMovieCard(movie) {
    const card = document.createElement("article");
    card.className = "home-poster-card";
    const open = document.createElement("button");
    open.type = "button";
    open.className = "home-poster-open";
    open.dataset.homeMovieId = movie.id;
    open.setAttribute("aria-label", `View details for ${movie.title}`);
    const art = document.createElement("span");
    art.className = "home-poster-art";
    if (movie.posterUrl) {
        const poster = document.createElement("img");
        poster.src = window.hfApiUrl(movie.posterUrl);
        poster.alt = `Poster: ${movie.title}`;
        poster.width = 240;
        poster.height = 360;
        poster.loading = "lazy";
        poster.decoding = "async";
        poster.onerror = () => {
            const fallback = document.createElement("span");
            fallback.className = "home-poster-fallback";
            fallback.textContent = homeCopy[currentHomeLanguage()].noPoster;
            poster.replaceWith(fallback);
        };
        art.appendChild(poster);
    } else {
        const fallback = document.createElement("span");
        fallback.className = "home-poster-fallback";
        fallback.textContent = homeCopy[currentHomeLanguage()].noPoster;
        art.appendChild(fallback);
    }
    const copy = document.createElement("span");
    copy.className = "home-poster-copy";
    const title = document.createElement("strong");
    title.textContent = currentHomeLanguage() === "ha"
        ? movie.hausaTitle || movie.title
        : movie.originalTitle || movie.title;
    const meta = document.createElement("small");
    meta.textContent = [movie.year, movie.language].filter(Boolean).join(" · ");
    copy.append(title, meta);
    open.append(art, copy);
    card.appendChild(open);
    const action = document.createElement("button");
    action.type = "button";
    action.className = "home-card-details";
    action.dataset.homeMovieId = movie.id;
    action.textContent = homeCopy[currentHomeLanguage()].more;
    card.appendChild(action);
    return card;
}

function renderHomeRail(container, items, emptyMessage) {
    if (!container) return;
    container.replaceChildren();
    if (!items.length) {
        const empty = document.createElement("p");
        empty.className = "home-empty-state";
        empty.textContent = homeCatalogError
            ? homeCopy[currentHomeLanguage()].unavailable
            : emptyMessage;
        container.appendChild(empty);
        return;
    }
    container.append(...items.map(createHomeMovieCard));
}

function renderHomeExperience(movieList = homeMovies) {
    if (!homeSpotlightRail) return;
    setHomeCopy();
    const text = homeCopy[currentHomeLanguage()];
    const featured = movieList.find((movie) => movie.posterUrl) || movieList[0] || null;
    if (!featured) {
        homeFeaturedTitle.textContent = homeCatalogError ? text.unavailable : text.noMovies;
        homeFeaturedMeta.textContent = "";
        homeFeaturedDescription.textContent = homeCatalogError ? homeCatalogErrorMessage : "";
        homeFeaturedPoster.hidden = true;
        homeFeaturedFallback.hidden = false;
        homeFeaturedWatch.disabled = true;
        homeFeaturedWatch.textContent = text.watch;
        homeFeaturedDetails.disabled = true;
        delete homeFeaturedWatch.dataset.homeMovieId;
        delete homeFeaturedDetails.dataset.homeMovieId;
    } else {
        homeFeaturedTitle.textContent = currentHomeLanguage() === "ha"
            ? featured.hausaTitle || featured.title
            : featured.originalTitle || featured.title;
        homeFeaturedMeta.textContent = [featured.year, featured.language, ...(featured.categories || []).slice(0, 1)]
            .filter(Boolean).join(" · ");
        homeFeaturedDescription.textContent = featured.description || text.noDescription;
        if (featured.posterUrl) {
            homeFeaturedPoster.alt = `Poster: ${featured.title}`;
            homeFeaturedPoster.hidden = false;
            homeFeaturedFallback.hidden = true;
            homeFeaturedPoster.src = window.hfApiUrl(featured.posterUrl);
        } else {
            homeFeaturedPoster.hidden = true;
            homeFeaturedFallback.hidden = false;
        }
        homeFeaturedWatch.disabled = !featured.hasVideo;
        homeFeaturedWatch.textContent = featured.hasVideo ? text.watch : text.noVideo;
        homeFeaturedDetails.disabled = false;
        homeFeaturedWatch.dataset.homeMovieId = featured.id;
        homeFeaturedDetails.dataset.homeMovieId = featured.id;
    }

    const recent = movieList.slice(0, 12);
    const hausaMovies = movieList.filter((movie) => String(movie.language || "").toLowerCase().includes("hausa"));
    renderHomeRail(homeSpotlightRail, movieList.filter((movie) => movie.posterUrl).slice(0, 8), text.noPosterTitles);
    renderHomeRail(homeLatestRail, recent, text.noMovies);
    renderHomeRail(homeHausaRail, hausaMovies, text.noHausa);

    if (homeMerlinRail) {
        homeMerlinRail.replaceChildren();
        const episodes = merlinEpisodes.slice(0, 5);
        if (episodes.length) {
            for (const episode of episodes) {
                const card = createMerlinEpisodeCard(episode);
                card.classList.add("home-merlin-card");
                homeMerlinRail.appendChild(card);
            }
        } else {
            const empty = document.createElement("p");
            empty.className = "home-empty-state";
            empty.textContent = !merlinLoaded
                ? text.loadingMerlin
                : merlinLoadError
                    ? merlinStatus.textContent
                    : text.noMerlin;
            homeMerlinRail.appendChild(empty);
        }
    }

    if (homeStudioRail) {
        homeStudioRail.replaceChildren();
        const studios = new Map();
        for (const movie of movieList) {
            const name = typeof movie.studio === "string" ? movie.studio.trim() : "";
            if (name) studios.set(name, (studios.get(name) || 0) + 1);
        }
        for (const [name, count] of [...studios.entries()].sort(([a], [b]) => a.localeCompare(b))) {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "home-studio-card";
            button.dataset.homeStudio = name;
            const studioName = document.createElement("strong");
            studioName.textContent = name;
            const movieCount = document.createElement("small");
            const text = homeCopy[currentHomeLanguage()];
            movieCount.textContent = `${count} ${count === 1 ? text.movieCount : text.moviesCount}`;
            button.append(studioName, movieCount);
            homeStudioRail.appendChild(button);
        }
        if (!studios.size) {
            const empty = document.createElement("p");
            empty.className = "home-empty-state";
            empty.textContent = homeCatalogError ? text.unavailable : text.noStudios;
            homeStudioRail.appendChild(empty);
        }
    }

    if (homeCategoryRail) {
        homeCategoryRail.replaceChildren();
        const categories = [...new Set(movieList.flatMap((movie) => movie.categories || []))].sort();
        for (const category of categories) {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "home-category-chip";
            button.dataset.homeCategory = category;
            button.textContent = category;
            homeCategoryRail.appendChild(button);
        }
        if (!categories.length) {
            const empty = document.createElement("p");
            empty.className = "home-empty-state";
            empty.textContent = homeCatalogError ? text.unavailable : text.noCategories;
            homeCategoryRail.appendChild(empty);
        }
    }
}

function showMovieFromHome(movieId, play = false) {
    document.querySelector('[data-screen="movies"]')?.click();
    void (async () => {
        await openMovieDetails(movieId);
        if (play && selectedMovie?.id === movieId && selectedMovie.hasVideo) {
            playMovieButton.click();
        }
    })();
}

document.querySelector("main")?.addEventListener("click", (event) => {
    const movieButton = event.target.closest("[data-home-movie-id]");
    if (movieButton) {
        showMovieFromHome(movieButton.dataset.homeMovieId, movieButton.id === "homeFeaturedWatch");
        return;
    }
    const studioButton = event.target.closest("[data-home-studio]");
    const categoryButton = event.target.closest("[data-home-category]");
    if (studioButton) {
        document.querySelector('[data-screen="search"]')?.click();
        const searchInput = document.getElementById("searchInput");
        const searchForm = document.getElementById("searchForm");
        if (searchInput && searchForm) {
            searchInput.value = studioButton.dataset.homeStudio;
            searchForm.requestSubmit();
        }
    } else if (categoryButton) {
        document.querySelector('[data-screen="movies"]')?.click();
        const categoryOption = [...categoryFilters.querySelectorAll("button")]
            .find((button) => button.textContent === categoryButton.dataset.homeCategory);
        categoryOption?.click();
    }
});

document.addEventListener("cineora:languagechange", () => renderHomeExperience());

function renderCategories() {
    categoryFilters.replaceChildren();
    const categories = [...new Set(movies.flatMap((movie) => movie.categories || []))].sort();
    if (!categories.length) return;
    const allButton = document.createElement("button");
    allButton.type = "button";
    allButton.textContent = "Duka";
    allButton.setAttribute("aria-pressed", String(!selectedCategory));
    allButton.addEventListener("click", () => {
        selectedCategory = "";
        renderCategories();
        renderMovies(movies);
    });
    categoryFilters.appendChild(allButton);
    for (const category of categories) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = category;
        button.setAttribute("aria-pressed", String(selectedCategory === category));
        button.addEventListener("click", () => {
            selectedCategory = category;
            renderCategories();
            renderMovies(movies);
        });
        categoryFilters.appendChild(button);
    }
}

async function loadMovies(query = "") {
    catalogStatus.textContent = "Ana É—auko bayanan fimâ€¦";
    try {
        const path = query ? `/api/movies?q=${encodeURIComponent(query)}` : "/api/movies";
        const { response, payload } = await fetchWithRetry(window.hfApiUrl(path), { credentials: "include" }, (result) => result.json());
        if (!response.ok) {
            const error = new Error(payload.error || `Movie search failed (${response.status}).`);
            error.payload = payload;
            throw error;
        }
        const data = payload;
        movies = data.movies;
        if (data.dailyFilmSearch) updateDailyFilmSearch(data.dailyFilmSearch);
        selectedCategory = "";
        catalogStatus.textContent = `${movies.length} ${movies.length === 1 ? "fim" : "fina-finai"} aka samu.`;
        renderCategories();
        renderMovies(movies);
        if (!query) {
            homeCatalogError = false;
            homeCatalogErrorMessage = "";
            homeMovies = movies;
            renderHomeExperience(homeMovies);
        }
        const movieId = new URLSearchParams(window.location.search).get("movie");
        if (movieId) await openMovieDetails(movieId, { updateHistory: false });
    } catch (error) {
        catalogStatus.textContent = `An kasa ɗauko kundin fina-finai: ${error.message}`;
        renderMovies([]);
        if (!query) {
            homeCatalogError = true;
            homeCatalogErrorMessage = error.message;
            homeMovies = [];
            renderHomeExperience([]);
        }
    }
}

function updateDailyFilmSearch(usage) {
    const status = document.getElementById("dailySearchStatus");
    if (!status || !usage) return;
    status.hidden = false;
    status.textContent = `Daily Film Searches: ${usage.count}/${usage.limit}` +
        (usage.resetAt ? ` · Resets ${new Date(usage.resetAt).toLocaleString()}.` : "");
    window.dispatchEvent(new CustomEvent("cineora:daily-search-usage", { detail: usage }));
}

async function openMovieDetails(movieId, { updateHistory = true } = {}) {
    selectedMovie = null;
    movieDetailSection.hidden = false;
    catalogSection.hidden = true;
    movieDetailTitle.textContent = "Ana ɗauko bayanan fim…";
    movieDetailMeta.textContent = "";
    movieDetailEpisode.textContent = "";
    movieDetailDescription.textContent = "";
    movieDetailStatus.textContent = "";
    moviePlaybackStatus.textContent = "";
    movieDetailPoster.hidden = true;
    playMovieButton.disabled = true;
    resetMovieVideo();
    if (updateHistory) {
        window.history.pushState({ movieId }, "", `/?movie=${encodeURIComponent(movieId)}`);
    }
    movieDetailSection.scrollIntoView({ behavior: "smooth", block: "start" });

    try {
        const { movie } = await apiRequest(`/api/movies/${encodeURIComponent(movieId)}`);
        selectedMovie = movie;
        movieDetailTitle.textContent = movie.hausaTitle
            ? `${movie.hausaTitle} · ${movie.originalTitle || movie.title}`
            : movie.title;
        movieDetailMeta.textContent = [
            movie.studio,
            movie.language,
            movie.country,
            movie.year,
            movie.durationSeconds ? formatDuration(movie.durationSeconds) : null
        ].filter(Boolean).join(" · ");
        if (movie.actors?.length) {
            movieDetailMeta.textContent += ` · Jarumai: ${movie.actors.join(", ")}`;
        }
        const episode = movie.episodes?.find((item) => item && typeof item === "object");
        movieDetailEpisode.textContent = episode
            ? [
                episode.seasonNumber ? `Season ${episode.seasonNumber}` : null,
                episode.episodeNumber ? `Episode ${episode.episodeNumber}` : null
            ].filter(Boolean).join(" · ")
            : "";
        movieDetailDescription.textContent = movie.description || "Ba a saka bayani ba tukuna.";
        movieDetailStatus.textContent = `Fingerprint: ${movieStatusName(movie.processingStatus)}`;
        if (movie.posterUrl) {
            movieDetailPoster.src = window.hfApiUrl(movie.posterUrl);
            movieDetailPoster.alt = `Poster: ${movie.title}`;
            movieDetailPoster.hidden = false;
        }
        playMovieButton.disabled = !movie.hasVideo;
        if (!movie.hasVideo) moviePlaybackStatus.textContent = "Ba a sami fayil ɗin bidiyo ba.";
    } catch (error) {
        movieDetailTitle.textContent = "An kasa buɗe bayanan fim";
        moviePlaybackStatus.textContent = error.message;
    }
}

function resetMovieVideo() {
    movieVideoPlayer.pause();
    movieVideoPlayer.removeAttribute("src");
    movieVideoPlayer.hidden = true;
    movieVideoPlayer.muted = false;
    movieVideoPlayer.volume = 1;
    movieVideoPlayer.load();
}

function closeMovieDetails({ updateHistory = true } = {}) {
    movieDetailSection.hidden = true;
    catalogSection.hidden = false;
    selectedMovie = null;
    resetMovieVideo();
    if (updateHistory) window.history.pushState({}, "", "/#movies");
}

document.getElementById("backToMoviesButton").addEventListener("click", () => closeMovieDetails());
playMovieButton.addEventListener("click", () => {
    if (!selectedMovie?.hasVideo) return;
    moviePlaybackStatus.textContent = "Ana buɗe bidiyo…";
    movieVideoPlayer.src = window.hfApiUrl(`/api/movies/${encodeURIComponent(selectedMovie.id)}/video`);
    movieVideoPlayer.hidden = false;
    movieVideoPlayer.muted = false;
    movieVideoPlayer.volume = 1;
    movieVideoPlayer.load();
    const playback = movieVideoPlayer.play();
    if (playback) {
        playback.then(() => {
            moviePlaybackStatus.textContent = "Bidiyo yana kunne da sauti.";
        }).catch(() => {
            moviePlaybackStatus.textContent = "Chrome bai fara bidiyon ba. Danna PLAY a cikin bidiyon ko gwada fayil MP4 mai H.264 da AAC.";
        });
    }
});
movieVideoPlayer.addEventListener("error", () => {
    moviePlaybackStatus.textContent = "Chrome bai iya karanta codec ɗin bidiyon ba. Gwada MP4 mai H.264 da AAC; ba a kashe sautin bidiyon ba.";
});
window.addEventListener("popstate", () => {
    const movieId = new URLSearchParams(window.location.search).get("movie");
    if (movieId) void openMovieDetails(movieId, { updateHistory: false });
    else closeMovieDetails({ updateHistory: false });
});

function createMerlinEpisodeCard(episode) {
    const card = document.createElement("article");
    card.className = "merlin-card";
    const poster = document.createElement("img");
    poster.className = "merlin-poster";
    poster.src = window.hfApiUrl(episode.posterUrl || merlinSeasonOnePosterUrl);
    poster.alt = `Poster na MERLIN Season 1 — ${episode.title}`;
    poster.loading = "lazy";
    poster.onerror = () => {
        const fallback = document.createElement("div");
        fallback.className = "merlin-poster merlin-poster-empty";
        fallback.textContent = "MERLIN SEASON 1";
        poster.replaceWith(fallback);
    };
    card.appendChild(createMerlinPosterLink(poster, `Duba bayanan fim ɗin MERLIN Season 1 — ${episode.title}`));

    const content = document.createElement("div");
    content.className = "merlin-card-content";
    const heading = document.createElement("h3");
    heading.textContent = episode.title;
    const number = document.createElement("p");
    number.textContent = `Episode ${String(episode.episodeNumber).padStart(2, "0")}`;
    content.append(heading, number);
    if (episode.description) {
        const description = document.createElement("p");
        description.textContent = episode.description;
        content.appendChild(description);
    }
    const playButton = document.createElement("button");
    playButton.type = "button";
    playButton.className = "merlin-play-button";
    playButton.textContent = episode.hasVideo ? "Kunna episode" : "Ba a ɗora bidiyo ba";
    playButton.disabled = !episode.hasVideo;
    if (episode.hasVideo) {
        playButton.addEventListener("click", () => openMerlinPlayer(episode));
    }
    content.appendChild(playButton);
    card.appendChild(content);
    return card;
}

function openMerlinPlayer(episode) {
    merlinPlayerTitle.textContent = episode.title;
    merlinPlayerStatus.textContent = "";
    merlinVideoPlayer.src = window.hfApiUrl(episode.videoUrl);
    merlinVideoPlayer.poster = episode.posterUrl || merlinSeasonOnePosterUrl;
    merlinVideoPlayer.load();
    merlinPlayerDialog.showModal();
    const playback = merlinVideoPlayer.play();
    if (playback) {
        playback.catch(() => {
            merlinPlayerStatus.textContent = "Danna maɓallin play idan bidiyon bai fara ba.";
        });
    }
}

async function loadMerlinEpisodes() {
    merlinStatus.textContent = "Ana ɗauko tarin Merlin…";
    try {
        const data = await apiRequest("/api/merlin");
        merlinEpisodes = Array.isArray(data.episodes) ? data.episodes : [];
        merlinLoadError = false;
        merlinLoaded = true;
        merlinEpisodesContainer.replaceChildren(...merlinEpisodes.map(createMerlinEpisodeCard));
        merlinStatus.textContent = `${data.episodes.length} slots na Merlin.`;
        renderHomeExperience();
    } catch (error) {
        merlinEpisodes = [];
        merlinLoadError = true;
        merlinLoaded = true;
        renderHomeExperience();
        merlinStatus.textContent = `An kasa ɗauko tarin Merlin: ${error.message}`;
    }
}

document.getElementById("closeMerlinPlayer").addEventListener("click", () => {
    merlinPlayerDialog.close();
});
merlinPlayerDialog.addEventListener("close", () => {
    merlinVideoPlayer.pause();
    merlinVideoPlayer.removeAttribute("src");
    merlinVideoPlayer.removeAttribute("poster");
    merlinVideoPlayer.load();
});
merlinVideoPlayer.addEventListener("error", () => {
    merlinPlayerStatus.textContent = "An kasa kunna bidiyon. A iPhone/Safari, yi amfani da MP4 mai H.264 da AAC; wasu codecs ba sa aiki.";
});

function renderIdentification(data, target) {
    target.replaceChildren();
    if (!data.identified) {
        const message = document.createElement("p");
        message.className = "empty-state";
        message.textContent = data.message;
        target.appendChild(message);
        return;
    }
    const movie = data.movie;
    const card = document.createElement("article");
    card.className = "result-card";
    if (movie.posterUrl || isMerlinSeasonOne(movie)) {
        const poster = document.createElement("img");
        const isMerlin = isMerlinSeasonOne(movie);
        poster.src = window.hfApiUrl(movie.posterUrl || (isMerlin ? merlinSeasonOnePosterUrl : ""));
        poster.alt = `Poster: ${movie.title}`;
        card.appendChild(isMerlin
            ? createMerlinPosterLink(poster, "Duba bayanan fim ɗin MERLIN")
            : poster);
    }
    const copy = document.createElement("div");
    const title = document.createElement("h3");
    title.textContent = movie.title;
    const facts = document.createElement("p");
    facts.textContent = [
        movie.hausaTitle,
        movie.originalTitle,
        movie.studio,
        movie.language,
        movie.episode?.seasonNumber ? `Season ${movie.episode.seasonNumber}` : null,
        movie.episode?.episodeNumber ? `Episode ${movie.episode.episodeNumber}` : null,
        movie.durationSeconds ? formatDuration(movie.durationSeconds) : null
    ].filter(Boolean).join(" · ");
    const timestamp = document.createElement("p");
    timestamp.textContent = `Wurin da aka yi daidai: ${formatDuration(movie.timestampSeconds)}`;
    const confidence = document.createElement("p");
    confidence.className = "match-confidence";
    confidence.textContent = `Daidaiton fingerprint: ${movie.confidence}% · ${movie.matchedBy}`;
    copy.append(title, facts, timestamp, confidence);
    card.appendChild(copy);
    target.appendChild(card);
}

document.getElementById("searchForm").addEventListener("submit", (event) => {
    event.preventDefault();
    loadMovies(new FormData(event.currentTarget).get("q").trim());
});

document.querySelectorAll(".identify-card").forEach((form) => {
    form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const button = form.querySelector("button");
        button.disabled = true;
        button.textContent = "Ana tantancewa…";
        identificationResult.textContent = "";
        try {
            const data = await apiRequest(`/api/identify/${form.dataset.kind}`, {
                method: "POST",
                body: new FormData(form)
            });
            renderIdentification(data, identificationResult);
        } catch (error) {
            const message = document.createElement("p");
            message.className = "empty-state";
            message.textContent = `An kasa tantance samfurin: ${error.message}`;
            identificationResult.replaceChildren(message);
        } finally {
            button.disabled = false;
            button.textContent = form.dataset.kind === "image"
                ? "Gano daga hoto"
                : form.dataset.kind === "audio"
                    ? "Gano daga sauti"
                    : "Gano daga bidiyo";
        }
    });
});

const cameraDialog = document.getElementById("cameraDialog");
const cameraPreview = document.getElementById("cameraPreview");
const cameraDialogStatus = document.getElementById("cameraDialogStatus");
let stillCameraStream = null;

function explainCaptureError(error) {
    if (error?.name === "NotAllowedError" || error?.name === "PermissionDeniedError") {
        return "Ba a ba app izinin camera ko makirufo ba. Ka ba da izini sannan ka sake gwadawa.";
    }
    if (error?.name === "NotFoundError" || error?.name === "DevicesNotFoundError") {
        return "Ba a sami camera ko makirufo a wannan na'urar ba.";
    }
    if (error?.name === "NotReadableError" || error?.name === "TrackStartError") {
        return "Wani app na amfani da camera ko makirufo. Rufe shi sannan ka sake gwadawa.";
    }
    if (error?.name === "NotSupportedError") {
        return "Wannan na'urar ba ta tallafa wa rikodi kai tsaye ba. Zaɓi fayil daga wayarka.";
    }
    return error?.message || "An kasa amfani da camera ko makirufo. Zaɓi fayil daga wayarka.";
}

function setIdentificationFile(form, blob, filename) {
    const input = form.querySelector('input[name="sample"]');
    const file = new File([blob], filename, { type: blob.type || "application/octet-stream" });
    const transfer = new DataTransfer();
    transfer.items.add(file);
    input.files = transfer.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
}

function stopStillCamera() {
    stillCameraStream?.getTracks().forEach((track) => track.stop());
    stillCameraStream = null;
    cameraPreview.srcObject = null;
}

document.querySelector("[data-take-photo]")?.addEventListener("click", async () => {
    cameraDialogStatus.textContent = "Ana buɗe camera…";
    cameraDialog.showModal();
    try {
        stillCameraStream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: "environment" } },
            audio: false
        });
        cameraPreview.srcObject = stillCameraStream;
        await cameraPreview.play();
        cameraDialogStatus.textContent = "Ka daidaita hoton, sannan ka taɓa Ɗauki hoto.";
    } catch (error) {
        cameraDialogStatus.textContent = explainCaptureError(error);
    }
});

document.getElementById("closeCameraButton")?.addEventListener("click", () => cameraDialog.close());
cameraDialog?.addEventListener("close", stopStillCamera);
document.getElementById("takePhotoButton")?.addEventListener("click", () => {
    const form = document.querySelector('.identify-card[data-kind="image"]');
    const status = form?.querySelector('[data-capture-status="image"]');
    if (!cameraPreview.videoWidth || !cameraPreview.videoHeight) {
        cameraDialogStatus.textContent = "Jira camera ta nuna hoto kafin ɗauka.";
        return;
    }
    const canvas = document.createElement("canvas");
    canvas.width = cameraPreview.videoWidth;
    canvas.height = cameraPreview.videoHeight;
    canvas.getContext("2d").drawImage(cameraPreview, 0, 0);
    canvas.toBlob((blob) => {
        if (!blob) {
            cameraDialogStatus.textContent = "An kasa ƙirƙirar hoton.";
            return;
        }
        setIdentificationFile(form, blob, "hoton-camera.jpg");
        status.textContent = "An ɗauki hoto. Taɓa Gano daga hoto don ci gaba.";
        cameraDialog.close();
    }, "image/jpeg", 0.9);
});

document.querySelectorAll("[data-record-media]").forEach((button) => {
    let recorder = null;
    let activeStream = null;
    let stopTimer = null;
    button.addEventListener("click", async () => {
        const kind = button.dataset.recordMedia;
        const form = button.closest(".identify-card");
        const status = form.querySelector(`[data-capture-status="${kind}"]`);
        if (recorder?.state === "recording") {
            recorder.stop();
            button.disabled = true;
            button.textContent = "Ana kammala rikodi…";
            return;
        }
        if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
            status.textContent = explainCaptureError({ name: "NotSupportedError" });
            return;
        }
        button.disabled = true;
        status.textContent = kind === "audio" ? "Ana buƙatar izinin makirufo…" : "Ana buƙatar izinin camera da makirufo…";
        try {
            activeStream = await navigator.mediaDevices.getUserMedia(kind === "audio"
                ? { audio: true }
                : { video: { facingMode: { ideal: "environment" } }, audio: true });
            const options = {};
            const preferredTypes = kind === "audio"
                ? ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"]
                : ["video/webm;codecs=vp8,opus", "video/webm", "video/mp4"];
            options.mimeType = preferredTypes.find((type) => MediaRecorder.isTypeSupported(type));
            recorder = new MediaRecorder(activeStream, options.mimeType ? options : undefined);
            const chunks = [];
            recorder.addEventListener("dataavailable", (event) => {
                if (event.data.size) chunks.push(event.data);
            });
            recorder.addEventListener("error", (event) => {
                status.textContent = explainCaptureError(event.error);
            });
            recorder.addEventListener("stop", () => {
                clearTimeout(stopTimer);
                activeStream?.getTracks().forEach((track) => track.stop());
                activeStream = null;
                const type = recorder.mimeType || (kind === "audio" ? "audio/webm" : "video/webm");
                const extension = type.includes("mp4") ? (kind === "audio" ? "m4a" : "mp4") : "webm";
                const blob = new Blob(chunks, { type });
                if (blob.size) {
                    setIdentificationFile(form, blob, `rikodi.${extension}`);
                    status.textContent = "An shirya rikodin. Taɓa maɓallin ganowa don ci gaba.";
                } else {
                    status.textContent = "Rikodin bai ƙunshi sauti ko bidiyo ba. Sake gwadawa.";
                }
                button.disabled = false;
                button.textContent = kind === "audio" ? "Yi rikodin sauti na sakan 20" : "Yi rikodin bidiyo na sakan 20";
            }, { once: true });
            recorder.start(500);
            status.textContent = "Ana rikodi… zai tsaya da kansa bayan sakan 20.";
            button.textContent = "Tsaya rikodi yanzu";
            button.disabled = false;
            stopTimer = setTimeout(() => {
                if (recorder?.state === "recording") recorder.stop();
            }, 20_000);
        } catch (error) {
            activeStream?.getTracks().forEach((track) => track.stop());
            activeStream = null;
            button.disabled = false;
            status.textContent = explainCaptureError(error);
        }
    });
});

const assistantForm = document.getElementById("assistantForm");
const assistantInput = document.getElementById("chatInput");
const assistantSendButton = document.getElementById("assistantSendButton");
const assistantMediaInput = document.getElementById("assistantMediaInput");
const assistantAttachmentStatus = document.getElementById("assistantAttachmentStatus");
const assistantClearAttachment = document.getElementById("assistantClearAttachment");
const assistantRetryButton = document.getElementById("assistantRetryButton");
const assistantHistorySidebar = document.getElementById("assistantHistorySidebar");
const assistantHistoryToggle = document.getElementById("assistantHistoryToggle");
const assistantMessages = document.getElementById("chatMessages");
const assistantWelcomeTemplate = document.getElementById("mohammadWelcome")?.cloneNode(true) || null;
const assistantModelStatus = document.getElementById("mohammadModelStatus");
const assistantRequestStatus = document.getElementById("assistantRequestStatus");
let assistantHistory = [];
let assistantAuthenticated = false;
let assistantController = null;
let assistantSpeaking = false;
let assistantSpeakingMessage = null;
let assistantSoundEnabled = true;
let assistantSessionChats = [];
let assistantRetryRequest = null;

function appendAssistantMessage(role, text, isError = false) {
    document.getElementById("mohammadWelcome")?.remove();
    const message = document.createElement("article");
    message.className = `chat-message${isError ? " error" : ""}`;
    message.dataset.chatRole = role;
    message.dataset.chatText = text;
    const heading = document.createElement("div");
    heading.className = "mohammad-message-heading";
    heading.textContent = role === "user" ? "You" : "Mohammad AI";
    const content = document.createElement("div");
    content.className = "mohammad-message-content";
    content.textContent = text;
    message.append(heading, content);
    if (role !== "user" && !isError) {
        const actions = document.createElement("div");
        actions.className = "mohammad-message-actions";
        actions.hidden = !text;
        actions.innerHTML = '<button type="button" data-voice-action="speak" aria-label="Listen to this response">▶ Listen</button><button type="button" data-voice-action="pause" aria-label="Pause or resume audio" disabled>Ⅱ Pause</button><button type="button" data-voice-action="replay" aria-label="Replay this response">↻ Replay</button><span class="mohammad-voice-status" role="status" aria-live="polite"></span>';
        message.append(actions);
    }
    assistantMessages.appendChild(message);
    assistantMessages.scrollTop = assistantMessages.scrollHeight;
    return message;
}

function setAssistantSpeaking(speaking, message = null) {
    assistantSpeaking = speaking;
    document.querySelectorAll(".assistant-avatar, .mohammad-identity-avatar, .mohammad-banner-robot").forEach((avatar) =>
        avatar.classList.toggle("speaking", speaking));
    assistantMessages.querySelectorAll(".chat-message.is-speaking").forEach((item) =>
        item.classList.remove("is-speaking"));
    assistantSpeakingMessage = speaking ? message : null;
    assistantSpeakingMessage?.classList.add("is-speaking");
    const status = document.getElementById("assistantRequestStatus");
    if (status) {
        status.textContent = speaking ? "Mohammad AI yana kunna…" : "";
    }
}

let assistantAudio = null;
let assistantAudioUrl = null;
let assistantAudioText = "";
let assistantTtsController = null;

function stopAssistantAudio() {
    const stoppedAudio = assistantAudio;
    assistantTtsController?.abort();
    assistantTtsController = null;
    if (assistantAudio) {
        assistantAudio.pause();
        assistantAudio.src = "";
        assistantAudio = null;
    }
    window.dispatchEvent(new CustomEvent("mohammad-audio-state", { detail: { state: "stop", audio: stoppedAudio } }));
    setAssistantSpeaking(false);

    if (assistantAudioUrl) {
        URL.revokeObjectURL(assistantAudioUrl);
        assistantAudioUrl = null;
    }
    assistantAudioText = "";
}

async function speakText(text, message = null, replay = false) {
    const cleanText = String(text || "").trim();
    const messageStatus = message?.querySelector(".mohammad-voice-status");
    if (!cleanText || !assistantSoundEnabled) {
        if (messageStatus) messageStatus.textContent = "Turn on Murivo voice to listen.";
        return;
    }
    // This event is emitted only from an explicit user voice-control click.
    window.dispatchEvent(new CustomEvent("mohammad-audio-requested"));

    if (assistantAudio && assistantAudioText === cleanText) {
        if (replay) { assistantAudio.currentTime = 0; await assistantAudio.play(); }
        else if (assistantAudio.paused) await assistantAudio.play();
        else assistantAudio.pause();
        const pauseButton = message?.querySelector('[data-voice-action="pause"]');
        if (pauseButton) { pauseButton.disabled = false; pauseButton.textContent = assistantAudio.paused ? "▶ Resume" : "Ⅱ Pause"; }
        if (messageStatus) messageStatus.textContent = assistantAudio.paused ? "Paused" : "Playing Murivo audio";
        return;
    }

    stopAssistantAudio();
    const ttsController = new AbortController();
    assistantTtsController = ttsController;
    if (messageStatus) messageStatus.textContent = "Preparing Murivo audio…";

    try {
        const response = await fetch(window.hfApiUrl("/api/mohammad-ai/tts"), {
            method: "POST",
            credentials: "include",
            headers: {
                "Content-Type": "application/json"
            },
            body: JSON.stringify({
                text: cleanText,
                provider: "murivo"
            }),
            signal: ttsController.signal
        });

        if (!response.ok) {
            throw new Error("Murivo TTS bai samu damar samar da sauti ba.");
        }

        const blob = await response.blob();

        if (assistantTtsController !== ttsController) return;

        if (!blob.size) {
            throw new Error("Ba a samu sautin Murivo ba.");
        }

        assistantAudioUrl = URL.createObjectURL(blob);

        const audio = new Audio(assistantAudioUrl);
        assistantAudio = audio;
        assistantAudioText = cleanText;
        const pauseButton = message?.querySelector('[data-voice-action="pause"]');
        if (pauseButton) pauseButton.disabled = false;

        audio.onended = () => {
            window.dispatchEvent(new CustomEvent("mohammad-audio-state", { detail: { state: "ended", audio } }));
            if (assistantAudio === audio) {
                stopAssistantAudio();
                if (messageStatus) messageStatus.textContent = "Playback finished. Select Replay to hear it again.";
            }
        };

        audio.onerror = () => {
            window.dispatchEvent(new CustomEvent("mohammad-audio-state", { detail: { state: "error", audio } }));
            if (assistantAudio === audio) {
                stopAssistantAudio();
                if (messageStatus) messageStatus.textContent = "Audio playback failed. Select Listen to retry.";
                console.warn("[Mohammad AI] Murivo audio playback failed.");
            }
        };

        audio.onplay = () => {
            window.dispatchEvent(new CustomEvent("mohammad-audio-state", { detail: { state: "play", audio } }));
            if (assistantAudio === audio) setAssistantSpeaking(true, message);
        };
        audio.onpause = () => {
            window.dispatchEvent(new CustomEvent("mohammad-audio-state", { detail: { state: "pause", audio } }));
            if (assistantAudio === audio && !audio.ended) setAssistantSpeaking(false);
        };

        await audio.play();
        if (pauseButton) pauseButton.textContent = "Ⅱ Pause";
        if (messageStatus) messageStatus.textContent = "Playing Murivo audio";

    } catch (error) {
        if (error.name === "AbortError") return;
        console.warn("[Mohammad AI] Murivo TTS request failed.");
        stopAssistantAudio();
        if (messageStatus) messageStatus.textContent = "Murivo audio is unavailable. Select Listen to retry.";
    }
}
async function loadMohammadStatus(authenticated) {
    assistantAuthenticated = authenticated;
    assistantInput.disabled = !authenticated;
    assistantSendButton.disabled = !authenticated;
    assistantMediaInput.disabled = !authenticated;
    document.getElementById("assistantMicButton")?.toggleAttribute("disabled", !authenticated);
    assistantInput.placeholder = authenticated ? "Rubuta tambayarka..." : "Sign in to use Mohammad AI";
    if (authenticated && assistantWelcomeTemplate && !assistantMessages.querySelector(".chat-message")) {
        assistantMessages.replaceChildren(assistantWelcomeTemplate.cloneNode(true));
    }
    if (!authenticated) {
        assistantController?.abort();
        assistantController = null;
        assistantRetryRequest = null;
        assistantRetryButton.hidden = true;
        assistantMediaInput.value = "";
        updateAssistantAttachmentStatus();
        assistantHistory = [];
        assistantSessionChats = [];
        assistantMessages.replaceChildren();
        assistantMessages.appendChild(Object.assign(document.createElement("p"), {
            className: "chat-message",
            textContent: "Sign in to use Mohammad AI."
        }));
        assistantModelStatus.textContent = "Sign in to check Mohammad AI availability.";
        assistantRequestStatus.textContent = "";
        assistantMessages.setAttribute("aria-busy", "false");
        assistantHistorySidebar.classList.remove("is-open");
        assistantHistoryToggle.setAttribute("aria-expanded", "false");
        return;
    }

    assistantModelStatus.textContent = "Ana duba local AI…";
    try {
        const status = await apiRequest("/api/mohammad-ai/status", { cache: "no-store" });
        const providerStatuses = [
            ["Gemini", status.providers?.gemini],
            ["OpenAI", status.providers?.openai],
            ["Ollama", status.providers?.ollama || status.providers?.local]
        ].map(([name, provider]) => `${name}: ${provider?.status || "not-tested"}`);
        assistantModelStatus.textContent =
            `Mohammad AI - ${providerStatuses.join("; ")}. Overall: ${status.availabilityStatus || "not-tested"}.`;
    } catch (error) {
        assistantModelStatus.textContent = `Ba a iya duba matsayin AI: ${error.message}`;
    }
}

window.addEventListener("hf:auth", (event) => {
    void loadMohammadStatus(Boolean(event.detail?.authenticated));
});

async function sendAssistantMessage({ question, mediaFile = null, saveUserMessage = true }) {
    if (!assistantAuthenticated) {
        assistantRequestStatus.textContent = "Sign in to use Mohammad AI.";
        return;
    }
    const userText = question || (mediaFile ? "Please analyze this attachment." : "");
    if (!userText && !mediaFile) return;

    if (!saveUserMessage) {
        assistantMessages.querySelectorAll(".chat-message.error").forEach((message) => message.remove());
    }
    if (saveUserMessage) {
        appendAssistantMessage("user", mediaFile ? `${userText}\nAttachment: ${mediaFile.name}` : userText);
    }
    assistantSendButton.disabled = true;
    assistantRetryButton.hidden = true;
    assistantMessages.setAttribute("aria-busy", "true");
    assistantRequestStatus.textContent = mediaFile ? "Uploading media for analysis…" : "Mohammad AI is thinking…";
    const answer = appendAssistantMessage("assistant", "");
    const requestController = new AbortController();
    assistantController = requestController;

    try {
        let answerText = "";
        let verifiedSources = [];
        if (mediaFile) {
            const formData = new FormData();
            formData.append("media", mediaFile, mediaFile.name);
            formData.append("message", question);
            formData.append("history", JSON.stringify(assistantHistory));
            const response = await fetch(window.hfApiUrl("/api/mohammad-ai/media"), {
                method: "POST",
                credentials: "include",
                body: formData,
                signal: requestController.signal
            });
            const payload = await response.json().catch(() => ({}));
            if (!response.ok) {
                const error = new Error(payload.error || `Media analysis failed (${response.status}).`);
                error.status = response.status; error.payload = payload; throw error;
            }
            if (Number.isSafeInteger(payload.credits)) window.dispatchEvent(new CustomEvent("cineora:credit-balance", { detail: { credits: payload.credits } }));
            answerText = typeof payload.answer === "string" ? payload.answer.trim() : "";
            verifiedSources = Array.isArray(payload.sources) ? payload.sources : [];
        } else {
            const response = await fetch(window.hfApiUrl("/api/mohammad-ai/chat"), {
                method: "POST",
                credentials: "include",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ message: question, history: assistantHistory }),
                signal: requestController.signal
            });
            if (!response.ok) {
                const payload = await response.json().catch(() => ({}));
                const error = new Error(payload.error || `The request failed (${response.status}).`);
                error.status = response.status; error.payload = payload; throw error;
            }
            if (!response.body) throw new Error("This browser cannot read the streamed response. Try another browser.");

            const reader = response.body.getReader();
            const decoder = new TextDecoder();
            let pending = "";
            let streamError = "";
            const appendLine = (line) => {
                if (!line.trim()) return;
                const payload = JSON.parse(line);
                if (typeof payload.token === "string") answerText += payload.token;
                if (Array.isArray(payload.sources)) verifiedSources = payload.sources;
                if (Number.isSafeInteger(payload.credits)) window.dispatchEvent(new CustomEvent("cineora:credit-balance", { detail: { credits: payload.credits } }));
                if (typeof payload.error === "string") streamError = payload.error;
                answer.querySelector(".mohammad-message-content").textContent = answerText || streamError;
                answer.dataset.chatText = answerText || streamError;
                assistantMessages.scrollTop = assistantMessages.scrollHeight;
            };
            try {
                while (true) {
                    const { done, value } = await reader.read();
                    if (done) break;
                    pending += decoder.decode(value, { stream: true });
                    const lines = pending.split("\n");
                    pending = lines.pop() || "";
                    for (const line of lines) appendLine(line);
                }
                pending += decoder.decode();
                if (pending.trim()) appendLine(pending);
            } finally {
                reader.releaseLock();
            }
            if (streamError) throw new Error(streamError);
        }
        if (!answerText) throw new Error("Mohammad AI did not return a response. Try again.");

        answer.querySelector(".mohammad-message-content").textContent = answerText;
        answer.dataset.chatText = answerText;
        const safeSources = verifiedSources.filter((source) => {
            try { return ["http:", "https:"].includes(new URL(source?.uri).protocol); }
            catch { return false; }
        }).slice(0, 8);
        if (safeSources.length) {
            const sourceList = document.createElement("section");
            sourceList.className = "mohammad-source-list";
            const heading = document.createElement("strong");
            heading.textContent = "Verified search sources";
            const list = document.createElement("ul");
            safeSources.forEach((source) => {
                const item = document.createElement("li");
                const link = document.createElement("a");
                link.href = new URL(source.uri).href;
                link.target = "_blank";
                link.rel = "noopener noreferrer";
                link.textContent = String(source.title || new URL(source.uri).hostname).slice(0, 200);
                item.appendChild(link);
                list.appendChild(item);
            });
            sourceList.append(heading, list);
            answer.appendChild(sourceList);
        }
        const voiceActions = answer.querySelector(".mohammad-message-actions");
        if (voiceActions) voiceActions.hidden = false;
        assistantHistory = [
            ...assistantHistory,
            { role: "user", content: userText },
            { role: "assistant", content: answerText }
        ].slice(-8);
        assistantRetryRequest = null;
        assistantRetryButton.hidden = true;
        assistantRequestStatus.textContent = "Response complete.";
        if (mediaFile) {
            assistantMediaInput.value = "";
            updateAssistantAttachmentStatus();
        }
    } catch (error) {
        if (error.name !== "AbortError") {
            answer.classList.add("error");
            answer.querySelector(".mohammad-message-content").textContent = `Mohammad AI could not reply: ${error.message}`;
            if (error.payload?.upgradeUrl) {
                const upgradeLink = document.createElement("a"); upgradeLink.href = error.payload.upgradeUrl;
                upgradeLink.className = "mohammad-upgrade-link"; upgradeLink.textContent = "Upgrade Account";
                answer.appendChild(upgradeLink);
            }
            answer.dataset.chatText = error.message;
            assistantRetryRequest = { question, mediaFile };
            assistantRequestStatus.textContent = "The response failed. Check your connection and try again.";
            assistantRetryButton.hidden = false;
        }
    } finally {
        if (assistantController === requestController) assistantController = null;
        assistantMessages.setAttribute("aria-busy", "false");
        assistantSendButton.disabled = !assistantAuthenticated;
    }
}

function updateAssistantAttachmentStatus() {
    const file = assistantMediaInput.files?.[0];
    assistantAttachmentStatus.textContent = file ? `Attached: ${file.name}` : "";
    assistantClearAttachment.hidden = !file;
}

assistantMediaInput.addEventListener("change", updateAssistantAttachmentStatus);
assistantClearAttachment.addEventListener("click", () => {
    assistantMediaInput.value = "";
    updateAssistantAttachmentStatus();
    assistantMediaInput.focus();
});
assistantForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const question = assistantInput.value.trim();
    const mediaFile = assistantMediaInput.files?.[0] || null;
    if (!question && !mediaFile) {
        assistantRequestStatus.textContent = "Write a message or attach an image/video first.";
        assistantInput.focus();
        return;
    }
    assistantRetryRequest = { question, mediaFile };
    assistantInput.value = "";
    void sendAssistantMessage({ question, mediaFile });
});
assistantRetryButton.addEventListener("click", () => {
    if (assistantRetryRequest) void sendAssistantMessage({ ...assistantRetryRequest, saveUserMessage: false });
});
assistantInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        assistantForm.requestSubmit();
    }
});

const assistantNewConversation = document.getElementById("assistantNewConversation");
const assistantHistoryList = document.getElementById("assistantHistoryList");
const assistantHistoryDetails = document.getElementById("assistantHistoryDetails");
function renderAssistantHistory() {
    if (!assistantHistoryList) return;
    assistantHistoryList.replaceChildren();
    if (!assistantSessionChats.length) {
        assistantHistoryList.textContent = "Conversations from this session appear here.";
        return;
    }
    assistantSessionChats.forEach((conversation, index) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "assistant-history-item";
        button.dataset.conversationIndex = String(index);
        button.textContent = conversation.title;
        assistantHistoryList.appendChild(button);
    });
}
assistantNewConversation?.addEventListener("click", () => {
    const messages = [...assistantMessages.querySelectorAll(".chat-message")]
        .map((message) => ({ role: message.dataset.chatRole || "assistant", text: message.dataset.chatText || message.textContent.replace(/^(Kai|Mohammad AI):\\s*/, "") }))
        .filter((message) => message.text.trim());
    const firstQuestion = messages.find((message) => message.role === "user")?.text || "New conversation";
    if (messages.some((message) => message.role === "user")) {
        assistantSessionChats.unshift({ title: firstQuestion.slice(0, 64), messages });
        assistantSessionChats = assistantSessionChats.slice(0, 12);
        renderAssistantHistory();
    }
    assistantController?.abort();
    assistantController = null;
    assistantRetryRequest = null;
    assistantRetryButton.hidden = true;
    assistantMediaInput.value = "";
    updateAssistantAttachmentStatus();
    assistantRequestStatus.textContent = "";
    assistantMessages.setAttribute("aria-busy", "false");
    stopAssistantAudio();
    setAssistantSpeaking(false);
    assistantHistory = [];
    assistantMessages.replaceChildren(assistantWelcomeTemplate?.cloneNode(true) || document.createElement("div"));
    if (assistantHistoryDetails) assistantHistoryDetails.open = false;
    assistantHistorySidebar.classList.remove("is-open");
    assistantHistoryToggle.setAttribute("aria-expanded", "false");
    assistantInput.focus();
});
assistantHistoryList?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-conversation-index]");
    if (!button) return;
    const conversation = assistantSessionChats[Number(button.dataset.conversationIndex)];
    if (!conversation) return;
    assistantController?.abort();
    assistantController = null;
    stopAssistantAudio();
    assistantHistory = conversation.messages.slice(-8).map(({ role, text }) => ({ role: role === "user" ? "user" : "assistant", content: text }));
    assistantMessages.replaceChildren();
    conversation.messages.forEach(({ role, text }) => appendAssistantMessage(role, text));
    if (assistantHistoryDetails) assistantHistoryDetails.open = false;
    assistantHistorySidebar.classList.remove("is-open");
    assistantHistoryToggle.setAttribute("aria-expanded", "false");
});

assistantMessages.addEventListener("click", (event) => {
    const button = event.target.closest("[data-voice-action]");
    if (!button) return;
    const message = button.closest(".chat-message");
    if (!message || message.dataset.chatRole !== "assistant") return;
    const action = button.dataset.voiceAction;
    void speakText(message.dataset.chatText, message, action === "replay");
});

assistantHistoryToggle.addEventListener("click", () => {
    const isOpen = assistantHistorySidebar.classList.toggle("is-open");
    assistantHistoryToggle.setAttribute("aria-expanded", String(isOpen));
});

const assistantSoundToggle = document.getElementById("assistantSoundToggle");
assistantSoundToggle?.addEventListener("click", () => {
    assistantSoundEnabled = !assistantSoundEnabled;
    assistantSoundToggle.setAttribute("aria-pressed", String(assistantSoundEnabled));
    assistantSoundToggle.setAttribute("aria-label", assistantSoundEnabled ? "Turn Murivo voice off" : "Turn Murivo voice on");
    assistantSoundToggle.title = assistantSoundEnabled ? "Murivo voice on" : "Murivo voice off";
    assistantSoundToggle.classList.toggle("is-muted", !assistantSoundEnabled);
    if (!assistantSoundEnabled) {
        stopAssistantAudio();
        setAssistantSpeaking(false);
    }
});
document.getElementById("assistantStopSound")?.addEventListener("click", () => {
    stopAssistantAudio();
    setAssistantSpeaking(false);
});
document.getElementById("assistantTestVoice")?.addEventListener("click", () => {
    speakText("Assalamu Alaikum. Wannan gwajin muryar Mohammad AI ne.");
});
const assistantMicButton = document.getElementById("assistantMicButton");
assistantMicButton?.addEventListener("click", () => {
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Recognition) {
        assistantRequestStatus.textContent = "Voice input is not supported by this browser. You can type your message.";
        assistantMicButton.disabled = true;
        return;
    }
    const recognition = new Recognition();
    recognition.lang = window.CINEORA?.i18n?.currentLanguage === "ha" ? "ha-NG" : "en-US";
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    assistantMicButton.disabled = true;
    assistantMicButton.setAttribute("aria-pressed", "true");
    assistantRequestStatus.textContent = "Listening…";
    recognition.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript;
        if (transcript) {
            assistantInput.value = [assistantInput.value.trim(), transcript].filter(Boolean).join(" ");
            assistantInput.focus();
            assistantRequestStatus.textContent = "Voice input added. Review and send when ready.";
        }
    };
    recognition.onerror = () => { assistantRequestStatus.textContent = "Voice input could not be captured. You can type your message."; };
    recognition.onend = () => {
        assistantMicButton.disabled = false;
        assistantMicButton.setAttribute("aria-pressed", "false");
    };
    try { recognition.start(); }
    catch { assistantMicButton.disabled = false; assistantMicButton.setAttribute("aria-pressed", "false"); assistantRequestStatus.textContent = "Microphone could not start. Check browser permission."; }
});

const welcomeMessage = "Assalamu Alaikum! Barka da zuwa HAUSA FILM FINDER. Ni ne Mohammad AI, mataimakinka. Zan taimaka maka gano fina-finai, jarumai, studios da duk bayanan da kake bukata.";
const replayWelcomeButton = document.getElementById("replayWelcome");
const toggleWelcomeMuteButton = document.getElementById("toggleWelcomeMute");
const welcomeMuteLabel = document.getElementById("welcomeMuteLabel");
const welcomeVoiceStatus = document.getElementById("welcomeVoiceStatus");
const welcomeRecording = document.getElementById("welcomeRecording");
const welcomeUiAvailable = Boolean(
    replayWelcomeButton && toggleWelcomeMuteButton && welcomeMuteLabel &&
    welcomeVoiceStatus && welcomeRecording
);
if (welcomeUiAvailable) {
let welcomeMuted = false;
let welcomeAutoAttempted = false;
let welcomeActive = false;
let welcomeHasPlayed = false;
let welcomeRequestPending = false;
let welcomePlaybackId = 0;
let welcomeFirstInteractionHandler = null;

try {
    welcomeMuted = localStorage.getItem("hf-welcome-muted") === "true";
} catch {
    welcomeVoiceStatus.textContent = "Ba a iya karanta saitin sauti da aka adana a wannan browser ba.";
    welcomeVoiceStatus.classList.add("error");
}

function updateWelcomeMuteControl() {
    toggleWelcomeMuteButton.setAttribute("aria-pressed", String(welcomeMuted));
    toggleWelcomeMuteButton.setAttribute(
        "aria-label",
        welcomeMuted ? "Play Welcome Message" : "Mute Welcome Sound"
    );
    welcomeMuteLabel.textContent = welcomeMuted ? "Unmute" : "Mute";
}

function setWelcomeStatus(message, isError = false) {
    welcomeVoiceStatus.textContent = message;
    welcomeVoiceStatus.classList.toggle("error", isError);
}

function stopWelcomePlayback() {
    welcomePlaybackId += 1;
    welcomeActive = false;
    welcomeRequestPending = false;
    welcomeRecording.pause();
    welcomeRecording.currentTime = 0;
}

function playRecordedWelcome(playbackId) {
    welcomeRecording.currentTime = 0;
    let playback;
    try {
        playback = welcomeRecording.play();
    } catch (error) {
        showWelcomeRecordingError(error, playbackId);
        return;
    }
    if (playback && typeof playback.then === "function") {
        playback.then(() => {
            if (playbackId !== welcomePlaybackId || welcomeMuted) return;
            welcomeRequestPending = false;
            welcomeActive = true;
            welcomeHasPlayed = true;
            setWelcomeStatus("Playing the Hausa welcome recording.");
        }).catch((error) => {
            welcomeRequestPending = false;
            showWelcomeRecordingError(error, playbackId);
        });
    } else {
        welcomeRequestPending = false;
        welcomeActive = true;
        welcomeHasPlayed = true;
        setWelcomeStatus("Playing the Hausa welcome recording.");
    }
}

function showWelcomeRecordingError(error, playbackId) {
    if (playbackId !== welcomePlaybackId || welcomeMuted) return;
    welcomeActive = false;
    if (error?.name === "NotAllowedError") {
        setWelcomeStatus("Autoplay is blocked by your browser. Tap or click Listen to Welcome Message to play.", true);
        return;
    }
    setWelcomeStatus(
        "Hausa welcome audio could not be found. Place hausa-welcome.mp3 in the assets folder.",
        true
    );
}

function startWelcome({ replay = false, firstInteraction = false } = {}) {
    if (welcomeMuted) {
        setWelcomeStatus("Welcome sound is muted. Unmute it before listening.");
        return;
    }
    if (!replay && !firstInteraction && welcomeAutoAttempted) return;
    if (!replay && welcomeActive) return;
    if (!replay) welcomeAutoAttempted = true;
    stopWelcomePlayback();
    const playbackId = welcomePlaybackId;
    welcomeRequestPending = true;
    playRecordedWelcome(playbackId);
}

function removeWelcomeInteractionListeners() {
    if (!welcomeFirstInteractionHandler) return;
    document.removeEventListener("pointerdown", welcomeFirstInteractionHandler);
    document.removeEventListener("keydown", welcomeFirstInteractionHandler);
    welcomeFirstInteractionHandler = null;
}

welcomeFirstInteractionHandler = () => {
    removeWelcomeInteractionListeners();
    if (!welcomeMuted && !welcomeActive && !welcomeHasPlayed && !welcomeRequestPending) {
        startWelcome({ firstInteraction: true });
    }
};
document.addEventListener("pointerdown", welcomeFirstInteractionHandler);
document.addEventListener("keydown", welcomeFirstInteractionHandler);

welcomeRecording.addEventListener("ended", () => {
    welcomeActive = false;
    setWelcomeStatus("The welcome message has finished. You can listen again.");
});
welcomeRecording.addEventListener("error", () => {
    if (welcomeMuted || welcomeActive) return;
    setWelcomeStatus(
        "Hausa welcome audio could not be found. Place hausa-welcome.mp3 in the assets folder.",
        true
    );
});

function updateWelcomeRecordingSource() {
    if (window.hfServerUrl()) {
        welcomeRecording.src = window.hfApiUrl("/assets/hausa-welcome.mp3");
    }
}

replayWelcomeButton.addEventListener("click", () => startWelcome({ replay: true }));
toggleWelcomeMuteButton.addEventListener("click", () => {
    welcomeMuted = !welcomeMuted;
    updateWelcomeMuteControl();
    try {
        localStorage.setItem("hf-welcome-muted", String(welcomeMuted));
    } catch {
        setWelcomeStatus("Sound setting changed, but the browser could not save your preference.", true);
    }
    if (welcomeMuted) {
        stopWelcomePlayback();
        setWelcomeStatus("Welcome sound is muted.");
    } else {
        setWelcomeStatus("Sound is on. Click Listen to Welcome Message to play it again.");
    }
});
updateWelcomeMuteControl();
updateWelcomeRecordingSource();
window.addEventListener("hf:server-config-changed", () => {
    updateWelcomeRecordingSource();
    void loadMovies();
    void loadMerlinEpisodes();
});
if (welcomeMuted) {
    setWelcomeStatus("Welcome sound is muted. You can turn it on at any time.");
} else {
    startWelcome();
}
}

if (!welcomeUiAvailable) {
    window.addEventListener("hf:server-config-changed", () => {
        void loadMovies();
        void loadMerlinEpisodes();
    });
}

loadMovies();
loadMerlinEpisodes();

// CINEORA MOBILE APP NAVIGATION
function cineoraUnauthenticatedRoute(name, routeId, authResolved, authenticated) {
    if (!authResolved || authenticated) return null;
    if (["home", "movies", "mohammad"].includes(name)) return null;
    if (name === "more" && routeId === "accountArea") return null;
    return { name: "more", routeId: "accountArea" };
}

(() => {
    const main = document.querySelector("main");
    if (!main || document.querySelector("[data-app-screen]")) return;

    const screens = {
        home: ["#home", ".cineora-home-features", ".promo-section", "#homeDiscover"],
        movies: [".search-section", "#identify", "#movieDetailSection", "#movies", "#merlinCollection"],
        mohammad: ["#mohammad"],
        community: ["#community"],
        chat: ["#chat"],
        more: ["#moreHome", "#accountArea", "#notifications", "#profile", "#connectionsPanel", "#savedContentPanel", "#creatorDashboard", "#studioUploaderSection", "#helpPanel", "#aboutPanel", "#preferencesPanel", "#history", "#serverSettings", "#localPlayer"]
    };

    const screenLabels = {
        home: { en: "Home", ha: "Gida" },
        movies: { en: "Discover", ha: "Bincike" },
        history: { en: "History", ha: "Tarihi" },
        profile: { en: "Profile", ha: "Bayanan Asusu" },
        create: { en: "Create", ha: "Ƙirƙira" },
        mohammad: { en: "Mohammad AI", ha: "Mohammad AI" },
        community: { en: "Community", ha: "Al'umma" },
        chat: { en: "Chat", ha: "Hira" },
        more: { en: "More", ha: "Ƙari" }
    };

    const labels = {
        home: screenLabels.home.en,
        movies: screenLabels.movies.en,
        history: screenLabels.history.en,
        community: screenLabels.community.en,
        create: screenLabels.create.en,
        chat: screenLabels.chat.en,
        mohammad: screenLabels.mohammad.en,
        profile: screenLabels.profile.en,
        more: screenLabels.more.en
    };
    const navigationText = {
        en: {
            home: "Home",
            movies: "Discover",
            history: "History",
            create: "Create",
            profile: "Profile",
            community: "Community",
            chat: "Chat",
            mohammad: "Mohammad AI",
            more: "More",
            account: "Account",
            appSettings: "MORE & SETTINGS",
            settingsTitle: "More & Settings",
            settingsDescription: "Manage server settings and local playback.",
            server: "Server Settings"
        },
        ha: {
            home: "Gida",
            movies: "Bincike",
            history: "Tarihi",
            create: "Ƙirƙira",
            profile: "Bayanan Asusu",
            community: "Al'umma",
            chat: "Hira",
            mohammad: "Mohammad AI",
            more: "Ƙari",
            account: "Asusu",
            appSettings: "SAITUNAN APP",
            settingsTitle: "Saitunan App",
            settingsDescription: "Saita haɗin server na HAUSA FILM FINDER AI.",
            server: "Saitunan Server"
        }
    };

    const icons = {
        home: "<svg viewBox='0 0 24 24' focusable='false'><path d='m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-6v-7h-4v7H4a1 1 0 0 1-1-1z'/></svg>",
        movies: "<svg viewBox='0 0 24 24' focusable='false'><rect x='3' y='4' width='18' height='16' rx='2'/><path d='M7 4v4m5-4v4m5-4v4M7 16v4m5-4v4m5-4v4'/></svg>",
        history: "<svg viewBox='0 0 24 24' focusable='false'><path d='M3 12a9 9 0 1 0 2.65-6.36L3 8'/><path d='M3 3v5h5m4-1v5l3 2'/></svg>",
        profile: "<svg viewBox='0 0 24 24' focusable='false'><circle cx='12' cy='8' r='4'/><path d='M4 21a8 8 0 0 1 16 0'/></svg>",
        create: "<svg viewBox='0 0 24 24' focusable='false'><path d='M12 5v14M5 12h14'/></svg>",
        mohammad: "<svg viewBox='0 0 24 24' focusable='false'><rect x='5' y='7' width='14' height='13' rx='3'/><path d='M12 3v4M9 12h.01M15 12h.01M9 16h6M3 12h2m14 0h2'/></svg>",
        community: "<svg viewBox='0 0 24 24' focusable='false'><circle cx='9' cy='8' r='3'/><circle cx='17' cy='9' r='2.5'/><path d='M3 20v-2a6 6 0 0 1 12 0v2zm13-6a5 5 0 0 1 5 5v1h-4'/></svg>",
        chat: "<svg viewBox='0 0 24 24' focusable='false'><path d='M4 5h16v12H9l-5 4z'/><path d='M8 10h8m-8 4h5'/></svg>",
        more: "<svg viewBox='0 0 24 24' focusable='false'><circle cx='5' cy='12' r='1'/><circle cx='12' cy='12' r='1'/><circle cx='19' cy='12' r='1'/></svg>"
    };

    const wrappers = {};

    const moreHome = document.createElement("section");
    moreHome.id = "moreHome";
    moreHome.className = "social-section more-home";
    moreHome.innerHTML = "<header class='more-home-heading'><p class='eyebrow'>CINEORA 2090</p><h1>More</h1><p>Your account, creator tools, and app settings.</p></header><nav class='more-destination-grid' aria-label='More destinations'></nav>";
    const moreGrid = moreHome.querySelector(".more-destination-grid");
    const upgradePanel = document.createElement("section");
    upgradePanel.id = "upgrade";
    upgradePanel.className = "upgrade-credit-panel social-section";
    upgradePanel.innerHTML = "<p class='eyebrow'>CINEORA CREDITS</p><h2>Upgrade Account</h2><p>Your Credits: <strong id='upgradeCreditBalance'>0</strong></p><p>Credits are used for successful Mohammad AI responses. Film searches have a separate daily limit.</p><h3>Credit Packages</h3><div class='credit-package-grid'><article><strong>25 credits</strong><span>25 AI responses at the current cost</span><button type='button' disabled>Buy credits</button></article><article><strong>100 credits</strong><span>100 AI responses at the current cost</span><button type='button' disabled>Buy credits</button></article><article><strong>500 credits</strong><span>500 AI responses at the current cost</span><button type='button' disabled>Buy credits</button></article></div><p class='usage-hint'>Payments are not connected. Purchases are disabled, and no credits are added from this page.</p>";
    moreHome.appendChild(upgradePanel);
    const moreItems = [
        ["profile", "◉", "Profile & Settings", "Edit your profile and manage privacy."],
        ["notifications", "♧", "Notifications", "Review updates and follow requests."],
        ["connections", "◎", "Connections", "Manage followers, studios, and blocked users."],
        ["saved-content", "♡", "Saved Content", "Return to your favorite movies."],
        ["creator-studio", "▤", "Creator Studio", "Review views and post performance."],
        ["upload-center", "⇧", "Upload Center", "Upload to studios assigned to your account."],
        ["preferences", "⚙", "App Preferences", "Choose an available display language."],
        ["history", "◷", "Watch History", "Continue watching your recent movies."],
        ["localPlayer", "▷", "Device Video Player", "Play a video stored on this device."],
        ["serverSettings", "⚙", "Server Settings", "Configure the app's existing server connection."],
        ["help", "?", "Help & Support", "Find the right place to ask for help."],
        ["about", "✦", "About CINEORA", "Learn about the CINEORA community."]
    ];
    for (const [destination, icon, title, description] of moreItems) {
        const link = document.createElement("a");
        link.className = "more-destination-card";
        link.href = `#${destination}`;
        link.dataset.moreLink = destination;
        if (destination === "upload-center") { link.id = "moreUploadCenterLink"; link.hidden = true; }
        const mark = document.createElement("span"); mark.className = "more-destination-icon"; mark.setAttribute("aria-hidden", "true"); mark.textContent = icon;
        const copy = document.createElement("span"); copy.className = "more-destination-copy";
        const heading = document.createElement("strong"); heading.textContent = title;
        const text = document.createElement("small"); text.textContent = description;
        copy.append(heading, text); link.append(mark, copy); moreGrid.appendChild(link);
    }
    const upgradeLink = document.createElement("a"); upgradeLink.className = "more-destination-card";
    upgradeLink.href = "#upgrade"; upgradeLink.dataset.moreLink = "upgrade";
    upgradeLink.innerHTML = "<span class='more-destination-icon' aria-hidden='true'>✦</span><span class='more-destination-copy'><strong>Upgrade Account</strong><small>View your credits and available packages.</small></span>";
    moreGrid.appendChild(upgradeLink);
    const logoutCard = document.createElement("button");
    logoutCard.type = "button"; logoutCard.className = "more-destination-card more-logout"; logoutCard.dataset.action = "account-logout"; logoutCard.hidden = true;
    logoutCard.innerHTML = "<span class='more-destination-icon' aria-hidden='true'>↗</span><span class='more-destination-copy'><strong>Log Out</strong><small>Securely end your CINEORA session.</small></span>";
    moreGrid.appendChild(logoutCard);

    const profileColumns = document.querySelector("#profile .profile-columns");
    if (profileColumns) {
        const columns = [...profileColumns.children];
        const savedPanel = document.createElement("section");
        savedPanel.id = "savedContentPanel"; savedPanel.className = "social-section account-destination";
        savedPanel.dataset.authSection = ""; savedPanel.dataset.moreDestination = ""; savedPanel.hidden = true;
        savedPanel.innerHTML = "<div class='section-heading'><div><p class='eyebrow'>YOUR COLLECTION</p><h2>Saved Content</h2></div></div><p class='account-section-intro'>Movies you saved from Discover.</p><p class='form-hint'>Saved posts and reviews are not available in this account yet.</p>";
        const savedMovies = columns[0]?.querySelector("#favoriteMovies");
        if (savedMovies) savedPanel.insertBefore(savedMovies, savedPanel.querySelector(".form-hint"));
        savedPanel.querySelector(".form-hint").before(Object.assign(document.createElement("h3"), { textContent: "Favorite Movies" }));

        const connectionsPanel = document.createElement("section");
        connectionsPanel.id = "connectionsPanel"; connectionsPanel.className = "social-section account-destination";
        connectionsPanel.dataset.authSection = ""; connectionsPanel.dataset.moreDestination = ""; connectionsPanel.hidden = true;
        connectionsPanel.innerHTML = "<div class='section-heading'><div><p class='eyebrow'>YOUR COMMUNITY</p><h2>Connections</h2></div></div><div class='account-card-grid'><section class='account-subcard'><h3>Follow Requests</h3><div id='followRequestList' class='people-list' aria-live='polite'>Follow requests will appear here.</div></section></div>";
        const connectionsGrid = connectionsPanel.querySelector(".account-card-grid");
        for (const index of [1, 2, 3]) {
            const panel = columns[index];
            if (!panel) continue;
            panel.classList.add("account-subcard");
            if (index === 1) panel.querySelector("h3").textContent = "Studios You Follow";
            if (index === 2) panel.querySelector("h3").textContent = "Followers & Following";
            connectionsGrid.appendChild(panel);
        }
        profileColumns.after(savedPanel, connectionsPanel);
        profileColumns.remove();
    }

    const profile = document.getElementById("profile");
    if (profile) {
        profile.dataset.moreDestination = "";
        const intro = document.createElement("p"); intro.className = "account-section-intro";
        intro.textContent = "Manage your profile details and the privacy controls available to your account.";
        profile.querySelector(".section-heading")?.after(intro);
        const previewButton = document.createElement("button"); previewButton.type = "button";
        previewButton.className = "secondary-button"; previewButton.dataset.action = "preview-own-profile";
        previewButton.textContent = "Public Profile Preview";
        profile.querySelector("#profileForm")?.prepend(previewButton);
        const privacyLabel = profile.querySelector('[name="isPrivate"]')?.closest("label");
        const privacyHeading = document.createElement("h3"); privacyHeading.className = "account-subheading"; privacyHeading.textContent = "Privacy & Security";
        privacyLabel?.before(privacyHeading);
        const messageLabel = profile.querySelector('[name="messagePolicy"]')?.closest("label");
        if (messageLabel) messageLabel.classList.add("account-message-policy");
        const sessionInfo = document.getElementById("sessionInfo");
        if (sessionInfo) profile.insertBefore(sessionInfo, profile.querySelector("#publicProfile"));
    }

    const destinations = [
        ["notifications", "NOTIFICATIONS", "Notifications"],
        ["creatorDashboard", "CREATOR STUDIO", "Creator Studio"],
        ["studioUploaderSection", "UPLOAD CENTER", "Studio Upload Center"]
    ];
    for (const [id, eyebrow, title] of destinations) {
        const section = document.getElementById(id);
        if (!section) continue;
        section.dataset.moreDestination = "";
        section.classList.add("social-section", "account-destination");
        if (id === "creatorDashboard") {
            section.dataset.authSection = "";
            const heading = section.querySelector(".section-heading");
            if (heading?.querySelector(".eyebrow")) heading.querySelector(".eyebrow").textContent = eyebrow;
            if (heading?.querySelector("h2")) heading.querySelector("h2").textContent = title;
            section.querySelector("#creatorDashboardStatus")?.before(Object.assign(document.createElement("p"), { className: "account-section-intro", textContent: "Performance from the existing creator analytics." }));
        } else if (id === "studioUploaderSection") {
            section.dataset.uploadAuthorized = "false";
            section.querySelector(".eyebrow") && (section.querySelector(".eyebrow").textContent = eyebrow);
            section.querySelector("h2") && (section.querySelector("h2").textContent = title);
            section.querySelector(".section-heading")?.after(Object.assign(document.createElement("p"), { className: "account-section-intro", textContent: "Upload movies only to studios assigned to your account." }));
        }
    }
    const accountArea = document.getElementById("accountArea");
    if (accountArea) accountArea.dataset.moreDestination = "";
    for (const id of ["history", "serverSettings", "localPlayer"]) {
        const panel = document.getElementById(id);
        if (panel) { panel.dataset.moreDestination = ""; panel.classList.add("account-destination"); }
    }
    const siteFooter = document.querySelector(".site-footer");
    if (siteFooter) moreHome.appendChild(siteFooter);
    const helpPanel = document.createElement("section");
    helpPanel.id = "helpPanel"; helpPanel.className = "social-section account-destination"; helpPanel.dataset.moreDestination = "";
    helpPanel.innerHTML = "<div class='section-heading'><div><p class='eyebrow'>SUPPORT</p><h2>Help &amp; Support</h2></div></div><p>For account, privacy, or studio access questions, contact the CINEORA administrator through your organization’s existing support channel.</p>";
    const aboutPanel = document.createElement("section");
    aboutPanel.id = "aboutPanel"; aboutPanel.className = "social-section account-destination"; aboutPanel.dataset.moreDestination = "";
    aboutPanel.innerHTML = "<div class='section-heading'><div><p class='eyebrow'>ABOUT</p><h2>About CINEORA</h2></div></div><p>CINEORA helps you discover films, connect with creators, and share your movie community.</p>";
    const preferencesPanel = document.createElement("section");
    preferencesPanel.id = "preferencesPanel"; preferencesPanel.className = "social-section account-destination"; preferencesPanel.dataset.moreDestination = "";
    preferencesPanel.innerHTML = "<div class='section-heading'><div><p class='eyebrow'>APP PREFERENCES</p><h2>Language</h2></div></div><label class='account-preference-control' for='profileLanguageSelect'>Display language<select id='profileLanguageSelect'><option value='en'>English</option><option value='ha'>Hausa</option></select></label><p class='form-hint'>Theme and additional accessibility controls are not available in this version.</p>";
    main.append(moreHome, helpPanel, aboutPanel, preferencesPanel);

    Object.entries(screens).forEach(([name, selectors]) => {
        const wrapper = document.createElement("div");
        wrapper.className = "app-screen";
        wrapper.dataset.appScreen = name;
        wrapper.setAttribute("aria-label", labels[name]);
        wrappers[name] = wrapper;
        main.appendChild(wrapper);

        selectors.forEach(selector => {
            const element = document.querySelector(selector);
            if (element) wrapper.appendChild(element);
        });
    });

    const discoverCollections = wrappers.home.querySelectorAll(
        "#homeLatestHeading, #homeHausaHeading, #homeContinueHeading, #homeMerlinHeading, #homeStudiosHeading, #homeCategoriesHeading"
    );
    const collections = new Set();
    discoverCollections.forEach(heading => {
        const collection = heading.closest(".home-collection-block");
        if (collection) collections.add(collection);
    });
    const collectionsPanel = document.createElement("div");
    collectionsPanel.className = "discover-collections";
    const identifySection = wrappers.movies.querySelector("#identify");
    if (identifySection) wrappers.movies.insertBefore(collectionsPanel, identifySection);
    else wrappers.movies.appendChild(collectionsPanel);
    const homeDiscovery = wrappers.home.querySelector("#homeDiscover");
    const compactLayout = window.matchMedia("(max-width: 899px)");
    function syncDiscoveryCollections() {
        if (compactLayout.matches) {
            collections.forEach(collection => collectionsPanel.appendChild(collection));
            return;
        }
        if (!homeDiscovery) return;
        const featurePanels = homeDiscovery.querySelector(".home-feature-panels");
        const categoryCollection = [...collections].find(collection =>
            collection.querySelector("#homeCategoriesHeading")
        );
        collections.forEach(collection => {
            if (collection === categoryCollection || !featurePanels) return;
            homeDiscovery.insertBefore(collection, featurePanels);
        });
        if (categoryCollection) homeDiscovery.appendChild(categoryCollection);
    }
    syncDiscoveryCollections();
    if (compactLayout.addEventListener) {
        compactLayout.addEventListener("change", syncDiscoveryCollections);
    } else {
        compactLayout.addListener(syncDiscoveryCollections);
    }

    const settings = wrappers.more;
    const settingsHeading = document.createElement("div");
    settingsHeading.id = "moreSettingsHeading";
    settingsHeading.className = "section-heading";
    settingsHeading.innerHTML =
        "<div><p class='eyebrow'>APP SETTINGS</p><h2>Saitunan App</h2></div>" +
        "<p>Saita haɗin server na HAUSA FILM FINDER AI.</p>";
    moreHome.appendChild(settingsHeading);

    const headerNav = document.querySelector(".site-header nav");
    const bottomNav = document.querySelector(".bottom-nav");

    function buildNavigation(nav, isBottom) {
        if (!nav) return;

        nav.innerHTML = "";

        Object.entries(labels).forEach(([name, label]) => {
            if (name === "create" && !isBottom) return;
            if (name === "create" && isBottom) {
                const create = document.createElement("button");
                create.type = "button";
                create.className = "bottom-nav-create";
                create.dataset.openCreator = "true";
                create.setAttribute("aria-label", label);
                create.innerHTML = "<span class='nav-icon' aria-hidden='true'>" + icons.create + "</span><span>" + label + "</span>";
                nav.appendChild(create);
                return;
            }
            const link = document.createElement("a");
            link.href = "#" + name;
            link.dataset.screen = name;

            if (isBottom) {
                link.setAttribute("aria-label", label);
                link.innerHTML =
                "<span class='nav-icon' aria-hidden='true'>" + icons[name] + "</span>" +
                    "<span>" + label + "</span>";
            } else {
                link.textContent = label;
            }

            nav.appendChild(link);
        });
    }

    const accountLink = document.getElementById("headerAccountLink");
    if (accountLink) accountLink.href = "#profile";
    function refreshNavigationLanguage() {
        const language = window.CINEORA?.i18n?.currentLanguage === "ha" ? "ha" : "en";
        const text = navigationText[language];
        const profileLanguage = document.getElementById("profileLanguageSelect");
        if (profileLanguage) profileLanguage.value = language;
        Object.keys(labels).forEach(name => {
            labels[name] = text[name];
        });
        buildNavigation(headerNav, false);
        buildNavigation(bottomNav, true);
        if (accountLink) accountLink.textContent = text.account;
        const adminLink = document.querySelector(".admin-link");
        if (adminLink) adminLink.textContent = language === "ha" ? "Gudanarwa" : "Admin";
        const heading = document.getElementById("moreSettingsHeading");
        if (heading) {
            heading.innerHTML =
                "<div><p class='eyebrow'>" + text.appSettings +
                "</p><h2>" + text.settingsTitle + "</h2></div>" +
                "<p>" + text.settingsDescription + "</p>";
        }
        const serverSummary = document.querySelector("#serverSettings summary");
        if (serverSummary) serverSummary.textContent = text.server;
    }
    refreshNavigationLanguage();
    document.addEventListener("cineora:languagechange", refreshNavigationLanguage);
    document.getElementById("profileLanguageSelect")?.addEventListener("change", (event) => {
        window.CINEORA?.i18n?.setLanguage?.(event.currentTarget.value);
    });

    const screenAliases = {
        accountArea: "more",
        community: "community",
        "create-post": "community",
        chat: "chat",
        notifications: "more",
        profile: "more",
        upgrade: "more",
        connections: "more",
        "saved-content": "more",
        "creator-studio": "more",
        "upload-center": "more",
        help: "more",
        about: "more",
        preferences: "more",
        history: "more",
        localPlayer: "more",
        serverSettings: "more",
        merlinCollection: "movies",
        movieDetailSection: "movies",
        identify: "movies",
        search: "movies",
        "search-section": "movies",
        serverSettings: "more",
        localPlayer: "more",
        settings: "more",
        player: "more"
    };
    let authResolved = false;
    let routeAuthenticated = false;

    function screenFromHash(hash) {
        const id = (hash || "").replace(/^#/, "");
        if (screenAliases[id]) return screenAliases[id];
        if (labels[id]) return id;

        const target = document.getElementById(id);
        const wrapper = target && target.closest("[data-app-screen]");
        return wrapper ? wrapper.dataset.appScreen : "home";
    }

    function activateScreen(name, targetId, updateUrl) {
        let routeId = targetId || (location.hash.startsWith("#") ? location.hash.slice(1) : "");
        const redirect = cineoraUnauthenticatedRoute(name, routeId, authResolved, routeAuthenticated);
        if (redirect) {
            name = redirect.name;
            routeId = redirect.routeId;
            updateUrl = false;
            if (location.hash !== `#${routeId}`) history.replaceState(null, "", `#${routeId}`);
            const loginStatus = document.getElementById("loginStatus");
            if (loginStatus) {
                loginStatus.textContent = "Sign in to access this page.";
                loginStatus.classList.remove("error");
            }
        }
        if (!wrappers[name]) name = "home";

        Object.entries(wrappers).forEach(([screenName, wrapper]) => {
            wrapper.hidden = screenName !== name;
        });

        if (name === "more") {
            const destinationAliases = {
                connections: "connectionsPanel",
                "saved-content": "savedContentPanel",
                "creator-studio": "creatorDashboard",
                "upload-center": "studioUploaderSection",
                help: "helpPanel",
                about: "aboutPanel",
                preferences: "preferencesPanel",
                history: "history",
                localPlayer: "localPlayer",
                serverSettings: "serverSettings"
            };
            const destinationId = destinationAliases[routeId] || routeId;
            const selected = wrappers.more.querySelector(`#${CSS.escape(destinationId || "moreHome")}`);
            wrappers.more.querySelectorAll("[data-more-destination]").forEach((panel) => {
                panel.hidden = panel !== selected;
            });
            moreHome.hidden = Boolean(selected && selected !== moreHome);
        }

        document.querySelectorAll("[data-screen]").forEach(link => {
            const routeIsDirectNavigation = Object.hasOwn(labels, routeId);
            const active = link.dataset.screen === (name === "more" && routeIsDirectNavigation ? routeId : name);
            link.classList.toggle("active", active);

            if (active) link.setAttribute("aria-current", "page");
            else link.removeAttribute("aria-current");
        });

        if (updateUrl) {
            const newHash = targetId || name;
            if (location.hash !== "#" + newHash) {
                history.pushState(null, "", "#" + newHash);
            }
        }

        const targetAliases = { connections: "connectionsPanel", "saved-content": "savedContentPanel", "creator-studio": "creatorDashboard", "upload-center": "studioUploaderSection", help: "helpPanel", about: "aboutPanel", preferences: "preferencesPanel" };
        const target = routeId && document.getElementById(targetAliases[routeId] || routeId);
        if (target && target !== wrappers[name] && !target.hidden) {
            target.scrollIntoView({ behavior: "smooth", block: "start" });
        } else {
            window.scrollTo({ top: 0, behavior: "smooth" });
        }
    }

    document.addEventListener("click", event => {
        const link = event.target.closest("a[href^='#']");
        if (!link) return;

        const id = link.getAttribute("href").slice(1);
        if (!id) return;

        const name = screenFromHash(id);
        if (!wrappers[name]) return;

        event.preventDefault();
        activateScreen(name, id, true);
    });

    window.addEventListener("popstate", () => {
        activateScreen(screenFromHash(location.hash), null, false);
    });

    window.addEventListener("hashchange", () => {
        activateScreen(screenFromHash(location.hash), null, false);
    });

    window.addEventListener("hf:auth", (event) => {
        authResolved = true;
        routeAuthenticated = Boolean(event.detail?.authenticated);
        activateScreen(screenFromHash(location.hash), null, false);
    });

    activateScreen(screenFromHash(location.hash), null, false);
})();

// CINEORA LOCAL MX PLAYER
(() => {
    "use strict";
    const picker = document.getElementById("localVideoPicker");
    const video = document.getElementById("localVideoElement");
    const speed = document.getElementById("localPlaybackSpeed");
    const brightness = document.getElementById("localBrightness");
    const brightnessValue = document.getElementById("localBrightnessValue");
    const fullscreenButton = document.getElementById("localFullscreenButton");
    const status = document.getElementById("localPlayerStatus");
    const controls = document.querySelector("#localPlayer .local-player-controls");
    if (!picker || !video || !speed || !brightness || !brightnessValue || !fullscreenButton || !status || !controls) {
        return;
    }
    let currentObjectUrl = null;
    let currentResumeKey = null;
    let lastSavedAt = 0;
    const supportedExtensions = /\.(mp4|mkv|mov|webm|avi|m4v|3gp|mpeg|mpg)$/i;
    function showStatus(message) {
        status.textContent = message;
    }
    function savePosition(force = false) {
        if (!currentResumeKey || !Number.isFinite(video.currentTime)) return;
        const now = Date.now();
        if (!force && now - lastSavedAt < 5000) return;
        try {
            if (video.ended || video.currentTime < 2) {
                localStorage.removeItem(currentResumeKey);
            } else {
                localStorage.setItem(currentResumeKey, String(video.currentTime));
            }
            lastSavedAt = now;
        } catch (error) {
            // A kashe ajiyar ci gaba idan localStorage bai samu ba.
        }
    }
    function releaseCurrentVideo() {
        savePosition(true);
        video.pause();
        if (currentObjectUrl) {
            URL.revokeObjectURL(currentObjectUrl);
            currentObjectUrl = null;
        }
        video.removeAttribute("src");
        video.load();
        currentResumeKey = null;
    }
    picker.addEventListener("change", () => {
        const file = picker.files && picker.files[0];
        if (!file) return;
        const isVideo = file.type.startsWith("video/") ||
            supportedExtensions.test(file.name);
        if (!isVideo) {
            showStatus("Ba a gane wannan a matsayin fayil ɗin bidiyo ba. Ka zaɓi bidiyo.");
            picker.value = "";
            return;
        }
        releaseCurrentVideo();
        currentResumeKey = "cineora-local-video:" +
            encodeURIComponent(file.name) + ":" +
            file.size + ":" + file.lastModified;
        let resumeAt = 0;
        try {
            resumeAt = Number(localStorage.getItem(currentResumeKey)) || 0;
        } catch (error) {
            resumeAt = 0;
        }
        currentObjectUrl = URL.createObjectURL(file);
        video.src = currentObjectUrl;
        video.hidden = false;
        controls.hidden = false;
        video.playbackRate = Number(speed.value) || 1;
        video.style.filter = "brightness(" + (Number(brightness.value) || 100) + "%)";
        brightnessValue.textContent = brightness.value + "%";
        video.load();
        showStatus("An zaɓi: " + file.name + " — ana buɗe bidiyo...");
        video.onloadedmetadata = () => {
            if (resumeAt > 0 && resumeAt < video.duration - 2) {
                video.currentTime = resumeAt;
                showStatus("An buɗe " + file.name + ". Za ka ci gaba daga inda ka tsaya.");
            } else {
                showStatus("An buɗe " + file.name + ". Danna Play domin kallo.");
            }
        };
    });
    speed.addEventListener("change", () => {
        video.playbackRate = Number(speed.value) || 1;
        video.style.filter = "brightness(" + (Number(brightness.value) || 100) + "%)";
        brightnessValue.textContent = brightness.value + "%";
        showStatus("An saita saurin bidiyo zuwa " + speed.value + "x.");
    });
    brightness.addEventListener("input", () => {
        const value = Number(brightness.value) || 100;
        video.style.filter = "brightness(" + value + "%)";
        brightnessValue.textContent = value + "%";
        showStatus("An saita hasken bidiyo zuwa " + value + "%.");
    });    video.addEventListener("timeupdate", () => savePosition(false));
    video.addEventListener("pause", () => savePosition(true));
    video.addEventListener("ended", () => {
        if (currentResumeKey) {
            try {
                localStorage.removeItem(currentResumeKey);
            } catch (error) {
                // Babu abin yi.
            }
        }
        showStatus("Bidiyon ya ƙare.");
    });
    video.addEventListener("error", () => {
        showStatus("An samu matsala wajen buɗe bidiyon. Ka sake zaɓar fayil ɗin ko gwada wani format.");
    });
    fullscreenButton.addEventListener("click", async () => {
        try {
            if (typeof video.requestFullscreen === "function") {
                await video.requestFullscreen();
            } else if (typeof video.webkitEnterFullscreen === "function") {
                video.webkitEnterFullscreen();
            } else {
                showStatus("Wannan na'urar ba ta goyon bayan fullscreen a wannan browser.");
            }
        } catch (error) {
            showStatus("Ba a iya buɗe fullscreen ba. Ka gwada sake dannawa.");
        }
    });
    window.addEventListener("pagehide", () => {
        savePosition(true);
    });
})();
