const { toStr, buildQuery, safeDecodeURIComponent } = require("../utils/encoding");
const { formatHost } = require("../utils/url");
const { noteSkip } = require("../utils/stats");
const { resolveTransport, resolveTLS, parseLinkParts, applyLinkNetwork, applyLinkTLS } = require("./shared");
function clashVLESS(proxy, stats) {
    const uuid = toStr(proxy.uuid || "");
    if (!uuid) {
        noteSkip(stats, "vless:缺uuid");
        return null;
    }

    const transport = resolveTransport(proxy, "vless", stats);
    if (!transport) return null;

    const tls = resolveTLS(proxy);
    if (tls.reality && !tls.reality.publicKey) {
        noteSkip(stats, "reality:缺public-key");
        return null;
    }

    const name = encodeURIComponent(toStr(proxy.name || "Unnamed"));

    const params = {
        type: transport.type,
        security: tls.reality ? "reality" : (tls.enabled ? "tls" : "none"),
        encryption: toStr(proxy.encryption || "none"),
        flow: toStr(proxy.flow || ""),
        sni: tls.sni,
        alpn: tls.alpn,
        fp: tls.fp,
    };

    if (transport.type === "tcp" && transport.headerType) {
        params.headerType = transport.headerType;
        if (transport.path) params.path = transport.path;
        if (transport.host) params.host = transport.host;
    } else if (transport.type === "ws" || transport.type === "httpupgrade") {
        params.path = transport.path || "/";
        params.host = transport.host || tls.sni;
    } else if (transport.type === "grpc") {
        params.serviceName = transport.serviceName;
    } else if (transport.type === "kcp") {
        if (transport.headerType) params.headerType = transport.headerType;
        if (transport.seed) params.seed = transport.seed;
    } else if (transport.type === "xhttp") {
        params.path = transport.path || "/";
        params.host = transport.host;
        if (transport.mode) params.mode = transport.mode;
    } else if (transport.type === "h2" || transport.type === "http") {
        params.path = transport.path || "/";
        params.host = transport.host;
    }

    if (tls.reality) {
        params.pbk = tls.reality.publicKey;
        params.sid = tls.reality.shortId;
        if (tls.reality.spiderX) params.spx = tls.reality.spiderX;
    }

    if (tls.insecure) params.allowInsecure = "1";

    const query = buildQuery(params);
    return `vless://${uuid}@${formatHost(proxy.server)}:${toStr(proxy.port)}${query}#${name}`;
}
function vlessLinkToProxy(rest) {
    const parts = parseLinkParts(rest);
    if (!parts) return null;
    const uuid = safeDecodeURIComponent(parts.userinfo);
    if (!uuid) return null;

    const proxy = { type: "vless", server: parts.host, port: parts.port, uuid, udp: true };
    const flow = toStr(parts.params.get("flow"));
    if (flow) proxy.flow = flow;
    if (!applyLinkNetwork(proxy, parts.params)) return null;
    if (!applyLinkTLS(proxy, parts.params, parts.host)) return null;
    return { proxy, name: parts.name };
}

module.exports = {
    clashVLESS, vlessLinkToProxy
};
