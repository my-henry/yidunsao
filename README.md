<p align="center">
  <img src="public/icon.svg" width="104" height="104" alt="一顿扫">
</p>

<h1 align="center">一顿扫</h1>

<p align="center">批量扫描网页，提取代理节点并生成客户端可用的订阅。</p>

<p align="center">
  <img src="https://img.shields.io/badge/Node.js-%E2%89%A5%2020-339933?style=flat-square" alt="Node.js >= 20">
  <img src="https://img.shields.io/badge/License-MIT-1976d2?style=flat-square" alt="MIT License">
</p>

## 功能

一顿扫按顺序访问输入的网址，从页面响应和网页内容中提取代理节点。目前支持以下内容：

- 代理分享链接：`ss`、`ssr`、`vmess`、`vless`、`trojan`、`hysteria2`、`tuic`、`anytls`
- Base64 编码的订阅内容
- Clash YAML 配置

扫描结果实时显示在页面中。节点去重由「节点去重」选项控制，默认关闭，即保留全部提取结果。

扫描结果支持复制、TXT 导出和订阅生成。订阅地址如下：

| 地址 | 内容 |
| --- | --- |
| `/sub/<id>` | Base64 编码的节点链接，可用于 v2rayN 等客户端 |
| `/sub/<id>.yaml` | 根据本地模板生成的 Clash 配置 |

## 安装与启动

运行环境为 Node.js 20 或更高版本。

```bash
git clone https://github.com/my-henry/yidunsao.git
cd yidunsao
npm install
npm start
```

服务默认监听 `15362` 端口，启动后访问：

```text
http://localhost:15362
```

### 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `15362` | 服务监听端口 |
| `HOST` | `0.0.0.0` | 服务监听地址 |
| `ALLOWED_ORIGINS` | 空 | WebSocket 跨站来源白名单，多个地址用逗号分隔；留空时仅接受同源连接 |

## 使用方法

扫描目标有两种来源：文件导入和 API 检索。目标文件支持 TXT、JSON、JSONL ，其中 TXT 文件按行读取，每行一个目标地址。

设置扫描模式、并发数、超时时间和遍历层级后，点击「开始扫描」即可启动任务。扫描过程中的节点和统计信息会实时显示；任务结束后，可复制节点、导出 TXT 或生成订阅地址。

