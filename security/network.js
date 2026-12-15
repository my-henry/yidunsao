const http = require("http");
const https = require("https");
const { SOCKET_POOL_MAX } = require("../config/constants");
const { safeLookup } = require("./safe-dns");
const httpAgent = new http.Agent({ keepAlive: true, keepAliveMsecs: 30000, maxSockets: SOCKET_POOL_MAX, maxFreeSockets: 64, lookup: safeLookup });
const httpsAgent = new https.Agent({ keepAlive: true, keepAliveMsecs: 30000, maxSockets: SOCKET_POOL_MAX, maxFreeSockets: 64, lookup: safeLookup, rejectUnauthorized: true });
const httpsAgentInsecure = new https.Agent({ keepAlive: true, keepAliveMsecs: 30000, maxSockets: SOCKET_POOL_MAX, maxFreeSockets: 64, lookup: safeLookup, rejectUnauthorized: false });

module.exports = {
    httpAgent, httpsAgent, httpsAgentInsecure
};
