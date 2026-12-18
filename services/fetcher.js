const axios = require("axios");
const { MAX_CONTENT_LENGTH } = require("../config/constants");
const { httpAgent, httpsAgent, httpsAgentInsecure } = require("../security/network");

const HTML_HEAD = /^<(?:!doctype\s+html|html|head|body|meta|title|div|table|pre|code|a[\s>]|script|ul|ol|section|p[\s>]|span|br|h[1-6][\s>])/i;

async function fetchRaw(url, options, signal) {
    const isHttps = url.startsWith("https://");
    const agent = isHttps ? (options.ignoreSSL ? httpsAgentInsecure : httpsAgent) : httpAgent;
    const resp = await axios.get(url, {
        timeout: options.timeout, httpAgent: agent, httpsAgent: agent,
        maxRedirects: 5, maxContentLength: MAX_CONTENT_LENGTH, maxBodyLength: MAX_CONTENT_LENGTH,
        validateStatus: () => true, signal,
        headers: { "User-Agent": "Mozilla/5.0 (compatible; Yidunsao/3.1.1)" },
        responseType: "text", transformResponse: [(d) => d], decompress: true,
    });
    let body = resp.data;
    if (Buffer.isBuffer(body)) body = body.toString("utf8");
    if (typeof body !== "string") body = JSON.stringify(body);
    if (body.length > MAX_CONTENT_LENGTH) body = body.slice(0, MAX_CONTENT_LENGTH);
    const contentType = String((resp.headers && resp.headers["content-type"]) || "").toLowerCase();
    const finalUrl = (resp.request && resp.request.res && resp.request.res.responseUrl) || url;
    return { body, contentType, status: resp.status, finalUrl };
}

function looksLikeHtml(body, contentType) {
    if (!body || typeof body !== "string") return false;
    const head = body.slice(0, 1024).trimStart().toLowerCase();
    if (!head) return false;
    if (head.startsWith("<?xml")) return false;
    if (HTML_HEAD.test(head)) return true;
    return contentType.includes("html");
}

module.exports = {
    fetchRaw, looksLikeHtml
};
