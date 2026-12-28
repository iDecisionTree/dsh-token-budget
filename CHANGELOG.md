# 更新日志

[项目首页](./README.md) · [使用指南](./docs/GUIDE.md) · [架构设计](./docs/ARCHITECTURE.md)

## 0.1.8 · 在设置页检查更新

2026-12-28 · [查看提交](https://github.com/iDecisionTree/dsh-token-budget/commit/0e524ccb1932f10d4dc78cc74c61f6b6e166084c)

- 在「设置 → Token Budget」底部显示当前插件版本，点击「检查更新」即可与 GitHub 主分支比较。打开设置时不会自动联网。
- 发现新版后显示版本号、更新摘要和完整日志链接。通过 GitHub 默认分支安装的桌面版用户可复制更新命令，完全退出 DSH 后自行执行。
- 网络请求失败时可以重试，剪贴板不可用时可以手动选中命令。检查更新不会更改预算设置或安装插件。

## 0.1.7 · 改进换窗交接与预算提醒

2026-12-28 · [查看提交](https://github.com/iDecisionTree/dsh-token-budget/commit/614dec91f9d12b4f90edc3e633300a0349ada001)

- 交接缓冲区默认固定为 64K。两次提醒分别取扣除缓冲区后可工作额度的 75% 和 85%。按默认设置，本窗口新增到 240K、272K 时提醒，320K 时请求交接。上下文总量对应 336K、约 380.8K 和 448K，任一项先到即触发。设置页和 `budget_status` 都会显示触发点。
- `new_context` 同时识别顶层 `keep` 和嵌套的 `handoff.keep`，合并重复编号，回执列出找到和未找到的记录。
- 换窗时尽量带入 `keep` 点名的已读截图。其他截图可按图片类型检索，再凭编号从本会话的 dsh 附件中回读。附件缺失、模型不支持图片或预算不足时，保留可用的文字与编号。
- 标明笔记修订与交接的先后顺序。进度冲突时提示模型优先采用较新的交接，保留笔记原文和修订历史。
- 分开显示 `pwsh`、`bash` 的工具返回状态与进程退出码。缺少可靠的进程记录时标为 `unknown`。

**升级提示**　已保存的缓冲区设置会继续生效。若原来设为 32K，想使用新默认值，可在「设置 → Token Budget」中单独改为 64K。

## 0.1.6 · 改进渐进式笔记提醒

2026-12-28 · [查看提交](https://github.com/iDecisionTree/dsh-token-budget/commit/b37c0ad6080c4a8a73a0474c264c1195648db63d)

- 强化已有的两次预算提醒。默认在 75% 时提示记录已确认的约束或发现，在 85% 时提示补充交接所需的结论和更正。
- 已有笔记时提示最近修订的最多三个有效编号，鼓励更新对应笔记。没有新信息时建议跳过写入。
- 保留原有触发时机和次数，仍由模型自主决定是否写笔记。

## 0.1.5 · 修复 GitHub 安装

2026-12-28 · [查看提交](https://github.com/iDecisionTree/dsh-token-budget/commit/f771f4841987489671eb07d221731af3dcb766d1)

- 将 `lib/index.js`、`lib/agent.js` 和 `lib/client.js` 纳入仓库，修复从 GitHub 安装后缺少运行文件、插件无法激活的问题。安装时无需编译。
- 移除测试、实验脚本和报告，精简开发依赖，补齐从源码独立构建所需的依赖。

**从旧安装恢复**　如果 dsh 提示 `Cannot find module .../lib/index.js`，先保存工作，再从插件页移除旧安装。按[安装说明](./README.md#快速开始)重新安装并重启 dsh。若使用固定提交地址，请切换到包含修复的提交。无需删除会话、笔记或 dsh 配置目录。

## 0.1.4 · 按需保留已读工具结果

2026-12-28 · [查看提交](https://github.com/iDecisionTree/dsh-token-budget/commit/62025f053155f60dd636a1dd09af064fc6df1477)

- 对模型选中的已读大型工具结果，默认只带入首尾预览和历史编号。未读结果仍优先保留全文。
- 在 `new_context` 的 `keep` 列表中加入可选的 `mode`。优先级决定装入顺序，`mode: "full"` 单独请求全文，仍受初始化空间限制。

## 0.1.3 · 交接时标明工具执行状态

2026-12-28 · [查看提交](https://github.com/iDecisionTree/dsh-token-budget/commit/304a35c0f9fe91007c83516a20c72890635daf59)

- 继续当前请求时，附上最近最多 16 条工具执行记录，标明返回状态、保留程度和历史编号。
- 区分全文、预览和仅可回查的结果，方便模型决定是否重读。插件不拦截工具调用。

## 0.1.2 · 保护强制换窗时的未读结果

2026-12-28 · [查看提交](https://github.com/iDecisionTree/dsh-token-budget/commit/073ab8728fd2bbe9774d0cc6ffdd3ef3ea1aab43)

- 本地换窗时先为尚未送给模型的工具结果预留编号，再尽量装入全文。放不下的部分保留预览或可回读的编号。
- 在空间允许时，保留同一请求中与这批结果相关的一条简短前序回复。

## 0.1.1 · 保留正在处理的用户请求

2026-12-28 · [查看提交](https://github.com/iDecisionTree/dsh-token-budget/commit/dee66ddad01570a935cf5e535d81fd276cd7d739)

- 将已完成轮次的开场问题收进历史，避免它在换窗后再次被当作当前任务。
- 在交接内容后独立保留本轮仍需处理的用户原文和附件，避免重复投递。

## 0.1.0 · 首次发布

2026-12-28 · [查看提交](https://github.com/iDecisionTree/dsh-token-budget/commit/93b7a9f991d4704cbe4b66129f4c4acfadf96d46)

- 提供独立的 Token Budget 预设和设置页，支持总预算、单窗口新增预算、阶段提醒和交接缓冲区。
- 加入模型主动交接、本地兜底和手动 `/new-context` 命令，保留 dsh 原生 `/compact`。
- 提供会话级笔记、修订历史、关键词检索和按编号回读工具结果的能力。