文件导入与 API 检索不能同时使用，具体限制见 [API 检索](#api-检索)。

## 目标来源

一顿扫不内置待扫描网址列表。扫描目标可通过资产测绘平台检索网页资产，再将检索结果导入。

| 平台 | 地址 | 说明 |
| --- | --- | --- |
| FOFA | https://fofa.info | 支持多种搜索语法，可导出网页资产 |
| 微步在线 X 情报中心 | https://x.threatbook.com | 提供威胁情报和资产测绘服务 |

上述平台导出的 JSON 文件可直接导入。

### 目标文件解析

解析 JSON 文件时，程序优先根据字段名提取网址，字段名不区分大小写。支持的字段包括：

`host`、`url`、`link`、`hostname`、`target`、`domain`

FOFA 网页资产导出文件使用 `link` 字段，可直接识别。

文件不包含上述字段时，程序会检查其他字符串值，并提取符合以下格式的目标：

- `host:port`
- `http://...`
- `https://...`

以下两种写法会被解析为同一个地址：

```text
1.2.3.4:8080
http://1.2.3.4:8080
```

### API 检索

在「API 检索」区域选择平台并填写 API Key 和搜索语句，即可发起检索。检索请求由服务端发送，返回的网址会加入扫描队列。

**API Key 与日志**

- API Key 仅用于当前请求，不会保存到浏览器存储。
- 日志不记录 API Key 或完整请求参数，仅记录检索平台和结果数量。

日志示例：

```text
[检索] 平台 命中 N 条，可用目标 M 个
```

**请求数量与分页**

默认请求数量为 100 条，实际返回数量由平台决定。

- FOFA：单次最多请求 10000 条。
- 微步在线：每页 100 条，自动翻页，最多 20 页，单次最多获取 2000 条。

返回数量少于请求数量时，页面会显示平台命中总数、非网页资产数量。「查看条目」可查看平台返回的命中总数。

**目标筛选**

检索结果仅保留网页目标，统一为以下格式：

```text
http(s)://host:port
```

SSH、MySQL、Redis 等其他协议不会加入扫描队列。同一站点只保留一条记录。

**文件与检索结果**

文件导入和 API 检索互斥：

- API 检索成功后，已选文件会被清除。
- 选择文件后，已有的检索结果会被清除。

### 常用搜索语法

以下为搜索语句示例：

```text
title="Index of /" && body="vless://"
title="Directory listing for /" && body="vless://"
title="Index of /" && body="sub.txt"
title="管理" && body="vless"
body="proxies:" && body="proxy-groups:" && body="server:"
```

查询条件支持以下语法：

| 语法 | 作用 |
| --- | --- |
| `title="..."` | 匹配网页标题 |
| `body="..."` | 匹配网页正文 |
| `&&` | 同时满足多个条件 |
| `||` | 满足任意一个条件 |
| `()` | 对条件进行分组 |

`title` 可用于筛选网页标题，`body` 用于匹配正文内容。Clash 配置中的 `proxies:`、`proxy-groups:` 和 `server:` 也可作为搜索条件。

## 扫描模式

| 模式 | 说明 | 默认状态 |
| --- | --- | --- |
| 订阅提取 | 解析目标直接返回的数据，包括明文节点、Base64 订阅内容和 Clash 配置 | 开启 |
| HTML 提取 | 解析目标返回的网页，仅处理当前页面，不解析深层页面 | 开启 |
| 遍历扫描 | HTML 提取的扩展模式，按遍历层级抓取页面中的订阅地址和配置文件，再解析其中的节点 | 关闭 |

订阅提取命中节点后，该目标不再进入其他扫描模式，以免重复解析同一份内容。除纯文本、Base64 和 Clash 配置外，订阅提取也支持仅包含节点链接的单节点页面，例如使用 `<pre>` 包裹单条节点链接的响应。

HTML 提取会读取页面自身的文本和属性，不会跨站跟进页面链接。

遍历扫描依赖 HTML 提取。未启用 HTML 提取时，遍历扫描不可用，遍历层级和文件扩展名设置也不生效。

遍历层级范围为 0–5，默认值为 3；`0` 表示仅处理目标本身。

遍历过程中只跟进与目标主机名相同的链接。以 `/` 结尾的目录和无扩展名地址会被跟进；带扩展名的地址仅在扩展名匹配列表时跟进。默认扩展名为 `txt,json,yaml,yam`，填写时无需添加前导点，带点的写法也会被忽略。`yam` 会按 `yml` 处理。目标文件中原本就带扩展名的地址（如 `/sub.txt`、`/clash.yaml`）不受该列表限制，程序会直接解析其返回内容。

页面中重复书写端口的地址，例如 `https://example.com:8443:8443/sub.txt`，会修正为单端口地址后继续跟进。

### 扫描限制

| 参数 | 范围 | 默认值 |
| --- | --- | --- |
| 目标数量 | 最多 5000 个 | — |
| 并发数 | 1–100 | 10 |
| 单请求超时 | 500–60000 毫秒 | 10000 毫秒 |
| 重试次数 | 1–5 | 2 |
| 重试间隔 | 200–5000 毫秒 | 1000 毫秒 |

### 其他选项

**忽略SSL证书错误**

默认关闭。启用后将忽略有关SSL证书告警，开启后可提高扫描成功概率。

**节点去重**

默认关闭。启用后按节点身份去重，不受参数顺序影响，可用于在开启遍历扫描时目标即显示节点链接又包括了订阅地址，在校验节点为相同节点时去重；通过 Clash 配置还原得到相同节点链接的记录也会合并。关闭时保留全部提取结果。

**超时重试**

默认关闭。启用后，仅对请求超时进行重试，适用于订阅提取、HTML 提取和遍历扫描。重试次数和间隔由设置项控制。连接重置、证书错误等非超时错误不会触发重试；达到重试上限后仍然超时的请求才会记为失败。

日志中的 [重试] 表示正在进行重试。

重试会增加请求耗时。单个请求的最坏耗时约为：

超时时间 ×（重试次数 + 1）+ 重试间隔 × 重试次数

目标数量较多时，较高的超时和重试次数会延长整体扫描时间。

## 结果与订阅

扫描结果支持复制全部节点、导出 TXT、生成订阅地址和一键导入 Clash。

生成 Clash 配置时，程序逐个转换扫描到的节点，不支持转换的节点会被跳过。

### 订阅文件

扫描任务生成的订阅文件保存在 `sub/` 目录，默认保留 24 小时。后台清理任务每小时执行一次，删除过期文件。

扫描结果支持以下两种订阅格式。

**节点订阅**

```text
/sub/<id>
```

返回 Base64 编码的节点链接。

**Clash 订阅**

```text
/sub/<id>.yaml
```

服务端解析节点链接，并根据 [Clash 模板](clash-template.yaml)生成 YAML 配置。

### Clash 模板

Clash 配置由 `clash-template.yaml` 管理，端口、策略组和分流规则均可在模板中修改。

模板包含两处节点占位符：

1. `proxies` 下名为 `__NODES__` 的占位节点。
2. 各策略组 `proxies` 列表中的 `__NODES__`。生成配置时，该占位符会展开为本批次的全部节点名称。

部分协议或传输方式无法转换为 mihomo 支持的配置，例如 `ssr`、`kcp` 和 `quic`，对应节点会被跳过。

「一键导入 Clash」不可用时，通常是输出节点为空或节点内容不合法。

## 前端依赖

前端资源通过 npm 安装，由服务端从本地目录提供。

| 依赖 | 用途 | 本地路径 |
| --- | --- | --- |
| `mdui` | UI 组件库，包含 `mdui.css` 和 `mdui.global.js` | `/vendor/mdui/` |
| `@fontsource/material-icons` | Material Icons 图标字体 | `/vendor/material-icons/` |

`server.js` 将上述目录注册为静态资源目录。相关依赖缺失时，可通过 `npm install` 安装项目依赖。

## 项目结构

```text
yidunsao/
├── server.js                  # 中间件、路由、WebSocket 的装配及服务启动与退出
├── config/
│   └── constants.js           # 常量与运行时目录（sub/、uploads/）
├── routes/
│   ├── scan.js                # POST /scan
│   ├── subscription.js        # GET /sub/:id、/sub/:id.yaml
│   └── intelligence.js       # POST /api/targets/search
├── services/
│   ├── scanner.js             # 扫描流程、任务状态及暂停、恢复和停止控制
│   ├── fetcher.js             # 单次抓取与内容长度截断
│   ├── extractor.js           # 节点链接、Base64 和 Clash YAML 提取
│   ├── subscription.js        # 订阅文件写入与过期清理
│   └── clash-generator.js     # 节点写入模板并生成 Clash 配置
├── protocols/
│   ├── link-parser.js         # 将链接解析为 mihomo proxy
│   ├── link-builder.js        # 将 mihomo proxy 转换为链接
│   ├── shared.js              # 传输层、TLS 和链接公共结构
│   ├── shadowsocks.js
│   ├── vmess.js
│   ├── vless.js
│   ├── trojan.js
│   ├── hysteria.js
│   ├── tuic.js
│   └── anytls.js
├── security/
│   ├── safe-dns.js            # DNS 解析与内网地址过滤
│   ├── network.js             # HTTP / HTTPS Agent
│   └── rate-limit.js          # 请求频率限制
├── integrations/
│   ├── shared.js              # 检索结果解析、目标整理与去重
│   ├── fofa.js                # FOFA 检索
│   └── threatbook.js          # 微步在线检索
├── websocket/
│   └── manager.js             # 会话管理、消息攒批与推送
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
├── clash-template.yaml        # Clash 配置模板
├── package.json
├── package-lock.json
├── README.md
├── LICENSE
├── .gitignore
└── .gitattributes
```

## 安全说明

仅扫描拥有所有权或已获得授权的目标。对外部署时，应根据实际环境限制服务访问范围，避免将未设置访问控制的扫描服务直接暴露给所有人。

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
