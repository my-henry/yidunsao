const multer = require("multer");
const fs = require("fs");
const fsp = fs.promises;
const { uploadDir, MAX_URLS_PER_TASK } = require("../config/constants");
const { normalizeUrl } = require("../utils/url");
const { logError } = require("../utils/logger");
const { scanLimiter } = require("../security/rate-limit");
const { taskStatus, executeScan } = require("../services/scanner");

const upload = multer({
    dest: uploadDir,
    limits: { fileSize: 10 * 1024 * 1024, files: 1 },
});

module.exports = function registerScanRoutes(app) {
    app.post("/scan", scanLimiter, upload.single("file"), async (req, res) => {
        const sessionId = req.query.sessionId;
        const cleanTempFile = () => {
            if (req.file && req.file.path) {
                fs.unlink(req.file.path, (err) => { if (err) logError(`清理临时文件失败: ${err.message}`); });
            }
        };
        if (!sessionId || !/^[A-Za-z0-9_-]{1,64}$/.test(sessionId)) {
            cleanTempFile();
            return res.status(400).json({ error: "Missing or invalid sessionId" });
        }
        if (!req.file) return res.status(400).json({ error: "Missing file" });
        const modes = ["subscription", "html", "traverse"].filter(key => req.body[key] === "true");
        if (modes.length === 0) {
            cleanTempFile();
            return res.status(400).json({ error: "请至少选择一种扫描模式" });
        }
        if (req.body.traverse === "true" && req.body.html !== "true") {
            cleanTempFile();
            return res.status(400).json({ error: "遍历扫描需要同时启用 HTML 提取" });
        }
        if (taskStatus.has(sessionId)) {
            cleanTempFile();
            return res.status(409).json({ error: "该会话已有扫描任务在进行" });
        }

        try {
            const rawUrls = (await fsp.readFile(req.file.path, "utf8")).split(/\r?\n/).map(normalizeUrl).filter(Boolean);
            cleanTempFile();
            if (rawUrls.length === 0) return res.status(400).json({ error: "文件中没有有效的 URL" });
            if (rawUrls.length > MAX_URLS_PER_TASK) return res.status(400).json({ error: `URL 数量超过上限 (${MAX_URLS_PER_TASK})` });

            const proto = req.headers["x-forwarded-proto"] || req.protocol || "http";
            const result = await executeScan({
                sessionId,
                urls: rawUrls,
                body: req.body,
                proto,
                host: req.get("host"),
            });
            res.json({ success: true, subUrl: result.subUrl, clashUrl: result.clashUrl });
        } catch (err) {
            cleanTempFile();
            logError(`[错误] ${err.message}`);
            if (err.message === "扫描已被终止") return res.status(200).json({ success: false, error: "扫描已被用户终止" });
            res.status(500).json({ error: err.message || "内部错误" });
        }
    });
};
