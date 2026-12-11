// CINEORA i18n.js - Language registry (partial)
"use strict";

// Language codes - English only
const LANGUAGE_CODES = {
  en: { name: "English", native: "English", dir: "ltr", flag: "🇬🇧" },
  af: { name: "Afrikaans", native: "Afrikaans", dir: "ltr", flag: "🇿🇦" },
};

// Store in window for initial use
window.LANGUAGE_CODES = LANGUAGE_CODES;

// Translation dictionary - English is the fallback
const TRANSLATIONS = {
  "navigation.home": "Home",
  "navigation.movies": "Discover Movies",
  "navigation.history": "Watch History",
  "navigation.mohammad": "Mohammad AI",
  "navigation.community": "Community",
  "navigation.chat": "Chat",
  "navigation.settings": "Settings",
  "navigation.profile": "Profile",
  "header.search.placeholder": "Search movies...",
  "header.language": "Language",
  "header.country": "Country",
    "home.eyebrow": "A NEW WAY TO DISCOVER MOVIES",
  "home.line1": "Your World.",
  "home.line2": "Your Stories.",
  "home.line3": "Your CINEORA.",
  "home.description": "Discover amazing movies and connect with people who share your passion for entertainment.",
  "home.create-account": "Create Your Account",
  "home.explore": "Explore CINEORA",
  "home.movies-title": "Discover Movies",
  "home.movies-description": "Discover exciting Hausa and international movies.",
  "home.community-title": "Your Community",
  "home.community-description": "Connect with movie lovers and join conversations.",
  "home.ai-title": "Meet Your AI Assistant",
  "home.ai-description": "Get movie recommendations and helpful answers from Mohammad AI.",  "welcome.message": "Welcome to CINEORA! I'm Mohammad.",
  "auth.login": "Login",
  "auth.register": "Create Account",
  "auth.username": "Username",
  "auth.password": "Password",
  "auth.email": "Email",
  "auth.signin": "Sign In",
  "auth.create-account": "Create Account",
  "auth.forgot-password": "Forgot Password?",
  "movies.title": "Discover Movies",
  "movies.search.label": "Search Movies",
  "movies.no-results": "No movies found.",
  "movies.loading": "Loading movies...",
  "movie.details": "Movie Details",
  "movie.description": "Description",
  "movie.cast": "Cast",
  "movie.duration": "Duration",
  "movie.year": "Release Year",
  "movie.rating": "Rating",
  "movie.watch-now": "Watch Now",
  "player.play": "Play",
  "player.pause": "Pause",
  "player.stop": "Stop",
  "player.volume": "Volume",
  "player.mute": "Mute",
  "player.unmute": "Unmute",
  "community.post": "Post",
  "community.comment": "Comment",
  "community.reply": "Reply",
  "community.likes": "Likes",
  "community.shares": "Shares",
  "chat.new-message": "Type a message...",
  "chat.send": "Send",
  "chat.typing": "Typing...",
  "notifications.title": "Notifications",
  "notifications.clear": "Clear All",
  "notifications.no-notifications": "No notifications yet.",
  "settings.title": "Settings",
  "settings.language": "Language",
  "settings.country": "Country",
  "settings.save": "Save",
  "settings.cancel": "Cancel",
  "settings.language-changed": "Language updated successfully.",
  "settings.rtl-enabled": "Right-to-left layout enabled.",
  "settings.rtl-disabled": "Left-to-right layout enabled.",
  "form.required": "This field is required.",
  "form.invalid-email": "Please enter a valid email address.",
  "form.min-length": "Please enter at least {min} characters.",
  "form.max-length": "Please enter no more than {max} characters.",
  "form.invalid-password": "Please enter a valid password.",
  "button.save": "Save",
  "button.cancel": "Cancel",
  "button.close": "Close",
  "button.submit": "Submit",
  "empty-state.no-movies": "No movies found. Try another search.",
  "empty-state.no-posts": "No posts yet. Be the first to share something!",
  "loading.spinner": "Loading...",
  "loading.movie": "Loading movie...",
  "tooltip.search": "Search movies",
  "aria.language-selector": "Select Language",
  "country.selector.label": "Select Country",
  "player.status.ready": "Ready to play",
  "player.status.buffering": "Buffering...",
  "player.status.error": "Playback error",
  "player.status.loaded": "Loaded",
  "admin.dashboard": "Dashboard",
  "admin.users": "Users",
  "admin.settings": "Settings",
  "welcome.hausa": "Welcome to CINEORA! I'm Mohammad."
};

