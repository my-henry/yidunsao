const {
    MAX_CONCURRENCY, MAX_TIMEOUT, MAX_WALK_DEPTH, MIN_TIMEOUT, MAX_WALK_VISITED,
    MIN_RETRY_COUNT, MAX_RETRY_COUNT, MIN_RETRY_DELAY, MAX_RETRY_DELAY,
} = require("../config/constants");
const { fetchRaw, looksLikeHtml } = require("./fetcher");
const { extractNodesFromText, extractNodesFromHtml, extractBodyText, isBareNodeList, parseHtml, nodeKey, discoverLinks } = require("./extractor");
const { saveSubscription } = require("./subscription");
const { log, sendNode, sendStats, flushWsBatch } = require("../websocket/manager");

const taskStatus = new Map();
const DEFAULT_EXTENSIONS = ["txt", "json", "yaml", "yml"];

function parseExtensions(value) {
    const list = String(value || "")
        .split(",")
        .map(v => v.trim().toLowerCase().replace(/^\./, ""))
        .map(v => (v === "yam" ? "yml" : v))
        .filter(v => /^[a-z0-9]{1,10}$/.test(v));
    if (list.length === 0) return DEFAULT_EXTENSIONS.slice();
    return [...new Set(list)].slice(0, 50);
}

const PAGE_EXTENSIONS = new Set(["html", "htm", "php", "asp", "aspx", "jsp", "do", "action"]);

