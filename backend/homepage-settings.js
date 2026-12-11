const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const multer = require("multer");

const heroImageUpload = multer({
    storage: multer.diskStorage({
        destination(request, file, callback) {
            callback(null, request.homepageAssetsDirectory);
        },
        filename(request, file, callback) {
            callback(null, `${crypto.randomUUID()}${path.extname(file.originalname).toLowerCase()}`);
        }
    }),
    limits: { fileSize: 5 * 1024 * 1024, files: 1 },
    fileFilter(request, file, callback) {
        const extension = path.extname(file.originalname).toLowerCase();
        const allowed = {
            ".jpg": "image/jpeg",
            ".jpeg": "image/jpeg",
            ".png": "image/png",
            ".webp": "image/webp"
        };

        if (!allowed[extension] || allowed[extension] !== file.mimetype) {
            return callback(new Error("Zaɓi JPG, PNG ko WebP image kawai."));
        }

        callback(null, true);
    }
});

const DEFAULT_SETTINGS = Object.freeze({
    version: 1,
    content: {
        en: {
            eyebrow: "WELCOME TO CINEORA",
            title: "Discover Hausa Cinema",
            description: "Explore Hausa films, connect with the community and enjoy Mohammad AI."
        },
        ha: {
            eyebrow: "BARKA DA ZUWA CINEORA",
            title: "Gano Duniyar Fina-finan Hausa",
            description: "Bincika fina-finai, haɗu da al'umma, kuma ka more Mohammad AI."
        }
    },
    appearance: {
        background: "#071b16",
        accent: "#75e9a9",
        text: "#f8fafc",
        panel: "#102820"
    },
    heroImage: "",
    heroImageScale: 100,
    promotion: {
        en: {
            eyebrow: "CINEORA",
            title: "A Better Experience, Faster Results.",
            description: "Discover movies, identify media, and chat with Mohammad AI on your phone, tablet, or computer.",
            buttonText: "Start Exploring",
            buttonHref: "#movies",
            caption: "CINEORA · Discover Your Next Favorite Movie."
        },
        ha: {
            eyebrow: "CINEORA",
            title: "Kwarewa Mai Kyau, Sakamako Cikin Sauri.",
            description: "Gano fina-finai, tantance hotuna da bidiyo, kuma ka tattauna da Mohammad AI ta wayarka ko kwamfutarka.",
            buttonText: "Fara Bincike",
            buttonHref: "#movies",
            caption: "CINEORA · Gano Fim ɗin da Za Ka Fi So."
        }
    },
    promotionImage: "/assets/hausa-film-finder-promotional-poster.png",
    sections: ["hero", "features", "promotion"],
    hiddenSections: []
});

function clone(value) {
    return JSON.parse(JSON.stringify(value));
}

function safeText(value, fallback, maxLength = 240) {
    if (typeof value !== "string") return fallback;
    return value.trim().slice(0, maxLength);
}

function safeColor(value, fallback) {
    return typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value)
        ? value
        : fallback;
}

function sanitizeSettings(input) {
    const defaults = clone(DEFAULT_SETTINGS);
    if (!input || typeof input !== "object" || Array.isArray(input)) return defaults;

    for (const language of ["en", "ha"]) {
        const source = input.content?.[language] || {};
        for (const key of ["eyebrow", "title", "description"]) {
            defaults.content[language][key] = safeText(
                source[key],
                defaults.content[language][key],
                key === "description" ? 500 : 160
            );
        }
    }

    for (const key of ["background", "accent", "text", "panel"]) {
        defaults.appearance[key] = safeColor(
            input.appearance?.[key],
            defaults.appearance[key]
        );
    }

    const image = safeText(input.heroImage, "", 300);
    if (/^\/assets\/[a-zA-Z0-9._/-]+$/.test(image) && !image.includes("..")) {
        defaults.heroImage = image;
    }

    const imageScale = Number(input.heroImageScale);
    if (Number.isFinite(imageScale)) {
        defaults.heroImageScale = Math.min(150, Math.max(70, imageScale));
    }

    for (const language of ["en", "ha"]) {
        const source = input.promotion?.[language] || {};
        for (const key of ["eyebrow", "title", "description", "buttonText", "caption"]) {
            defaults.promotion[language][key] = safeText(
                source[key],
                defaults.promotion[language][key],
                key === "description" ? 600 : 240
            );
        }

        const buttonHref = safeText(
            source.buttonHref,
            defaults.promotion[language].buttonHref,
            200
        );
        if (/^#[a-zA-Z0-9_-]+$/.test(buttonHref)) {
            defaults.promotion[language].buttonHref = buttonHref;
        }
    }

    const promotionImage = safeText(input.promotionImage, "", 300);
    if (/^\/assets\/[a-zA-Z0-9._/-]+$/.test(promotionImage) && !promotionImage.includes("..")) {
        defaults.promotionImage = promotionImage;
    }

    const allowedSections = ["hero", "features", "promotion"];
    if (Array.isArray(input.sections)) {
        const selected = input.sections.filter(
            (section) => allowedSections.includes(section)
        );
        defaults.sections = [...new Set(selected)];
    }

    if (Array.isArray(input.hiddenSections)) {
        defaults.hiddenSections = [...new Set(
            input.hiddenSections.filter(
                (section) => allowedSections.includes(section)
            )
        )];
    }

    return defaults;
}

