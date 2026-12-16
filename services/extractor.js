const yaml = require("js-yaml");
const { tryBase64Decode } = require("../utils/encoding");
const { logWarn } = require("../utils/logger");
const { clashNodeToLink } = require("../protocols/link-builder");
const NODE_SCHEMES = "ss|ssr|vmess|vless|trojan|hysteria2|hy2|tuic|anytls";
const NODE_REGEX = new RegExp(`(?:${NODE_SCHEMES}):\\/\\/[^\\s"'<>\\\\]+`, "gi");
const TRAILING_JUNK = /[)\]}>;,;，、。！？：；]+$/;
const HTML_ENTITIES = { "&amp;": "&", "&#38;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&apos;": "'" };

function decodeHtmlEntities(text) {
    return text.replace(/&(?:amp|#38|lt|gt|quot|#39|apos);/g, (entity) => HTML_ENTITIES[entity]);
}

function looksLikeNode(link) {
    const sep = link.indexOf("://");
    if (sep <= 0) return false;
    const scheme = link.slice(0, sep).toLowerCase();
    const rest = link.slice(sep + 3);
    if (rest.length < 5) return false;
    const head = rest.split("#")[0].split("?")[0];

    if (scheme === "vmess") {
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

function extractNodesFromLinks(text = "") {
    if (!text || typeof text !== "string") return [];
    const matches = text.match(NODE_REGEX);
    if (!matches) return [];
    const nodes = new Set();
    for (let node of matches) {
        node = node.trim();
        const cut = node.search(/[，、。！？；：]/);
        if (cut > 0) node = node.slice(0, cut);
        node = decodeHtmlEntities(node);
        node = node.replace(TRAILING_JUNK, "");
        if (node.length < 10 || node.length > 4096) continue;
        if (!looksLikeNode(node)) continue;
        nodes.add(node);
    }
    return [...nodes];
}

function isClashYaml(text) {
    if (!text || typeof text !== "string") return false;
    const hasProxies = /proxies\s*:/i.test(text);
    const hasProxyKeywords = /(?:name|type|server|port)\s*:/i.test(text);
    const likelyHasNodes = /type\s*:\s*(?:ss|vmess|vless|trojan|hysteria2?|tuic|anytls)/i.test(text);
    return hasProxies && (likelyHasNodes || hasProxyKeywords);
}
function extractNodesFromClashYaml(text, stats = null) {
    const result = [];
    try {
        const doc = yaml.load(text);
        if (!doc || typeof doc !== "object") return result;
        const proxies = doc.proxies;
        if (!Array.isArray(proxies)) return result;
        for (const proxy of proxies) {
            const link = clashNodeToLink(proxy, stats);
            if (link) result.push(link);
        }
    } catch (e) {
        logWarn(`Clash YAML 解析失败: ${e.message}`);
    }
    return result;
}

function extractNodes(text = "", stats = null) {
    if (!text || typeof text !== "string") return [];
    if (isClashYaml(text)) {
        const yamlNodes = extractNodesFromClashYaml(text, stats);
        if (yamlNodes.length > 0) {
            const linkNodes = extractNodesFromLinks(text);
            return [...new Set([...yamlNodes, ...linkNodes])];
        }
    }
    return extractNodesFromLinks(text);
}

module.exports = {
    NODE_SCHEMES, NODE_REGEX, TRAILING_JUNK, looksLikeNode, extractNodesFromLinks, isClashYaml, extractNodesFromClashYaml, extractNodes
};
