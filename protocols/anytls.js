const { toStr, buildQuery, safeDecodeURIComponent, isTrueFlag } = require("../utils/encoding");
const { formatHost } = require("../utils/url");
const { noteSkip } = require("../utils/stats");
const { resolveTLS, parseLinkParts } = require("./shared");
function clashAnyTLS(proxy, stats) {
    const password = toStr(proxy.password || "");
    if (!password) {
        noteSkip(stats, "anytls:缺password");
        return null;
    }

    const tls = resolveTLS(proxy);
    const name = encodeURIComponent(toStr(proxy.name || "Unnamed"));

    const params = {
        sni: tls.sni,
        alpn: tls.alpn,
        fp: tls.fp,
    };
    if (tls.insecure) params.insecure = "1";
    if (proxy["idle-session-check-interval"] !== undefined) {
        params["idle-session-check-interval"] = toStr(proxy["idle-session-check-interval"]);
    }
    if (proxy["idle-session-timeout"] !== undefined) {
        params["idle-session-timeout"] = toStr(proxy["idle-session-timeout"]);
    }
    if (proxy["min-idle-session"] !== undefined) {
        params["min-idle-session"] = toStr(proxy["min-idle-session"]);
    }

    const query = buildQuery(params);
    return `anytls://${encodeURIComponent(password)}@${formatHost(proxy.server)}:${toStr(proxy.port)}${query}#${name}`;
}
function anytlsLinkToProxy(rest) {
    const parts = parseLinkParts(rest);
    if (!parts) return null;
    const password = safeDecodeURIComponent(parts.userinfo);
    if (!password) return null;

    const proxy = { type: "anytls", server: parts.host, port: parts.port, password };
    const sni = toStr(parts.params.get("sni") || parts.params.get("peer"));
    if (sni) proxy.sni = sni;
    const fp = toStr(parts.params.get("fp"));
    if (fp) proxy["client-fingerprint"] = fp;
    if (isTrueFlag(parts.params.get("insecure") || parts.params.get("allowInsecure"))) {
        proxy["skip-cert-verify"] = true;
    }
    return { proxy, name: parts.name };
}

module.exports = {
    clashAnyTLS, anytlsLinkToProxy
};
