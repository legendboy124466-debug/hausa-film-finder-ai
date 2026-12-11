const MAX_SAMPLE_IMAGE_PIXELS = 40_000_000;
const MAX_SAMPLE_DURATION_SECONDS = 120;

function validateSampleDuration(mediaInfo, maximumSeconds = MAX_SAMPLE_DURATION_SECONDS) {
    const duration = Number(mediaInfo?.duration);
    if (!Number.isFinite(duration) || duration <= 0) {
        const error = new Error("The uploaded media must have a valid duration.");
        error.code = "MEDIA_DURATION_INVALID";
        throw error;
    }
    if (!Number.isFinite(maximumSeconds) || maximumSeconds <= 0 || duration > maximumSeconds) {
        const error = new Error("The uploaded media exceeds the supported duration.");
        error.code = "MEDIA_DURATION_LIMIT";
        throw error;
    }
    return duration;
}

function validateImageDimensions(width, height, maxPixels = MAX_SAMPLE_IMAGE_PIXELS) {
    if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) {
        const error = new Error("The uploaded file has no valid image dimensions.");
        error.code = "INVALID_IMAGE";
        throw error;
    }
    if (!Number.isSafeInteger(maxPixels) || maxPixels < 1 || width * height > maxPixels) {
        const error = new Error("The image dimensions exceed the supported limit.");
        error.code = "IMAGE_PIXEL_LIMIT";
        throw error;
    }
    return { width, height, pixels: width * height };
}

module.exports = {
    validateSampleDuration,
    validateImageDimensions,
    MAX_SAMPLE_IMAGE_PIXELS,
    MAX_SAMPLE_DURATION_SECONDS
};
