const cheerio = require("cheerio");
const yaml = require("js-yaml");
const { tryBase64Decode, decodeLikelyBase64 } = require("../utils/encoding");
const { logWarn } = require("../utils/logger");
const { MAX_LINKS_PER_PAGE } = require("../config/constants");
const { clashNodeToLink } = require("../protocols/link-builder");

const NODE_SCHEMES = "ss|ssr|vmess|vless|trojan|hysteria2|hy2|tuic|anytls";
const NODE_REGEX = new RegExp(`(?:${NODE_SCHEMES}):\\/\\/[^\\s"'<>]+`, "gi");
const BARE_URL_REGEX = /https?:\/\/[A-Za-z0-9\-._~:/?#\[\]@!$&'()*+,;=%]+/gi;
const URL_TRAILING = /[.,;:!?'")\]}]+$/;
const TRAILING_JUNK = /[)\]}>;,;，、。！？：；]+$/;
const MAX_CHUNK_LENGTH = 512 * 1024;
const MAX_HTML_ELEMENTS = 5000;

function safeCodePoint(value, radix) {
    const code = Number.parseInt(value, radix);
    if (!Number.isFinite(code) || code < 1 || code > 0x10ffff) return "";
    try { return String.fromCodePoint(code); } catch { return ""; }
}

function decodeHtmlEntities(text) {
    return text.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (entity, name) => {
        const lower = name.toLowerCase();
        if (lower === "amp") return "&";
        if (lower === "lt") return "<";
        if (lower === "gt") return ">";
        if (lower === "quot") return '"';
        if (lower === "apos") return "'";
        if (lower === "nbsp") return " ";
        if (lower.startsWith("#x")) return safeCodePoint(lower.slice(2), 16);
        if (lower.startsWith("#")) return safeCodePoint(lower.slice(1), 10);
        return entity;
    });
}

