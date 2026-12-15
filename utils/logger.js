function ts() { return new Date().toISOString(); }
function logInfo(msg) { console.log(`[${ts()}] [INFO] ${msg}`); }
function logWarn(msg) { console.warn(`[${ts()}] [WARN] ${msg}`); }
function logError(msg) { console.error(`[${ts()}] [ERROR] ${msg}`); }

module.exports = {
    ts, logInfo, logWarn, logError
};
