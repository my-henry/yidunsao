const { toStr } = require("../utils/encoding");
const { noteSkip } = require("../utils/stats");
const { clashSS } = require("./shadowsocks");
const { clashVMess } = require("./vmess");
const { clashVLESS } = require("./vless");
const { clashTrojan } = require("./trojan");
const { clashHysteria2 } = require("./hysteria");
const { clashTUIC } = require("./tuic");
const { clashAnyTLS } = require("./anytls");
function clashNodeToLink(proxy, stats) {
    if (!proxy || typeof proxy !== "object") return null;
    const type = toStr(proxy.type || "").toLowerCase();

    switch (type) {
        case "ss":
        case "shadowsocks":  return clashSS(proxy, stats);
        case "vmess":        return clashVMess(proxy, stats);
        case "vless":        return clashVLESS(proxy, stats);
        case "trojan":       return clashTrojan(proxy, stats);
        case "hysteria2":
        case "hy2":          return clashHysteria2(proxy, stats);
        case "tuic":         return clashTUIC(proxy, stats);
        case "anytls":       return clashAnyTLS(proxy, stats);
        default:
            noteSkip(stats, `type:${type || "unknown"}`);
            return null;
    }
}

module.exports = {
    clashNodeToLink
};
