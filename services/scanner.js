const cheerio = require("cheerio");
const {
    MAX_CONCURRENCY, MAX_TIMEOUT, MAX_WALK_DEPTH, MIN_TIMEOUT,
    MAX_WALK_VISITED, MAX_LINKS_PER_PAGE,
} = require("../config/constants");
const { fetchUrl } = require("./fetcher");
const { extractNodes } = require("./extractor");
const { saveSubscription } = require("./subscription");
const { logError } = require("../utils/logger");
const { log, sendNode, sendStats, flushWsBatch } = require("../websocket/manager");

const taskStatus = new Map();
const COMMON_FILES = [
    "sub.txt", "nodes.txt", "proxy.txt", "config.json", "config.yaml",
    "clash.yaml", "clash.yml", "sing-box.json", "sb.json",
    "subscription.txt", "share.txt", "proxy.json", "proxies.txt",
    "robots.txt", "sitemap.xml"
];

async function scanFileProbe(baseUrl, options, signal, stats = null) {
    const result = [];
    const root = baseUrl.replace(/\/$/, "");
    for (const file of COMMON_FILES) {
        try {
            const url = root + "/" + file;
            const content = await fetchUrl(url, options, signal);
            result.push(...extractNodes(content, stats));
        } catch (err) {
            if (err.name === "AbortError" || err.code === "ERR_CANCELED") throw err;
        }
    }
    return [...new Set(result)];
}

async function scanSubscription(url, options, signal, stats = null) {
    try {
        const content = await fetchUrl(url, options, signal);
        return extractNodes(content, stats);
    } catch (err) {
        if (err.name === "AbortError" || err.code === "ERR_CANCELED") throw err;
        return [];
    }
}

async function scanHtml(url, options, signal, stats = null) {
    try {
        const html = await fetchUrl(url, options, signal);
        return extractNodes(html, stats);
    } catch (err) {
        if (err.name === "AbortError" || err.code === "ERR_CANCELED") throw err;
        return [];
    }
}

async function walk(currentUrl, depth, options, result, visited, signal, stats = null) {
    if (depth < 0) return;
    if (visited.has(currentUrl)) return;
    if (visited.size >= MAX_WALK_VISITED) return;
    visited.add(currentUrl);
    let html;
    try {
        html = await fetchUrl(currentUrl, options, signal);
    } catch (err) {
        if (err.name === "AbortError" || err.code === "ERR_CANCELED") throw err;
        return;
    }
    let $;
    try { $ = cheerio.load(html); } catch { return; }
    const links = [];
    $("a").each((i, el) => {
        const href = $(el).attr("href");
        if (href && links.length < MAX_LINKS_PER_PAGE) links.push(href);
    });
    for (const href of links) {
        try {
            const nextUrl = new URL(href, currentUrl).href;
            const cleanPath = nextUrl.split("?")[0].split("#")[0];
            const ext = cleanPath.split(".").pop().toLowerCase();
            if (options.extensions.includes(ext)) {
                try {
                    const content = await fetchUrl(nextUrl, options, signal);
                    result.push(...extractNodes(content, stats));
                } catch (err) {
                    if (err.name === "AbortError" || err.code === "ERR_CANCELED") throw err;
                }
            }
            if (href.endsWith("/")) {
                await walk(nextUrl, depth - 1, options, result, visited, signal, stats);
            }
        } catch (err) {
            if (err.name === "AbortError" || err.code === "ERR_CANCELED") throw err;
        }
    }
}

async function scanTraverse(url, options, signal, stats = null) {
    const result = [];
    await walk(url, options.depth, options, result, new Set(), signal, stats);
    return [...new Set(result)];
}

function createLimiter(concurrency) {
    const queue = [];
    let active = 0;
    const runNext = () => {
        while (active < concurrency && queue.length > 0) {
            const { fn, resolve, reject } = queue.shift();
            active++;
            Promise.resolve().then(fn).then(resolve, reject).finally(() => {
                active--; runNext();
            });
        }
    };
    return (fn) => new Promise((resolve, reject) => {
        queue.push({ fn, resolve, reject }); runNext();
    });
}

