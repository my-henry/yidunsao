const { MAX_CONTENT_LENGTH } = require("../config/constants");
function tryBase64Decode(str) {
    try {
        const cleaned = String(str).replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/");
        if (!cleaned) return null;
        const padded = cleaned + "=".repeat((4 - (cleaned.length % 4)) % 4);
        const decoded = Buffer.from(padded, "base64").toString("utf8");
        if (!decoded || decoded.length === 0) return null;
        if (/[\x00-\x08\x0E-\x1F]/.test(decoded)) return null;
        return decoded;
    } catch { return null; }
}

function decodeLikelyBase64(str) {
    if (!str) return null;
    const cleaned = String(str).replace(/\s+/g, "");
    if (cleaned.length < 16 || cleaned.length > MAX_CONTENT_LENGTH) return null;
    if (!/^[A-Za-z0-9+/=_-]+$/.test(cleaned)) return null;
    const decoded = tryBase64Decode(cleaned);
    if (!decoded) return null;
    if (!/:\/\//.test(decoded) && !/proxies\s*:/i.test(decoded) && !/"outbounds"/i.test(decoded)) return null;
    return decoded;
}

function isLikelyBase64(str) {
    return !!decodeLikelyBase64(str);
}
function toStr(v) {
    if (v === undefined || v === null) return "";
    if (typeof v === "boolean") return v ? "true" : "false";
    if (typeof v === "object") {
        if (Array.isArray(v)) return v.map(toStr).filter(Boolean).join(",");
        return "";
    }
    return String(v);
}

function buildQuery(params) {
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
        const s = toStr(v);
        if (s) sp.set(k, s);
    }
    const q = sp.toString();
    return q ? "?" + q : "";
}
function safeDecodeURIComponent(value) {
    try { return decodeURIComponent(value); } catch { return toStr(value); }
}

function isTrueFlag(value) {
    const s = toStr(value).trim().toLowerCase();
    return s === "1" || s === "true" || s === "yes";
}

function decodeLinkBase64(value) {
    const s = toStr(value).trim().replace(/-/g, "+").replace(/_/g, "/");
    if (!s) return "";
    return tryBase64Decode(s) || "";
}

module.exports = {
    tryBase64Decode, isLikelyBase64, decodeLikelyBase64, toStr, buildQuery, safeDecodeURIComponent, isTrueFlag, decodeLinkBase64
};
