(() => {
    "use strict";
    const $ = (id) => document.getElementById(id);
    const authSection = $("authSection");
    const registerForm = $("registerForm");
    const loginForm = $("loginForm");
    const authMessage = $("authMessage");
    let currentMode = "register";
    let currentLanguage = "en";
    const translations = {
        en: {
            signIn: "Sign in",
            eyebrow: "A NEW WAY TO EXPERIENCE CINEMA",
            title: 'Your world.<br>Your stories.<br><span>Your CINEORA.</span>',
            description: "Discover incredible movies, meet people who share your passion and experience entertainment in a whole new way.",
            create: "Create your account",
            explore: "Explore CINEORA",
            footnote: "Movies · Community · AI Entertainment",
            feature1: "Discover movies",
            feature1Text: "Find stories and films worth watching.",
            feature2: "Your community",
            feature2Text: "Connect with people who love cinema.",
            feature3: "Meet your AI",
            feature3Text: "Get help discovering your next movie.",
            footer: "A world of stories, all in one place.",
            kicker: "WELCOME TO YOUR WORLD",
            register: "Create your account",
            login: "Sign in",
            subtitle: "Join CINEORA and discover more.",
            registerTab: "Create account",
            loginTab: "Sign in",
            fullName: "Full name",
            phone: "Phone number",
            password: "Password",
            confirm: "Confirm password",
            createButton: "Create account",
            loginButton: "Sign in",
            secure: "SECURE ACCOUNT ACCESS",
            legal: "By continuing, you agree to use CINEORA responsibly.",
            passwordMismatch: "Your passwords do not match.",
            passwordLength: "Your password must contain between 12 and 256 characters.",
            working: "Please wait...",
            registerSuccess: "Your account was created successfully. Welcome to CINEORA!",
            loginSuccess: "You signed in successfully. Welcome back!",
            networkError: "Unable to connect to the server. Please try again.",
            exploreMessage: "Movie discovery will be available when the CINEORA home screen is connected.",
            logout: "Sign out"
        },
        ha: {
            signIn: "Shiga",
            eyebrow: "SABUWAR HANYAR KWAREWA DA FINA-FINAI",
            title: 'Duniyarka.<br>Labarunka.<br><span>CINEORA ɗinka.</span>',
            description: "Gano fina-finai masu ban sha'awa, haɗu da masu son fina-finai kamar ka, ka more nishaɗi ta sabuwar hanya.",
            create: "Buɗe asusu",
            explore: "Binciki CINEORA",
            footnote: "Fina-finai · Al'umma · AI",
            feature1: "Gano fina-finai",
            feature1Text: "Nemo fina-finai da labaran da za ka so.",
            feature2: "Al'ummarka",
            feature2Text: "Haɗu da mutanen da suke son fina-finai.",
            feature3: "Haɗu da AI ɗinka",
            feature3Text: "Samu taimako wajen gano fim ɗin da za ka kalla.",
            footer: "Duniyar labarai a wuri guda.",
            kicker: "MARABA DA ZUWA DUNIYARKA",
            register: "Buɗe sabon asusu",
            login: "Shiga asusunka",
            subtitle: "Kasance cikin CINEORA ka gano abubuwa da yawa.",
            registerTab: "Buɗe asusu",
            loginTab: "Shiga",
            fullName: "Cikakken suna",
            phone: "Lambar waya",
            password: "Kalmar sirri",
            confirm: "Tabbatar da kalmar sirri",
            createButton: "Buɗe asusu",
            loginButton: "Shiga",
            secure: "SHIGA CIKIN TSARIN TSARO",
            legal: "Ta ci gaba, ka amince da amfani da CINEORA cikin gaskiya.",
            passwordMismatch: "Kalmomin sirrin ba su dace ba.",
            passwordLength: "Kalmar sirri ta ƙunshi haruffa 12 zuwa 256.",
            working: "A jira kaɗan...",
            registerSuccess: "An buɗe asusunka cikin nasara. Barka da zuwa CINEORA!",
            loginSuccess: "Ka shiga asusunka cikin nasara. Barka da dawowa!",
            networkError: "An kasa haɗuwa da server. Sake gwadawa.",
            exploreMessage: "Za a buɗe binciken fina-finai idan an haɗa shafin CINEORA na ciki.",
            logout: "Fita"
        }
    };
    function t(key) {
        return translations[currentLanguage]?.[key] || translations.en[key] || key;
    }
    function applyLanguage(language) {
        currentLanguage = "en";
        localStorage.setItem("cineora-language", currentLanguage);
        document.documentElement.lang = currentLanguage;
        $("languageSelect").value = "en";
        $("headerLogin").textContent = t("signIn");
        $("eyebrowText").textContent = t("eyebrow");
        $("heroTitle").innerHTML = t("title");
        $("heroDescription").textContent = t("description");
        $("createAccountButton").innerHTML = `${t("create")} <span>→</span>`;
        $("exploreButton").textContent = t("explore");
        $("footnoteText").textContent = t("footnote");
        $("featureOneTitle").textContent = t("feature1");
        $("featureOneText").textContent = t("feature1Text");
        $("featureTwoTitle").textContent = t("feature2");
        $("featureTwoText").textContent = t("feature2Text");
        $("featureThreeTitle").textContent = t("feature3");
        $("featureThreeText").textContent = t("feature3Text");
        $("footerText").textContent = t("footer");
        $("authKicker").textContent = t("kicker");
        $("registerTab").textContent = t("registerTab");
        $("loginTab").textContent = t("loginTab");
        $("registerName").previousElementSibling.textContent = t("fullName");
        $("registerPhone").parentElement.previousElementSibling.textContent = t("phone");
        $("registerPassword").previousElementSibling.textContent = t("password");
        $("confirmPassword").previousElementSibling.textContent = t("confirm");
        $("loginPhone").parentElement.previousElementSibling.textContent = t("phone");
        $("loginPassword").previousElementSibling.textContent = t("password");
        $("authLegal").textContent = t("legal");
        $("registerName").placeholder = currentLanguage === "ha" ? "Cikakken sunanka" : "Your full name";
        $("registerPhone").placeholder = "8012345678";
        $("loginPhone").placeholder = "8012345678";
        $("registerPassword").placeholder = currentLanguage === "ha" ? "Ƙirƙiri kalmar sirri" : "Create a password";
        $("confirmPassword").placeholder = currentLanguage === "ha" ? "Sake shigar da kalmar sirri" : "Enter password again";
        $("loginPassword").placeholder = currentLanguage === "ha" ? "Kalmar sirrinka" : "Your password";
        updateAuthMode(currentMode);
    }
    function updateAuthMode(mode) {
        currentMode = mode === "login" ? "login" : "register";
        const isRegister = currentMode === "register";
        registerForm.hidden = !isRegister;
        loginForm.hidden = isRegister;
        $("registerTab").classList.toggle("active", isRegister);
        $("loginTab").classList.toggle("active", !isRegister);
        $("authTitle").textContent = isRegister ? t("register") : t("login");
        $("authSubtitle").textContent = isRegister
            ? t("subtitle")
            : (currentLanguage === "ha" ? "Shigar da bayanan asusunka." : "Enter your account details.");
        $("authMessage").textContent = "";
        const submit = isRegister
            ? registerForm.querySelector("button[type=submit]")
            : loginForm.querySelector("button[type=submit]");
        submit.innerHTML = `${isRegister ? t("createButton") : t("loginButton")} <span>→</span>`;
    }
    function openAuth(mode = "register") {
        authSection.hidden = false;
        document.body.style.overflow = "hidden";
        updateAuthMode(mode);
        setTimeout(() => {
            const target = mode === "login" ? $("loginPhone") : $("registerName");
            target?.focus();
        }, 100);
    }
    function closeAuth() {
        authSection.hidden = true;
        document.body.style.overflow = "";
        authMessage.textContent = "";
    }
    function normalizeNigerianPhone(value) {
        let digits = String(value || "").trim().replace(/[^\d+]/g, "");
        if (digits.startsWith("+234")) return digits;
        if (digits.startsWith("234")) return `+${digits}`;
        if (digits.startsWith("0")) return `+234${digits.slice(1)}`;
        if (/^[789]\d{9}$/.test(digits)) {
            return `+234${digits}`;
        }
        return digits;
    }
    async function sendAuthRequest(endpoint, payload) {
        const response = await fetch(endpoint, {
            method: "POST",
            credentials: "include",
            headers: {
                "Content-Type": "application/json",
                "Accept": "application/json"
            },
            body: JSON.stringify(payload)
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) {
            throw new Error(result.error || result.message || `Request failed (${response.status}).`);
        }
        return result;
    }
    function setFormBusy(form, busy) {
        const button = form.querySelector('button[type="submit"]');
        button.disabled = busy;
        button.style.opacity = busy ? ".65" : "1";
    }
    registerForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        const fullName = $("registerName").value.trim();
        const phoneNumber = normalizeNigerianPhone($("registerPhone").value);
        const password = $("registerPassword").value;
        const confirmPassword = $("confirmPassword").value;
        if (password !== confirmPassword) {
            authMessage.textContent = t("passwordMismatch");
            return;
        }
        if (password.length < 12 || password.length > 256) {
            authMessage.textContent = t("passwordLength");
            return;
        }
        setFormBusy(registerForm, true);
        authMessage.textContent = t("working");
        try {
            await sendAuthRequest("/api/social/register", {
                fullName,
                phoneNumber,
                password,
                confirmPassword
            });
            authMessage.textContent = t("registerSuccess");
            registerForm.reset();
        } catch (error) {
            authMessage.textContent = error.message || t("networkError");
        } finally {
            setFormBusy(registerForm, false);
        }
    });
    loginForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        const phoneNumber = normalizeNigerianPhone($("loginPhone").value);
        const password = $("loginPassword").value;
        setFormBusy(loginForm, true);
        authMessage.textContent = t("working");
        try {
            await sendAuthRequest("/api/social/login", {
                phoneNumber,
                password
            });
            authMessage.textContent = t("loginSuccess");
            loginForm.reset();
        } catch (error) {
            authMessage.textContent = error.message || t("networkError");
        } finally {
            setFormBusy(loginForm, false);
        }
    });
    $("createAccountButton").addEventListener("click", () => openAuth("register"));
    $("headerLogin").addEventListener("click", () => openAuth("login"));
    $("registerTab").addEventListener("click", () => updateAuthMode("register"));
    $("loginTab").addEventListener("click", () => updateAuthMode("login"));
    $("closeAuth").addEventListener("click", closeAuth);
    $("exploreButton").addEventListener("click", () => {
        $("features").scrollIntoView({ behavior: "smooth" });
    });
    $("languageSelect").addEventListener("change", (event) => {
        applyLanguage(event.target.value);
    });
    authSection.addEventListener("click", (event) => {
        if (event.target === authSection) closeAuth();
    });
    document.addEventListener("keydown", (event) => {
        if (event.key === "Escape" && !authSection.hidden) closeAuth();
    });
    applyLanguage(currentLanguage);
    updateAuthMode("register");
    console.log("[CINEORA] Welcome screen initialized.");
})();
