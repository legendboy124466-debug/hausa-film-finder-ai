const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const multer = require("multer");
function createMohammadVisualRoutes(app, options = {}) {
    const { sameOrigin, requireAdmin, storagePaths = {} } = options;
    if (typeof sameOrigin !== "function" || typeof requireAdmin !== "function") {
        throw new Error("Visual Designer requires sameOrigin and requireAdmin middleware.");
    }
    const mediaDirectory = path.resolve(
        storagePaths.mohammadAiUploads ||
        path.join(__dirname, "..", "uploads", "mohammad-ai")
    );
    const visualDirectory = path.join(mediaDirectory, "visual-designer");
    const visualImagesDirectory = path.join(visualDirectory, "images");
    const visualSettingsPath = path.join(visualDirectory, "settings.json");
    fs.mkdirSync(visualImagesDirectory, { recursive: true });
    const defaultVisualSettings = {
        desktop: {
            avatar: { image: "", size: 120, x: 50, y: 50, shape: "circle" },
            panel: { width: 100, height: 560, opacity: 90, radius: 24 },
            composer: { width: 100, opacity: 95, radius: 24 },
            buttons: { size: 44, radius: 50, color: "#ffffff", background: "#2563eb" }
        },
        mobile: {
            avatar: { image: "", size: 90, x: 50, y: 50, shape: "circle" },
            panel: { width: 100, height: 520, opacity: 95, radius: 20 },
            composer: { width: 100, opacity: 95, radius: 20 },
            buttons: { size: 42, radius: 50, color: "#ffffff", background: "#2563eb" }
        }
    };
    function visualNumber(value, fallback, min, max) {
        const number = Number(value);
        return Number.isFinite(number)
            ? Math.min(max, Math.max(min, number))
            : fallback;
    }
    function visualColor(value, fallback) {
        return typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value)
            ? value
            : fallback;
    }
    function sanitizeVisualProfile(profile, fallback) {
        profile = profile && typeof profile === "object" ? profile : {};
        const avatar = profile.avatar || {};
        const panel = profile.panel || {};
        const composer = profile.composer || {};
        const buttons = profile.buttons || {};
        return {
            avatar: {
                image: typeof avatar.image === "string" &&
                    /^\/api\/mohammad-ai\/visual-image\/[a-f0-9-]+\.(jpg|jpeg|png|webp)$/i.test(avatar.image)
                    ? avatar.image
                    : fallback.avatar.image,
                size: visualNumber(avatar.size, fallback.avatar.size, 40, 300),
                x: visualNumber(avatar.x, fallback.avatar.x, 0, 100),
                y: visualNumber(avatar.y, fallback.avatar.y, 0, 100),
                shape: ["circle", "rounded", "square"].includes(avatar.shape)
                    ? avatar.shape
                    : fallback.avatar.shape
            },
            panel: {
                width: visualNumber(panel.width, fallback.panel.width, 50, 100),
                height: visualNumber(panel.height, fallback.panel.height, 250, 1200),
                opacity: visualNumber(panel.opacity, fallback.panel.opacity, 10, 100),
                radius: visualNumber(panel.radius, fallback.panel.radius, 0, 60)
            },
            composer: {
                width: visualNumber(composer.width, fallback.composer.width, 50, 100),
                opacity: visualNumber(composer.opacity, fallback.composer.opacity, 10, 100),
                radius: visualNumber(composer.radius, fallback.composer.radius, 0, 60)
            },
            buttons: {
                size: visualNumber(buttons.size, fallback.buttons.size, 40, 48),
                radius: visualNumber(buttons.radius, fallback.buttons.radius, 0, 50),
                color: visualColor(buttons.color, fallback.buttons.color),
                background: visualColor(buttons.background, fallback.buttons.background)
            }
        };
    }
    function sanitizeVisualSettings(input) {
        input = input && typeof input === "object" ? input : {};
        return {
            desktop: sanitizeVisualProfile(input.desktop, defaultVisualSettings.desktop),
            mobile: sanitizeVisualProfile(input.mobile, defaultVisualSettings.mobile)
        };
    }
    function readVisualSettings() {
        try {
            if (!fs.existsSync(visualSettingsPath)) {
                return defaultVisualSettings;
            }
            const saved = JSON.parse(fs.readFileSync(visualSettingsPath, "utf8"));
            return sanitizeVisualSettings(saved);
        } catch (error) {
            console.warn("[Mohammad AI Visual Designer] Settings read error:", error.message);
            return defaultVisualSettings;
        }
    }
    app.get("/api/mohammad-ai/visual-settings", (request, response) => {
        response.json({ settings: readVisualSettings() });
    });
    app.post(
        "/api/mohammad-ai/visual-settings",
        sameOrigin,
        requireAdmin,
        (request, response) => {
            try {
                const settings = sanitizeVisualSettings(request.body);
                const temporaryPath = visualSettingsPath + ".tmp";
                fs.writeFileSync(temporaryPath, JSON.stringify(settings, null, 2), "utf8");
                fs.renameSync(temporaryPath, visualSettingsPath);
                response.json({
                    success: true,
                    message: "Mohammad AI Visual Designer settings saved.",
                    settings
                });
            } catch (error) {
                console.error("[Mohammad AI Visual Designer] Save error:", error);
                response.status(500).json({
                    error: "Could not save Visual Designer settings."
                });
            }
        }
    );
    const visualImageStorage = multer.diskStorage({
        destination: (request, file, callback) => {
            callback(null, visualImagesDirectory);
        },
        filename: (request, file, callback) => {
            const extension = path.extname(file.originalname).toLowerCase();
            callback(null, `${crypto.randomUUID()}${extension}`);
        }
    });
    const visualImageUpload = multer({
        storage: visualImageStorage,
        limits: { fileSize: 5 * 1024 * 1024, files: 1 },
        fileFilter: (request, file, callback) => {
            const extension = path.extname(file.originalname).toLowerCase();
            const allowed = {
                ".jpg": "image/jpeg",
                ".jpeg": "image/jpeg",
                ".png": "image/png",
                ".webp": "image/webp"
            };
            if (!allowed[extension] || allowed[extension] !== file.mimetype) {
                return callback(new Error("Only JPG, PNG and WebP images are allowed."));
            }
            callback(null, true);
        }
    });
    app.post(
        "/api/mohammad-ai/visual-image",
        sameOrigin,
        requireAdmin,
        (request, response) => {
            visualImageUpload.single("image")(request, response, (error) => {
                if (error) {
                    return response.status(error.code === "LIMIT_FILE_SIZE" ? 413 : 400).json({
                        error: error.message || "Image upload failed."
                    });
                }
                if (!request.file) {
                    return response.status(400).json({
                        error: "Please select an image."
                    });
                }
                response.json({
                    success: true,
                    imageUrl: `/api/mohammad-ai/visual-image/${request.file.filename}`
                });
            });
        }
    );
    app.get("/api/mohammad-ai/visual-image/:filename", (request, response) => {
        const filename = request.params.filename;
        if (!/^[a-f0-9-]{36}\.(jpg|jpeg|png|webp)$/i.test(filename)) {
            return response.status(400).end();
        }
        response.sendFile(path.join(visualImagesDirectory, filename), (error) => {
            if (error && !response.headersSent) {
                response.status(error.statusCode || 404).end();
            }
        });
    });
}
module.exports = { createMohammadVisualRoutes };
