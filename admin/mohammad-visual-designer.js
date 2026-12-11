(() => {
    "use strict";
    const $ = (id) => document.getElementById(id);
    const defaults = {
        desktop: {
            avatar: { image: "", size: 120, x: 50, y: 50, shape: "circle" },
            panel: { width: 100, height: 560, opacity: 90, radius: 24 },
            composer: { width: 100, opacity: 95, radius: 24 },
            buttons: { size: 44, radius: 50, color: "#ffffff", background: "#2563eb" },
            colors: { mode: "dark", background: "#050f20", panel: "#050f20", text: "#f8fafc", muted: "#94a3b8", composer: "#141e30", accent: "#3b82f6" }
        },
        mobile: {
            avatar: { image: "", size: 90, x: 50, y: 50, shape: "circle" },
            panel: { width: 100, height: 520, opacity: 95, radius: 20 },
            composer: { width: 100, opacity: 95, radius: 20 },
            buttons: { size: 42, radius: 50, color: "#ffffff", background: "#2563eb" },
            colors: { mode: "dark", background: "#050f20", panel: "#050f20", text: "#f8fafc", muted: "#94a3b8", composer: "#141e30", accent: "#3b82f6" }
        }
    };
    let settings = JSON.parse(JSON.stringify(defaults));
    let activeDevice = "desktop";
    const fields = {
        mvdAvatarSize: ["avatar", "size"],
        mvdAvatarShape: ["avatar", "shape"],
        mvdPanelWidth: ["panel", "width"],
        mvdPanelHeight: ["panel", "height"],
        mvdPanelOpacity: ["panel", "opacity"],
        mvdPanelRadius: ["panel", "radius"],
        mvdComposerWidth: ["composer", "width"],
        mvdComposerOpacity: ["composer", "opacity"],
        mvdComposerRadius: ["composer", "radius"],
        mvdButtonSize: ["buttons", "size"],
        mvdButtonRadius: ["buttons", "radius"],
        mvdButtonColor: ["buttons", "color"],
        mvdButtonBackground: ["buttons", "background"],
        mvdColorMode: ["colors", "mode"],
        mvdColorBackground: ["colors", "background"],
        mvdColorPanel: ["colors", "panel"],
        mvdColorText: ["colors", "text"],
        mvdColorMuted: ["colors", "muted"],
        mvdColorComposer: ["colors", "composer"],
        mvdColorAccent: ["colors", "accent"]
    };
    const outputUnits = {
        mvdAvatarSize: " px",
        mvdPanelWidth: "%",
        mvdPanelHeight: " px",
        mvdPanelOpacity: "%",
        mvdPanelRadius: " px",
        mvdComposerWidth: "%",
        mvdComposerOpacity: "%",
        mvdComposerRadius: " px",
        mvdButtonSize: " px",
        mvdButtonRadius: "%"
    };
    function status(message, error = false) {
        const element = $("mvdStatus");
        if (!element) return;
        element.textContent = message;
        element.style.color = error ? "#ef4444" : "#16a34a";
    }
    function currentProfile() {
        return settings[activeDevice];
    }
    function colorWithOpacity(hex, opacity) {
        const value = String(hex || "#000000").replace("#", "");
        const number = parseInt(value, 16);
        if (!Number.isFinite(number)) return `rgba(0, 0, 0, ${opacity})`;
        const red = (number >> 16) & 255;
        const green = (number >> 8) & 255;
        const blue = number & 255;
        return `rgba(${red}, ${green}, ${blue}, ${opacity})`;
    }
    function hasReadableButtonColors(textColor, background) {
        const luminance = (hex) => {
            const value = String(hex || "").replace("#", "");
            if (!/^[0-9a-f]{6}$/i.test(value)) return 0;
            const rgb = [0, 2, 4].map((index) => {
                const channel = parseInt(value.slice(index, index + 2), 16) / 255;
                return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4;
            });
            return .2126 * rgb[0] + .7152 * rgb[1] + .0722 * rgb[2];
        };
        const first = luminance(textColor);
        const second = luminance(background);
        return (Math.max(first, second) + .05) / (Math.min(first, second) + .05) >= 4.5;
    }
    function updatePreview() {
        const profile = currentProfile();
        const colors = profile.colors || defaults[activeDevice].colors;
        const avatar = $("mvdPreviewAvatar");
        const preview = $("mvdPreview");
        const card = preview?.querySelector(".mvd-preview-card");
        const message = preview?.querySelector(".mvd-preview-message");
        const composer = preview?.querySelector(".mvd-preview-composer");
        const sendButton = composer?.querySelector("button");
        if (!avatar || !card || !composer) return;
        avatar.style.width = `${profile.avatar.size}px`;
        avatar.style.height = `${profile.avatar.size}px`;
        avatar.style.borderRadius =
            profile.avatar.shape === "circle" ? "50%" :
            profile.avatar.shape === "rounded" ? "22%" : "0";
        avatar.style.backgroundImage = profile.avatar.image
            ? `url("${profile.avatar.image}")`
            : "none";
        avatar.style.backgroundSize = "cover";
        avatar.style.backgroundPosition = "center";
        const avatarText = avatar.querySelector("span");
        if (avatarText) {
            avatarText.style.display = profile.avatar.image ? "none" : "block";
        }
        card.style.width = `${profile.panel.width}%`;
        card.style.minHeight = `${profile.panel.height}px`;
        preview.style.backgroundColor = colors.background;
        preview.style.color = colors.text;
        card.style.backgroundColor = colorWithOpacity(colors.panel, profile.panel.opacity / 100);
        card.style.color = colors.text;
        card.style.borderRadius = `${profile.panel.radius}px`;
        composer.style.width = `${profile.composer.width}%`;
        composer.style.backgroundColor =
            colorWithOpacity(colors.composer, profile.composer.opacity / 100);
        composer.style.color = colors.text;
        if (message) {
            message.style.backgroundColor = colors.accent;
            message.style.color = "#ffffff";
        }
        const previewTitle = card.querySelector("h3");
        const previewDescription = card.querySelector("p");
        if (previewTitle) previewTitle.style.color = colors.text;
        if (previewDescription) previewDescription.style.color = colors.muted;
        composer.style.borderRadius = `${profile.composer.radius}px`;
        if (message) {
            message.style.borderRadius = `${profile.panel.radius}px`;
        }
        if (sendButton) {
            const buttonSize = Math.min(48, Math.max(40, Number(profile.buttons.size) || 44));
            const readable = hasReadableButtonColors(profile.buttons.color, profile.buttons.background);
            sendButton.style.width = `${Math.min(92, buttonSize + 48)}px`;
            sendButton.style.height = `${buttonSize}px`;
            sendButton.style.borderRadius = "999px";
            sendButton.style.color = readable ? profile.buttons.color : "#ffffff";
            sendButton.style.background = readable
                ? profile.buttons.background
                : "linear-gradient(115deg, #8428f1, #5f1ad3 68%, #d6a62e)";
            sendButton.style.borderColor = "#d9bd59";
        }
    }
    function loadProfileIntoControls() {
        const profile = currentProfile();
        Object.entries(fields).forEach(([id, path]) => {
            const element = $(id);
            if (!element) return;
            const value = profile[path[0]][path[1]];
            element.value = value;
            const output = $(`${id}Value`);
            if (output) {
                output.textContent = `${value}${outputUnits[id] || ""}`;
            }
        });
        updatePreview();
    }
    function bindControls() {
        Object.entries(fields).forEach(([id, path]) => {
            const element = $(id);
            if (!element) return;
            element.addEventListener("input", () => {
                currentProfile()[path[0]][path[1]] =
                    element.type === "range" ? Number(element.value) : element.value;
                const output = $(`${id}Value`);
                if (output) {
                    output.textContent =
                        `${element.value}${outputUnits[id] || ""}`;
                }
                updatePreview();
                status("Unsaved changes");
            });
        });
        $("mvdColorMode")?.addEventListener("change", (event) => {
            const palettes = {
                dark: {
                    background: "#050f20",
                    panel: "#050f20",
                    text: "#f8fafc",
                    muted: "#94a3b8",
                    composer: "#141e30",
                    accent: "#3b82f6"
                },
                light: {
                    background: "#e2e8f0",
                    panel: "#ffffff",
                    text: "#0f172a",
                    muted: "#64748b",
                    composer: "#f8fafc",
                    accent: "#2563eb"
                }
            };

            currentProfile().colors = {
                ...currentProfile().colors,
                mode: event.target.value,
                ...palettes[event.target.value === "light" ? "light" : "dark"]
            };

            loadProfileIntoControls();
            status("Color mode changed. Save to apply.");
        });        $("mvdDevice")?.addEventListener("change", (event) => {
            activeDevice = event.target.value === "mobile" ? "mobile" : "desktop";
            loadProfileIntoControls();
            status(`${activeDevice} profile loaded`);
        });
        $("mvdAvatarFile")?.addEventListener("change", async (event) => {
            const file = event.target.files?.[0];
            if (!file) return;
            const allowed = ["image/jpeg", "image/png", "image/webp"];
            if (!allowed.includes(file.type)) {
                status("Choose JPG, PNG or WebP image.", true);
                event.target.value = "";
                return;
            }
            if (file.size > 5 * 1024 * 1024) {
                status("Image must not exceed 5 MB.", true);
                event.target.value = "";
                return;
            }
            const formData = new FormData();
            formData.append("image", file);
            try {
                status("Uploading avatar...");
                const result = await adminRequest(
                    "/api/mohammad-ai/visual-image",
                    {
                        method: "POST",
                        body: formData
                    }
                );
                currentProfile().avatar.image = result.imageUrl;
                updatePreview();
                status("Avatar uploaded. Save to apply.");
            } catch (error) {
                status(error.message || "Avatar upload failed.", true);
            }
        });
        $("mvdResetButton")?.addEventListener("click", () => {
            settings[activeDevice] =
                JSON.parse(JSON.stringify(defaults[activeDevice]));
            loadProfileIntoControls();
            status("Profile reset. Save to apply.");
        });
        $("mvdSaveButton")?.addEventListener("click", async () => {
            try {
                status("Saving settings...");
                const result = await adminRequest(
                    "/api/mohammad-ai/visual-settings",
                    {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify(settings)
                    }
                );
                settings = result.settings || settings;
                loadProfileIntoControls();
                status("Saved successfully.");
                window.dispatchEvent(
                    new CustomEvent("mohammad-visual-settings-updated", {
                        detail: settings
                    })
                );
            } catch (error) {
                status(error.message || "Could not save settings.", true);
            }
        });
    }
    async function initialize() {
        if (!$("mohammadVisualDesigner")) return;
        try {
            const result = await adminRequest(
                "/api/mohammad-ai/visual-settings"
            );
            if (result.settings) {
                settings = result.settings;
            }
        } catch (error) {
            console.warn("[Mohammad Visual Designer]", error);
        }
        bindControls();
        loadProfileIntoControls();
        status("Visual Designer ready");
    }
    initialize();
})();
