const express = require("express");
const http = require("http");
const fs = require("fs");
const path = require("path");

const { logInfo, logError } = require("./utils/logger");
const { handleControl, terminateTask } = require("./services/scanner");
const { startCleanup } = require("./services/subscription");
const { attach } = require("./websocket/manager");
const registerSubscriptionRoutes = require("./routes/subscription");
const registerIntelligenceRoutes = require("./routes/intelligence");
const registerScanRoutes = require("./routes/scan");

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));

for (const [mountPath, dir] of [
    ["/vendor/mdui", path.join(__dirname, "node_modules", "mdui")],
    ["/vendor/material-icons", path.join(__dirname, "node_modules", "@fontsource", "material-icons")],
]) {
    if (fs.existsSync(dir)) {
        app.use(mountPath, express.static(dir, { index: false, maxAge: "7d" }));
    } else {
        logError(`[前端依赖缺失] ${dir}，请先执行 npm install`);
    }
}

registerSubscriptionRoutes(app);
registerIntelligenceRoutes(app);
registerScanRoutes(app);

const server = http.createServer(app);
attach(server, { onControl: handleControl, onSessionClosed: terminateTask });
startCleanup();

app.use((err, req, res, next) => {
    logError(`[未处理错误] ${err.message}`);
    if (res.headersSent) return next(err);
    res.status(500).json({ error: "服务器内部错误" });
});

const PORT = process.env.PORT || 15362;
const HOST = process.env.HOST || "0.0.0.0";

if (require.main === module) {
    server.listen(PORT, HOST, () => {
        const addr = server.address();
        const displayHost = (addr.address === "0.0.0.0" || addr.address === "::")
            ? "localhost"
            : addr.address;
        const displayPort = addr.port;

        logInfo(`启动成功`);
        logInfo(`  监听地址: http://${displayHost}:${displayPort}`);
        logInfo(`  监听主机: ${addr.address}:${addr.port} (${addr.family})`);
        logInfo(`  访问入口: http://localhost:${displayPort}`);
    });
}
process.on("SIGTERM", () => { server.close(() => process.exit(0)); });
process.on("SIGINT", () => { server.close(() => process.exit(0)); });
process.on("unhandledRejection", (r) => logError(`未处理的 Promise 拒绝: ${r && r.stack || r}`));
process.on("uncaughtException", (e) => {
    logError(`未捕获异常: ${e.stack || e}`);
    process.exit(1);
});
