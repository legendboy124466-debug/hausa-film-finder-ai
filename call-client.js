(() => {
    const state = { socket: null, connecting: null, call: null, pc: null, local: null, remote: null, timers: [], pendingIce: [], reconnectAttempts: 0, reconnectTimer: null, durationTimer: null, authenticated: false };
    let layer;

    function api(path) { return window.hfApiUrl(path); }
    function send(type, data = {}) {
        if (state.socket?.readyState === WebSocket.OPEN) state.socket.send(JSON.stringify({ type, ...data }));
    }
    function button(label, action, parent) {
        const element = document.createElement("button");
        const icons = { accept: "✓", decline: "×", cancel: "×", end: "☎", mute: "♩", camera: "▣", "switch-camera": "⟳", speaker: "◖", "close-history": "×" };
        element.type = "button"; element.className = `cineora-call-control cineora-call-control--${action}`; element.dataset.callAction = action;
        element.setAttribute("aria-label", label); element.title = label;
        const icon = document.createElement("span"); icon.className = "cineora-call-control-icon"; icon.setAttribute("aria-hidden", "true"); icon.textContent = icons[action] || "•";
        const caption = document.createElement("span"); caption.className = "cineora-call-control-label"; caption.textContent = label;
        element.append(icon, caption);
        parent.appendChild(element); return element;
    }
    function ensureLayer() {
        if (layer) return layer;
        layer = document.createElement("section");
        layer.className = "cineora-call-layer"; layer.hidden = true;
        layer.setAttribute("role", "dialog"); layer.setAttribute("aria-modal", "true");
        layer.setAttribute("aria-label", "Voice and video call");
        document.body.appendChild(layer);
        layer.addEventListener("click", (event) => {
            const action = event.target.closest("[data-call-action]")?.dataset.callAction;
            if (action) act(action);
        });
        return layer;
    }
    function render(status, incoming = false) {
        const root = ensureLayer(); root.hidden = false; root.replaceChildren();
        const card = document.createElement("div"); card.className = "cineora-call-card";
        card.dataset.mediaType = state.call?.mediaType || "audio";
        card.classList.toggle("has-remote-video", Boolean(state.remote?.getVideoTracks().some((track) => track.readyState === "live" && track.enabled)));
        const header = document.createElement("div"); header.className = "cineora-call-header";
        const brand = document.createElement("span"); brand.className = "cineora-call-brand"; brand.textContent = "CINEORA CALL";
        const callType = document.createElement("span"); callType.className = "cineora-call-type"; callType.textContent = state.call?.mediaType === "video" ? "Video call" : "Voice call";
        header.append(brand, callType);
        const title = document.createElement("h2"); title.textContent = state.call?.peerName || "CINEORA call";
        const detail = document.createElement("p"); detail.className = "cineora-call-status"; detail.textContent = status;
        const stage = document.createElement("div"); stage.className = "cineora-call-stage";
        const avatar = document.createElement("span"); avatar.className = "cineora-call-avatar";
        avatar.textContent = (state.call?.peerName || "C").trim().split(/\s+/).slice(0, 2).map((name) => name[0]).join("").toUpperCase();
        avatar.setAttribute("aria-hidden", "true");
        const remoteVideo = document.createElement("video"); remoteVideo.autoplay = true; remoteVideo.playsInline = true; remoteVideo.className = "cineora-call-remote"; remoteVideo.setAttribute("aria-label", "Remote video");
        const localVideo = document.createElement("video"); localVideo.autoplay = true; localVideo.muted = true; localVideo.playsInline = true; localVideo.className = "cineora-call-local"; localVideo.setAttribute("aria-label", "Your camera preview");
        remoteVideo.hidden = state.call?.mediaType !== "video";
        localVideo.hidden = state.call?.mediaType !== "video";
        remoteVideo.muted = Boolean(state.call?.speakerOff);
        stage.append(remoteVideo, avatar);
        card.append(header, title, stage, detail, localVideo);
        if (state.remote) remoteVideo.srcObject = state.remote;
        if (state.local && state.call?.mediaType === "video") localVideo.srcObject = state.local;
        if (state.call?.connectedAt) {
            const duration = document.createElement("span"); duration.className = "cineora-call-duration"; duration.dataset.callDuration = "";
            const updateDuration = () => {
                const seconds = Math.max(0, Math.floor((Date.now() - state.call.connectedAt) / 1000));
                duration.textContent = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
            };
            updateDuration(); clearInterval(state.durationTimer); state.durationTimer = setInterval(updateDuration, 1000); card.appendChild(duration);
        } else { clearInterval(state.durationTimer); state.durationTimer = null; }
        const controls = document.createElement("div"); controls.className = "cineora-call-controls";
        if (incoming) { button("Accept", "accept", controls); button("Decline", "decline", controls); }
        else if (state.call?.status === "ringing") button("Cancel call", "cancel", controls);
        else if (state.call) {
            const speaker = button(state.call.speakerOff ? "Turn sound on" : "Turn sound off", "speaker", controls); speaker.setAttribute("aria-pressed", String(Boolean(state.call.speakerOff)));
            const mute = button(state.call.muted ? "Unmute microphone" : "Mute microphone", "mute", controls); mute.setAttribute("aria-pressed", String(Boolean(state.call.muted)));
            if (state.call.muted) mute.querySelector(".cineora-call-control-icon").textContent = "×";
            if (state.call.mediaType === "video") { const camera = button(state.call.cameraOff ? "Turn camera on" : "Turn camera off", "camera", controls); camera.setAttribute("aria-pressed", String(Boolean(state.call.cameraOff))); if (state.call.cameraOff) camera.querySelector(".cineora-call-control-icon").textContent = "×"; button("Switch camera", "switch-camera", controls); }
            button("End call", "end", controls);
        }
        card.appendChild(controls);
        if (state.call?.mediaType === "audio") {
            const audio = document.createElement("audio"); audio.autoplay = true; audio.playsInline = true; audio.muted = Boolean(state.call.speakerOff);
            if (state.remote) audio.srcObject = state.remote;
            card.appendChild(audio);
        }
        root.appendChild(card);
        detail.focus?.();
    }
    function closeSocket() {
        clearTimeout(state.reconnectTimer); state.reconnectTimer = null;
        const socket = state.socket; state.socket = null;
        if (socket && socket.readyState < WebSocket.CLOSING) socket.close();
    }
    function scheduleReconnect() {
        if (!state.authenticated || state.reconnectTimer) return;
        const delay = Math.min(900 * (2 ** state.reconnectAttempts), 8000);
        state.reconnectAttempts += 1;
        state.reconnectTimer = setTimeout(() => {
            state.reconnectTimer = null;
            connect().then(() => { if (state.call?.id) send("call:resume", { callId: state.call.id }); })
                .catch(() => scheduleReconnect());
        }, delay);
    }
    function cleanup() {
        for (const timer of state.timers) clearTimeout(timer);
        state.timers = [];
        clearInterval(state.durationTimer); state.durationTimer = null;
        state.local?.getTracks().forEach((track) => track.stop());
        state.remote?.getTracks().forEach((track) => track.stop());
        state.pc?.getSenders().forEach((sender) => sender.track?.stop());
        if (state.pc) { state.pc.ontrack = null; state.pc.onicecandidate = null; state.pc.onconnectionstatechange = null; state.pc.close(); }
        state.pc = null; state.local = null; state.remote = null; state.call = null; state.pendingIce = [];
        if (layer) {
            layer.querySelectorAll("video, audio").forEach((media) => { media.pause?.(); media.srcObject = null; });
            layer.hidden = true; layer.replaceChildren();
        }
    }
    function websocketUrl() {
        const server = new URL(window.hfServerUrl());
        server.protocol = server.protocol === "https:" ? "wss:" : "ws:";
        server.pathname = "/api/social/calls/socket"; server.search = ""; server.hash = "";
        if (server.protocol !== "wss:") throw new Error("Calls require a secure HTTPS/WSS backend.");
        return server.href;
    }
    async function connect() {
        if (state.socket?.readyState === WebSocket.OPEN) return;
        if (state.connecting) return state.connecting;
        state.connecting = (async () => {
            const socket = new WebSocket(websocketUrl()); state.socket = socket;
            await new Promise((resolve, reject) => {
                const timeout = setTimeout(() => reject(new Error("Call service connection timed out.")), 10_000);
                socket.addEventListener("open", () => { clearTimeout(timeout); resolve(); }, { once: true });
                socket.addEventListener("error", () => { clearTimeout(timeout); reject(new Error("Could not connect to secure call service.")); }, { once: true });
            });
            state.reconnectAttempts = 0;
            socket.addEventListener("message", (event) => {
                let packet; try { packet = JSON.parse(event.data); } catch { return; }
                onSignal(packet).catch((error) => { status(`Call failed: ${error.message}`); send("call:fail", { callId: state.call?.id }); cleanup(); });
            });
            socket.addEventListener("close", (event) => {
                if (state.socket !== socket) return;
                state.socket = null;
                if (event.code === 4401) { state.authenticated = false; cleanup(); return; }
                if (state.call) render("Connection interrupted. Reconnecting…");
                scheduleReconnect();
            });
            if (state.call?.id) send("call:resume", { callId: state.call.id });
        })();
        try { await state.connecting; }
        finally { state.connecting = null; }
    }
    function status(text) { if (state.call) render(text, state.call.incoming && state.call.status === "ringing"); }
    async function ensureMedia(video) {
        if (typeof window.RTCPeerConnection !== "function") throw new Error("WebRTC calling is not supported by this browser or app version.");
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("This device does not provide microphone or camera access.");
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: video ? { facingMode: "user" } : false });
        state.local = stream;
        if (!state.call?.id) throw new Error("An active call is required to configure call networking.");
        const iceConfigUrl = `${api("/api/social/calls/ice-config")}?callId=${encodeURIComponent(state.call.id)}`;
        const cfg = await fetch(iceConfigUrl, { credentials: "include" });
        const data = await cfg.json().catch(() => ({}));
        if (!cfg.ok) throw new Error(data.error || "Call network configuration is unavailable.");
        if (!Array.isArray(data.iceServers) || data.iceServers.length === 0) {
            throw new Error("STUN/TURN is not configured. Ask the administrator to configure call network servers.");
        }
        state.pc = new RTCPeerConnection({ iceServers: data.iceServers || [] });
        state.remote = new MediaStream();
        for (const track of stream.getTracks()) state.pc.addTrack(track, stream);
        state.pc.ontrack = (event) => {
            for (const track of event.track.kind === "audio" ? [event.track] : event.streams[0]?.getTracks() || [event.track]) {
                if (!state.remote.getTracks().some((item) => item.id === track.id)) state.remote.addTrack(track);
            }
            render(state.call?.status === "active" ? "Connected" : "Connecting…");
        };
        state.pc.onicecandidate = (event) => send("call:ice", { callId: state.call?.id, candidate: event.candidate?.toJSON() || null });
        state.pc.onconnectionstatechange = () => {
            if (!state.pc) return;
            if (state.pc.connectionState === "connected") { state.call.status = "active"; state.call.connectedAt ||= Date.now(); send("call:connected", { callId: state.call.id }); render("Connected"); }
            if (state.pc.connectionState === "failed" && !state.call.restarted) {
                state.call.restarted = true;
                state.pc.createOffer({ iceRestart: true }).then(async (offer) => {
                    await state.pc.setLocalDescription(offer);
                    send("call:restart", { callId: state.call.id, description: state.pc.localDescription.toJSON() });
                }).catch(() => { send("call:fail", { callId: state.call?.id }); cleanup(); });
            }
            if (state.pc.connectionState === "closed") cleanup();
            if (state.pc.connectionState === "disconnected") {
                render("Network interrupted. Trying to reconnect…");
                const timer = setTimeout(() => {
                    if (state.pc?.connectionState === "disconnected" && !state.call.restarted) {
                        state.call.restarted = true;
                        state.pc.createOffer({ iceRestart: true }).then(async (offer) => {
                            await state.pc.setLocalDescription(offer);
                            send("call:restart", { callId: state.call.id, description: state.pc.localDescription.toJSON() });
                        }).catch(() => { send("call:fail", { callId: state.call?.id }); cleanup(); });
                    }
                }, 4000);
                state.timers.push(timer);
            }
        };
    }
    async function makeOffer() {
        const offer = await state.pc.createOffer(); await state.pc.setLocalDescription(offer);
        send("call:offer", { callId: state.call.id, description: state.pc.localDescription.toJSON() });
    }
    async function onSignal(packet) {
        if (packet.type === "call:incoming") {
            if (state.call) { send("call:busy", { callId: packet.callId }); return; }
            state.call = { id: packet.callId, conversationId: packet.conversationId, peerName: packet.callerName || "Incoming call", mediaType: packet.mediaType, status: "ringing", incoming: true };
            render(`${packet.mediaType === "video" ? "Video" : "Voice"} call incoming`, true); return;
        }
        if (packet.type === "call:ringing") { if (state.call) { state.call.id = packet.callId; state.call.status = "ringing"; render("Ringing…"); } return; }
        if (packet.type === "call:resumed") { if (state.call) { state.call.status = packet.status; render(packet.status === "ringing" ? "Ringing…" : "Reconnected"); } return; }
        if (packet.type === "call:ended") {
            const labels = { busy: "Contact is busy", declined: "Call declined", missed: "Missed call", completed: "Call ended", cancelled: "Call cancelled", failed: "Call failed" };
            if (state.call) render(labels[packet.status] || "Call ended");
            const timer = setTimeout(cleanup, 1800); state.timers.push(timer); return;
        }
        if (packet.type === "call:error") {
            if (state.call) render(packet.message || "Call could not be started.");
            if (!state.call?.id || ["not_allowed", "invalid_transition", "rate_limited"].includes(packet.code)) {
                const timer = setTimeout(cleanup, 1800); state.timers.push(timer);
            }
            return;
        }
        if (!state.call || packet.callId !== state.call.id) return;
        if (packet.type === "call:accept") {
            state.call.status = "connecting"; await ensureMedia(state.call.mediaType === "video"); await makeOffer(); render("Connecting…");
        } else if ((packet.type === "call:offer" && state.call.incoming) || packet.type === "call:restart") {
            await state.pc.setRemoteDescription(packet.description);
            for (const candidate of state.pendingIce.splice(0)) await state.pc.addIceCandidate(candidate).catch(() => {});
            const answer = await state.pc.createAnswer(); await state.pc.setLocalDescription(answer);
            send("call:answer", { callId: state.call.id, description: state.pc.localDescription.toJSON() });
        } else if (packet.type === "call:answer" && state.pc?.signalingState === "have-local-offer") {
            await state.pc.setRemoteDescription(packet.description);
            for (const candidate of state.pendingIce.splice(0)) await state.pc.addIceCandidate(candidate).catch(() => {});
        } else if (packet.type === "call:ice" && packet.candidate) {
            if (!state.pc?.remoteDescription) state.pendingIce.push(packet.candidate);
            else { try { await state.pc.addIceCandidate(packet.candidate); } catch { /* Ignore stale ICE after an ICE restart. */ } }
        } else if (packet.type === "call:connected") { state.call.status = "active"; state.call.connectedAt ||= Date.now(); render("Connected"); }
    }
    async function act(action) {
        try {
            if (action === "accept") {
                await ensureMedia(state.call.mediaType === "video"); state.call.status = "connecting";
                send("call:accept", { callId: state.call.id }); render("Connecting…");
            } else if (action === "decline" || action === "cancel" || action === "end") {
                send(action === "decline" ? "call:decline" : action === "cancel" ? "call:cancel" : "call:end", { callId: state.call?.id });
                cleanup();
            } else if (action === "mute") {
                state.call.muted = !state.call.muted; state.local?.getAudioTracks().forEach((track) => { track.enabled = !state.call.muted; }); render(state.call.muted ? "Microphone muted" : "Connected");
            } else if (action === "speaker") {
                state.call.speakerOff = !state.call.speakerOff; render(state.call.speakerOff ? "Call sound off" : "Connected");
            } else if (action === "camera") {
                state.call.cameraOff = !state.call.cameraOff; state.local?.getVideoTracks().forEach((track) => { track.enabled = !state.call.cameraOff; }); render("Connected");
            } else if (action === "switch-camera") {
                const devices = (await navigator.mediaDevices.enumerateDevices()).filter((device) => device.kind === "videoinput");
                if (devices.length < 2) { render("No alternate camera is available."); return; }
                const current = state.local.getVideoTracks()[0]; const index = devices.findIndex((device) => device.deviceId === current?.getSettings().deviceId);
                const replacement = await navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: devices[(index + 1) % devices.length].deviceId } }, audio: false });
                const track = replacement.getVideoTracks()[0]; await state.pc.getSenders().find((sender) => sender.track?.kind === "video")?.replaceTrack(track);
                current?.stop(); state.local.removeTrack(current); state.local.addTrack(track); render("Connected");
            }
        } catch (error) {
            render(error.name === "NotAllowedError" ? "Microphone or camera permission was denied." : `Call failed: ${error.message}`);
            if (state.call?.id) send("call:fail", { callId: state.call.id });
            cleanup();
        }
    }
    async function start({ conversationId, peerName, mediaType }) {
        if (state.call) throw new Error("A call is already in progress.");
        if (typeof window.RTCPeerConnection !== "function" || typeof window.WebSocket !== "function") {
            throw new Error("This browser or app version does not support WebRTC calls.");
        }
        await connect();
        state.call = { conversationId, peerName: peerName || "Contact", mediaType, status: "ringing", incoming: false };
        send("call:start", { conversationId, mediaType }); render("Ringing…");
    }
    window.CineoraCalls = { start, connect, cleanup };
    window.addEventListener("hf:auth", (event) => {
        state.authenticated = Boolean(event.detail?.authenticated);
        if (state.authenticated) connect().catch((error) => { console.info("Call signaling is unavailable:", error.message); scheduleReconnect(); });
        else { closeSocket(); cleanup(); }
    });
    document.getElementById("callHistoryButton")?.addEventListener("click", async () => {
        const root = ensureLayer(); root.hidden = false; root.replaceChildren();
        const card = document.createElement("div"); card.className = "cineora-call-card cineora-call-history";
        const title = document.createElement("h2"); title.textContent = "Call history";
        const close = button("Close", "close-history", card);
        close.className = "cineora-call-close";
        card.prepend(title); root.appendChild(card);
        const list = document.createElement("div"); list.className = "cineora-call-history-list"; list.textContent = "Loading call history…"; card.appendChild(list);
        try {
            const response = await fetch(api("/api/social/calls"), { credentials: "include" });
            const data = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(data.error || "Could not load call history.");
            list.replaceChildren();
            if (!data.calls?.length) { list.textContent = "No calls yet."; return; }
            for (const call of data.calls) {
                const row = document.createElement("article"); row.className = "cineora-call-history-row";
                const peer = document.createElement("strong"); peer.textContent = call.peerName || "Contact";
                const meta = document.createElement("p");
                meta.textContent = `${call.mediaType === "video" ? "Video" : "Voice"} · ${call.status} · ${new Date(call.createdAt).toLocaleString()}`;
                if (call.durationSeconds != null) meta.textContent += ` · ${Math.floor(call.durationSeconds / 60)}:${String(call.durationSeconds % 60).padStart(2, "0")}`;
                row.append(peer, meta); list.appendChild(row);
            }
        } catch (error) { list.textContent = error.message; list.classList.add("error"); }
    });
    document.addEventListener("click", (event) => {
        if (event.target.closest('[data-call-action="close-history"]')) { if (!state.call) { ensureLayer().hidden = true; ensureLayer().replaceChildren(); } }
    });
    document.addEventListener("keydown", (event) => {
        if (event.key !== "Escape" || layer?.hidden) return;
        event.preventDefault();
        if (state.call?.incoming && state.call.status === "ringing") act("decline");
        else if (state.call?.status === "ringing") act("cancel");
        else if (state.call) act("end");
        else layer.hidden = true;
    });
    document.addEventListener("visibilitychange", () => {
        if (!document.hidden && state.call?.status === "active") render("Call active. Background call behavior depends on this device and app state.");
    });
})();
