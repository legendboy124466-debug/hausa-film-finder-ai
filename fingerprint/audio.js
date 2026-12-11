const { execFile } = require("node:child_process");
const { promisify } = require("node:util");

const execFileAsync = promisify(execFile);

async function createAudioFingerprint(filePath, lengthSeconds = 120, { signal, timeoutMs = 120000 } = {}) {
    const fpcalcPath = process.env.FPCALC_PATH || "fpcalc";
    let output;
    try {
        ({ stdout: output } = await execFileAsync(fpcalcPath, [
            "-raw", "-length", String(lengthSeconds), filePath
        ], {
            windowsHide: true,
            maxBuffer: 8 * 1024 * 1024,
            timeout: timeoutMs,
            signal
        }));
    } catch (error) {
        if (error.code === "ENOENT") {
            throw new Error("Chromaprint fpcalc is required for audio fingerprints. Install Chromaprint and restart the server.");
        }
        const failure = new Error(error.name === "AbortError"
            ? "Audio processing was cancelled."
            : error.killed || error.code === "ETIMEDOUT"
                ? "Audio processing took too long."
                : "Chromaprint could not process the audio.");
        if (error.name === "AbortError") failure.code = "ABORT_ERR";
        else if (error.killed || error.code === "ETIMEDOUT") failure.code = "MEDIA_PROCESS_TIMEOUT";
        throw failure;
    }

    const duration = Number(output.match(/^DURATION=(.+)$/m)?.[1]);
    const fingerprint = output.match(/^FINGERPRINT=(.+)$/m)?.[1]?.trim();
    if (!Number.isFinite(duration) || !fingerprint || !/^\d+(,\d+)*$/.test(fingerprint)) {
        throw new Error("Chromaprint returned an invalid raw fingerprint.");
    }
    return { duration, fingerprint };
}

module.exports = { createAudioFingerprint };
