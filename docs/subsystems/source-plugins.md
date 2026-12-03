# 视频源插件

## 责任与事实来源

[插件开发指南](../source-plugins/README.md)是面向作者的接口入口，包字段、宿主原语与运行限额见[包格式与宿主接口](../source-plugins/host.md)。本页说明客户端内部边界：插件负责上游请求、解析和稳定 ID；客户端负责包导入、订阅适配、TV 局域网互传、沙箱调用、媒体路由与本地片库。

| 边界 | 代码 |
| --- | --- |
| 包格式、版本、验证、分享口令 | [manifest.rs](../../src-tauri/src/source/manifest.rs)、[verify.rs](../../src-tauri/src/source/verify.rs) |
| 导入、更新、回滚、检测、激活与深链队列 | [commands.rs](../../src-tauri/src/source/commands.rs)、[store.rs](../../src-tauri/src/source/store.rs)、[deepLink.ts](../../src/shared/lib/deepLink.ts) |
| MacCMS／TVBox 站点订阅解析、探测与适配 | [subscription.rs](../../src-tauri/src/source/subscription.rs)、[SubscriptionPicker.tsx](../../src/features/settings/SubscriptionPicker.tsx) |
| TV 局域网推源与持久化双向同步 | [lan_push.rs](../../src-tauri/src/source/lan_push.rs)、[peer_store.rs](../../src-tauri/src/source/peer_store.rs)、[TvQrSyncModal.tsx](../../src/features/settings/TvQrSyncModal.tsx)、[TvLanPushPanel.tsx](../../src/tv/TvLanPushPanel.tsx)、[tvSync.ts](../../src/tv/tvSync.ts) |
| QuickJS 沙箱调用、网络与持久宿主原语 | [runtime.rs](../../src-tauri/src/source/runtime.rs)、[业务 IPC](../../src-tauri/src/api/)、[authors.rs](../../src-tauri/src/authors.rs) |
| 前端接口、管理面板、检测与整理 | [api.ts](../../src/shared/api/api.ts)、[types.ts](../../src/shared/api/types.ts)、[SourceManager.tsx](../../src/features/settings/SourceManager.tsx)、[useSourceChecks.ts](../../src/features/settings/useSourceChecks.ts)、[sourceOrganization.ts](../../src/features/settings/sourceOrganization.ts)、[TV 设置页](../../src/tv/SettingsPage.tsx) |
| 标准版与 TV 的源自动更新入口 | [sourceAutoUpdate.ts](../../src/shared/model/sourceAutoUpdate.ts)、[store.tsx](../../src/shared/model/store.tsx)、[TvProvider.tsx](../../src/tv/TvProvider.tsx) |
| 作者工具、预检与离线样例 | [pack-source.mjs](../../scripts/pack-source.mjs)、[source-preflight.mjs](../../scripts/lib/source-preflight.mjs)、[demoSource.ts](../../src/shared/lib/demoSource.ts)、[demo-offline](../../examples/sources/demo-offline/) |

### Tauri 命令与落盘布局

命令均注册于 [`src-tauri/src/lib.rs`](../../src-tauri/src/lib.rs) 的 `generate_handler!`：

- **源管理与订阅（14 个，`commands.rs`）**：`source_state`、`source_import`、`source_resolve_import`、`source_probe_subscription`、`source_import_subscription`、`source_activate`、`source_rollback`、`source_remove`、`source_remove_many`、`source_set_allow_untrusted`（持久化 `allow_untrusted`；当前 `verify.rs` 中 `TRUSTED_KEYS` 为空且不做内置白名单过滤）、`source_export_share_code`、`source_check_update`、`source_test`、`source_take_deep_link`。
- **TV 局域网推源与双向同步（12 个，`lan_push.rs`）**：`source_lan_push_start`、`source_lan_push_stop`、`source_lan_push_status`、`source_lan_push_to_tv`、`tv_peer_start`、`tv_peer_update_snapshot`、`tv_peer_discover`、`tv_peer_list`、`tv_peer_remove`、`tv_peer_pair_qr`、`tv_peer_pair_code`、`tv_peer_sync`。
- **本地存储路径**：源注册表、各版本包体与插件 KV 保存在 `<app_data_dir>/sources/{registry.json,<id>/releases/<ver>/package.json,<id>/state.json}`；已配对 TV 记录保存在 `<app_data_dir>/lan_peers.json`（上限 20 台，`pair_key` 仅保留在 Rust 侧不暴露给前端）。

