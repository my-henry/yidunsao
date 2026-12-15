const { toStr, safeDecodeURIComponent, decodeLinkBase64 } = require("../utils/encoding");
const { formatHost } = require("../utils/url");
const { noteSkip } = require("../utils/stats");
const { splitHostPort } = require("./shared");
const SS_PLUGIN_MAP = {
    obfs: { name: "obfs-local", keys: { mode: "obfs", host: "obfs-host" } },
    "simple-obfs": { name: "obfs-local", keys: { mode: "obfs", host: "obfs-host" } },
    "v2ray-plugin": { name: "v2ray-plugin", keys: {} },
    "shadow-tls": { name: "shadow-tls", keys: {} },
    restls: { name: "restls", keys: {} },
};

function clashSS(proxy, stats) {
    const cipher = toStr(proxy.cipher || "");
    const password = toStr(proxy.password || "");
    if (!cipher || !password) {
        noteSkip(stats, "ss:缺cipher/password");
        return null;
    }

    const server = formatHost(proxy.server);
    const port = toStr(proxy.port);
    const name = encodeURIComponent(toStr(proxy.name || "Unnamed"));

    let pluginPart = "";
    if (proxy.plugin) {
        const rawName = toStr(proxy.plugin).toLowerCase();
        const mapped = SS_PLUGIN_MAP[rawName];
        if (!mapped) {
            noteSkip(stats, `plugin:${rawName}`);
            return null;
        }
        const pluginOpts = proxy["plugin-opts"] || {};
        const optParts = [];
        for (const [k, v] of Object.entries(pluginOpts)) {
            if (v === false || v === undefined || v === null || v === "") continue;
            const key = mapped.keys[k] || k;
            if (v === true) optParts.push(key);
            else optParts.push(`${key}=${toStr(v)}`);
        }
        const optStr = [mapped.name, ...optParts].join(";");
        pluginPart = `/?plugin=${encodeURIComponent(optStr)}`;
    }

    const userInfo = Buffer.from(`${cipher}:${password}`, "utf8").toString("base64").replace(/=+$/, "");
    return `ss://${userInfo}@${server}:${port}${pluginPart}#${name}`;
}
const SS_LINK_PLUGINS = {
    "obfs-local": "obfs",
    "simple-obfs": "obfs",
    "v2ray-plugin": "v2ray-plugin",
    "shadow-tls": "shadow-tls",
    "restls": "restls",
};
function applySSPlugin(proxy, raw) {
    const value = toStr(raw).trim();
    if (!value) return true;
    const [rawName, ...parts] = value.split(";");
    const plugin = SS_LINK_PLUGINS[rawName.trim().toLowerCase()];
    if (!plugin) return false;
    proxy.plugin = plugin;
    const opts = {};
    for (const part of parts) {
        const item = part.trim();
        if (!item) continue;
        const eq = item.indexOf("=");
        if (eq < 0) opts[item] = true;
        else opts[item.slice(0, eq)] = item.slice(eq + 1);
    }
    if (plugin === "obfs") {
        if (opts.obfs) { opts.mode = opts.obfs; delete opts.obfs; }
        if (opts["obfs-host"]) { opts.host = opts["obfs-host"]; delete opts["obfs-host"]; }
    }
    if (Object.keys(opts).length > 0) proxy["plugin-opts"] = opts;
    return true;
}

function ssLinkToProxy(rest) {
    const hashAt = rest.indexOf("#");
    const name = hashAt >= 0 ? safeDecodeURIComponent(rest.slice(hashAt + 1)).trim() : "";
    let body = hashAt >= 0 ? rest.slice(0, hashAt) : rest;
    const queryAt = body.indexOf("?");
    const params = new URLSearchParams(queryAt >= 0 ? body.slice(queryAt + 1) : "");
    if (queryAt >= 0) body = body.slice(0, queryAt);

    if (!body.includes("@")) {
        const decoded = decodeLinkBase64(body);
        if (!decoded.includes("@")) return null;
        body = decoded;
    }
    const at = body.lastIndexOf("@");
    let userinfo = body.slice(0, at);
    const hostPort = splitHostPort(body.slice(at + 1));
    if (!hostPort) return null;
    if (!userinfo.includes(":")) {
        const decoded = decodeLinkBase64(userinfo);
        if (decoded.includes(":")) userinfo = decoded;
    }
    const colon = userinfo.indexOf(":");
    if (colon <= 0) return null;

    const proxy = {
        type: "ss",
        server: hostPort.host,
        port: hostPort.port,
        cipher: userinfo.slice(0, colon),
        password: userinfo.slice(colon + 1),
        udp: true,
    };
    if (!applySSPlugin(proxy, params.get("plugin"))) return null;
    return { proxy, name };
}

module.exports = {
    clashSS, ssLinkToProxy
};