async function executeScan({ sessionId, urls, body, proto, host }) {
    const toInt = (v, fallback) => {
        const n = Number.parseInt(v, 10);
        return Number.isFinite(n) ? n : fallback;
    };
    const clamp = (n, min, max) => Math.min(Math.max(n, min), max);

    const options = {
        timeout: clamp(toInt(body.timeout, 10000), MIN_TIMEOUT, MAX_TIMEOUT),
        ignoreSSL: body.ignoreSSL === "true",
        depth: clamp(toInt(body.depth, 3), 0, MAX_WALK_DEPTH),
        extensions: String(body.extensions || "").split(",").map(v => v.trim().toLowerCase().replace(/^\./, "")).filter(v => /^[a-z0-9]{1,10}$/.test(v)).slice(0, 50),
    };
    const concurrency = clamp(toInt(body.concurrency, 10), 1, MAX_CONCURRENCY);
    const limit = createLimiter(concurrency);

    const allNodes = new Set();
    const skipped = new Map();
    const skippedTotal = () => [...skipped.values()].reduce((a, b) => a + b, 0);
    let scanned = 0, success = 0, failed = 0;
    let duplicates = 0;
    const abortController = new AbortController();
    const signal = abortController.signal;
    taskStatus.set(sessionId, { status: "running", abortController });

    const scanUrl = async (url) => {
        const status = taskStatus.get(sessionId);
        if (!status || status.status === "terminated") throw new Error("扫描已被终止");
        while (status.status === "paused") {
            await new Promise(r => setTimeout(r, 200));
            const s2 = taskStatus.get(sessionId);
            if (!s2 || s2.status === "terminated") throw new Error("扫描已被终止");
        }
        log(sessionId, `[开始] ${url}`);
        let hitForUrl = 0;
        let addedForUrl = 0;
        const urlSkipped = new Map();
        try {
            const addNodes = (nodes) => {
                nodes.forEach(node => {
                    hitForUrl++;
                    if (allNodes.has(node)) {
                        duplicates++;
                        return;
                    }
                    allNodes.add(node);
                    addedForUrl++;
                    sendNode(sessionId, node);
                });
            };
            if (body.fileProbe === "true") addNodes(await scanFileProbe(url, options, signal, urlSkipped));
            if (body.subscription === "true") addNodes(await scanSubscription(url, options, signal, urlSkipped));
            if (body.html === "true") addNodes(await scanHtml(url, options, signal, urlSkipped));
            if (body.traverse === "true") addNodes(await scanTraverse(url, options, signal, urlSkipped));
            if (urlSkipped.size > 0) {
                for (const [reason, n] of urlSkipped) skipped.set(reason, (skipped.get(reason) || 0) + n);
                const total = [...urlSkipped.values()].reduce((a, b) => a + b, 0);
                const detail = [...urlSkipped].map(([k, v]) => `${k}×${v}`).join("、");
                log(sessionId, `[跳过] ${url} 有 ${total} 个节点暂不支持：${detail}`);
            }
            scanned++;
            if (hitForUrl > 0) {
                success++;
                const dupForUrl = hitForUrl - addedForUrl;
                log(sessionId, dupForUrl > 0
                    ? `[完成] ${url} 命中 ${hitForUrl} 个节点，新增 ${addedForUrl} 个（${dupForUrl} 个重复已忽略）`
                    : `[完成] ${url} 新增 ${addedForUrl} 个节点`);
            } else {
                failed++;
                log(sessionId, `[无结果] ${url} 未提取到节点`);
            }
            sendStats(sessionId, { scanned, success, failed, nodes: allNodes.size, duplicates, skipped: skippedTotal() });
        } catch (err) {
            if (err.name === "AbortError" || err.code === "ERR_CANCELED" || err.message === "扫描已被终止") throw err;
            scanned++; failed++;
            sendStats(sessionId, { scanned, success, failed, nodes: allNodes.size, duplicates, skipped: skippedTotal() });
            log(sessionId, `[失败] ${url} ${err.message}`);
        }
    };

    try {
        await Promise.all(urls.map(url => limit(() => scanUrl(url))));
    } catch (err) {
        if (err.name === "AbortError" || err.code === "ERR_CANCELED" || err.message === "扫描已被终止") {
            log(sessionId, "[系统] 扫描因用户操作而终止");
        } else {
            throw err;
        }
    } finally {
        taskStatus.delete(sessionId);
    }

    const { subUrl, clashUrl } = await saveSubscription([...allNodes], proto, host);
    flushWsBatch(sessionId);
    return { subUrl, clashUrl, skipped: Object.fromEntries(skipped) };
}

function handleControl(sessionId, action) {
    const status = taskStatus.get(sessionId);
    if (!status) return;
    if (action === "pause") {
        status.status = "paused";
        log(sessionId, "[控制] 已暂停扫描");
    } else if (action === "resume") {
        status.status = "running";
        log(sessionId, "[控制] 已恢复扫描");
    } else if (action === "stop") {
        status.status = "terminated";
        if (status.abortController) status.abortController.abort();
        log(sessionId, "[控制] 扫描已终止");
    }
}

function terminateTask(sessionId) {
    const status = taskStatus.get(sessionId);
    if (status && status.status !== "terminated") {
        status.status = "terminated";
        if (status.abortController) status.abortController.abort();
        return true;
    }
    return false;
}

module.exports = {
    COMMON_FILES, scanFileProbe, scanSubscription, scanHtml, walk, scanTraverse, createLimiter,
    taskStatus, executeScan, handleControl, terminateTask,
};

