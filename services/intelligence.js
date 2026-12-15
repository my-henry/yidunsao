const net = require("net");
const INTEL_NON_WEB_PROTOCOLS = new Set([
    "ssh", "ftp", "ftps", "sftp", "telnet", "smtp", "smtps", "pop3", "pop3s", "imap", "imaps",
    "mysql", "mariadb", "postgresql", "postgres", "redis", "mongodb", "mssql", "oracle", "rdp", "vnc",
    "ldap", "ldaps", "smb", "nfs", "dns", "snmp", "sip", "mqtt", "amqp", "elastic", "memcached",
    "zookeeper", "docker", "irc", "rsync", "tcp", "udp",
]);

function intelParseJson(body) {
    if (typeof body === "string") {
        try { return JSON.parse(body); } catch { return null; }
    }
    return body && typeof body === "object" ? body : null;
}

function cleanHostPart(host) {
    const h = String(host || "").trim();
    if (!h || h.length > 253) return null;
    if (/[\s"'<>\\/?#@]/.test(h)) return null;
    if (net.isIPv4(h) || net.isIPv6(h)) return h;
    if (!/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z0-9]{2,63}$/i.test(h)) return null;
    return h;
}

function buildIntelTarget(rawScheme, rawHost, rawPort) {
    let scheme = String(rawScheme || "").trim().toLowerCase();
    let host = String(rawHost || "").trim();
    let port = String(rawPort || "").trim();

    if (/^https?:\/\//i.test(host)) {
        try {
            const u = new URL(host);
            scheme = u.protocol.slice(0, -1);
            if (!port) port = u.port;
            host = u.hostname;
        } catch { return null; }
    }

    const bracketedHost = /^\[([0-9a-f:]+)\](?::(\d{1,5}))?$/i.exec(host);
    if (bracketedHost) {
        host = bracketedHost[1];
        if (!port && bracketedHost[2]) port = bracketedHost[2];
    } else if (!net.isIPv6(host)) {
        const hostPort = /^([^:]+):(\d{1,5})$/.exec(host);
        if (hostPort) {
            host = hostPort[1];
            if (!port) port = hostPort[2];
        }
    }

    if (INTEL_NON_WEB_PROTOCOLS.has(scheme)) return null;
    if (scheme !== "http" && scheme !== "https") scheme = port === "443" ? "https" : "http";

    const clean = cleanHostPart(host);
    if (!clean) return null;
    if (port && !/^\d{1,5}$/.test(port)) port = "";
    const bracketed = net.isIPv6(clean) ? `[${clean}]` : clean;
    const defaultPort = scheme === "https" ? "443" : "80";
    return `${scheme}://${bracketed}${port && port !== defaultPort ? ":" + port : ""}`;
}

function intelDedupeKey(target) {
    try {
        const u = new URL(target);
        return `${u.protocol}//${u.hostname}:${u.port || (u.protocol === "https:" ? "443" : "80")}`;
    } catch { return null; }
}

module.exports = {
    INTEL_NON_WEB_PROTOCOLS, intelParseJson, cleanHostPart, buildIntelTarget, intelDedupeKey
};
