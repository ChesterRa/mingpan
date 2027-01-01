# v0.1.15

依赖安全更新：MCP SDK 升级到 2.6.0、zod 升级到 4.6.7，并收紧输入上限。排盘结果不变。

## 安全

`@modelcontextprotocol/server` 由 2.0.0 升级到 2.6.0，`zod` 由 4.4.3 升级到 4.6.7。升级后 npm audit 不再报以下五条公告：

- GHSA-jm63-cq47-j5jp（high）：共用传输层或服务实例时，一个 HTTP 客户端的消息会送给另一个客户端。远程服务为每个请求新建服务实例，本来就不受影响。
- GHSA-rvq5-wwqv-78pq（moderate）：bearer 认证会接受发给别的服务的令牌。Mingpan 不做认证，不受影响。
- GHSA-f897-62hf-6gxq（high）：HTTP 入口不限制请求体大小，也不限制一批 JSON-RPC 请求的条数。
- GHSA-46jr-4wx8-v453（high）：默认大小上限以内的单个请求，也可能在校验时耗尽内存。
- GHSA-mrhx-c7xc-m3w5（high）：zod 校验超大的受约束集合时可能耗尽内存。

后三条此前已由远程服务自己的 256 KiB 请求体上限缓解：超限的请求在进入 SDK 之前就被拒绝。这一版起：

- 远程服务的请求体上限由 256 KiB 降为 64 KiB，超过时返回 413。上限按整个请求体计算，包括客户端放在 `_meta` 里的元数据。常见请求只有数 KB；客户端附带大量元数据时可能超限。
- 远程服务一批 JSON-RPC 请求最多 100 条（SDK 2.6.0 内置的上限），超过时返回 400（JSON-RPC 错误码 -32600）。0.1.14 不限条数，只受请求体大小限制。
- 单次工具调用的参数最多 64 个数组元素与对象成员，本地与远程都适用（合法输入最多的是 `liuyao_basic`：10 个参数加 6 个爻值）。超过时返回 `isError`，不再逐项校验。

SDK 2.6.0 新带入依赖 `@opentelemetry/api`，随 npm 包一并打入。Mingpan 没有启用遥测；这个包在没有注册实现时什么也不做，也不发送数据。

## 协议

- 远程服务收到 2026-07-28 协议的请求时，如果没带 `MCP-Protocol-Version` 请求头，现在返回 400（JSON-RPC 错误码 -32020），0.1.14 会照常处理。协议规范要求客户端带这个头。

## 工具清单

- `liuyao_basic` 的 `yaoValues` 在 JSON Schema 中改为定长数组（`items`，`minItems` 与 `maxItems` 均为 6），不再使用只有 JSON Schema 2020-12 才支持的 `prefixItems`。接受的输入不变：正好 6 个，每个是 6、7、8、9 之一。
- 爻值个数不对时的报错统一为「exactly 6 items」；原来少于 6 个报「>=6 items」，多于 6 个报「<=6 items」。
- 其余 17 个工具的说明与 schema 不变。

## 不变的部分

- 18 个工具的输出与 0.1.14 逐字相同（737 组调用对照，差别只在爻值个数不对时的报错）。
- `iztro` 仍为 2.6.5。npm audit 仍报 2 个 moderate，都来自同一条公告 GHSA-6jcc-5g8w-32mx：问题在 iztro 带入的 `i18next`，iztro 因依赖它一并列出。触发需要把外部输入深合并进翻译资源，Mingpan 只使用 iztro 自带的固定词典。
