const { toStr, buildQuery, safeDecodeURIComponent, isTrueFlag } = require("../utils/encoding");
const { formatHost } = require("../utils/url");
const { noteSkip } = require("../utils/stats");
const { resolveTLS, parseLinkParts } = require("./shared");
function clashTUIC(proxy, stats) {
    const uuid = toStr(proxy.uuid || "");
    const password = toStr(proxy.password || "");
    if (!uuid || !password) {
        noteSkip(stats, toStr(proxy.token) ? "tuic:v4(token)" : "tuic:缺uuid/password");
        return null;
    }

    const tls = resolveTLS(proxy);
    const name = encodeURIComponent(toStr(proxy.name || "Unnamed"));

    const params = {
        sni: tls.sni,
        alpn: tls.alpn,
        fp: tls.fp,
    };
    if (tls.insecure) params.allow_insecure = "1";
    if (proxy["congestion-controller"]) params.congestion_control = toStr(proxy["congestion-controller"]);
    if (proxy["udp-relay-mode"]) params.udp_relay_mode = toStr(proxy["udp-relay-mode"]);
    if (proxy["heartbeat-interval"]) params.heartbeat_interval = toStr(proxy["heartbeat-interval"]);
    if (proxy["disable-sni"]) params.disable_sni = "1";
    if (proxy["reduce-rtt"]) params.reduce_rtt = "1";

    const query = buildQuery(params);
    return `tuic://${uuid}:${encodeURIComponent(password)}@${formatHost(proxy.server)}:${toStr(proxy.port)}${query}#${name}`;
}
function tuicLinkToProxy(rest) {
    const parts = parseLinkParts(rest);
    if (!parts) return null;
    const userinfo = safeDecodeURIComponent(parts.userinfo);
    const colon = userinfo.indexOf(":");
    if (colon <= 0) return null;

    const proxy = {
        type: "tuic",
        server: parts.host,
        port: parts.port,
        uuid: userinfo.slice(0, colon),
        password: userinfo.slice(colon + 1),
    };
    const sni = toStr(parts.params.get("sni"));
    if (sni) proxy.sni = sni;
    const alpn = toStr(parts.params.get("alpn"));
    if (alpn) proxy.alpn = alpn.split(",").map(s => s.trim()).filter(Boolean);
    const congestion = toStr(parts.params.get("congestion_control") || parts.params.get("congestion-controller"));
    if (congestion) proxy["congestion-controller"] = congestion;
    const relayMode = toStr(parts.params.get("udp_relay_mode") || parts.params.get("udp-relay-mode"));
    if (relayMode) proxy["udp-relay-mode"] = relayMode;
    if (isTrueFlag(parts.params.get("allow_insecure") || parts.params.get("insecure") || parts.params.get("allowInsecure"))) {
        proxy["skip-cert-verify"] = true;
    }
    return { proxy, name: parts.name };
}

module.exports = {
    clashTUIC, tuicLinkToProxy
};
