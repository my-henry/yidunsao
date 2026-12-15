const fs = require("fs");
const fsp = fs.promises;
const path = require("path");
const { subDir } = require("../config/constants");
const { subLimiter } = require("../security/rate-limit");
const { buildClashConfig } = require("../services/clash-generator");
const { logInfo, logError } = require("../utils/logger");

module.exports = function registerSubscriptionRoutes(app) {
    app.get("/sub/:fileId", subLimiter, async (req, res) => {
        const fileId = req.params.fileId;
        const asClash = /\.ya?ml$/i.test(fileId);
        const subId = asClash ? fileId.replace(/\.ya?ml$/i, "") : fileId;
        if (!/^[a-f0-9-]{36}$/i.test(subId)) return res.status(400).send("Invalid subscription id");
        const filePath = path.join(subDir, subId);
        if (!filePath.startsWith(subDir + path.sep)) return res.status(400).send("Invalid path");
        try {
            const content = await fsp.readFile(filePath, "utf8");
            if (!asClash) {
                res.setHeader("Content-Type", "text/plain; charset=utf-8");
                res.setHeader("Cache-Control", "no-store");
                return res.send(content);
            }

            const links = Buffer.from(content, "base64").toString("utf8")
                .split("\n").map(line => line.trim()).filter(Boolean);
            const { text, skipped } = await buildClashConfig(links);
            if (!text) return res.status(404).send("No convertible node in this subscription");
            if (skipped.size > 0) {
                const detail = [...skipped].map(([reason, n]) => `${reason}×${n}`).join("、");
                logInfo(`[订阅] ${subId} 生成 Clash 配置时跳过 ${[...skipped.values()].reduce((a, b) => a + b, 0)} 个节点：${detail}`);
            }
            res.setHeader("Content-Type", "text/yaml; charset=utf-8");
            res.setHeader("Cache-Control", "no-store");
            res.send(text);
        } catch (err) {
            if (err.code === "ENOENT") return res.status(404).send("Subscription not found");
            logError(`[订阅] 读取失败 ${fileId}: ${err.message}`);
            res.status(500).send("Subscription read error");
        }
    });
};
