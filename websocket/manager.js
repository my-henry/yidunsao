const WebSocket = require("ws");
const { logInfo, logWarn, logError } = require("../utils/logger");

const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || "").split(",").map(s => s.trim()).filter(Boolean);
const sessions = new Map();

function checkOrigin(req) {
    const origin = req.headers.origin;
    if (!origin) return true;
    if (ALLOWED_ORIGINS.includes(origin)) return true;
    try {
        const u = new URL(origin);
        return u.host === req.headers.host;
    } catch { return false; }
}

function sendToSession(sessionId, type, data) {
    const clients = sessions.get(sessionId);
    if (!clients) return;
    const message = JSON.stringify({ type, data });
    clients.forEach(ws => {
        if (ws.readyState === WebSocket.OPEN) ws.send(message);
    });
}

function log(sessionId, message) { sendToSession(sessionId, "log", message); }

const WS_BATCH_MS = 100;
const wsBatches = new Map();

function wsBatchFor(sessionId) {
    let batch = wsBatches.get(sessionId);
    if (!batch) {
        batch = { nodes: [], stats: null, timer: null };
        wsBatches.set(sessionId, batch);
    }
    if (!batch.timer) batch.timer = setTimeout(() => flushWsBatch(sessionId), WS_BATCH_MS);
    return batch;
}

function flushWsBatch(sessionId) {
    const batch = wsBatches.get(sessionId);
    if (!batch) return;
    if (batch.timer) {
        clearTimeout(batch.timer);
        batch.timer = null;
    }
    const nodes = batch.nodes;
    const stats = batch.stats;
    batch.nodes = [];
    batch.stats = null;
    if (nodes.length > 0) sendToSession(sessionId, "nodes", nodes);
    if (stats) sendToSession(sessionId, "stats", stats);
    wsBatches.delete(sessionId);
}

function sendNode(sessionId, node) {
    wsBatchFor(sessionId).nodes.push(node);
}

function sendStats(sessionId, stats) {
    wsBatchFor(sessionId).stats = stats;
}

function attach(server, handlers) {
    const wss = new WebSocket.Server({ server, maxPayload: 1024 * 1024 });

    wss.on("connection", (ws, req) => {
        if (!checkOrigin(req)) {
            logWarn(`[WebSocket] 拒绝非法 Origin: ${req.headers.origin}`);
            ws.close(1008, "Origin not allowed");
            return;
        }
        let sessionId = null;
        try {
            const url = new URL(req.url, `http://${req.headers.host}`);
            sessionId = url.searchParams.get("sessionId");
        } catch {
            ws.close(1008, "Invalid URL");
            return;
        }
        if (!sessionId || !/^[A-Za-z0-9_-]{1,64}$/.test(sessionId)) {
            ws.close(1008, "Invalid sessionId");
            return;
        }
        if (!sessions.has(sessionId)) sessions.set(sessionId, new Set());
        sessions.get(sessionId).add(ws);
        logInfo(`[WebSocket] 会话 ${sessionId} 已连接`);

        ws.on("message", (raw) => {
            try {
                const data = JSON.parse(raw.toString());
                if (data.type === "control") {
                    handlers.onControl(sessionId, data.action);
                }
            } catch (err) {
                logError(`[WebSocket 控制消息解析错误] ${err.message}`);
            }
        });

        ws.on("close", () => {
            const clientSet = sessions.get(sessionId);
            if (clientSet) {
                clientSet.delete(ws);
                if (clientSet.size === 0) {
                    sessions.delete(sessionId);
                    const batch = wsBatches.get(sessionId);
                    if (batch && batch.timer) clearTimeout(batch.timer);
                    wsBatches.delete(sessionId);
                }
                if (handlers.onSessionClosed(sessionId)) {
                    logInfo(`[WebSocket] 会话 ${sessionId} 断开，自动终止扫描`);
                }
            }
            logInfo(`[WebSocket] 会话 ${sessionId} 已断开`);
        });
    });

    return wss;
}

module.exports = {
    attach,
    sendToSession,
    log,
    flushWsBatch,
    sendNode,
    sendStats,
};