// Make translations available
window.TRANSLATIONS = TRANSLATIONS;

// Initialize i18n - restore preferences from localStorage
window.CINEORA = window.CINEORA || {};
window.CINEORA.i18n = window.CINEORA.i18n || {};

// Set current language from saved preference or default to English
if (!window.CINEORA.i18n.currentLanguage) {
  const savedLanguage = localStorage.getItem("cineora-language");
  if (savedLanguage) {
    window.CINEORA.i18n.currentLanguage = savedLanguage;
  } else {
    window.CINEORA.i18n.currentLanguage = "en";
    localStorage.setItem("cineora-language", "en");
  }
}

// Apply language to document element
function applyLanguage() {
  const code = window.CINEORA.i18n.currentLanguage;
  const lang = LANGUAGE_CODES[code];
  if (lang) {
    document.documentElement.lang = code;
    document.documentElement.dir = lang.dir;
    document.dispatchEvent(new CustomEvent("cineora:languagechange", {
      detail: { language: code }
    }));
  }
}

// Set language code - changes language and saves to localStorage
window.CINEORA.i18n.setLanguage = function(code) {
  if (code === window.CINEORA.i18n.currentLanguage && localStorage.getItem("cineora-language")) {
    return; // Don't overwrite existing valid preference
  }
  window.CINEORA.i18n.currentLanguage = code;
  localStorage.setItem("cineora-language", code);
  applyLanguage();
};
// Complete CINEORA i18n API
const cineoraRegistry = {};

Object.entries(LANGUAGE_CODES).forEach(([code, language]) => {
    cineoraRegistry[code] = {
        code,
        name: language.native,
        englishName: language.name,
        nativeName: language.native,
        dir: language.dir,
        flag: language.flag,
        flags: [code]
    };
});

const cineoraI18n = window.CINEORA.i18n;

cineoraI18n.registry = cineoraRegistry;

cineoraI18n.init = function() {
    const saved = localStorage.getItem("cineora-language");
    const current = saved && LANGUAGE_CODES[saved] ? saved : "en";

    cineoraI18n.currentLanguage = current;
    localStorage.setItem("cineora-language", current);
    applyLanguage();

    return current;
};

cineoraI18n.translate = function(key, interpolation = {}) {
    let value = TRANSLATIONS[key];

    if (typeof value !== "string") {
        value = key;
    }

    return value.replace(/\{(\w+)\}/g, (match, name) => {
        return Object.prototype.hasOwnProperty.call(interpolation, name)
            ? String(interpolation[name])
            : match;
    });
};

cineoraI18n.getPreferredLanguages = function() {
    return Object.keys(cineoraRegistry).map(code => ({
        code,
        name: cineoraRegistry[code].name
    }));
};

cineoraI18n.getLanguageInfo = function() {
    return cineoraRegistry[cineoraI18n.currentLanguage] || cineoraRegistry.en;
};

cineoraI18n.getFlagEmoji = function(countryCode) {
    if (!countryCode || typeof countryCode !== "string") return "🌐";

    const code = countryCode.toUpperCase();

    if (!/^[A-Z]{2}$/.test(code)) return "🌐";

    return String.fromCodePoint(
        ...[...code].map(char => 127397 + char.charCodeAt(0))
    );
};

// Keep the global language registry available.
window.LANGUAGE_CODES = LANGUAGE_CODES;
window.TRANSLATIONS = TRANSLATIONS;

/* =========================================================
   CINEORA LANGUAGE ENGINE UPGRADE
   Hausa + English
   ========================================================= */