function createHomepageSettingsStore(directory) {
    const filePath = path.join(directory, "homepage-settings.json");
    const temporaryPath = `${filePath}.tmp`;

    fs.mkdirSync(directory, { recursive: true });

    function readStore() {
        try {
            const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
            return {
                published: sanitizeSettings(parsed.published),
                draft: sanitizeSettings(parsed.draft),
                history: Array.isArray(parsed.history) ? parsed.history.slice(-20) : []
            };
        } catch {
            return {
                published: clone(DEFAULT_SETTINGS),
                draft: clone(DEFAULT_SETTINGS),
                history: []
            };
        }
    }

    function writeStore(store) {
        fs.writeFileSync(temporaryPath, JSON.stringify(store, null, 2), "utf8");
        fs.renameSync(temporaryPath, filePath);
    }

    return {
        getPublished() {
            return readStore().published;
        },
        getAdminData() {
            const store = readStore();
            return {
                published: store.published,
                draft: store.draft,
                history: store.history.map((entry) => ({
                    id: entry.id,
                    publishedAt: entry.publishedAt
                }))
            };
        },
        saveDraft(input) {
            const store = readStore();
            store.draft = sanitizeSettings(input);
            writeStore(store);
            return store.draft;
        },
        publish() {
            const store = readStore();
            const previous = store.published;
            store.published = clone(store.draft);
            store.history.push({
                id: `${Date.now()}`,
                publishedAt: new Date().toISOString(),
                settings: previous
            });
            store.history = store.history.slice(-20);
            writeStore(store);
            return store.published;
        },
        rollback(id) {
            const store = readStore();
            const index = store.history.findIndex((entry) => entry.id === String(id));
            if (index < 0) return null;

            const selected = store.history[index];
            store.history.push({
                id: `${Date.now()}`,
                publishedAt: new Date().toISOString(),
                settings: store.published
            });
            store.published = sanitizeSettings(selected.settings);
            store.draft = clone(store.published);
            store.history = store.history.slice(-20);
            writeStore(store);
            return store.published;
        }
    };
}

function createHomepageSettingsRoutes(app, options = {}) {
    const store = createHomepageSettingsStore(options.storageDirectory);

    app.get("/api/homepage-settings", (request, response) => {
        response.set("Cache-Control", "no-store");
        response.json({ settings: store.getPublished() });
    });

    app.get("/api/admin/homepage-settings", options.requireAdmin, (request, response) => {
        response.json(store.getAdminData());
    });

    app.post("/api/admin/homepage-settings/draft", options.sameOrigin, options.requireAdmin, (request, response) => {
        const settings = store.saveDraft(request.body);
        response.json({ saved: true, settings });
    });

    app.post("/api/admin/homepage-settings/publish", options.sameOrigin, options.requireAdmin, (request, response) => {
        response.json({ published: true, settings: store.publish() });
    });

    app.post("/api/admin/homepage-settings/rollback", options.sameOrigin, options.requireAdmin, (request, response) => {
        const settings = store.rollback(request.body?.id);
        if (!settings) {
            return response.status(404).json({ error: "Ba a sami wannan tarihin canji ba." });
        }
        response.json({ rolledBack: true, settings });
    });

    const assetsDirectory = options.assetsDirectory;
    if (!assetsDirectory) {
        throw new Error("Homepage assets directory is not configured.");
    }
    fs.mkdirSync(assetsDirectory, { recursive: true });

    app.post(
        "/api/admin/homepage-settings/hero-image",
        options.sameOrigin,
        options.requireAdmin,
        (request, response) => {
            request.homepageAssetsDirectory = assetsDirectory;
            const upload = heroImageUpload.single("image");

            upload(request, response, (error) => {
                if (error) {
                    const tooLarge = error instanceof multer.MulterError &&
                        error.code === "LIMIT_FILE_SIZE";

                    return response.status(tooLarge ? 413 : 400).json({
                        error: tooLarge
                            ? "Hoton ya wuce iyakar 5 MB."
                            : error.message || "An kasa loda hoton."
                    });
                }

                if (!request.file) {
                    return response.status(400).json({
                        error: "Da fatan zaɓi hoto tukuna."
                    });
                }

                response.json({
                    uploaded: true,
                    imageUrl: `/assets/${request.file.filename}`
                });
            });
        }
    );
    app.post(
        "/api/admin/homepage-settings/promotion-image",
        options.sameOrigin,
        options.requireAdmin,
        (request, response) => {
            request.homepageAssetsDirectory = assetsDirectory;
            const upload = heroImageUpload.single("image");

            upload(request, response, (error) => {
                if (error) {
                    const tooLarge = error instanceof multer.MulterError &&
                        error.code === "LIMIT_FILE_SIZE";

                    return response.status(tooLarge ? 413 : 400).json({
                        error: tooLarge
                            ? "Poster ya wuce iyakar 5 MB."
                            : error.message || "An kasa loda Promotion poster."
                    });
                }

                if (!request.file) {
                    return response.status(400).json({
                        error: "Da fatan zaɓi poster tukuna."
                    });
                }

                response.json({
                    uploaded: true,
                    imageUrl: `/assets/${request.file.filename}`
                });
            });
        }
    );
}

module.exports = { createHomepageSettingsRoutes, createHomepageSettingsStore };
