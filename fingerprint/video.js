const { spawn } = require("node:child_process");
const { hashGrayPixels } = require("./image");

function extractVideoFingerprints(filePath, startSeconds, durationSeconds, intervalSeconds = 30, options = {}) {
    if (!Number.isFinite(startSeconds) || startSeconds < 0 ||
        !Number.isFinite(durationSeconds) || durationSeconds <= 0 ||
        !Number.isFinite(intervalSeconds) || intervalSeconds <= 0) {
        return Promise.reject(new TypeError("Video segment times must be positive finite values."));
    }

    const ffmpegPath = process.env.FFMPEG_PATH || "ffmpeg";
    const { signal, timeoutMs = 60000 } = options;
    const samplingInterval = Math.min(intervalSeconds, durationSeconds);
    const args = [
        "-hide_banner", "-loglevel", "error", "-ss", String(startSeconds),
        "-i", filePath, "-t", String(durationSeconds), "-an",
        "-vf", `fps=1/${samplingInterval},scale=9:8:flags=area,format=gray`,
        "-f", "rawvideo", "pipe:1"
    ];

    return new Promise((resolve, reject) => {
        const child = spawn(ffmpegPath, args, { windowsHide: true });
        const chunks = [];
        let outputLength = 0;
        let settled = false;
        const finish = (error, result) => {
            if (settled) return;
            settled = true;
            clearTimeout(timeout);
            signal?.removeEventListener("abort", abort);
            if (error) reject(error);
            else resolve(result);
        };
        const abort = () => {
            const error = new Error("Video sample processing was cancelled.");
            error.code = "ABORT_ERR";
            child.kill();
            finish(error);
        };
        const timeout = setTimeout(() => {
            const error = new Error("Video sample processing took too long.");
            error.code = "MEDIA_PROCESS_TIMEOUT";
            child.kill();
            finish(error);
        }, timeoutMs);
        child.stdout.on("data", (chunk) => {
            outputLength += chunk.length;
            if (outputLength > 8 * 1024 * 1024) {
                child.kill();
                const error = new Error("Video segment frame output exceeded its limit.");
                error.code = "VIDEO_OUTPUT_LIMIT";
                finish(error);
                return;
            }
            chunks.push(chunk);
        });
        child.on("error", (error) => {
            if (error.code === "ENOENT") {
                finish(new Error("FFmpeg is required for video fingerprints."));
            } else {
                finish(new Error("FFmpeg could not process the video sample."));
            }
        });
        child.on("close", (code) => {
            if (settled) return;
            if (code !== 0) {
                const error = new Error("FFmpeg could not decode the video sample.");
                error.code = "INVALID_MEDIA";
                finish(error);
                return;
            }
            const raw = Buffer.concat(chunks);
            const fingerprints = [];
            for (let offset = 0; offset + 72 <= raw.length; offset += 72) {
                fingerprints.push({
                    offsetSeconds: Math.min(fingerprints.length * samplingInterval, durationSeconds),
                    hash: hashGrayPixels(raw.subarray(offset, offset + 72))
                });
            }
            finish(null, fingerprints);
        });
        signal?.addEventListener("abort", abort, { once: true });
        if (signal?.aborted) abort();
    });
}

module.exports = { extractVideoFingerprints };