## 运行时路径和失败行为

1. **导入、深链与订阅适配**：
   - 单源导入接受原始 JSON、`.hgsrc`、`hghubx-src://` 分享口令、`hghubx://import?url=|src=|code=` 深链与远程 URL（裸 `host/path` 自动补 `https://`；关闭严格模式时允许 `http://`）。
   - `source_resolve_import` 先识别 MoonTV／LunaTV `api_site` 与 TVBox `sites`（`type: 1` 或 `/provide/vod`）订阅清单（支持裸 JSON、Base64、Base64URL、Base58，上限 200 项，仅接受符合网络策略的 HTTPS 接口）；`source_import` 仅接单源包并拒绝订阅。`source_probe_subscription` 以 6 并发核验 `ac=detail` 与可播 HLS（`#EXTM3U`）／MP4 可达性；`source_import_subscription` 以 4 并发拉取叶分类并生成内置 MacCMS v10 QuickJS 源包。
2. **安装、更新与回滚**：
   - 包校验与自签完整性检查通过后调用可选 `init` 再落盘，初始化失败保留旧版。
   - `source_check_update` 与 TV `/peer/sync` 强制同 ID 且三段版本号严格更高（`semver_gt`）；手动覆盖导入允许同版本或旧版本，版本不同时保留 `previous_version` 供 `source_rollback` 回滚。
3. **沙箱调用与能力门控**：
   - 激活源后，Rust 业务 IPC 直接把 JSON 参数转发给激活源，**每次调用同时新建独立 QuickJS `Runtime` 与 `Context`**（不在 Rust 业务入口预检 `manifest.capabilities`，未实现方法返回明确错误；`authors.rs` 将缺方法映射为 `supported: false`）。`manifest.capabilities` 在前端门控页面与控件显隐，Rust 仅在清单校验、`source_test` 与 `capabilities.lines` 处检查。
   - 地址策略、超时、授权及 KV 由宿主处理（具体内存／栈／响应体积与每源 64 键限制见 [包格式与宿主接口](../source-plugins/host.md#宿主接口)）。插件返回的 JSON 由调用端解释。
4. **TV 局域网推源与双向同步**：
   - TV 端监听本地局域网 HTTP（默认尝试 TCP `17656`，UDP 发现端口 `17655` 协议 `HGHUBX_DISCOVER_V1`），仅放行 RFC1918 私网 IPv4 且端口 `>= 1024`。配对码有效期 600 秒，连续输错 5 次锁定。
   - HTTP 路由覆盖推送页 `GET /`、单源推送 `POST /push` 与配对／同步 `POST /pair`、`/sync`、`/peer/sync`（同步请求体上限 1 MiB、记录上限 5000 条），通过 `hg:tv-sync-pushed`、`hg:source-pushed`、`hg:tv-peers-changed`、`hg:tv-sync-applied` 通知前端刷新。
5. **媒体路由、状态隔离与错误语义**：
   - 视觉和播放只使用客户端媒体路由。源线路与普通媒体地址分离，详见[上游线路](upstream-lines.md)和[网络、代理与媒体](network-proxy-media.md)。
   - 插件 KV 随源 ID 持久化，不随线路切换或同 ID 更新丢弃；移除源会删除对应 KV。用户的本地片库独立，不能用卸载源或清空片库代替 ID 兼容迁移。
   - 成功空列表与方法失败必须分开。浏览器里看到「无结果」不代表请求成功，排查时应核实插件是否把 HTTP 错误吞成空数组。已安装源的 `source_test` 只核对所选列表方法和条目数组，不保证详情或播放可用（区别于订阅导入前的 `source_probe_subscription` 播放探测）。

## 验证命令

```sh
cargo test --manifest-path src-tauri/Cargo.toml --lib source::
pnpm exec tsc -p sdk/source-plugin/v1/tsconfig.json
node scripts/pack-source.mjs examples/sources/demo-offline --check
node scripts/check-shell-purity.mjs
```

标准版 [CI](../../.github/workflows/ci.yml) 在前端校验里独立检查 v1 的 [SDK 类型声明](../../sdk/source-plugin/v1/index.d.ts)。
作者预检和离线示例的打包流程见[开发指南](../source-plugins/README.md#3-预检打包和导入)；
预检不执行第三方代码，运行时兼容性仍由客户端导入与相应功能验证。
