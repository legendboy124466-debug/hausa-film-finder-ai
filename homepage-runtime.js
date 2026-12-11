(() => {
    "use strict";

    const SECTION_IDS = ["hero", "features", "promotion"];

    function applyHomepageSettings(settings) {
        if (!settings || typeof settings !== "object") return;

        const homeScreen = document.querySelector('[data-app-screen="home"]');
        if (!homeScreen) {
            console.warn("[CINEORA Homepage] Ba a sami Home screen ba.");
            return;
        }

        const content = settings.content || {};
        const language = document.documentElement.lang === "ha" ? "ha" : "en";
        const text = content[language] || content.en || {};
        const appearance = settings.appearance || {};

        const hero = document.querySelector("#home");
        const features = document.querySelector(".cineora-home-features");
        const promotion = document.querySelector(".promo-section");

        const sections = {
            hero,
            features,
            promotion
        };

        if (hero) {
            const eyebrow = hero.querySelector(".cineora-eyebrow [data-i18n]");
            const heading = hero.querySelector("h1");
            const description = hero.querySelector(".cineora-home-description");

            if (eyebrow && typeof text.eyebrow === "string") {
                eyebrow.textContent = text.eyebrow;
            }

            if (heading && typeof text.title === "string") {
                heading.textContent = text.title;
            }

            if (description && typeof text.description === "string") {
                description.textContent = text.description;
            }
        }

        if (promotion) {
            const promo = settings.promotion || {};
            const promoText = promo[language] || promo.en || {};
            const eyebrow = promotion.querySelector(".promo-copy .eyebrow");
            const heading = promotion.querySelector("#promo-title");
            const paragraphs = promotion.querySelectorAll(".promo-copy > p");
            const button = promotion.querySelector(".promo-copy .primary-link");
            const poster = promotion.querySelector(".promo-poster");
            const caption = promotion.querySelector(".promo-figure figcaption");

            if (eyebrow && typeof promoText.eyebrow === "string") {
                eyebrow.textContent = promoText.eyebrow;
            }
            if (heading && typeof promoText.title === "string") {
                heading.textContent = promoText.title;
            }
            if (paragraphs.length > 1 && typeof promoText.description === "string") {
                paragraphs[1].textContent = promoText.description;
            }
            if (button) {
                if (typeof promoText.buttonText === "string") {
                    button.firstChild.textContent = promoText.buttonText + " ";
                }
                if (typeof promoText.buttonHref === "string" &&
                    /^#[a-zA-Z0-9_-]+$/.test(promoText.buttonHref)) {
                    button.href = promoText.buttonHref;
                }
            }
            if (poster && typeof settings.promotionImage === "string" &&
                settings.promotionImage.startsWith("/assets/") &&
                !settings.promotionImage.includes("..")) {
                poster.src = settings.promotionImage;
            }
            if (caption && typeof promoText.caption === "string") {
                caption.textContent = promoText.caption;
            }
        }
        const root = homeScreen;
        const colors = {
            background: appearance.background,
            accent: appearance.accent,
            text: appearance.text,
            panel: appearance.panel
        };

        for (const [name, value] of Object.entries(colors)) {
            if (typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value)) {
                root.style.setProperty(`--homepage-${name}`, value);
            }
        }

        root.querySelectorAll(".cineora-home-hero, .cineora-home-features, .promo-section")
            .forEach(section => {
                section.style.setProperty("color", "var(--homepage-text, inherit)");
            });

        if (hero) {
            hero.style.setProperty(
                "background-color",
                "var(--homepage-background, transparent)"
            );
        }

        if (features) {
            features.style.setProperty(
                "--homepage-card-background",
                "var(--homepage-panel, transparent)"
            );
        }

        if (promotion) {
            promotion.style.setProperty(
                "background-color",
                "var(--homepage-panel, transparent)"
            );
        }

        const visualArea = hero && hero.querySelector(".cineora-visual-area");
        if (visualArea && typeof settings.heroImage === "string") {
            const imageHost = visualArea.querySelector(".home-feature-art") || visualArea;
            let image = imageHost.querySelector(".homepage-runtime-hero-image");

            if (settings.heroImage.startsWith("/assets/") &&
                !settings.heroImage.includes("..")) {
                if (!image) {
                    image = document.createElement("img");
                    image.className = "homepage-runtime-hero-image";
                    image.alt = "";
                    image.setAttribute("aria-hidden", "true");
                    imageHost.prepend(image);
                }

                image.src = settings.heroImage;
                const imageScale = Math.min(150, Math.max(70, Number(settings.heroImageScale) || 100));
                image.style.cssText = [
                    "position:absolute",
                    "inset:5% 8%",
                    "width:84%",
                    "height:90%",
                    "object-fit:cover",
                    `transform:scale(${imageScale / 100})`,
                    "border-radius:24px",
                    "opacity:.88",
                    "z-index:2",
                    "pointer-events:none"
                ].join(";");

                visualArea.querySelectorAll(
                    ".cineora-orbit, .cineora-poster-card, .cineora-floating-tag"
                ).forEach(element => {
                    element.style.zIndex = "1";
                });
            } else if (image) {
                image.remove();
            }
        }

        const hidden = Array.isArray(settings.hiddenSections)
            ? settings.hiddenSections
            : [];

        SECTION_IDS.forEach(id => {
            const element = sections[id];
            if (element) {
                element.hidden = hidden.includes(id);
            }
        });

        const order = Array.isArray(settings.sections)
            ? settings.sections.filter(id => SECTION_IDS.includes(id))
            : SECTION_IDS;

        order.forEach(id => {
            const element = sections[id];
            if (element && element.parentElement === homeScreen) {
                homeScreen.appendChild(element);
            }
        });

        SECTION_IDS.forEach(id => {
            const element = sections[id];
            if (element && element.parentElement === homeScreen &&
                !order.includes(id)) {
                homeScreen.appendChild(element);
            }
        });

        const homeDiscovery = homeScreen.querySelector("#homeDiscover");
        if (homeDiscovery && homeDiscovery.parentElement === homeScreen) {
            homeScreen.appendChild(homeDiscovery);
        }

        console.info("[CINEORA Homepage] An aiwatar da saitunan Homepage.");
    }

    async function loadHomepageSettings() {
        try {
            const response = await fetch("/api/homepage-settings", {
                method: "GET",
                headers: { "Accept": "application/json" },
                credentials: "same-origin",
                cache: "no-store"
            });

            if (!response.ok) {
                throw new Error(`HTTP ${response.status}`);
            }

            const data = await response.json();
            applyHomepageSettings(data.settings);
        } catch (error) {
            console.warn(
                "[CINEORA Homepage] Ba a iya ɗauko saitunan Homepage ba:",
                error.message
            );
        }
    }

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", loadHomepageSettings, {
            once: true
        });
    } else {
        loadHomepageSettings();
    }
})();
