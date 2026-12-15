const { RATE_LIMIT_WINDOW_MS, RATE_LIMIT_SCAN_MAX, RATE_LIMIT_SUB_MAX } = require("../config/constants");
const rateLimitStore = new Map();
function rateLimit(maxReq, windowMs) {
    return (req, res, next) => {
        const ip = req.ip || (req.socket && req.socket.remoteAddress) || "unknown";
        const now = Date.now();
        let entry = rateLimitStore.get(ip);
        if (!entry || now - entry.start > windowMs) {
            entry = { start: now, count: 0 };
            rateLimitStore.set(ip, entry);
        }
        entry.count++;
        if (entry.count > maxReq) {
            return res.status(429).json({ error: "请求过于频繁，请稍后再试" });
        }
        next();
    };
}

setInterval(() => {
    const now = Date.now();
    for (const [ip, entry] of rateLimitStore) {
        if (now - entry.start > RATE_LIMIT_WINDOW_MS) rateLimitStore.delete(ip);
    }
}, 5 * 60 * 1000).unref();

const scanLimiter = rateLimit(RATE_LIMIT_SCAN_MAX, RATE_LIMIT_WINDOW_MS);
const subLimiter = rateLimit(RATE_LIMIT_SUB_MAX, RATE_LIMIT_WINDOW_MS);

module.exports = {
    rateLimitStore, rateLimit, scanLimiter, subLimiter
};
