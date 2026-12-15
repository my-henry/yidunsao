const crypto = require("crypto");
const fs = require("fs");
const fsp = fs.promises;
const path = require("path");
const { subDir, SUB_TTL_MS, SUB_CLEAN_INTERVAL_MS } = require("../config/constants");
const { logInfo, logError } = require("../utils/logger");
const { buildClashConfig } = require("./clash-generator");

function cleanExpiredSubs() {
    const now = Date.now();
    fs.readdir(subDir, (err, files) => {
        if (err) return;
        for (const f of files) {
            const fp = path.join(subDir, f);
            fs.stat(fp, (err2, st) => {
                if (err2) return;
                if (now - st.mtimeMs > SUB_TTL_MS) {
                    fs.unlink(fp, (e) => { if (!e) logInfo(`[清理] 已删除过期订阅文件 ${f}`); });
                }
            });
        }
    });
}

async function saveSubscription(nodes, proto, host) {
    if (!nodes || nodes.length === 0) return { subUrl: null, clashUrl: null };
    const uuid = crypto.randomUUID();
    const base64Content = Buffer.from(nodes.join("\n"), "utf8").toString("base64");
    await fsp.writeFile(path.join(subDir, uuid), base64Content, "utf8");
    const subUrl = `${proto}://${host}/sub/${uuid}`;
    let clashUrl = null;
    try {
        const { text } = await buildClashConfig(nodes);
        clashUrl = text ? `${subUrl}.yaml` : null;
    } catch (err) {
        logError(`[订阅] Clash 配置生成失败: ${err.message}`);
    }
    return { subUrl, clashUrl };
}

function startCleanup() {
    cleanExpiredSubs();
    setInterval(cleanExpiredSubs, SUB_CLEAN_INTERVAL_MS).unref();
}

module.exports = {
    cleanExpiredSubs,
    saveSubscription,
    startCleanup,
};
