const { toStr, decodeLinkBase64 } = require("../utils/encoding");
const { noteSkip } = require("../utils/stats");
const { resolveTransport, resolveTLS, splitHostPort, applyLinkNetwork, applyLinkTLS } = require("./shared");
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

    const vmessObj = {
        v: "2",
        ps: name,
        add: toStr(proxy.server),
        port: toStr(proxy.port),
        id: uuid,
        aid: toStr(proxy.alterId !== undefined ? proxy.alterId : 0),
        scy: toStr(proxy.cipher || "auto"),
        net: transport.type,
        type: transport.type === "tcp" ? (transport.headerType || "none") : "",
        host: transport.host || tls.sni || toStr(proxy.server),
        path: transport.path || transport.serviceName || "/",
        tls: tls.enabled ? (tls.reality ? "reality" : "tls") : "",
        sni: tls.sni,
        alpn: tls.alpn,
        fp: tls.fp,
    };

    if (tls.reality) {
        vmessObj["pbk"] = tls.reality.publicKey;
        vmessObj["sid"] = tls.reality.shortId;
    }

    for (const k of Object.keys(vmessObj)) {
        if (vmessObj[k] === "" || vmessObj[k] === undefined) delete vmessObj[k];
    }

    const jsonStr = JSON.stringify(vmessObj);
    const b64 = Buffer.from(jsonStr, "utf8").toString("base64").replace(/=+$/, "");
    return `vmess://${b64}`;
}
function vmessLinkToProxy(rest) {
    const decoded = decodeLinkBase64(rest.split("#")[0]);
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
        ["alpn", obj.alpn], ["fp", obj.fp], ["security", obj.tls], ["pbk", obj.pbk], ["sid", obj.sid]]) {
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
