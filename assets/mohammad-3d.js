// Optional VRM presentation layer. Chat and authenticated audio remain in app.js.
(() => {
    const root = document.getElementById("mohammadAvatar");
    const canvas = document.getElementById("mohammadAvatarCanvas");
    const status = document.getElementById("mohammadAvatarStatus");
    if (!root || !canvas) return;

    const modelUrl = "/assets/mohammad-teacher.vrm";
    const setStatus = (text, hidden = false) => {
        if (!status) return;
        status.textContent = text;
        status.hidden = hidden;
    };
    const withTimeout = (promise, milliseconds, label) => Promise.race([
        promise,
        new Promise((_, reject) => setTimeout(() => reject(new Error(`${label} timed out`)), milliseconds))
    ]);

    let renderer;
    let vrm;
    let animationFrame = 0;
    let audioContext;
    let analyser;
    let audioSource;
    let activeAudio;
    let audioSamples;
    let smoothedMouth = 0;
    let armRest;
    const audioPipelines = new WeakMap();
    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const clock = { elapsed: 0 };

    function prepareAudio() {
        if (!audioContext) {
            const AudioContextClass = window.AudioContext || window.webkitAudioContext;
            if (!AudioContextClass) return;
            try { audioContext = new AudioContextClass(); } catch { return; }
        }
        if (audioContext.state === "suspended") void audioContext.resume().catch(() => {});
    }

    window.addEventListener("mohammad-audio-requested", prepareAudio);
    window.addEventListener("mohammad-audio-state", (event) => {
        const { state: audioState, audio } = event.detail || {};
        if (audioState === "play" && audio && audioContext && activeAudio !== audio) {
            try {
                let pipeline = audioPipelines.get(audio);
                if (!pipeline) {
                    const nextAnalyser = audioContext.createAnalyser();
                    nextAnalyser.fftSize = 512;
                    nextAnalyser.smoothingTimeConstant = 0.72;
                    const nextSource = audioContext.createMediaElementSource(audio);
                    nextSource.connect(nextAnalyser);
                    nextAnalyser.connect(audioContext.destination);
                    pipeline = { source: nextSource, analyser: nextAnalyser, samples: new Uint8Array(nextAnalyser.fftSize) };
                    audioPipelines.set(audio, pipeline);
                }
                audioSource = pipeline.source;
                analyser = pipeline.analyser;
                audioSamples = pipeline.samples;
                activeAudio = audio;
            } catch (error) {
                analyser = null;
                console.warn("Mohammad avatar audio analysis is unavailable.", error);
            }
        }
        if (audioState === "pause") {
            activeAudio = null;
            smoothedMouth = 0;
        }
        if (["ended", "stop", "error"].includes(audioState)) {
            const pipeline = audio && audioPipelines.get(audio);
            pipeline?.source.disconnect();
            pipeline?.analyser.disconnect();
            if (audio) audioPipelines.delete(audio);
            activeAudio = null;
            audioSource = null;
            analyser = null;
            audioSamples = null;
            smoothedMouth = 0;
        }
    });

    async function initialize() {
        try {
            // Three.js is served locally, so the existing portrait still works offline.
            const THREE = await import("three");
            const modelResponse = await fetch(modelUrl, { method: "HEAD", cache: "no-store" });
            const modelType = modelResponse.headers.get("content-type") || "";
            if (!modelResponse.ok || modelType.includes("text/html")) {
                setStatus("Missing required file: assets/mohammad-teacher.vrm. Robot portrait remains active.");
                return;
            }

            // Pin both modules; if the network is down or the CDN is blocked, retain the robot.
            const [{ GLTFLoader }, { VRMLoaderPlugin, VRMUtils }] = await withTimeout(Promise.all([
                import("https://esm.sh/three@0.187.0/examples/jsm/loaders/GLTFLoader.js?external=three"),
                import("https://esm.sh/@pixiv/three-vrm@3.6.1?external=three")
            ]), 12000, "3D libraries");

            const scene = new THREE.Scene();
            const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 20);
            camera.position.set(0, 1.16, 3.35);
            camera.lookAt(0, 1.05, 0);
            renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
            renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
            renderer.outputColorSpace = THREE.SRGBColorSpace;
            renderer.toneMapping = THREE.ACESFilmicToneMapping;
            renderer.toneMappingExposure = 1.08;
            scene.add(new THREE.HemisphereLight(0xe5efff, 0x343247, 2.0));
            const keyLight = new THREE.DirectionalLight(0xffe8d2, 2.7);
            keyLight.position.set(-2, 3.5, 3);
            scene.add(keyLight);
            const rimLight = new THREE.DirectionalLight(0x8e83ff, 1.8);
            rimLight.position.set(2, 2, -2);
            scene.add(rimLight);

            const loader = new GLTFLoader();
            loader.register((parser) => new VRMLoaderPlugin(parser));
            const gltf = await loader.loadAsync(modelUrl);
            vrm = gltf.userData.vrm;
            if (!vrm) throw new Error("The file is not a supported VRM avatar.");
            VRMUtils.rotateVRM0(vrm);
            const bounds = new THREE.Box3().setFromObject(vrm.scene);
            const center = bounds.getCenter(new THREE.Vector3());
            const height = Math.max(bounds.getSize(new THREE.Vector3()).y, 0.1);
            vrm.scene.scale.setScalar(2.25 / height);
            vrm.scene.position.set(-center.x * vrm.scene.scale.x, -center.y * vrm.scene.scale.y + 0.12, -center.z * vrm.scene.scale.z);
            scene.add(vrm.scene);
            const head = vrm.humanoid?.getNormalizedBoneNode("head");
            const leftArm = vrm.humanoid?.getNormalizedBoneNode("leftUpperArm");
            const rightArm = vrm.humanoid?.getNormalizedBoneNode("rightUpperArm");
            armRest = {
                headX: head?.rotation.x || 0,
                headY: head?.rotation.y || 0,
                leftZ: leftArm?.rotation.z || 0,
                rightZ: rightArm?.rotation.z || 0
            };

            const resize = () => {
                const box = root.getBoundingClientRect();
                if (!box.width || !box.height) return;
                renderer.setSize(Math.round(box.width), Math.round(box.height), false);
                camera.aspect = box.width / box.height;
                camera.updateProjectionMatrix();
            };
            const resizeObserver = new ResizeObserver(resize);
            resizeObserver.observe(root);
            resize();

            const render = () => {
                animationFrame = requestAnimationFrame(render);
                if (document.hidden) return;
                clock.elapsed += 1 / 60;
                const t = clock.elapsed;
                const speaking = Boolean(activeAudio && !activeAudio.paused && !activeAudio.ended);
                let mouth = 0;
                if (speaking && analyser && audioSamples) {
                    analyser.getByteTimeDomainData(audioSamples);
                    let energy = 0;
                    for (const sample of audioSamples) {
                        const normalized = (sample - 128) / 128;
                        energy += normalized * normalized;
                    }
                    const rms = Math.sqrt(energy / audioSamples.length);
                    mouth = Math.max(0, Math.min(0.85, (rms - 0.018) * 7.5));
                }
                smoothedMouth += (mouth - smoothedMouth) * (mouth > smoothedMouth ? 0.58 : 0.22);

                const humanoid = vrm.humanoid;
                const headBone = humanoid?.getNormalizedBoneNode("head");
                const left = humanoid?.getNormalizedBoneNode("leftUpperArm");
                const right = humanoid?.getNormalizedBoneNode("rightUpperArm");
                if (headBone && armRest) {
                    headBone.rotation.y = armRest.headY + (reducedMotion ? 0 : Math.sin(t * 0.42) * 0.04);
                    headBone.rotation.x = armRest.headX + (reducedMotion ? 0 : Math.sin(t * 0.65) * 0.018);
                }
                if (left && right && armRest) {
                    const gesture = reducedMotion ? 0 : Math.sin(t * 1.9) * (speaking ? 0.07 : 0.012);
                    left.rotation.z = armRest.leftZ + gesture;
                    right.rotation.z = armRest.rightZ - gesture * 0.75;
                }
                const expressions = vrm.expressionManager;
                if (expressions) {
                    const blink = reducedMotion ? 0 : Math.pow(Math.max(0, Math.sin(t * 0.73 + 0.7)), 38);
                    expressions.setValue("blink", blink);
                    expressions.setValue("aa", smoothedMouth);
                    expressions.setValue("oh", smoothedMouth * 0.22);
                    expressions.setValue("happy", speaking ? 0.08 : 0);
                }
                vrm.update(1 / 60);
                renderer.render(scene, camera);
            };
            render();
            root.classList.add("has-vrm");
            setStatus("", true);
            window.addEventListener("pagehide", () => {
                cancelAnimationFrame(animationFrame);
                resizeObserver.disconnect();
                renderer.dispose();
                audioSource?.disconnect();
                analyser?.disconnect();
                if (audioContext && audioContext.state !== "closed") void audioContext.close();
            }, { once: true });
        } catch (error) {
            const reason = error?.message?.includes("timed out") || !navigator.onLine
                ? "3D libraries are unavailable offline; robot portrait remains active."
                : `3D avatar unavailable: ${error?.message || "unknown error"}. Robot portrait remains active.`;
            setStatus(reason);
            renderer?.dispose();
            console.warn("Mohammad VRM avatar unavailable; preserving robot portrait.", error);
        }
    }

    void initialize();
})();