function unescapeLink(link) {
    return link.replace(/\\\//g, "/").replace(/\\&/g, "&");
}

function cleanLink(link) {
    let node = unescapeLink(decodeHtmlEntities(link.trim()));
    const cut = node.search(/[，、。！？；：]/);
    if (cut > 0) node = node.slice(0, cut);
    return node.replace(TRAILING_JUNK, "");
}

function looksLikeNode(link) {
    const sep = link.indexOf("://");
    if (sep <= 0) return false;
    const scheme = link.slice(0, sep).toLowerCase();
    const rest = link.slice(sep + 3);
    if (rest.length < 5) return false;
    const head = rest.split("#")[0].split("?")[0];

    if (scheme === "vmess" && !head.includes("@")) {
        const decoded = tryBase64Decode(head);
        if (!decoded) return false;
        try {
            const obj = JSON.parse(decoded);
            return !!obj && typeof obj === "object" && !!obj.add && !!obj.port && !!obj.id;
        } catch { return false; }
    }
    if (scheme === "ssr") return head.length >= 8;
    if (head.includes("@")) {
        const tail = head.slice(head.lastIndexOf("@") + 1);
        return tail.length >= 3 && tail[0] !== ":" && tail[0] !== "/";
    }
    if (scheme === "ss") {
        const decoded = tryBase64Decode(head);
        return !!decoded && decoded.includes("@");
    }
    return false;
}

function extractNodesFromLinks(text) {
    if (!text || typeof text !== "string") return [];
    const matches = text.match(NODE_REGEX);
    if (!matches) return [];
    const nodes = [];
    for (const raw of matches) {
        const node = cleanLink(raw);
        if (node.length < 10 || node.length > 8192) continue;
        if (!looksLikeNode(node)) continue;
        nodes.push(node);
    }
    return nodes;
}

function isClashYaml(text) {
    if (!text || typeof text !== "string") return false;
    const hasProxies = /proxies\s*:/i.test(text);
    const hasProxyKeywords = /(?:name|type|server|port)\s*:/i.test(text);
    const likelyHasNodes = /type\s*:\s*(?:ss|vmess|vless|trojan|hysteria2?|tuic|anytls)/i.test(text);
    return hasProxies && (likelyHasNodes || hasProxyKeywords);
}

function extractNodesFromClashYaml(text) {
    const result = [];
    try {
        const doc = yaml.load(text);
        if (!doc || typeof doc !== "object") return result;
        const proxies = doc.proxies;
        if (!Array.isArray(proxies)) return result;
        for (const proxy of proxies) {
            const link = clashNodeToLink(proxy);
            if (link) result.push(link);
        }
    } catch (e) {
        logWarn(`Clash YAML 解析失败: ${e.message}`);
    }
    return result;
}

function extractNodesFromText(text) {
    if (!text || typeof text !== "string") return [];
    const nodes = [];
    const trimmed = text.trim();
    const decoded = trimmed.length > 16 ? decodeLikelyBase64(trimmed) : null;
    if (decoded && decoded !== trimmed) nodes.push(...extractNodesFromText(decoded));
    if (isClashYaml(text)) nodes.push(...extractNodesFromClashYaml(text));
    nodes.push(...extractNodesFromLinks(text));
    return nodes;
}

function parseHtml(html) {
    if (!html || typeof html !== "string") return null;
    try { return cheerio.load(html); } catch { return null; }
}

function collectHtmlChunks($) {
    const chunks = [];
    let elements = 0;
    $("*").each((i, el) => {
        if (elements >= MAX_HTML_ELEMENTS) return false;
        elements++;
        for (const node of el.childNodes || []) {
            if (node.type !== "text") continue;
            const text = node.data;
            if (text && text.trim() && text.length <= MAX_CHUNK_LENGTH) chunks.push(text);
        }
        const attribs = el.attribs || {};
        for (const key of Object.keys(attribs)) {
            const value = attribs[key];
            if (!value || value.length > 4096) continue;
            if (!value.includes("://")) continue;
            chunks.push(value);
        }
    });
    return chunks;
}

function extractNodesFromHtml(html, $) {
    if (!$ && (!html || typeof html !== "string")) return [];
    const doc = $ || parseHtml(html);
    if (!doc) return extractNodesFromText(html);
    const nodes = [];
    for (const chunk of collectHtmlChunks(doc)) {
        nodes.push(...extractNodesFromText(decodeHtmlEntities(chunk)));
    }
    return nodes;
}

function extractBodyText(html, $) {
    if (!$ && (!html || typeof html !== "string")) return "";
    const doc = $ || parseHtml(html);
    if (!doc) return "";
    try {
        return doc("body").text().trim();
    } catch {
        return "";
    }
}

function isBareNodeList(text) {
    if (!text || typeof text !== "string") return false;
    const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    if (lines.length === 0 || lines.length > 50) return false;
    const single = new RegExp(`^(?:${NODE_SCHEMES}):\\/\\/\\S+$`, "i");
    return lines.every(line => single.test(line));
}

function repairDuplicatePort(text) {
    return text.replace(/^(https?:\/\/[^\/?#]+?):(\d+):\2(?=[\/?#]|$)/i, "$1:$2");
}

function normalizeFragment(fragment) {
    if (!fragment) return "";
    let text = fragment;
    try { text = decodeURIComponent(fragment); } catch { text = fragment; }
    return text.trim();
}

function lowerHost(rest) {
    const at = rest.lastIndexOf("@");
    if (at < 0) return rest;
    return rest.slice(0, at + 1) + rest.slice(at + 1).toLowerCase();
}

function nodeKey(link) {
    const raw = String(link || "").trim();
    const sep = raw.indexOf("://");
    if (sep <= 0) return raw;
    const scheme = raw.slice(0, sep).toLowerCase();
    let rest = raw.slice(sep + 3);
    let fragment = "";
    const hash = rest.indexOf("#");
    if (hash >= 0) {
        fragment = rest.slice(hash + 1);
        rest = rest.slice(0, hash);
    }
    let query = "";
    const mark = rest.indexOf("?");
    if (mark >= 0) {
        query = rest.slice(mark + 1);
        rest = rest.slice(0, mark);
    }
    const params = query
        .split("&")
        .filter(Boolean)
        .map(pair => {
            const index = pair.indexOf("=");
            const key = (index < 0 ? pair : pair.slice(0, index)).toLowerCase();
            const value = index < 0 ? "" : pair.slice(index + 1);
            return [key, value];
        })
        .filter(([key, value]) => !(key === "headertype" && value.toLowerCase() === "none"))
        .sort((a, b) => {
            if (a[0] !== b[0]) return a[0] < b[0] ? -1 : 1;
            if (a[1] === b[1]) return 0;
            return a[1] < b[1] ? -1 : 1;
        })
        .map(([key, value]) => `${key}=${value}`)
        .join("&");
    return `${scheme}://${lowerHost(rest)}${params ? `?${params}` : ""}#${normalizeFragment(fragment)}`;
}

function resolveLink(candidate, base, options, invalid) {
    let url;
    const cleaned = repairDuplicatePort(candidate).replace(URL_TRAILING, "");
    if (!cleaned) return null;
    try {
        url = new URL(cleaned, base);
    } catch {
        if (/^https?:\/\//i.test(cleaned)) invalid.count++;
        return null;
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (url.hostname !== base.hostname) return null;
    url.hash = "";
    const href = url.href;
    if (href === base.href || href === base.href + "/") return null;
    if (url.pathname.endsWith("/")) return href;
    const segment = url.pathname.toLowerCase().split("/").filter(Boolean).pop() || "";
    if (!segment.includes(".")) return href;
    const ext = segment.split(".").pop();
    if (options.extensions.includes(ext)) return href;
    return null;
}

function discoverLinks(html, baseUrl, options, $) {
    const links = [];
    const invalid = { count: 0 };
    let base;
    try { base = new URL(baseUrl); } catch { return { links, invalid: 0 }; }
    const doc = $ || parseHtml(html);
    if (!doc) return { links, invalid: 0 };
    const seen = new Set();
    const push = (candidate) => {
        if (!candidate || links.length >= MAX_LINKS_PER_PAGE) return;
        const resolved = resolveLink(candidate, base, options, invalid);
        if (!resolved || seen.has(resolved)) return;
        seen.add(resolved);
        links.push(resolved);
    };
    doc("a[href], area[href]").each((i, el) => { push(doc(el).attr("href")); });
    const bare = doc("body").text().match(BARE_URL_REGEX);
    if (bare) bare.forEach(push);
    return { links, invalid: invalid.count };
}

module.exports = {
    extractNodesFromText, extractNodesFromHtml, extractBodyText, isBareNodeList, parseHtml, nodeKey, discoverLinks,
};
