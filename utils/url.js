const { toStr } = require("./encoding");
function normalizeUrl(raw) {
    let url = String(raw || "").trim();
    if (!url) return null;
    if (url.length > 2048) return null;
    const head = url.split(/[?#]/)[0];
    if (/[\s"'<>\\`^{}|]/.test(head)) return null;
    if (!/^https?:\/\//i.test(url)) {
        if (!/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}(?::\d{1,5})?(?:[/?#]|$)|^\d{1,3}(?:\.\d{1,3}){3}(?::\d{1,5})?(?:[/?#]|$)|^\[[0-9a-f:]+\](?::\d{1,5})?(?:[/?#]|$)/i.test(url)) return null;
        url = "http://" + url;
    }
    try {
        const u = new URL(url);
        if (u.protocol !== "http:" && u.protocol !== "https:") return null;
        if (!u.hostname || /[{}\s"'<>\\|^`]/.test(u.hostname)) return null;
        return u.href;
    } catch { return null; }
}
function formatHost(server) {
    const s = toStr(server);
    if (s.includes(":") && !s.startsWith("[")) return `[${s}]`;
    return s;
}

module.exports = {
    normalizeUrl, formatHost
};
