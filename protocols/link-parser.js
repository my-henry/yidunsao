const { toStr } = require("../utils/encoding");
const { ssLinkToProxy } = require("./shadowsocks");
const { vmessLinkToProxy } = require("./vmess");
const { vlessLinkToProxy } = require("./vless");
const { trojanLinkToProxy } = require("./trojan");
const { hysteria2LinkToProxy } = require("./hysteria");
const { tuicLinkToProxy } = require("./tuic");
const { anytlsLinkToProxy } = require("./anytls");
const LINK_TO_PROXY = {
    ss: ssLinkToProxy,
    vmess: vmessLinkToProxy,
    vless: vlessLinkToProxy,
    trojan: trojanLinkToProxy,
    hysteria2: hysteria2LinkToProxy,
    hy2: hysteria2LinkToProxy,
    tuic: tuicLinkToProxy,
    anytls: anytlsLinkToProxy,
};

function linkToClashProxy(link) {
    const value = toStr(link);
    const sep = value.indexOf("://");
    if (sep <= 0) return null;
    const parser = LINK_TO_PROXY[value.slice(0, sep).toLowerCase()];
    if (!parser) return null;
    return parser(value.slice(sep + 3));
}

module.exports = {
    LINK_TO_PROXY, linkToClashProxy
};
