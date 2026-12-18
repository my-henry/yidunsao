const { toStr, safeDecodeURIComponent, isTrueFlag } = require("../utils/encoding");
const { noteSkip } = require("../utils/stats");
const SERIALIZABLE_NETWORKS = {
    vmess: ["tcp", "ws", "grpc", "h2", "http", "httpupgrade", "kcp", "xhttp"],
    vless: ["tcp", "ws", "grpc", "h2", "http", "httpupgrade", "kcp", "xhttp"],
    trojan: ["tcp", "ws", "grpc", "httpupgrade", "kcp", "xhttp"],
};

function resolveTransport(proxy, proto, stats) {
    const network = (toStr(proxy.network || "tcp").toLowerCase()) || "tcp";
    const allowed = SERIALIZABLE_NETWORKS[proto];
    if (allowed && !allowed.includes(network)) {
        noteSkip(stats, `network:${network}`);
        return null;
    }

    const result = { type: network, path: "", host: "", serviceName: "", headers: {}, headerType: "", seed: "", mode: "" };

    if (network === "tcp") {
        const httpOpts = proxy["http-opts"] || proxy["http-options"];
        if (httpOpts && typeof httpOpts === "object") {
            result.headerType = "http";
            const p = Array.isArray(httpOpts.path) ? httpOpts.path[0] : httpOpts.path;
            result.path = toStr(p || "/");
            if (httpOpts.headers) result.host = toStr(httpOpts.headers.Host || httpOpts.headers.host || "");
        }
    } else if (network === "ws") {
        const wsOpts = proxy["ws-opts"] || proxy["ws-options"] || {};
        result.path = toStr(wsOpts.path || "/");
        if (wsOpts.headers) {
            result.headers = wsOpts.headers;
            result.host = toStr(wsOpts.headers.Host || wsOpts.headers.host || "");
        }
    } else if (network === "grpc") {
        const grpcOpts = proxy["grpc-opts"] || proxy["grpc-options"] || {};
        result.serviceName = toStr(grpcOpts["grpc-service-name"] || "");
    } else if (network === "h2") {
        const h2Opts = proxy["h2-opts"] || proxy["h2-options"] || {};
        result.path = toStr(h2Opts.path || "/");
        if (Array.isArray(h2Opts.host)) result.host = toStr(h2Opts.host[0] || "");
        else result.host = toStr(h2Opts.host || "");
    } else if (network === "http") {
        const httpOpts = proxy["http-opts"] || proxy["http-options"] || {};
        const p = Array.isArray(httpOpts.path) ? httpOpts.path[0] : httpOpts.path;
        result.path = toStr(p || "/");
        if (httpOpts.headers) result.host = toStr(httpOpts.headers.Host || httpOpts.headers.host || "");
    } else if (network === "httpupgrade") {
        const huOpts = proxy["httpupgrade-opts"] || proxy["http-upgrade-opts"] || {};
        result.path = toStr(huOpts.path || "/");
        result.host = toStr(huOpts.host || "");
    } else if (network === "kcp") {
        const kcpOpts = proxy["kcp-opts"] || proxy["kcp-options"] || {};
        result.seed = toStr(kcpOpts.seed || "");
        const headerType = toStr(kcpOpts["header-type"] || kcpOpts.headerType).toLowerCase();
        result.headerType = headerType === "none" ? "" : headerType;
    } else if (network === "xhttp") {
        const xhttpOpts = proxy["xhttp-opts"] || proxy["xhttp-options"] || {};
        result.path = toStr(xhttpOpts.path || "/");
        result.host = toStr(xhttpOpts.host || "");
        result.mode = toStr(xhttpOpts.mode || "");
    }

    return result;
}

function resolveTLS(proxy) {
    const tls = {
        enabled: !!proxy.tls,
        sni: toStr(proxy.servername || proxy.sni || ""),
        alpn: toStr(proxy.alpn || ""),
        fp: toStr(proxy["client-fingerprint"] || ""),
        insecure: !!proxy["skip-cert-verify"],
        reality: null,
    };
    if (proxy["reality-opts"]) {
        tls.enabled = true;
        tls.reality = {
            publicKey: toStr(proxy["reality-opts"]["public-key"] || ""),
            shortId: toStr(proxy["reality-opts"]["short-id"] || ""),
            spiderX: toStr(proxy["reality-opts"]["spider-x"] || proxy["reality-opts"]["spiderX"] || ""),
        };
    }
    return tls;
}
function splitHostPort(hostPort, defaultPort) {
    const s = toStr(hostPort).trim().split("/")[0];
    if (!s) return null;
    let host = "";
    let port = "";
    if (s.startsWith("[")) {
        const end = s.indexOf("]");
        if (end < 0) return null;
        host = s.slice(1, end);
        port = s.slice(end + 1).replace(/^:/, "");
    } else if (s.includes(":")) {
        const idx = s.lastIndexOf(":");
        if (idx <= 0) return null;
        host = s.slice(0, idx);
        port = s.slice(idx + 1);
    } else {
        host = s;
    }
    if (!host) return null;
    if (!port) {
        const fallback = Number(defaultPort);
        if (!fallback || fallback < 1 || fallback > 65535) return null;
        return { host, port: fallback };
    }
    if (!/^\d+$/.test(port)) return null;
    const portNum = Number(port);
    if (portNum < 1 || portNum > 65535) return null;
    return { host, port: portNum };
}

