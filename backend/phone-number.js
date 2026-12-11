function validatePhoneNumber(phone) {
    if (typeof phone !== "string") return false;
    const cleaned = phone.replace(/[\s\-\(\)]/g, "");
    return /^(\+?234|0)[789]\d{9}$/.test(cleaned);
}

function normalizePhoneNumber(phone) {
    if (typeof phone !== "string") return "";
    const cleaned = phone.replace(/[\s\-\(\)]/g, "");
    if (cleaned.startsWith("0")) return "+234" + cleaned.slice(1);
    if (cleaned.startsWith("234")) return "+" + cleaned;
    if (cleaned.startsWith("+234")) return cleaned;
    return cleaned;
}

module.exports = { validatePhoneNumber, normalizePhoneNumber };
