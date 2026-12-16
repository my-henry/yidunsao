const axios = require("axios");
const { INTEL_TIMEOUT_MS } = require("../config/constants");
const { intelParseJson, buildIntelTarget, intelDedupeKey } = require("../services/intelligence");
function fofaErrorMessage(raw) {
    const msg = String(raw || "").trim();
    const lower = msg.toLowerCase();
    if (/账号无效|-700/.test(msg)) return "FOFA 账号无效或未激活，请到个人中心确认账号状态";
    if (/key/.test(lower) && /(invalid|error|empty|not|expire|fail)/.test(lower)) {
        return "API Key 无效或已过期，请到 FOFA 个人中心核对";
    }
    if (/point|f点|fcoin|积分|-400/.test(msg)) return "FOFA 点数不足，请充值或降低结果条数";
    if (/size|limit|too large|too many/.test(lower)) return "结果条数超出该账号上限，请调小条数";
    if (/email/.test(lower)) return "该 Key 需要先在 FOFA 绑定邮箱验证";
    return `FOFA 返回错误：${msg || "未知错误"}`;
}
const FOFA_FIELDS = ["host", "ip", "port", "protocol", "domain"];

async function searchFofaTargets(key, query, size) {
    const qbase64 = Buffer.from(query, "utf8").toString("base64");
    const resp = await axios.get("https://fofa.info/api/v1/search/all", {
        timeout: INTEL_TIMEOUT_MS,
        params: { key, qbase64, page: 1, size, fields: FOFA_FIELDS.join(","), r_type: "json" },
        headers: { "User-Agent": "Yidunsao/3.0.1", Accept: "application/json" },
        validateStatus: () => true,
        responseType: "json",
        maxContentLength: 20 * 1024 * 1024,
    });
    if (resp.status === 429) throw new Error("FOFA 请求过于频繁，请稍后再试");
    const body = intelParseJson(resp.data);
    if (!body) throw new Error("FOFA 返回内容无法解析");

    if (body.error) throw new Error(fofaErrorMessage(body.errmsg));

    const rows = Array.isArray(body.results) ? body.results : [];
    const seen = new Set();
    const targets = [];
    for (const row of rows) {
        if (!Array.isArray(row)) continue;
        const target = buildIntelTarget(row[3], row[0] || row[4] || row[1], row[2]);
        if (!target) continue;
        const dedupe = intelDedupeKey(target);
        if (!dedupe || seen.has(dedupe)) continue;
        seen.add(dedupe);
        targets.push(target);
    }
    const total = Number(body.size);
    return {
        total: Number.isFinite(total) ? total : targets.length,
        targets,
        message: String(body.query || ""),
    };
}

module.exports = {
    fofaErrorMessage, FOFA_FIELDS, searchFofaTargets
};
