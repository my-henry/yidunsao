# 一顿扫

<p align="center">
  <img src="public/icon.svg" width="104" height="104" alt="一顿扫">
</p>

<h1 align="center">一顿扫</h1>

<p align="center">批量访问网页，提取其中的代理节点，并生成可导入客户端的订阅。</p>

<p align="center">
  <img src="https://img.shields.io/badge/Node.js-%E2%89%A5%2020-339933?style=flat-square" alt="Node.js >= 20">
  <img src="https://img.shields.io/badge/License-MIT-1976d2?style=flat-square" alt="MIT License">
</p>

## 功能

输入一批网址，一顿扫会逐个访问页面，提取其中的代理节点。

目前识别以下内容：

- 代理分享链接：`ss`、`ssr`、`vmess`、`vless`、`trojan`、`hysteria2`、`tuic`、`anytls`
- Base64 编码的订阅内容
- Clash YAML 配置

扫描结果会通过 WebSocket 实时显示在页面中。相同的节点链接只保留一份。

扫描完成后，可以复制节点、导出 TXT，或生成订阅：

| 地址 | 内容 |
| --- | --- |
| `/sub/<id>` | Base64 编码的节点链接，可用于 v2rayN 等客户端 |
| `/sub/<id>.yaml` | 根据本地模板生成的 Clash 配置 |

订阅地址使用当前访问服务时的主机名。通过 `localhost`、局域网 IP 或域名访问时，生成的地址会沿用对应的主机名。

## 安装与启动

需要 Node.js 20 或更高版本。

```bash
git clone https://github.com/my-henry/yidunsao.git
cd yidunsao
npm install
npm start
```

启动后访问：

```text
http://localhost:15362
```

### 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `15362` | 服务监听端口 |
| `HOST` | `0.0.0.0` | 服务监听地址 |
| `ALLOWED_ORIGINS` | 空 | WebSocket 跨站来源白名单，多个地址用逗号分隔。留空时仅接受同源连接 |

## 使用方法

扫描前先准备目标网址。可以从文件导入，也可以在页面中使用「API 检索」获取。

1. 导入目标文件，支持 TXT、JSON、JSONL 和 NDJSON。TXT 文件每行一个网址。
2. 设置扫描模式、并发数、超时时间和遍历层级。
3. 点击「开始扫描」，页面会实时显示结果和统计信息。
4. 扫描结束后，复制节点、导出 TXT，或生成订阅地址。

不导入文件时，可以直接使用「API 检索」。

## 目标来源

一顿扫不提供待扫描的网址列表。需要先通过资产测绘平台搜索网页资产，再将导出的结果导入。

| 平台 | 地址 | 说明 |
| --- | --- | --- |
| FOFA | https://fofa.info | 支持多种搜索语法，可导出网页资产 |
| 微步在线 X 情报中心 | https://x.threatbook.com | 提供威胁情报和资产测绘服务 |

平台导出的 JSON 文件可以直接导入。

### 目标文件解析

读取 JSON 文件时，程序会优先根据字段名提取网址，字段名不区分大小写。支持以下字段：

`host`、`url`、`link`、`hostname`、`target`、`domain`

FOFA 网页资产导出文件使用 `link` 字段，可以直接识别。

如果文件中没有这些字段，程序会继续检查其他字符串值，提取符合以下格式的目标：

- `host:port`
- `http://...`
- `https://...`


以下两种写法会被识别为同一个目标：

```text
1.2.3.4:8080
http://1.2.3.4:8080
```

自动去除重复的目标，只保留一条结果。

### API 检索

在「API 检索」区域选择平台，填写 API Key 和搜索语句后发起检索。请求由服务端发送，检索到的网址会直接加入扫描队列。

**API Key 与日志**

- API Key 只用于当前请求，不会保存到浏览器存储。
- 日志不记录 API Key 或完整请求参数，只记录检索平台和结果数量。

日志示例：

```text
[检索] 平台 命中 N 条，可用目标 M 个
```

**请求数量与分页**

默认请求 100 条。这个数值是请求数量，实际返回数量由平台决定。

- FOFA：单次最多请求 10000 条。
- 微步在线：每页 100 条，自动翻页，最多 20 页，单次最多获取 2000 条。

如果返回数量少于请求数量，页面会显示平台命中总数、非网页资产数量，以及去重后剩余的目标数量。点击「查看条目」可以查看平台返回的命中总数。

**目标筛选**

检索结果只保留网页目标，格式为：

```text
http(s)://host:port
```

SSH、MySQL、Redis 等其他协议不会加入扫描队列。同一站点只保留一条。

**文件与检索结果**

文件导入和 API 检索不能同时使用：

- API 检索成功后，已选文件会被清除。
- 选择文件后，已有的检索结果会被清除。

### 常用搜索语法

以下是几条搜索语句示例：

```text
title="Index of /" && body="vless://"
title="Directory listing for /" && body="vless://"
title="Index of /" && body="sub.txt"
title="管理" && body="vless"
body="proxies:" && body="proxy-groups:" && body="server:"
```

支持以下查询条件：

| 语法 | 作用 |
| --- | --- |
| `title="..."` | 匹配网页标题 |
| `body="..."` | 匹配网页正文 |
| `&&` | 同时满足多个条件 |
| `||` | 满足任意一个条件 |
| `()` | 对条件进行分组 |

可以先用 `title` 缩小搜索范围，再用 `body` 检查页面中是否包含节点链接或配置内容。Clash 配置中的 `proxies:`、`proxy-groups:` 和 `server:` 也可以作为搜索条件。

## 扫描模式

