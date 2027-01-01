# Mingpan 开源项目网站与托管 MCP 上线手册

> 受众：Mingpan / BaziWei 维护者。终端用户不需要阅读本手册，也不需要
> Cloudflare 账号、Node.js 或自行部署服务。

## 服务边界

- 开源项目网站：`https://mingpan.bzwai.com`
- 公开端点：`https://mingpan.bzwai.com/mcp`
- 健康检查：`https://mingpan.bzwai.com/healthz`
- 网站静态资产、MCP 与健康检查由本仓库的同一个 Worker 版本发布；BaziWei
  仓库只保留父品牌导流，不维护第二套 Mingpan 官网
- `workers.dev` 只用于维护者诊断，不出现在用户文档或官网入口中
- 计算层无数据库、Redis、BaziWei 登录态或 AI API Key 依赖
- 服务无状态运行，不建立命盘数据库，不缓存或记录出生参数与命盘结果

## 平台前提

生产账号需启用 Cloudflare Workers Paid。排盘属于 CPU 型工作负载，本机热
运行基线中 `bazi_basic` 约 32ms、`ziwei_basic` 约 184ms、
`qimen_basic` 约 8ms；Free 计划的单请求 CPU 上限不适合较重排盘。

仓库将单次 CPU 上限设为 1000ms，并通过请求体上限、来源限流与平台告警
控制异常消耗。平台与本机基线并不等价，正式上线仍必须看生产 Metrics。

## 首次上线（推荐走 CI）

1. 在 GitHub 仓库配置 `CLOUDFLARE_API_TOKEN` 与
   `CLOUDFLARE_ACCOUNT_ID`；Token 仅授予目标 Worker 与自定义域名所需权限。
2. 在本地完成本文的发布前验证，并确认待发布版本与 `package.json` 一致。
3. 提交并推送代码后建立对应的 `v<版本号>` tag。tag 会分别触发 npm 发布与 Worker
   发布；两个工作流都会先校验 tag 与 package 版本一致。
4. Worker 工作流会建立 `mingpan.bzwai.com` Custom Domain、发布项目站与
   `/mcp`，再以 MCP v2 官方客户端实调紫微、梅花与八字工具。

`wrangler.toml` 的 Custom Domain 会由 Cloudflare 建立 DNS 记录和证书，不要
再手工建立指向 Worker 的 CNAME，也不要同时开启 Dashboard Git 自动部署。

## 本地手动部署（仅用于维护与救援）

```bash
npm ci
npm run check
npm run deploy:worker:dry-run
npx wrangler login
npm run deploy:worker
```

`wrangler.toml` 已声明 `mingpan.bzwai.com` 自定义域名。部署前确认目标账号有权
管理该域名；部署完成后依次验证正式域名与 `workers.dev` 诊断地址：

1. `/healthz` 返回成功；
2. MCP `initialize` 与 `tools/list` 成功；
3. 至少实调一次 `bazi_basic`、`ziwei_basic`、`qimen_basic`；
   梅花修复发布后另调 `meihua_basic`（`method=number, upperNumber=7, lowerNumber=4, yaoNumber=1`），
   确认本卦山雷颐、变卦山地剥、互卦坤为地；
   八字交节修复（0.1.9）发布后另调 `bazi_basic`（合成例 `1990-08-08 03:50` 夏令时钟面、`gender=female`、
   `timezone=Asia/Shanghai`、`longitude=106.55`，即立秋后约 5 分钟），确认月柱为甲申；
4. Cloudflare Metrics 无 `exceededCpu` / 1102，延迟与错误率可接受；
5. 日志中没有出生时间、姓名、经度或完整命盘。

仅健康检查成功不代表排盘链路可上线。

确认 Cloudflare 已完成 DNS 与证书配置，再验证：

```bash
curl --fail https://mingpan.bzwai.com/healthz
MCP_ENDPOINT=https://mingpan.bzwai.com/mcp npm run smoke:remote
```

同时确认项目网站四种语言入口、复制端点按钮与移动端布局正常。全部通过后，
才开放 BaziWei 官网入口。上线顺序必须是：Mingpan Worker → 远端实调与网站
验收 → BaziWei 官网导流。

## GitHub Actions

npm 发布使用 `release.yml`。构建后运行 `npm run smoke:package -- <输出目录>`：在
临时目录按 `package-lock.json` 的生产部分安装运行依赖，在发布用的 `package.json`
中声明 `bundleDependencies`，把这些依赖打入包内并检查文件清单；再用只提供本包的
模拟注册表全新安装该 tarball，确认依赖全部来自包内、版本与锁一致，并测试实际
stdio 可执行入口。工作流发布通过验证的同一份 tarball。npm 12 不再读取依赖包内的
`npm-shrinkwrap.json`，所以锁定的依赖随包附带，而不是只附带锁文件。开发与 Worker
构建仍使用仓库的 `package.json` 与 `package-lock.json`，两者都不声明打包。

npm 发布成功后，同一工作流的 `announce` 任务用 `docs/release-notes-<版本号>.md` 建立 GitHub
Releases 页，并以 OIDC 更新 MCP Registry 的登记。npm 收到新版后要先处理一阵才查得到，
多数是几分钟，0.1.15 用了约 55 分钟。登记前会先等到 npm 能取到 `server.json` 里的这一版，
最多等 90 分钟；过了 15 分钟还没取到，会在运行页面留一条提示。它失败时只重跑这个任务，
不影响已发布的包。

仓库的 `deploy-worker.yml` 仅在 `v*` tag 或手动触发时运行，不设定时任务。
配置以下仓库 secrets：

- `CLOUDFLARE_API_TOKEN`：仅授予目标 Worker 所需权限
- `CLOUDFLARE_ACCOUNT_ID`：生产 Cloudflare 账号 ID

工作流先校验版本、安装、构建四语言项目站、运行完整测试与 Worker dry-run，
部署后再检查部署域名与正式域名，并用 MCP v2 客户端完成协议协商、工具列表和
实际紫微排盘、梅花互变卦与八字交节（issue #3）金样本。生产部署使用固定 concurrency group 串行执行，避免多个 tag
互相覆盖。不要同时启用另一条自动部署入口，以免重复发布。

## 监控与告警

至少关注：

- 请求量、错误率、P50 / P95 延迟
- `exceededCpu` / 1102 与 Worker exceptions
- Rate Limiter 命中率
- Workers CPU 与请求用量预算

告警只包含请求 ID、工具名、状态和耗时，不得新增原始参数或命盘正文。

## 回滚

优先在 Cloudflare Workers 的 Deployments 页面选择上一稳定版本，或执行：

```bash
npx wrangler rollback
```

回滚后重新检查 `/healthz`、`tools/list` 与一次代表性排盘。若需暂时撤下公开
入口，先移除自定义域名路由；不要删除代码仓库或历史发布记录。
