const { toStr, buildQuery, decodeLinkBase64, safeDecodeURIComponent } = require("../utils/encoding");
const { formatHost } = require("../utils/url");
const { noteSkip } = require("../utils/stats");
const { resolveTransport, resolveTLS, splitHostPort, parseLinkParts, applyLinkNetwork, applyLinkTLS } = require("./shared");
function clashVMess(proxy, stats) {
    const uuid = toStr(proxy.uuid || "");
    if (!uuid) {
        noteSkip(stats, "vmess:缺uuid");
        return null;
    }

    const transport = resolveTransport(proxy, "vmess", stats);
    if (!transport) return null;

    const tls = resolveTLS(proxy);
    if (tls.reality && !tls.reality.publicKey) {
        noteSkip(stats, "reality:缺public-key");
        return null;
    }

    const name = toStr(proxy.name || "Unnamed");
    if (tls.reality) return vmessStdLink(proxy, transport, tls, name);

    const vmessObj = {
        v: "2",
        ps: name,
        add: toStr(proxy.server),
        port: toStr(proxy.port),
        id: uuid,
        aid: toStr(proxy.alterId !== undefined ? proxy.alterId : 0),
        scy: toStr(proxy.cipher || "auto"),
        net: transport.type,
        type: transport.type === "tcp" || transport.type === "kcp" ? (transport.headerType || "none") : "",
        host: transport.host || tls.sni || toStr(proxy.server),
        path: transport.type === "kcp" ? transport.seed : (transport.path || transport.serviceName || "/"),
        tls: tls.enabled ? "tls" : "",
        sni: tls.sni,
        alpn: tls.alpn,
        fp: tls.fp,
    };

    for (const k of Object.keys(vmessObj)) {
        if (vmessObj[k] === "" || vmessObj[k] === undefined) delete vmessObj[k];
    }

    const jsonStr = JSON.stringify(vmessObj);
    const b64 = Buffer.from(jsonStr, "utf8").toString("base64").replace(/=+$/, "");
    return `vmess://${b64}`;
}
function vmessStdLink(proxy, transport, tls, name) {
    const params = {
        type: transport.type,
        security: "reality",
        encryption: toStr(proxy.cipher || "auto"),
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

    params.pbk = tls.reality.publicKey;
    params.sid = tls.reality.shortId;
    if (tls.reality.spiderX) params.spx = tls.reality.spiderX;
    if (tls.insecure) params.allowInsecure = "1";

    const query = buildQuery(params);
    return `vmess://${toStr(proxy.uuid)}@${formatHost(proxy.server)}:${toStr(proxy.port)}${query}#${encodeURIComponent(name)}`;
}
function vmessLinkToProxy(rest) {
    const body = toStr(rest);
    if (body.split("#")[0].includes("@")) return vmessStdLinkToProxy(body) || vmessJsonLinkToProxy(body);
    return vmessJsonLinkToProxy(body);
}
function vmessStdLinkToProxy(rest) {
    const parts = parseLinkParts(rest);
    if (!parts) return null;
    const uuid = safeDecodeURIComponent(parts.userinfo);
    if (!uuid) return null;

    const proxy = {
        type: "vmess",
        server: parts.host,
        port: parts.port,
        uuid,
        alterId: 0,
        cipher: toStr(parts.params.get("encryption") || parts.params.get("scy")) || "auto",
        udp: true,
    };
    if (!applyLinkNetwork(proxy, parts.params)) return null;
    if (!applyLinkTLS(proxy, parts.params, parts.host)) return null;
    return { proxy, name: parts.name };
}
function vmessJsonLinkToProxy(rest) {
    const decoded = decodeLinkBase64(toStr(rest).split("#")[0]);
    if (!decoded) return null;
    let obj;
    try { obj = JSON.parse(decoded); } catch { return null; }
    if (!obj || typeof obj !== "object") return null;

    const hostPort = splitHostPort(`${toStr(obj.add)}:${toStr(obj.port)}`);
    if (!hostPort) return null;
    const uuid = toStr(obj.id);
    if (!uuid) return null;

    const proxy = {
        type: "vmess",
        server: hostPort.host,
        port: hostPort.port,
        uuid,
        alterId: Number(obj.aid) || 0,
        cipher: toStr(obj.scy) || "auto",
        udp: true,
    };

    const params = new URLSearchParams();
    params.set("type", toStr(obj.net) || "tcp");
    for (const [key, value] of [["path", obj.path], ["host", obj.host], ["sni", obj.sni],
        ["alpn", obj.alpn], ["fp", obj.fp], ["security", obj.tls], ["headerType", obj.type],
        ["pbk", obj.pbk], ["sid", obj.sid]]) {
        const s = toStr(value);
        if (s) params.set(key, s);
    }

    if (!applyLinkNetwork(proxy, params)) return null;
    if (!applyLinkTLS(proxy, params, toStr(obj.host) || toStr(obj.sni))) return null;
    return { proxy, name: toStr(obj.ps) };
}

module.exports = {
    clashVMess, vmessLinkToProxy
};