| 模式 | 说明 | 默认状态 |
| --- | --- | --- |
| 订阅提取 | 解码 Base64 订阅内容，并提取其中的节点 | 开启 |
| HTML 提取 | 从网页源码中提取代理分享链接 | 开启 |
| 遍历扫描 | 根据页面中的目录链接继续访问，可设置遍历层级 | 开启 |
| 常见文件探测 | 依次请求 15 个常见文件名，检查其中是否有可提取的内容 | 关闭 |

遍历层级范围为 0–5，默认值为 3。

### 扫描限制

| 参数 | 范围 | 默认值 |
| --- | --- | --- |
| 目标数量 | 最多 5000 个 | — |
| 并发数 | 1–100 | 10 |
| 单请求超时 | 500–60000 毫秒 | 10000 毫秒 |

常见文件探测会增加请求次数，默认关闭。

## 结果与订阅

扫描结束后，可以复制全部节点、导出 TXT、生成订阅地址，或一键导入 Clash。


### 订阅文件

扫描任务生成的订阅文件保存在 `sub/` 目录中，默认保留 24 小时。后台清理任务每小时执行一次。

同一批节点可以生成两种订阅：

**节点订阅**

```text
/sub/<id>
```

返回 Base64 编码的节点链接。

**Clash 订阅**

```text
/sub/<id>.yaml
```

服务端解析节点链接，再将节点写入 [Clash 模板](clash-template.yaml)，生成 YAML 配置。

### Clash 模板

Clash 配置由 `clash-template.yaml` 管理。端口、策略组和分流规则都可以在模板中修改，不必改动服务端代码。

模板中有两处节点占位符：

1. `proxies` 下名为 `__NODES__` 的占位节点。
2. 各策略组 `proxies` 列表中的 `__NODES__`。生成配置时，该占位符会展开为本批次的全部节点名称。

部分节点协议或传输方式无法转换为 mihomo 支持的配置，例如 `ssr`、`kcp` 和 `quic`。这些节点会被跳过，不会被改写成其他传输方式。

如果「一键导入 Clash」按钮被禁用请检查输出节点内容是否为空或非法。

## 前端依赖

前端资源现使用 NPM 作为依赖安装，不再使用CDN分发。

| 依赖 | 用途 | 本地路径 |
| --- | --- | --- |
| `mdui` | UI 组件库，包含 `mdui.css` 和 `mdui.global.js` | `/vendor/mdui/` |
| `@fontsource/material-icons` | Material Icons 图标字体 | `/vendor/material-icons/` |

`server.js` 会将上述目录注册为静态资源目录。如果启动时提示依赖缺失，重新执行 `npm install` 并核对依赖。

## 项目结构

```text
yidunsao/
├── server.js                  # 装配中间件、路由、WebSocket，并负责启动和退出
├── config/
│   └── constants.js           # 常量与运行时目录（sub/、uploads/）
├── routes/
│   ├── scan.js                # POST /scan
│   ├── subscription.js        # GET /sub/:id、/sub/:id.yaml
│   └── intelligence.js        # POST /api/targets/search
├── services/
│   ├── scanner.js             # 扫描流程、任务状态、暂停、恢复和停止
│   ├── fetcher.js              # 单次抓取与内容长度截断
│   ├── extractor.js            # 节点链接、Base64 和 Clash YAML 提取
│   ├── subscription.js        # 订阅文件写入与过期清理
│   ├── clash-generator.js     # 将节点写入模板并生成 Clash 配置
│   └── intelligence.js        # 将检索结果整理为扫描目标
├── protocols/
│   ├── link-parser.js          # 链接解析为 mihomo proxy
│   ├── link-builder.js         # mihomo proxy 转换为链接
│   ├── shared.js               # 传输层、TLS 和链接公共结构
│   ├── shadowsocks.js
│   ├── vmess.js
│   ├── vless.js
│   ├── trojan.js
│   ├── hysteria.js
│   ├── tuic.js
│   └── anytls.js
├── security/
│   ├── safe-dns.js             # DNS 解析与内网地址过滤
│   ├── network.js              # HTTP / HTTPS Agent
│   └── rate-limit.js           # 请求频率限制
├── integrations/
│   ├── fofa.js                 # FOFA 检索
│   └── threatbook.js           # 微步在线检索
├── websocket/
│   └── manager.js              # 会话管理、消息攒批与推送
├── utils/
│   ├── logger.js
│   ├── encoding.js
│   ├── url.js
│   ├── ip.js
│   └── stats.js
├── public/
│   ├── index.html
│   ├── app.js
│   ├── style.css
│   ├── icon.svg
│   └── favicon.ico
├── clash-template.yaml          # Clash 配置模板
├── package.json
├── package-lock.json
├── README.md
├── LICENSE
├── .gitignore
└── .gitattributes
```

## 安全说明


请只扫描自己拥有权限或已获得授权的目标。对外部署时，应按实际环境限制服务访问范围，避免将未受保护的扫描服务直接开放给所有人。

## 许可证

本项目采用 [MIT License](./LICENSE)。

### 第三方依赖

| 依赖 | 许可证 |
| --- | --- |
| [MDUI 2](https://github.com/zdhxiong/mdui) | MIT |
| [Material Icons](https://fontsource.org/fonts/material-icons) | OFL-1.1 |
| [Express](https://github.com/expressjs/express) | MIT |
| [ws](https://github.com/websockets/ws) | MIT |
| [axios](https://github.com/axios/axios) | MIT |
| [cheerio](https://github.com/cheeriojs/cheerio) | MIT |
| [js-yaml](https://github.com/nodeca/js-yaml) | MIT |
| [multer](https://github.com/expressjs/multer) | MIT |
