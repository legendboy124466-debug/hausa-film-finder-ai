const { spawn } = require("node:child_process");

function hashGrayPixels(pixels) {
    if (!Buffer.isBuffer(pixels) || pixels.length !== 72) {
        throw new TypeError("Image fingerprint requires exactly 72 decoded grayscale pixels.");
    }

    let hash = 0n;
    for (let y = 0; y < 8; y += 1) {
        for (let x = 0; x < 8; x += 1) {
            hash <<= 1n;
            if (pixels[y * 9 + x] > pixels[y * 9 + x + 1]) hash |= 1n;
        }
    }
    return hash.toString(16).padStart(16, "0");
}

function runFfmpeg(args, { signal, timeoutMs = 30000 } = {}, ffmpegPath = process.env.FFMPEG_PATH || "ffmpeg") {
    return new Promise((resolve, reject) => {
        const child = spawn(ffmpegPath, args, { windowsHide: true });
        const chunks = [];
        let length = 0;
        let settled = false;
        const finish = (error, output) => {
            if (settled) return;
            settled = true;
            clearTimeout(timeout);
            signal?.removeEventListener("abort", abort);
            if (error) reject(error);
            else resolve(output);
        };
        const abort = () => {
            const error = new Error("Image processing was cancelled.");
            error.code = "ABORT_ERR";
            child.kill();
            finish(error);
        };
        const timeout = setTimeout(() => {
            const error = new Error("Image processing took too long.");
            error.code = "MEDIA_PROCESS_TIMEOUT";
            child.kill();
            finish(error);
        }, timeoutMs);
        child.stdout.on("data", (chunk) => {
            length += chunk.length;
            if (length > 32 * 1024 * 1024) {
                child.kill();
                const error = new Error("FFmpeg image output exceeded the processing limit.");
                error.code = "IMAGE_OUTPUT_LIMIT";
                finish(error);
                return;
            }
            chunks.push(chunk);
        });
        child.on("error", (error) => {
            if (error.code === "ENOENT") {
                finish(new Error("FFmpeg is required for image fingerprints."));
            } else {
                finish(new Error("FFmpeg could not process the image."));
            }
        });
        child.on("close", (code) => {
            if (settled) return;
            if (code !== 0) {
                const error = new Error("FFmpeg could not decode the image.");
                error.code = "INVALID_IMAGE";
                finish(error);
                return;
            }
            finish(null, Buffer.concat(chunks));
        });
        signal?.addEventListener("abort", abort, { once: true });
        if (signal?.aborted) abort();
    });
}

async function createImageFingerprintFromFile(filePath, options = {}) {
    const pixels = await runFfmpeg([
        "-hide_banner", "-loglevel", "error", "-max_pixels", "40000000", "-i", filePath,
        "-frames:v", "1", "-vf", "scale=9:8:flags=area,format=gray",
        "-f", "rawvideo", "pipe:1"
    ], options);
    return hashGrayPixels(pixels.subarray(0, 72));
}

module.exports = { hashGrayPixels, createImageFingerprintFromFile };
