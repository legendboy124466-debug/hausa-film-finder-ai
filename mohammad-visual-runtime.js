(() => {
    "use strict";
    const SECTION = "#mohammad";
    const STYLE_ID = "mohammad-visual-runtime-style";
    const SETTINGS_URL = "/api/mohammad-ai/visual-settings";
    let settings = null;
    function activeProfile() {
        if (!settings) return null;
        return window.matchMedia("(max-width: 899px)").matches
            ? settings.mobile
            : settings.desktop;
    }
    function setImportant(element, property, value) {
        if (element) {
            element.style.setProperty(property, value, "important");
        }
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
    function contrastRatio(firstHex, secondHex) {
        const luminance = (hex) => {
            const value = String(hex || "").replace("#", "");
            if (!/^[0-9a-f]{6}$/i.test(value)) return 0;
            const channels = [0, 2, 4].map((index) => {
                const channel = parseInt(value.slice(index, index + 2), 16) / 255;
                return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4;
            });
            return .2126 * channels[0] + .7152 * channels[1] + .0722 * channels[2];
        };
        const first = luminance(firstHex);
        const second = luminance(secondHex);
        return (Math.max(first, second) + .05) / (Math.min(first, second) + .05);
    }
    function applySettings() {
        const profile = activeProfile();
        const root = document.querySelector(SECTION);
        if (!profile || !root) return;
        const colors = profile.colors || {
            mode: "dark",
            background: "#050f20",
            panel: "#050f20",
            text: "#f8fafc",
            muted: "#94a3b8",
            composer: "#141e30",
            accent: "#3b82f6"
        };
        root.dataset.colorMode = colors.mode || "dark";
        setImportant(root, "color-scheme", colors.mode || "dark");
        setImportant(root, "color", colors.text);
        const avatar = root.querySelector(".assistant-avatar");
        const avatarImage = avatar?.querySelector("img");
        const compactAvatar = root.querySelector(".mohammad-identity-avatar");
        const panel = root.querySelector(".mohammad-chat-panel");
        const composer = root.querySelector(".mohammad-composer");
        const mobile = window.matchMedia("(max-width: 899px)").matches;
        const buttons = root.querySelectorAll(
            ".mohammad-icon-button, .mohammad-send-button"
        );
        // Preserve the existing full-screen poster unless a custom avatar exists.
        if (avatar && avatarImage && profile.avatar.image) {
            avatarImage.src = profile.avatar.image;
            if (compactAvatar) compactAvatar.src = profile.avatar.image;
            setImportant(avatar, "position", "absolute");
            setImportant(avatar, "inset", "auto");
            setImportant(avatar, "left", `${profile.avatar.x}%`);
            setImportant(avatar, "top", `${profile.avatar.y}%`);
            setImportant(avatar, "transform", "translate(-50%, -50%)");
            setImportant(avatar, "width", `${profile.avatar.size}px`);
            setImportant(avatar, "height", `${profile.avatar.size}px`);
            setImportant(avatar, "max-width", `${profile.avatar.size}px`);
            setImportant(avatar, "aspect-ratio", "1 / 1");
            setImportant(
                avatar,
                "border-radius",
                profile.avatar.shape === "circle" ? "50%" :
                profile.avatar.shape === "rounded" ? "22%" : "0"
            );
            setImportant(avatar, "overflow", "hidden");
            setImportant(avatarImage, "object-fit", "cover");
        }
        if (mobile && compactAvatar && !profile.avatar.image && avatarImage) {
            compactAvatar.src = avatarImage.getAttribute("src") || "/assets/mohammad-robot.png";
        }
        if (panel) {
            const width = profile.panel.width;
            setImportant(panel, "position", mobile ? "relative" : "");
            setImportant(panel, "inset", mobile ? "auto" : "");
            setImportant(panel, "transform", mobile ? "none" : "");
            setImportant(panel, "width", mobile ? "100%" : `min(${width}%, 760px)`);
            setImportant(panel, "height", mobile ? "auto" : `${profile.panel.height}px`);
            setImportant(panel, "flex", mobile ? "1 1 0" : "");
            setImportant(panel, "min-height", "0");
            setImportant(panel, "max-height", mobile ? "none" : "90%");
            setImportant(panel, "align-self", mobile ? "stretch" : "");
            setImportant(panel, "border-radius", `${profile.panel.radius}px`);
            setImportant(panel, "color", colors.text);
            setImportant(panel, "border-color", colors.accent);
            setImportant(
                panel,
                "background",
                colorWithOpacity(colors.panel, profile.panel.opacity / 100)
            );
        }
        if (composer) {
            setImportant(composer, "width", mobile ? "100%" : `${profile.composer.width}%`);
            setImportant(composer, "align-self", mobile ? "stretch" : "center");
            setImportant(composer, "color", colors.text);
            setImportant(composer, "border-color", colors.accent);
            setImportant(
                composer,
                "background",
                colorWithOpacity(colors.composer, profile.composer.opacity / 100)
            );
            setImportant(
                composer,
                "border-radius",
                `${profile.composer.radius}px`
            );
        }
        buttons.forEach((button) => {
            const isSend = button.id === "assistantSendButton";
            const size = mobile
                ? Math.min(44, Math.max(40, Number(profile.buttons.size) || 42))
                : Math.min(48, Math.max(44, Number(profile.buttons.size) || 44));
            const configuredText = profile.buttons.color || "#ffffff";
            const configuredBackground = profile.buttons.background || "#31116f";
            const hasReadableContrast = contrastRatio(configuredText, configuredBackground) >= 4.5;
            const textColor = hasReadableContrast ? configuredText : "#ffffff";
            const background = hasReadableContrast
                ? configuredBackground
                : "linear-gradient(145deg, #382075, #17152f)";
            const width = isSend && !mobile ? 92 : size;
            setImportant(button, "width", `${width}px`);
            setImportant(button, "height", `${size}px`);
            setImportant(button, "min-width", `${width}px`);
            setImportant(button, "min-height", `${size}px`);
            setImportant(button, "flex", `0 0 ${width}px`);
            setImportant(button, "display", "inline-flex");
            setImportant(button, "align-items", "center");
            setImportant(button, "justify-content", "center");
            setImportant(button, "gap", ".42rem");
            setImportant(button, "padding", isSend && !mobile ? "0 .85rem" : "0");
            setImportant(
                button,
                "border-radius",
                isSend ? "999px" : `${profile.buttons.radius}%`
            );
            setImportant(button, "color", textColor);
            setImportant(button, "background", isSend
                ? "linear-gradient(115deg, #8428f1, #5f1ad3 68%, #d6a62e)"
                : background);
            setImportant(button, "border-color", isSend ? "#dfbd55" : "#9b6df0");
        });
    }
    function setupVoiceSettings() {
        const root = document.querySelector(SECTION);
        const composer = root?.querySelector(".mohammad-composer");
        const tools = root?.querySelector(".mohammad-composer-tools");
        if (!root || !composer || !tools) return;
        let details = root.querySelector(".mohammad-voice-settings");
        if (!details) {
            details = document.createElement("details");
            details.className = "mohammad-voice-settings";
            const summary = document.createElement("summary");
            summary.textContent = "Voice conversation and settings";
            const note = document.createElement("p");
            note.textContent = "Voice replies use the configured Murivo voice. Voice selection is informational until the service supports multiple voices.";
            details.append(summary, note);
            composer.insertAdjacentElement("afterend", details);
        }
        const voiceLabel = root.querySelector('label[for="assistantVoiceStyle"]');
        const controls = [
            root.querySelector("#assistantStopSound"),
            voiceLabel,
            root.querySelector("#assistantVoiceStyle")
        ].filter(Boolean);
        const testVoice = root.querySelector("#assistantTestVoice");
        if (testVoice) details.appendChild(testVoice);
        if (window.matchMedia("(max-width: 899px)").matches) {
            controls.forEach((control) => details.appendChild(control));
        } else {
            const send = root.querySelector("#assistantSendButton");
            controls.forEach((control) => tools.insertBefore(control, send));
        }
    }
    async function loadSettings() {
        try {
            const response = await fetch(SETTINGS_URL, {
                credentials: "same-origin"
            });
            if (!response.ok) {
                throw new Error(`HTTP ${response.status}`);
            }
            const result = await response.json();
            settings = result.settings || null;
            applySettings();
        } catch (error) {
            console.warn("[Mohammad Visual Runtime]", error.message);
        }
    }
    function initialize() {
        if (!document.querySelector(SECTION)) return;
        setupVoiceSettings();
        loadSettings();
        window.addEventListener("resize", () => {
            setupVoiceSettings();
            applySettings();
        });
        window.addEventListener(
            "mohammad-visual-settings-updated",
            (event) => {
                if (event.detail) {
                    settings = event.detail;
                    applySettings();
                }
            }
        );
    }
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", initialize);
    } else {
        initialize();
    }
})();
