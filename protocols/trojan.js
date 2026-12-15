const { toStr, buildQuery, safeDecodeURIComponent } = require("../utils/encoding");
const { formatHost } = require("../utils/url");
const { noteSkip } = require("../utils/stats");
const { resolveTransport, resolveTLS, parseLinkParts, applyLinkNetwork, applyLinkTLS } = require("./shared");
function clashTrojan(proxy, stats) {
    const password = toStr(proxy.password || "");
    if (!password) {
        noteSkip(stats, "trojan:缺password");
        return null;
    }

    const transport = resolveTransport(proxy, "trojan", stats);
    if (!transport) return null;

    const tls = resolveTLS(proxy);
    const name = encodeURIComponent(toStr(proxy.name || "Unnamed"));

    const params = {
        sni: tls.sni,
        alpn: tls.alpn,
        fp: tls.fp,
    };

    if (transport.type === "tcp" && transport.headerType) {
        params.headerType = transport.headerType;
        if (transport.path) params.path = transport.path;
        if (transport.host) params.host = transport.host;
    } else if (transport.type === "ws") {
        params.type = "ws";
        params.path = transport.path || "/";
        params.host = transport.host || tls.sni;
    } else if (transport.type === "grpc") {
        params.type = "grpc";
        params.serviceName = transport.serviceName;
    } else if (transport.type !== "tcp") {
        params.type = transport.type;
        if (transport.path) params.path = transport.path;
        if (transport.host) params.host = transport.host;
    }

    if (tls.insecure) params.allowInsecure = "1";

    const query = buildQuery(params);
    return `trojan://${encodeURIComponent(password)}@${formatHost(proxy.server)}:${toStr(proxy.port)}${query}#${name}`;
}
function trojanLinkToProxy(rest) {
    const parts = parseLinkParts(rest);
    if (!parts) return null;
    const password = safeDecodeURIComponent(parts.userinfo);
    if (!password) return null;

    const proxy = { type: "trojan", server: parts.host, port: parts.port, password, udp: true };
    if (!applyLinkNetwork(proxy, parts.params)) return null;
    if (!applyLinkTLS(proxy, parts.params, parts.host, true)) return null;
    return { proxy, name: parts.name };
}

module.exports = {
    clashTrojan, trojanLinkToProxy
};
