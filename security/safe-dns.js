const dns = require("dns");
const { DNS_CACHE_TTL_MS, DNS_CACHE_MAX } = require("../config/constants");
const { isPrivateAddress } = require("../utils/ip");
const dnsCache = new Map();

function evictDnsCache() {
    if (dnsCache.size <= DNS_CACHE_MAX) return;
    const now = Date.now();
    for (const [k, v] of dnsCache) {
        if (now - v.ts > DNS_CACHE_TTL_MS) dnsCache.delete(k);
    }
    if (dnsCache.size > DNS_CACHE_MAX) {
        const extra = dnsCache.size - DNS_CACHE_MAX;
        const keys = [...dnsCache.keys()].slice(0, extra);
        for (const k of keys) dnsCache.delete(k);
    }
}

function safeLookup(hostname, options, callback) {
    const lower = String(hostname).toLowerCase();
    if (lower === "localhost" || lower.endsWith(".localhost") ||
        lower === "metadata.google.internal" || lower.endsWith(".internal") || lower.endsWith(".local")) {
        return callback(new Error(`禁止访问受限主机名: ${hostname}`));
    }

    const now = Date.now();
    const cached = dnsCache.get(lower);
    if (cached && now - cached.ts < DNS_CACHE_TTL_MS) {
        if (cached.error) return callback(new Error(cached.error));
        if (options && options.all) return callback(null, cached.addrs);
        const first = cached.addrs[0];
        return callback(null, first.address, first.family);
    }

    dns.lookup(hostname, { all: true, verbatim: false }, (err, addrs) => {
        if (err) {
            const msg = `DNS 解析失败: ${err.message}`;
            dnsCache.set(lower, { ts: now, addrs: [], error: msg });
            evictDnsCache();
            return callback(new Error(msg));
        }
        const safe = (addrs || []).filter(a => !isPrivateAddress(a.address));
        if (safe.length === 0) {
            const msg = `禁止访问内网地址: ${hostname}`;
            dnsCache.set(lower, { ts: now, addrs: [], error: msg });
            evictDnsCache();
            return callback(new Error(msg));
        }
        dnsCache.set(lower, { ts: now, addrs: safe });
        evictDnsCache();
        if (options && options.all) return callback(null, safe);
        const first = safe[0];
        callback(null, first.address, first.family);
    });
}

module.exports = {
    safeLookup
};