function parseLinkParts(rest, defaultPort) {
    const hashAt = rest.indexOf("#");
    const name = hashAt >= 0 ? safeDecodeURIComponent(rest.slice(hashAt + 1)).trim() : "";
    const body = hashAt >= 0 ? rest.slice(0, hashAt) : rest;
    const queryAt = body.indexOf("?");
    const params = new URLSearchParams(queryAt >= 0 ? body.slice(queryAt + 1) : "");
    const hostPart = queryAt >= 0 ? body.slice(0, queryAt) : body;
    const at = hostPart.lastIndexOf("@");
    const userinfo = at >= 0 ? hostPart.slice(0, at) : "";
    const hostPort = splitHostPort(at >= 0 ? hostPart.slice(at + 1) : hostPart, defaultPort);
    if (!hostPort) return null;
    return { name, params, userinfo, host: hostPort.host, port: hostPort.port };
}

function applyLinkTLS(proxy, params, fallbackSni, assumeTls = false) {
    const security = toStr(params.get("security")).toLowerCase();
    const publicKey = toStr(params.get("pbk") || params.get("public-key"));
    const isReality = security === "reality" || !!publicKey;
    const enabled = assumeTls || isReality
        || security === "tls" || security === "xtls"
        || isTrueFlag(params.get("tls"));

    if (isTrueFlag(params.get("allowInsecure") || params.get("insecure") || params.get("scv"))) {
        proxy["skip-cert-verify"] = true;
    }
    if (!enabled) return true;

    proxy.tls = true;
    const sni = toStr(params.get("sni") || params.get("peer") || fallbackSni);
    if (sni) proxy.servername = sni;
    const alpn = toStr(params.get("alpn"));
    if (alpn) proxy.alpn = alpn.split(",").map(s => s.trim()).filter(Boolean);
    const fp = toStr(params.get("fp"));
    if (fp) proxy["client-fingerprint"] = fp;
    if (!isReality) return true;

    if (!publicKey) return true;
    proxy["reality-opts"] = { "public-key": publicKey };
    const shortId = toStr(params.get("sid") || params.get("short-id"));
    if (shortId) proxy["reality-opts"]["short-id"] = shortId;
    if (!proxy["client-fingerprint"]) proxy["client-fingerprint"] = "chrome";
    return true;
}

function applyLinkNetwork(proxy, params) {
    const network = (toStr(params.get("type")) || toStr(params.get("net")) || "tcp").toLowerCase();
    const path = toStr(params.get("path"));
    const host = toStr(params.get("host"));
    const headerType = toStr(params.get("headerType") || params.get("header-type")).toLowerCase();
    if (!network || network === "none") return true;

    if (network === "tcp") {
        if (headerType === "http") {
            const httpOpts = { path: [path || "/"] };
            if (host) httpOpts.headers = { Host: host };
            proxy["http-opts"] = httpOpts;
        }
        return true;
    }
    if (network === "kcp") {
        proxy.network = "kcp";
        const kcpOpts = {};
        const seed = toStr(params.get("seed") || path);
        if (seed) kcpOpts.seed = seed;
        if (headerType && headerType !== "none") kcpOpts["header-type"] = headerType;
        proxy["kcp-opts"] = kcpOpts;
        return true;
    }
    if (network === "xhttp") {
        proxy.network = "xhttp";
        const xhttpOpts = { path: path || "/" };
        if (host) xhttpOpts.host = host;
        const mode = toStr(params.get("mode"));
        if (mode) xhttpOpts.mode = mode;
        proxy["xhttp-opts"] = xhttpOpts;
        return true;
    }
    if (network === "ws") {
        proxy.network = "ws";
        proxy["ws-opts"] = { path: path || "/" };
        if (host) proxy["ws-opts"].headers = { Host: host };
        return true;
    }
    if (network === "grpc") {
        proxy.network = "grpc";
        const serviceName = toStr(params.get("serviceName") || params.get("servicename"));
        if (serviceName) proxy["grpc-opts"] = { "grpc-service-name": serviceName };
        return true;
    }
    if (network === "h2" || network === "http") {
        proxy.network = "h2";
        proxy["h2-opts"] = { path: path || "/" };
        if (host) proxy["h2-opts"].host = [host];
        return true;
    }
    if (network === "httpupgrade") {
        proxy.network = "httpupgrade";
        proxy["http-upgrade-opts"] = { path: path || "/" };
        if (host) proxy["http-upgrade-opts"].headers = { Host: host };
        return true;
    }
    return false;
}

module.exports = {
    resolveTransport, resolveTLS, splitHostPort, parseLinkParts, applyLinkTLS, applyLinkNetwork
};
