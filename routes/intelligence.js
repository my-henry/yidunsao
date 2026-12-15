const {
    INTEL_DEFAULT_SIZE, INTEL_MAX_TARGETS,
    INTEL_THREATBOOK_PAGE_SIZE, INTEL_THREATBOOK_MAX_PAGES,
} = require("../config/constants");
const { scanLimiter } = require("../security/rate-limit");
const { searchFofaTargets } = require("../integrations/fofa");
const { searchThreatbookTargets } = require("../integrations/threatbook");
const { logInfo, logWarn } = require("../utils/logger");

module.exports = function registerIntelligenceRoutes(app) {
    app.post("/api/targets/search", scanLimiter, async (req, res) => {
        const body = req.body && typeof req.body === "object" ? req.body : {};
        const provider = String(body.provider || "").trim().toLowerCase();
        const key = String(body.key || "").trim();
        const query = String(body.query || "").trim();
        const parsedSize = Number.parseInt(String(body.size == null ? "" : body.size), 10);
        const providerMax = provider === "fofa" ? 10000 : INTEL_THREATBOOK_PAGE_SIZE * INTEL_THREATBOOK_MAX_PAGES;
        const size = Math.min(
            Math.max(Number.isFinite(parsedSize) ? parsedSize : INTEL_DEFAULT_SIZE, 1),
            Math.min(providerMax, INTEL_MAX_TARGETS)
        );

        if (provider !== "fofa" && provider !== "threatbook") {
            return res.status(400).json({ error: "不支持的检索来源" });
        }
        if (!key) return res.status(400).json({ error: "请填写 API Key" });
        if (!query) return res.status(400).json({ error: "请填写搜索语句" });
        if (key.length > 512) return res.status(400).json({ error: "API Key 过长" });
        if (query.length > 2048) return res.status(400).json({ error: "搜索语句过长" });

        try {
            const result = provider === "fofa"
                ? await searchFofaTargets(key, query, size)
                : await searchThreatbookTargets(key, query, size);
            logInfo(`[检索] ${provider} 命中 ${result.total} 条，可用目标 ${result.targets.length} 个`);
            res.json({
                provider,
                total: result.total,
                returned: result.targets.length,
                message: result.message || "",
                targets: result.targets,
            });
        } catch (err) {
            if (err.isAxiosError) {
                const detail = err.code === "ECONNABORTED"
                    ? "请求超时，请检查网络后重试"
                    : `网络请求失败（${err.code || err.message}）`;
                logWarn(`[检索] ${provider} 请求异常: ${err.code || err.message}`);
                return res.status(502).json({ error: detail });
            }
            logWarn(`[检索] ${provider} 失败: ${err.message}`);
            res.status(502).json({ error: err.message || "检索失败" });
        }
    });
};
