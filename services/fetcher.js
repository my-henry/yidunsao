const axios = require("axios");
const { MAX_CONTENT_LENGTH } = require("../config/constants");
const { httpAgent, httpsAgent, httpsAgentInsecure } = require("../security/network");
const { isLikelyBase64, tryBase64Decode } = require("../utils/encoding");
async function fetchUrl(url, options, signal) {
    const isHttps = url.startsWith("https://");
    const agent = isHttps ? (options.ignoreSSL ? httpsAgentInsecure : httpsAgent) : httpAgent;
    const resp = await axios.get(url, {
        timeout: options.timeout, httpAgent: agent, httpsAgent: agent,
        maxRedirects: 5, maxContentLength: MAX_CONTENT_LENGTH, maxBodyLength: MAX_CONTENT_LENGTH,
        validateStatus: () => true, signal,
        headers: { "User-Agent": "Mozilla/5.0 (compatible; Yidunsao/3.0.1)" },
        responseType: "text", transformResponse: [(d) => d], decompress: true,
    });
    let data = resp.data;
    if (Buffer.isBuffer(data)) data = data.toString("utf8");
    if (typeof data !== "string") data = JSON.stringify(data);
    if (data.length > MAX_CONTENT_LENGTH) data = data.slice(0, MAX_CONTENT_LENGTH);
    const trimmed = data.trim();
    if (isLikelyBase64(trimmed)) {
        const decoded = tryBase64Decode(trimmed);
        if (decoded) data = decoded;
    }
    return data;
}

module.exports = {
    fetchUrl
};