const HAUSA_TRANSLATIONS = {
    "navigation.home": "Gida",
    "navigation.movies": "Fina-finai",
    "navigation.history": "Tarihin Kallo",
    "navigation.mohammad": "Mohammad AI",
    "navigation.community": "Al'umma",
    "navigation.chat": "Hira",
    "navigation.settings": "Saituna",
    "navigation.profile": "Bayanan Asusu",
    "header.search.placeholder": "Bincike",
    "header.language": "Harshe",
    "header.country": "Ƙasa",
    "header.admin": "Admin",
    "welcome.message": "Barka da zuwa CINEORA! Ni ne Mohammad.",
    "auth.login": "Shiga",
    "auth.register": "Buɗe Asusu",
    "auth.username": "Sunan Mai Amfani",
    "auth.password": "Kalmar Sirri",
    "auth.email": "Imel",
    "auth.signin": "Shiga",
    "auth.create-account": "Ƙirƙiri Asusu",
    "auth.forgot-password": "Ka manta kalmar sirri?",
    "movies.title": "Fina-finai",
    "movies.search.label": "Nemo Fina-finai",
    "movies.no-results": "Ba a sami fim ba.",
    "movies.loading": "Ana loda fina-finai...",
    "movie.details": "Bayanan Fim",
    "movie.description": "Bayani",
    "movie.cast": "Jarumai",
    "movie.duration": "Tsawon Lokaci",
    "movie.year": "Shekarar Fitarwa",
    "movie.rating": "Maki",
    "movie.watch-now": "Kalli Yanzu",
    "player.play": "Kunna",
    "player.pause": "Dakatar",
    "player.stop": "Tsaya",
    "player.volume": "Ƙarar Sauti",
    "player.mute": "Kashe Sauti",
    "player.unmute": "Kunna Sauti",
    "community.post": "Wallafa",
    "community.comment": "Sharhi",
    "community.reply": "Amsa",
    "community.likes": "So",
    "community.shares": "Rabawa",
    "chat.new-message": "Rubuta saƙo...",
    "chat.send": "Aika",
    "chat.typing": "Ana rubutu...",
    "notifications.title": "Sanarwa",
    "notifications.clear": "Share Duka",
    "notifications.no-notifications": "Babu sanarwa tukuna.",
    "settings.title": "Saituna",
    "settings.language": "Harshe",
    "settings.country": "Ƙasa",
    "settings.save": "Ajiye",
    "settings.cancel": "Soke",
    "settings.language-changed": "An canza harshe cikin nasara.",
    "settings.rtl-enabled": "An kunna tsarin rubutu daga dama zuwa hagu.",
    "settings.rtl-disabled": "An kunna tsarin rubutu daga hagu zuwa dama.",
    "form.required": "Wannan fili wajibi ne.",
    "form.invalid-email": "Shigar da ingantaccen adireshin imel.",
    "form.min-length": "Shigar da aƙalla haruffa {min}.",
    "form.max-length": "Kada ya wuce haruffa {max}.",
    "form.invalid-password": "Shigar da ingantacciyar kalmar sirri.",
    "button.save": "Ajiye",
    "button.cancel": "Soke",
    "button.close": "Rufe",
    "button.submit": "Tura",
    "empty-state.no-movies": "Ba a sami fim ba. Gwada wani binciken.",
    "empty-state.no-posts": "Babu wallafa tukuna. Ka zama na farko!",
    "loading.spinner": "Ana lodawa...",
    "loading.movie": "Ana loda fim...",
    "tooltip.search": "Nemo fina-finai",
    "aria.language-selector": "Zaɓi Harshe",
    "country.selector.label": "Zaɓi Ƙasa",
    "player.status.ready": "A shirye yake",
    "player.status.buffering": "Ana shiryawa...",
    "player.status.error": "An samu matsalar kunna bidiyo.",
    "player.status.loaded": "An kammala lodawa",
    "admin.dashboard": "Babban Shafin Gudanarwa",
    "admin.users": "Masu Amfani",
    "admin.settings": "Saituna",
        "home.eyebrow": "SABUWAR HANYAR GANO FINA-FINAI",
    "home.line1": "Duniyarka.",
    "home.line2": "Labarunka.",
    "home.line3": "CINEORA ɗinka.",
    "home.description": "Gano fina-finai masu kayatarwa, ka haɗu da masu irin sha'awarka ta nishaɗi.",
    "home.create-account": "Ƙirƙiri Asusunka",
    "home.explore": "Binciki CINEORA",
    "home.movies-title": "Gano Fina-finai",
    "home.movies-description": "Gano fina-finan Hausa da na ƙasashen duniya.",
    "home.community-title": "Al'ummarka",
    "home.community-description": "Haɗu da masoyan fina-finai ku tattauna tare.",
    "home.ai-title": "Haɗu da Mataimakinka na AI",
    "home.ai-description": "Sami shawarwarin fina-finai da amsoshi masu amfani daga Mohammad AI.",    "welcome.hausa": "Barka da zuwa CINEORA! Ni ne Mohammad."
};
LANGUAGE_CODES.ha = {
    name: "Hausa",
    native: "Hausa",
    dir: "ltr",
    flag: "🇳🇬"
};
window.HAUSA_TRANSLATIONS = HAUSA_TRANSLATIONS;
function applyCineoraTranslations() {
    const language = cineoraI18n.currentLanguage;
    const dictionary = language === "ha"
        ? HAUSA_TRANSLATIONS
        : TRANSLATIONS;
    document.querySelectorAll("[data-i18n]").forEach(element => {
        const key = element.getAttribute("data-i18n");
        const value = dictionary[key] || TRANSLATIONS[key];
        if (typeof value === "string") {
            element.textContent = value;
        }
    });
    document.querySelectorAll("[data-i18n-placeholder]").forEach(element => {
        const key = element.getAttribute("data-i18n-placeholder");
        const value = dictionary[key] || TRANSLATIONS[key];
        if (typeof value === "string") {
            element.setAttribute("placeholder", value);
        }
    });
    document.querySelectorAll("[data-i18n-title]").forEach(element => {
        const key = element.getAttribute("data-i18n-title");
        const value = dictionary[key] || TRANSLATIONS[key];
        if (typeof value === "string") {
            element.setAttribute("title", value);
        }
    });
    document.querySelectorAll("[data-i18n-aria-label]").forEach(element => {
        const key = element.getAttribute("data-i18n-aria-label");
        const value = dictionary[key] || TRANSLATIONS[key];
        if (typeof value === "string") {
            element.setAttribute("aria-label", value);
        }
    });
    const selector = document.getElementById("cineoraLanguageSelect");
    if (selector && selector.value !== language) {
        selector.value = language;
    }
}
cineoraI18n.translate = function(key, interpolation = {}) {
    const dictionary = this.currentLanguage === "ha"
        ? HAUSA_TRANSLATIONS
        : TRANSLATIONS;
    let value = dictionary[key] || TRANSLATIONS[key] || key;
    return value.replace(/\{(\w+)\}/g, (match, name) => {
        return Object.prototype.hasOwnProperty.call(interpolation, name)
            ? String(interpolation[name])
            : match;
    });
};
cineoraI18n.setLanguage = function(code) {
    if (!LANGUAGE_CODES[code]) {
        console.warn("[CINEORA i18n] Unknown language:", code);
        return false;
    }
    this.currentLanguage = code;
    localStorage.setItem("cineora-language", code);
    applyLanguage();
    applyCineoraTranslations();
    return true;
};
cineoraI18n.init = function() {
    const saved = localStorage.getItem("cineora-language");
    const current = saved && LANGUAGE_CODES[saved] ? saved : "en";
    this.currentLanguage = current;
    localStorage.setItem("cineora-language", current);
    applyLanguage();
    applyCineoraTranslations();
    return current;
};
document.addEventListener("cineora:languagechange", applyCineoraTranslations);
cineoraI18n.init();
// Register Hausa in the existing language registry.
cineoraRegistry.ha = {
    code: "ha",
    name: "Hausa",
    englishName: "Hausa",
    nativeName: "Hausa",
    dir: "ltr",
    flag: "🇳🇬",
    flags: ["ha"]
};
// Connect the visible language selector to the language engine.
document.addEventListener("DOMContentLoaded", function() {
    const selector = document.getElementById("cineoraLanguageSelect");
    if (selector) {
        selector.value = cineoraI18n.currentLanguage || "en";
        selector.addEventListener("change", function() {
            cineoraI18n.setLanguage(this.value);
        });
    }
    // Sake aiwatar da harshen bayan dukkan abubuwan shafin sun loda.
    cineoraI18n.init();
});
