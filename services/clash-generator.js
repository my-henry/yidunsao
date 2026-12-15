const fs = require("fs");
const fsp = fs.promises;
const path = require("path");
const yaml = require("js-yaml");
const { toStr } = require("../utils/encoding");
const { noteSkip } = require("../utils/stats");
const { linkToClashProxy } = require("../protocols/link-parser");

const CLASH_TEMPLATE_FILE = path.join(__dirname, "..", "clash-template.yaml");
const TEMPLATE_NODE_MARKER = "__NODES__";
function uniqueProxyName(raw, used) {
    const base = toStr(raw).replace(/[\r\n\t]+/g, " ").trim().slice(0, 48) || "节点";
    let name = base;
    for (let i = 2; used.has(name); i++) name = `${base} (${i})`;
    used.add(name);
    return name;
}

function buildClashProxies(links, reserved, skipped) {
    const used = new Set(reserved);
    const proxies = [];
    for (const link of links) {
        let parsed = null;
        try { parsed = linkToClashProxy(link); } catch { parsed = null; }
        if (!parsed || !parsed.proxy) {
            noteSkip(skipped, `clash:${toStr(link).split("://")[0] || "unknown"}`);
            continue;
        }
        proxies.push({ name: uniqueProxyName(parsed.name, used), ...parsed.proxy });
    }
    return proxies;
}

let clashTemplate = null;

async function loadClashTemplate() {
    if (clashTemplate) return clashTemplate;
    const doc = yaml.load(await fsp.readFile(CLASH_TEMPLATE_FILE, "utf8"));
    if (!doc || typeof doc !== "object" || !Array.isArray(doc.proxies)) {
        throw new Error("clash-template.yaml 缺少 proxies 列表");
    }
    clashTemplate = doc;
    return doc;
}

function injectClashNodes(template, proxies) {
    const config = structuredClone(template);
    const names = proxies.map(p => p.name);
    config.proxies = config.proxies
        .filter(p => p && toStr(p.name) !== TEMPLATE_NODE_MARKER)
        .concat(proxies);
    for (const group of config["proxy-groups"] || []) {
        if (!Array.isArray(group.proxies)) continue;
        group.proxies = group.proxies.flatMap(item =>
            toStr(item) === TEMPLATE_NODE_MARKER ? names : [item]);
    }
    return config;
}

async function buildClashConfig(links) {
    const template = await loadClashTemplate();
    const reserved = [
        ...(template.proxies || []).map(p => toStr(p.name)),
        ...(template["proxy-groups"] || []).map(g => toStr(g.name)),
    ].filter(name => name && name !== TEMPLATE_NODE_MARKER);

    const skipped = new Map();
    const proxies = buildClashProxies(links, reserved, skipped);
    if (proxies.length === 0) return { text: null, skipped };
    const text = yaml.dump(injectClashNodes(template, proxies), {
        lineWidth: -1,
        noRefs: true,
        sortKeys: false,
    });
    return { text, skipped };
}

module.exports = {
    CLASH_TEMPLATE_FILE, TEMPLATE_NODE_MARKER, uniqueProxyName, buildClashProxies, loadClashTemplate, injectClashNodes, buildClashConfig
};