function hasFileExtension(target) {
    try {
        const segment = new URL(target).pathname.toLowerCase().split("/").filter(Boolean).pop() || "";
        if (!segment.includes(".")) return false;
        return !PAGE_EXTENSIONS.has(segment.split(".").pop());
    } catch {
        return false;
    }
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

function isTimeoutError(err) {
    if (!err) return false;
    return err.code === "ECONNABORTED"
        || err.code === "ETIMEDOUT"
        || err.code === "ESOCKETTIMEDOUT"
        || /timeout/i.test(String(err.message || ""));
}

function waitDelay(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

async function executeScan({ sessionId, urls, body, proto, host }) {
    const toInt = (v, fallback) => {
        const n = Number.parseInt(v, 10);
        return Number.isFinite(n) ? n : fallback;
    };
    const clamp = (n, min, max) => Math.min(Math.max(n, min), max);

    const pageMode = body.html === "true";
    const modes = {
        data: body.subscription === "true",
        page: pageMode,
        crawl: pageMode && body.traverse === "true",
    };
    const options = {
        timeout: clamp(toInt(body.timeout, 10000), MIN_TIMEOUT, MAX_TIMEOUT),
        ignoreSSL: body.ignoreSSL === "true",
        depth: clamp(toInt(body.depth, 3), 0, MAX_WALK_DEPTH),
        extensions: parseExtensions(body.extensions),
        dedupe: body.dedupe === "true",
        retry: body.retry === "true",
        retryCount: clamp(toInt(body.retryCount, 2), MIN_RETRY_COUNT, MAX_RETRY_COUNT),
        retryDelay: clamp(toInt(body.retryDelay, 1000), MIN_RETRY_DELAY, MAX_RETRY_DELAY),
    };
    const concurrency = clamp(toInt(body.concurrency, 10), 1, MAX_CONCURRENCY);
    const limit = createLimiter(concurrency);

    const collected = [];
    const seenNodes = options.dedupe ? new Set() : null;
    let scanned = 0, success = 0, failed = 0, duplicates = 0;
    const abortController = new AbortController();
    const signal = abortController.signal;
    taskStatus.set(sessionId, { status: "running", abortController });

    const fetchTarget = async (target) => {
        const maxAttempts = options.retry ? options.retryCount : 0;
        let attempt = 0;
        for (;;) {
            try {
                const resp = await fetchRaw(target, options, signal);
                if (attempt > 0) log(sessionId, `[重试] ${target} 第 ${attempt} 次重试成功`);
                return resp;
            } catch (err) {
                if (err.name === "AbortError" || err.code === "ERR_CANCELED") throw err;
                if (!isTimeoutError(err) || attempt >= maxAttempts) throw err;
                attempt++;
                log(sessionId, `[重试] ${target} 第 ${attempt}/${maxAttempts} 次，等待 ${options.retryDelay}ms`);
                await waitDelay(options.retryDelay);
                if (signal.aborted) {
                    const abortErr = new Error("扫描已被终止");
                    abortErr.name = "AbortError";
                    throw abortErr;
                }
            }
        }
    };

    const scanTarget = async (entry) => {
        const status = taskStatus.get(sessionId);
        if (!status || status.status === "terminated") throw new Error("扫描已被终止");
        while (status.status === "paused") {
            await new Promise(r => setTimeout(r, 200));
            const s2 = taskStatus.get(sessionId);
            if (!s2 || s2.status === "terminated") throw new Error("扫描已被终止");
        }
        log(sessionId, `[开始] ${entry}`);

        let hit = 0, added = 0, discovered = 0;
        const visited = new Set();

        const add = (nodes) => {
            for (const node of nodes) {
                hit++;
                const key = options.dedupe ? nodeKey(node) : node;
                if (seenNodes) {
                    if (seenNodes.has(key)) {
                        duplicates++;
                        continue;
                    }
                    seenNodes.add(key);
                }
                collected.push(node);
                added++;
                sendNode(sessionId, node);
            }
        };

        const visit = async (target, depth, isEntry) => {
            if (visited.has(target) || visited.size >= MAX_WALK_VISITED) return;
            visited.add(target);
            let resp;
            try {
                resp = await fetchTarget(target);
            } catch (err) {
                if (err.name === "AbortError" || err.code === "ERR_CANCELED") throw err;
                log(sessionId, `[失败] ${target} ${err.message}`);
                return;
            }
            const html = looksLikeHtml(resp.body, resp.contentType);
            const doc = parseHtml(resp.body);
            const bareText = html ? extractBodyText(resp.body, doc) : "";
            const dataLike = !html || isBareNodeList(bareText);
            const dataAllowed = dataLike && (modes.data || !isEntry || hasFileExtension(target));
            const dataNodes = dataAllowed ? extractNodesFromText(html ? bareText : resp.body) : [];
            if (isEntry && dataNodes.length > 0) {
                add(dataNodes);
                return;
            }
            if (!isEntry) add(dataNodes);
            if (!html) return;
            if (modes.page || !isEntry) {
                const known = new Set(dataNodes.map(nodeKey));
                const pageNodes = [...new Set(extractNodesFromHtml(resp.body, doc))]
                    .filter(node => !known.has(nodeKey(node)));
                if (pageNodes.length > 0) {
                    add(pageNodes);
                    if (!isEntry) log(sessionId, `[补充] ${target} 页面解析新增 ${pageNodes.length} 个节点`);
                }
            } else {
                log(sessionId, `[跳过] ${target} 未启用 HTML 提取`);
                return;
            }
            if (!modes.crawl || depth <= 0) return;
            const { links, invalid } = discoverLinks(resp.body, target, options, doc);
            discovered += links.length;
            if (invalid > 0) log(sessionId, `[跳过] ${target} 有 ${invalid} 个无效链接`);
            if (links.length > 0) log(sessionId, `[发现] ${target} 可跟进 ${links.length} 个链接`);
            for (const link of links) {
                if (visited.size >= MAX_WALK_VISITED) break;
                await visit(link, depth - 1, false);
            }
        };

        try {
            await visit(entry, options.depth, true);
            scanned++;
            if (hit > 0) {
                success++;
                const dupForUrl = hit - added;
                log(sessionId, dupForUrl > 0
                    ? `[完成] ${entry} 命中 ${hit} 个节点，新增 ${added} 个（${dupForUrl} 个重复已忽略）`
                    : `[完成] ${entry} 新增 ${added} 个节点`);
            } else {
                failed++;
                log(sessionId, discovered > 0
                    ? `[无结果] ${entry} 本页无节点，可跟进 ${discovered} 个链接`
                    : `[无结果] ${entry} 未提取到节点`);
            }
            sendStats(sessionId, { scanned, success, failed, nodes: collected.length, duplicates });
        } catch (err) {
            if (err.name === "AbortError" || err.code === "ERR_CANCELED" || err.message === "扫描已被终止") throw err;
            scanned++; failed++;
            sendStats(sessionId, { scanned, success, failed, nodes: collected.length, duplicates });
            log(sessionId, `[失败] ${entry} ${err.message}`);
        }
    };

    try {
        await Promise.all(urls.map(url => limit(() => scanTarget(url))));
    } catch (err) {
        if (err.name === "AbortError" || err.code === "ERR_CANCELED" || err.message === "扫描已被终止") {
            log(sessionId, "[系统] 扫描因用户操作而终止");
        } else {
            throw err;
        }
    } finally {
        taskStatus.delete(sessionId);
    }

    const { subUrl, clashUrl } = await saveSubscription(collected, proto, host);
    flushWsBatch(sessionId);
    return { subUrl, clashUrl };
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
    executeScan, handleControl, terminateTask, taskStatus,
};
