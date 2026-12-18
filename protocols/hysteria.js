const { toStr, buildQuery, safeDecodeURIComponent, isTrueFlag } = require("../utils/encoding");
const { formatHost } = require("../utils/url");
const { noteSkip } = require("../utils/stats");
const { resolveTLS, parseLinkParts } = require("./shared");
function clashHysteria2(proxy, stats) {
    const password = toStr(proxy.password || proxy.auth || proxy["auth-str"] || "");
    if (!password) {
        noteSkip(stats, "hysteria2:缺password");
        return null;
    }

    const tls = resolveTLS(proxy);
    const name = encodeURIComponent(toStr(proxy.name || "Unnamed"));

    const params = {
        sni: tls.sni,
        alpn: tls.alpn,
    };
    if (tls.insecure) params.insecure = "1";
    if (proxy.obfs) params.obfs = toStr(proxy.obfs);
    if (proxy["obfs-password"]) params["obfs-password"] = toStr(proxy["obfs-password"]);

    const hopPorts = toStr(proxy.ports || "");
    const authority = hopPorts
        ? `${formatHost(proxy.server)}:${hopPorts}`
        : `${formatHost(proxy.server)}:${toStr(proxy.port)}`;

    const query = buildQuery(params);
    return `hysteria2://${encodeURIComponent(password)}@${authority}${query}#${name}`;
}
function splitAuthorityPortList(rest) {
    const hashAt = rest.indexOf("#");
    const body = hashAt >= 0 ? rest.slice(0, hashAt) : rest;
    const tail = hashAt >= 0 ? rest.slice(hashAt) : "";
    const queryAt = body.indexOf("?");
    const hostPart = queryAt >= 0 ? body.slice(0, queryAt) : body;
    const query = queryAt >= 0 ? body.slice(queryAt + 1) : "";
    const matched = /^(.*?):(\d+(?:[-,]\d+)+)(\/?)$/.exec(hostPart);
    if (!matched) return null;
    const ports = matched[2];
    const prefix = `${matched[1]}:${ports.split(",")[0]}${matched[3]}?`;
    return `${prefix}${query ? `${query}&` : ""}mport=${ports}${tail}`;
}

function hysteria2LinkToProxy(rest) {
    const normalized = splitAuthorityPortList(rest);
    const parts = parseLinkParts(rest, 443) || (normalized ? parseLinkParts(normalized, 443) : null);
    if (!parts) return null;
    const password = safeDecodeURIComponent(parts.userinfo);
    if (!password) return null;

    const proxy = { type: "hysteria2", server: parts.host, port: parts.port, password };
    const sni = toStr(parts.params.get("sni") || parts.params.get("peer"));
    if (sni) proxy.sni = sni;
    const obfs = toStr(parts.params.get("obfs"));
    if (obfs) {
        proxy.obfs = obfs;
        const obfsPassword = toStr(parts.params.get("obfs-password") || parts.params.get("obfs-pwd"));
        if (obfsPassword) proxy["obfs-password"] = obfsPassword;
    }
    const ports = toStr(parts.params.get("mport") || parts.params.get("ports"));
    if (ports) proxy.ports = ports;
    if (isTrueFlag(parts.params.get("insecure") || parts.params.get("allowInsecure"))) {
        proxy["skip-cert-verify"] = true;
    }
    return { proxy, name: parts.name };
}

module.exports = {
    clashHysteria2, hysteria2LinkToProxy
};
