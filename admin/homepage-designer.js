(function () {
    "use strict";

    const $ = (id) => document.getElementById(id);

    const state = {
        published: null,
        draft: null,
        history: [],
        language: "en"
    };

    function status(message, isError = false) {
        const element = $("homepageDesignerStatus");
        if (!element) return;
        element.textContent = message;
        element.style.color = isError ? "#ff8b8b" : "";
    }

    function clone(value) {
        return JSON.parse(JSON.stringify(value));
    }

    function currentContent() {
        return state.draft.content[state.language];
    }

    function readEditor() {
        const content = currentContent();
        content.eyebrow = $("homepageEyebrow").value;
        content.title = $("homepageTitle").value;
        content.description = $("homepageDescription").value;

        const promotion = state.draft.promotion[state.language];
        promotion.eyebrow = $("homepagePromotionEyebrow").value;
        promotion.title = $("homepagePromotionTitle").value;
        promotion.description = $("homepagePromotionDescription").value;
        promotion.buttonText = $("homepagePromotionButtonText").value;
        promotion.buttonHref = $("homepagePromotionButtonHref").value;
        promotion.caption = $("homepagePromotionCaption").value;
        state.draft.promotionImage = $("homepagePromotionImage").value.trim();

        state.draft.appearance.background = $("homepageBackground").value;
        state.draft.appearance.accent = $("homepageAccent").value;
        state.draft.appearance.text = $("homepageTextColor").value;
        state.draft.appearance.panel = $("homepagePanelColor").value;
        state.draft.heroImage = $("homepageHeroImage").value.trim();
        state.draft.heroImageScale = Math.min(150, Math.max(70, Number($("homepageHeroImageScale").value) || 100));

        const sectionsList = $("homepageSectionsList");
        if (sectionsList) {
            state.draft.sections = Array.from(
                sectionsList.querySelectorAll("[data-section-id]")
            ).map(item => item.dataset.sectionId);

            state.draft.hiddenSections = Array.from(
                sectionsList.querySelectorAll("[data-section-visible]:not(:checked)")
            ).map(input => input.dataset.sectionVisible);
        }
    }

    function updatePreview() {
        if (!state.draft) return;

        readEditor();

        const content = currentContent();
        const promotion = state.draft.promotion[state.language];
        const appearance = state.draft.appearance;

        $("homepagePreviewEyebrow").textContent = content.eyebrow;
        $("homepagePreviewTitle").textContent = content.title;
        $("homepagePreviewDescription").textContent = content.description;

        const preview = $("homepagePreview");
        preview.style.backgroundColor = appearance.background;
        preview.style.color = appearance.text;
        preview.style.setProperty("--homepage-accent", appearance.accent);

        const image = $("homepagePreviewImage");
        image.style.backgroundImage = state.draft.heroImage
            ? `url("${state.draft.heroImage.replace(/["\\]/g, "")}")`
            : "none";

                const imageScale = state.draft.heroImageScale || 100;
        image.style.backgroundSize = `${imageScale}% auto`;
        $("homepageHeroImageScale").value = imageScale;
        $("homepageHeroImageScaleValue").textContent = `${imageScale}%`;
        $("homepagePreviewEyebrow").style.color = appearance.accent;

        $("homepagePreviewPromotionEyebrow").textContent = promotion.eyebrow || "";
        $("homepagePreviewPromotionTitle").textContent = promotion.title || "";
        $("homepagePreviewPromotionDescription").textContent = promotion.description || "";

        const button = $("homepagePreviewPromotionButton");
        button.textContent = promotion.buttonText || "";
        button.href = /^#[a-zA-Z0-9_-]+$/.test(promotion.buttonHref || "")
            ? promotion.buttonHref
            : "#movies";

        const promotionImage = $("homepagePreviewPromotionImage");
        const poster = state.draft.promotionImage || "";
        promotionImage.style.backgroundImage =
            poster.startsWith("/assets/") && !poster.includes("..")
                ? `url("${poster.replace(/["\\]/g, "")}")`
                : "none";

        $("homepagePreviewPromotionCaption").textContent = promotion.caption || "";

        const promotionPreview = $("homepagePromotionPreview");
        promotionPreview.style.backgroundColor = appearance.panel;
        promotionPreview.style.color = appearance.text;
        promotionPreview.style.setProperty("--homepage-accent", appearance.accent);
        $("homepagePreviewPromotionEyebrow").style.color = appearance.accent;
    }
    function fillEditor() {
        if (!state.draft) return;

        const content = currentContent();
        const appearance = state.draft.appearance;

        $("homepageEyebrow").value = content.eyebrow || "";
        $("homepageTitle").value = content.title || "";
        $("homepageDescription").value = content.description || "";

        const promotion = state.draft.promotion[state.language];
        $("homepagePromotionEyebrow").value = promotion.eyebrow || "";
        $("homepagePromotionTitle").value = promotion.title || "";
        $("homepagePromotionDescription").value = promotion.description || "";
        $("homepagePromotionButtonText").value = promotion.buttonText || "";
        $("homepagePromotionButtonHref").value = promotion.buttonHref || "#movies";
        $("homepagePromotionCaption").value = promotion.caption || "";
        $("homepagePromotionImage").value = state.draft.promotionImage || "";

        $("homepageBackground").value = appearance.background;
        $("homepageAccent").value = appearance.accent;
        $("homepageTextColor").value = appearance.text;
        $("homepagePanelColor").value = appearance.panel;
        $("homepageHeroImage").value = state.draft.heroImage || "";
        $("homepageHeroImageScale").value = state.draft.heroImageScale || 100;
        $("homepageHeroImageScaleValue").textContent = `${$("homepageHeroImageScale").value}%`;
        renderSections();

        updatePreview();
    }

    function renderSections() {
        const list = $("homepageSectionsList");
        if (!list || !state.draft) return;

        const order = Array.isArray(state.draft.sections)
            ? state.draft.sections
            : ["hero", "features", "promotion"];

        const hidden = Array.isArray(state.draft.hiddenSections)
            ? state.draft.hiddenSections
            : [];

        const items = new Map(
            Array.from(list.querySelectorAll("[data-section-id]"))
                .map(item => [item.dataset.sectionId, item])
        );

        order.forEach(id => {
            const item = items.get(id);
            if (item) list.appendChild(item);
        });

        list.querySelectorAll("[data-section-visible]").forEach(input => {
            input.checked = !hidden.includes(input.dataset.sectionVisible);
        });
    }

    function initializeSections() {
        const list = $("homepageSectionsList");
        if (!list) return;

        let draggedItem = null;

        list.addEventListener("dragstart", event => {
            const item = event.target.closest("[data-section-id]");
            if (!item) return;

            draggedItem = item;
            item.classList.add("is-dragging");
            event.dataTransfer.effectAllowed = "move";
        });

        list.addEventListener("dragover", event => {
            event.preventDefault();

            const target = event.target.closest("[data-section-id]");
            if (!draggedItem || !target || target === draggedItem) return;

            const rect = target.getBoundingClientRect();
            const insertAfter = event.clientY > rect.top + rect.height / 2;

            list.querySelectorAll(".drag-over").forEach(item => {
                item.classList.remove("drag-over");
            });

            target.classList.add("drag-over");

            if (insertAfter) {
                target.after(draggedItem);
            } else {
                target.before(draggedItem);
            }
        });

        list.addEventListener("drop", event => {
            event.preventDefault();
            readEditor();
            updatePreview();

            const message = $("homepageSectionsStatus");
            if (message) message.textContent = "An sauya tsarin sassan. Danna Save Draft domin adanawa.";
        });

        list.addEventListener("dragend", () => {
            if (draggedItem) draggedItem.classList.remove("is-dragging");
            list.querySelectorAll(".drag-over").forEach(item => {
                item.classList.remove("drag-over");
            });
            draggedItem = null;
        });

        list.addEventListener("change", event => {
            if (!event.target.matches("[data-section-visible]")) return;

            readEditor();
            updatePreview();

            const message = $("homepageSectionsStatus");
            if (message) message.textContent = "An sauya nuna/ɓoye sashe. Danna Save Draft domin adanawa.";
        });
    }
    function renderHistory() {
        const container = $("homepageHistory");
        container.replaceChildren();

        if (!state.history.length) {
            const empty = document.createElement("p");
            empty.textContent = "Babu tsoffin versions tukuna.";
            container.appendChild(empty);
            return;
        }

        state.history.slice().reverse().forEach((entry) => {
            const row = document.createElement("div");
            row.className = "homepage-history-item";

            const date = document.createElement("span");
            const parsed = new Date(entry.publishedAt);
            date.textContent = Number.isNaN(parsed.getTime())
                ? "Previous version"
                : parsed.toLocaleString();

            const button = document.createElement("button");
            button.type = "button";
            button.className = "secondary";
            button.textContent = "Rollback";

            button.addEventListener("click", async () => {
                if (!window.confirm("Ka tabbata kana son mayar da wannan tsohon version?")) {
                    return;
                }

                button.disabled = true;
                try {
                    const result = await adminRequest(
                        "/api/admin/homepage-settings/rollback",
                        {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ id: entry.id })
                        }
                    );

                    state.published = clone(result.settings);
                    state.draft = clone(result.settings);
                    await load();
                    status("An mayar da tsohon Homepage version cikin nasara.");
                } catch (error) {
                    status(error.message || "Rollback bai yi nasara ba.", true);
                    button.disabled = false;
                }
            });

            row.append(date, button);
            container.appendChild(row);
        });
    }

    async function uploadHeroImage() {
        const input = $("homepageHeroFile");
        const button = $("homepageHeroUploadButton");
        const message = $("homepageHeroUploadStatus");
        const file = input.files && input.files[0];

        if (!file) {
            message.textContent = "Da fatan zaɓi hoto tukuna.";
            return;
        }

        const allowedTypes = ["image/jpeg", "image/png", "image/webp"];

        if (!allowedTypes.includes(file.type)) {
            message.textContent = "Zaɓi JPG, PNG ko WebP kawai.";
            return;
        }

        if (file.size > 5 * 1024 * 1024) {
            message.textContent = "Hoton ya wuce iyakar 5 MB.";
            return;
        }

        const formData = new FormData();
        formData.append("image", file);

        button.disabled = true;
        message.textContent = "Ana loda hoton...";

        try {
            const result = await adminRequest(
                "/api/admin/homepage-settings/hero-image",
                {
                    method: "POST",
                    body: formData
                }
            );

            $("homepageHeroImage").value = result.imageUrl;
            readEditor();
            updatePreview();

            message.textContent = "An loda hoton cikin nasara.";
        } catch (error) {
            message.textContent = error.message || "An kasa loda hoton.";
        } finally {
            button.disabled = false;
        }
    }
    async function uploadPromotionImage() {
        const input = $("homepagePromotionFile");
        const button = $("homepagePromotionUploadButton");
        const message = $("homepagePromotionUploadStatus");
        const file = input.files && input.files[0];

        if (!file) {
            message.textContent = "Da fatan zaɓi poster tukuna.";
            return;
        }

        const allowedTypes = ["image/jpeg", "image/png", "image/webp"];

        if (!allowedTypes.includes(file.type)) {
            message.textContent = "Zaɓi JPG, PNG ko WebP kawai.";
            return;
        }

        if (file.size > 5 * 1024 * 1024) {
            message.textContent = "Poster ya wuce iyakar 5 MB.";
            return;
        }

        const formData = new FormData();
        formData.append("image", file);

        button.disabled = true;
        message.textContent = "Ana loda Promotion Poster...";

        try {
            const result = await adminRequest(
                "/api/admin/homepage-settings/promotion-image",
                {
                    method: "POST",
                    body: formData
                }
            );

            $("homepagePromotionImage").value = result.imageUrl;
            readEditor();

            message.textContent = "An loda Promotion Poster cikin nasara.";
        } catch (error) {
            message.textContent = error.message || "An kasa loda Promotion Poster.";
        } finally {
            button.disabled = false;
        }
    }
    async function load() {
        try {
            const data = await adminRequest("/api/admin/homepage-settings");

            state.published = data.published;
            state.draft = clone(data.draft || data.published);
            state.history = Array.isArray(data.history) ? data.history : [];

            fillEditor();
            renderHistory();
            status("An loda Homepage settings cikin nasara.");
        } catch (error) {
            status(error.message || "An kasa loda Homepage settings.", true);
        }
    }

    async function saveDraft() {
        readEditor();

        const button = $("homepageSaveDraftButton");
        button.disabled = true;

        try {
            const result = await adminRequest(
                "/api/admin/homepage-settings/draft",
                {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify(state.draft)
                }
            );

            state.draft = clone(result.settings);
            status("An adana Homepage Draft cikin nasara.");
            return true;
        } catch (error) {
            status(error.message || "An kasa adana Draft.", true);
            return false;
        } finally {
            button.disabled = false;
        }
    }

    let publishing = false;

    async function publish() {
        const button = $("homepagePublishButton");

        if (publishing || button.disabled) return;
        if (!window.confirm("Kana son wallafa Homepage ɗin yanzu?")) return;

        publishing = true;
        button.disabled = true;

        try {
            const saved = await saveDraft();

            if (!saved) {
                status("Ba a wallafa ba saboda Draft bai samu ajiya ba.", true);
                return;
            }

            const result = await adminRequest(
                "/api/admin/homepage-settings/publish",
                { method: "POST" }
            );

            state.published = clone(result.settings);
            state.draft = clone(result.settings);
            await load();

            status("An wallafa sabon Homepage cikin nasara.");
        } catch (error) {
            status(error.message || "An kasa wallafa Homepage.", true);
        } finally {
            publishing = false;
            button.disabled = false;
        }
    }
    function init() {
        if (!$("homepageDesigner")) return;

        $("homepageLanguage").addEventListener("change", (event) => {
            readEditor();
            state.language = event.target.value;
            fillEditor();
        });

        $("homepagePreviewButton").addEventListener("click", updatePreview);
        $("homepageHeroUploadButton").addEventListener("click", uploadHeroImage);
        $("homepagePromotionUploadButton").addEventListener("click", uploadPromotionImage);
        $("homepageSaveDraftButton").addEventListener("click", saveDraft);
        $("homepagePublishButton").addEventListener("click", publish);
        initializeSections();

        [
            "homepageEyebrow",
            "homepageTitle",
            "homepageDescription",
            "homepageBackground",
            "homepageAccent",
            "homepageTextColor",
            "homepagePanelColor",
            "homepageHeroImage",
            "homepageHeroImageScale",
            "homepagePromotionEyebrow",
            "homepagePromotionTitle",
            "homepagePromotionDescription",
            "homepagePromotionButtonText",
            "homepagePromotionButtonHref",
            "homepagePromotionCaption",
            "homepagePromotionImage"
        ].forEach((id) => {
            $(id).addEventListener("input", updatePreview);
        });
    }

    window.CineoraHomepageDesigner = { load };

    init();
})();