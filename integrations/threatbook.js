const axios = require("axios");
const { INTEL_TIMEOUT_MS, INTEL_THREATBOOK_PAGE_SIZE, INTEL_THREATBOOK_MAX_PAGES } = require("../config/constants");
const { intelParseJson, buildIntelTarget, intelDedupeKey } = require("../services/intelligence");
function threatbookErrorMessage(code, verbose) {
    const msg = String(verbose || "").trim();
    if (code === -1) {
        if (/Invalid Access IP/i.test(msg)) return `访问 IP 未绑定：请在微步「我的 KEY」中绑定当前公网出口 IP（${msg}）`;
        if (/Invalid API Key/i.test(msg)) return "API Key 无效，请到微步「我的 KEY」核对";
        if (/Expired/i.test(msg)) return "API Key 已过期，请续期后再用";
        if (/No Access/i.test(msg)) return "当前 Key 没有资产测绘接口权限，请先申请授权";
        if (/Invalid Parameter/i.test(msg)) return `查询参数不合规：${msg}`;
        return `微步在线返回错误：${msg || "请求被拒绝"}`;
    }
    if (code === -4) return "请求过于频繁或额度已用尽，请稍后再试";
    if (code === -3) return `缺少必填参数：${msg || "请检查查询语句"}`;
    if (code === -5) return "微步在线服务暂时不可用，请稍后重试";
    return `微步在线返回错误（${code}）：${msg || "未知错误"}`;
}
async function searchThreatbookTargets(key, syntax, size) {
    const pageSize = Math.min(INTEL_THREATBOOK_PAGE_SIZE, size);
    const maxPages = Math.min(INTEL_THREATBOOK_MAX_PAGES, Math.ceil(size / pageSize));
    const seen = new Set();
    const targets = [];
    let totalCount = 0;
    let message = "";

    for (let page = 1; page <= maxPages && targets.length < size; page++) {
        const resp = await axios.post(
            "https://api.threatbook.cn/v3/internet_assets/query",
            { apikey: key, syntax, page, size: pageSize },
            {
                timeout: INTEL_TIMEOUT_MS,
                headers: { "Content-Type": "application/json", Accept: "application/json" },
                validateStatus: () => true,
                responseType: "json",
                maxContentLength: 20 * 1024 * 1024,
            }
        );
        const body = intelParseJson(resp.data);
        if (!body) throw new Error("微步在线返回内容无法解析");

        const code = Number(body.response_code);
        if (!Number.isFinite(code)) throw new Error("微步在线返回内容无法解析");
        if (code === 2) break;
        if (code !== 0 && code !== 1) throw new Error(threatbookErrorMessage(code, body.verbose_msg));

        const payload = body.data && typeof body.data === "object" ? body.data : {};
        const hit = Number(payload.total_count);
        if (Number.isFinite(hit) && hit > 0) totalCount = hit;
        if (payload.message) message = String(payload.message);

        const items = Array.isArray(payload.data) ? payload.data : [];
        for (const item of items) {
            if (!item || typeof item !== "object") continue;
            const ipInfo = item.ip && typeof item.ip === "object" ? item.ip : {};
            const domainInfo = item.domain && typeof item.domain === "object" ? item.domain : {};
            const host = item.host || domainInfo.domain || ipInfo.ip;
            const scheme = item.tunnel === "ssl" ? "https" : String(item.protocol || "");
            const target = buildIntelTarget(scheme, host, item.port);
            if (!target) continue;
            const dedupe = intelDedupeKey(target);
            if (!dedupe || seen.has(dedupe)) continue;
            seen.add(dedupe);
            targets.push(target);
            if (targets.length >= size) break;
        }

        if (items.length < pageSize) break;
        if (totalCount > 0 && page * pageSize >= totalCount) break;
    }

    return { total: totalCount || targets.length, targets, message };
}

module.exports = {
    threatbookErrorMessage, searchThreatbookTargets
};
