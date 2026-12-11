"use strict";

const DEFAULT_MAX_AUDIO_BYTES = 16 * 1024 * 1024;
const MIN_MAX_AUDIO_BYTES = 64 * 1024;
const HARD_MAX_AUDIO_BYTES = 32 * 1024 * 1024;

function getMaxAudioBytes(value = process.env.MOHAMMAD_TTS_MAX_AUDIO_BYTES) {
    if (value === undefined) return DEFAULT_MAX_AUDIO_BYTES;
    const parsed = Number(value);
    if (!Number.isSafeInteger(parsed) || parsed < MIN_MAX_AUDIO_BYTES || parsed > HARD_MAX_AUDIO_BYTES) {
        throw new RangeError(`MOHAMMAD_TTS_MAX_AUDIO_BYTES must be an integer between ${MIN_MAX_AUDIO_BYTES} and ${HARD_MAX_AUDIO_BYTES}.`);
    }
    return parsed;
}

async function readLimitedAudioResponse(response, maxBytes, controller) {
    const rawLength = response.headers?.get?.("content-length");
    let declaredLength = null;
    if (rawLength !== null && rawLength !== undefined && rawLength !== "") {
        if (!/^\d+$/.test(rawLength)) {
            controller?.abort("invalid-audio-length");
            await response.body?.cancel?.().catch(() => {});
            throw Object.assign(new Error("Invalid audio response length."), { code: "AUDIO_LENGTH_INVALID" });
        }
        declaredLength = Number(rawLength);
        if (!Number.isSafeInteger(declaredLength)) {
            controller?.abort("invalid-audio-length");
            await response.body?.cancel?.().catch(() => {});
            throw Object.assign(new Error("Invalid audio response length."), { code: "AUDIO_LENGTH_INVALID" });
        }
        if (declaredLength > maxBytes) {
            controller?.abort("audio-size-limit");
            await response.body?.cancel?.().catch(() => {});
            throw Object.assign(new Error("Audio response exceeds the configured size limit."), { code: "AUDIO_SIZE_LIMIT" });
        }
    }
    if (!response.body?.getReader) throw Object.assign(new Error("Audio response stream is unavailable."), { code: "AUDIO_STREAM_UNAVAILABLE" });

    const reader = response.body.getReader();
    const chunks = [];
    let total = 0;
    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            total += value.byteLength;
            if (total > maxBytes) {
                controller?.abort("audio-size-limit");
                await reader.cancel("audio-size-limit").catch(() => {});
                throw Object.assign(new Error("Audio response exceeds the configured size limit."), { code: "AUDIO_SIZE_LIMIT" });
            }
            chunks.push(Buffer.from(value));
        }
        if (declaredLength !== null && total !== declaredLength) {
            throw Object.assign(new Error("Audio response length did not match its Content-Length."), { code: "AUDIO_LENGTH_MISMATCH" });
        }
        return Buffer.concat(chunks, total);
    } catch (error) {
        try { await reader.cancel(); } catch {}
        throw error;
    } finally {
        reader.releaseLock();
    }
}

module.exports = { DEFAULT_MAX_AUDIO_BYTES, getMaxAudioBytes, readLimitedAudioResponse };
