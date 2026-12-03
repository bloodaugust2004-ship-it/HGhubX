# 视频源插件

## 责任与事实来源

[插件开发指南](../source-plugins/README.md)是面向作者的接口入口。本页说明客户端内部边界。
插件负责上游请求、解析和 ID；客户端负责导入、信任判断、调用、媒体路由和本地片库。

| 边界 | 代码 |
| --- | --- |
| 包格式、版本、验证、分享口令 | [manifest.rs](../../src-tauri/src/source/manifest.rs)、[verify.rs](../../src-tauri/src/source/verify.rs) |
| 导入、更新、回滚、检测、激活 | [commands.rs](../../src-tauri/src/source/commands.rs)、[store.rs](../../src-tauri/src/source/store.rs) |
| 设置内视频源管理、检测清理与口令导出 | [SourceManager.tsx](../../src/features/settings/SourceManager.tsx)、[sourceOrganization.ts](../../src/features/settings/sourceOrganization.ts)、[useSourceChecks.ts](../../src/features/settings/useSourceChecks.ts) |
| Android 外部文件接收与自动导入 | [SourceFileImports.kt](../../src-tauri/android/SourceFileImports.kt)、[sourceFileImport.ts](../../src/shared/lib/sourceFileImport.ts)、[AcceptedApp.tsx](../../src/app/AcceptedApp.tsx) |
| 设置内视频源管理与首启引导 | [SourceManager.tsx](../../src/features/settings/SourceManager.tsx)、[SourceOnboarding.tsx](../../src/app/startup/SourceOnboarding.tsx)、[store.tsx](../../src/shared/model/store.tsx) |
| 方法调用、网络及持久宿主原语 | [runtime.rs](../../src-tauri/src/source/runtime.rs)、[业务 IPC](../../src-tauri/src/api/) |
| 前端接口与卡片类型 | [api.ts](../../src/shared/api/api.ts)、[types.ts](../../src/shared/api/types.ts) |
| 标准版与 TV 的源更新入口 | [sourceAutoUpdate.ts](../../src/shared/model/sourceAutoUpdate.ts)、[TvProvider.tsx](../../src/tv/TvProvider.tsx) |
| 作者工具与无网络样例 | [pack-source.mjs](../../scripts/pack-source.mjs)、[demo-offline](../../examples/sources/demo-offline/) |

## 运行时路径和失败行为

1. 导入读取 JSON 或解码分享口令；远程导入先读取 HTTPS 内容。包校验与签名检查通过后，
   宿主调用可选的 `init`，然后安装。更新要求相同 ID、较高版本；初始化失败保留旧版。
2. 激活源后，业务 IPC 根据源能力转发 JSON 参数。每次方法调用新建 QuickJS 上下文；
   地址策略、超时、授权及 KV 由宿主处理。插件返回的 JSON 由调用端解释。
3. 视觉和播放只使用客户端媒体路由。源线路与普通媒体地址分离，详见
   [上游线路](upstream-lines.md)和[网络、代理与媒体](network-proxy-media.md)。
4. 插件 KV 随源 ID 持久化，不随线路切换或同 ID 更新丢弃；移除源会删除对应 KV。
   用户的本地片库独立，不能用卸载源或清空片库代替 ID 兼容迁移。
5. 成功空列表与方法失败必须分开。浏览器里看到「无结果」不代表请求成功，排查时应核实
   插件是否把 HTTP 错误吞成空数组。检测只核对所选列表方法和条目数组，不保证详情或播放可用。
6. 标准版「设置 → 视频源」支持为单条已安装源调用 `source_export_share_code` 复制 `hghubx-src://`
   分享口令（仅导出包体，不含插件 KV、凭据与本地整理状态）；自动写入剪贴板失败时切入面板内
   只读口令视图供重试或手动全选复制。
7. 已安装视频源支持按上次检测状态（「检测未通过」含 `unreachable`／`failed`、「检测通过」仅 `passed`，
   未检测项不归入任一状态）筛选；在「批量管理」中显示各源最近检测标签并提供「仅未通过」勾选，
   非批量状态下存在未通过项且已安装至少 2 个源时提供「清理未通过（N）」快捷入口预选未通过项并
   沿用二次移除确认；批量或单条移除清零当前未通过项后自动退回「全部」筛选。
8. Android 标准版支持在文件管理器中选择 HGhubX 打开 JSON 文件，以及在工作应用里分享单个
   JSON 文件到 HGhubX。原生端在后台读取最多 512 KB 的 UTF-8 JSON 对象，去除文件开头的 BOM；
   前端对有效文件直接调用既有 `source_resolve_import` 加载，不再弹出中间二次确认框；仅在遇到
   订阅 JSON 时直接打开站点选择器，或在读取失败／校验失败／空文件／超限时弹窗展示文件名与错误。
   包校验、签名与初始化流程不变，取消、关闭错误弹窗或成功导入后按 ID 消费对应消息，队列最多 8 个。
9. 应用内「文件」选源入口（[SourceManager.tsx](../../src/features/settings/SourceManager.tsx) 与
   [SourceOnboarding.tsx](../../src/app/startup/SourceOnboarding.tsx)）在选定非空文件后直接发起导入，
   不把文件内容写入输入框等待二次点击「导入」（空文件或读取失败直接提示错误，不覆盖已有草稿）。
   在「设置 → 视频源」（含从无源引导页打开的设置页）导入或切换活动源后，客户端仅清理内容子页面并
   保留设置页面与「视频源」管理面板，不立即自动返回主页；直接在首次无源引导页导入并激活后仍直接进入主页。

## 验证

标准版 [CI](../../.github/workflows/ci.yml) 在前端校验里独立检查 v1 的 [SDK 类型声明](../../sdk/source-plugin/v1/index.d.ts)。
作者预检和离线示例的打包流程见[开发指南](../source-plugins/README.md#3-预检打包和导入)；
预检不执行第三方代码，运行时兼容性仍由客户端导入与相应功能验证。
