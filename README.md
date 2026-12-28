<p align="center">
  <img src="./icon.svg" width="80" height="80" alt="">
</p>

<h1 align="center">Token Budget</h1>

<p align="center">
  DeepSeek Harness 的长任务上下文管理插件<br>
  在同一会话里切换上下文，保留当前目标、关键结论和可回查的原始记录。
</p>

<p align="center">
  <a href="#快速开始"><strong>快速开始</strong></a> ·
  <a href="./docs/GUIDE.md">使用指南</a> ·
  <a href="./docs/ARCHITECTURE.md">架构设计</a> ·
  <a href="./CHANGELOG.md">更新日志</a>
</p>

## 设计理念

假设你让模型「修复用户改名后仍显示旧名字的问题，但别改公开接口」。模型读了几十份日志，发现缓存清空后，一个较早发出的请求又把旧名字写了回去。开始改代码时，它需要记住你的约束、这条发现，以及能核对执行顺序的两行日志。

Token Budget 让模型把这些信息带入更短的上下文，其他材料留在会话历史里，随时可以回查。这个过程称为**换窗**。它不会新建会话，也不会改变工作区。

- **让模型选择下一步需要的材料。** 用笔记记录约束和结论。已读的大段输出可以只带预览和编号，需要逐行比对时再指定全文。
- **给交接留出空间。** 插件同时跟踪当前上下文总量和本窗口新增量，提前提醒模型整理进展。来不及交接时，插件用已有记录在本地换窗。
- **尽量复用缓存。** 窗口内保持系统提示稳定，换窗时尽量保留连续前缀。空间有限时，优先保留当前请求和尚未读到的工具结果。

## 工作原理

```mermaid
flowchart TD
    accTitle: Token Budget 如何在同一会话中换窗
    accDescr: 模型收到预算提醒后提交交接，达到上限时插件也可直接换窗。新窗口可以继续查阅会话历史。
    budget["双重预算"] -->|阶段提醒| model["模型"]
    log["dsh 会话日志"] --> memory[("笔记与历史索引")]
    budget -->|达到上限| rebuild["本地换窗"]
    model -->|提交交接| rebuild
    memory -->|选取资料| rebuild
    rebuild --> nextWin["新窗口"]
    memory -.->|按需回读| nextWin
```

模型通过 `new_context` 提交进展、下一步和需要的历史编号。插件等当前批次的工具返回后再换窗，并标明哪些操作已执行、哪些结果保留了全文。模型如果需要核对原文，可以按编号从当前会话的 SQLite 索引中分段读取。

插件只管理上下文。模型可以自主决定是否重新调用工具，换窗不会自动重启已经结束的任务。

## 快速开始

在 dsh 侧栏打开「插件 → 添加插件」，粘贴以下仓库地址，安装并启用插件。

```text
https://github.com/iDecisionTree/dsh-token-budget
```

按提示重启 dsh，新建会话并选择 **Token Budget** 预设。原有的 Standard 会话保持不变。

在「设置 → Token Budget」查看或调整预算。需要手动换窗时，输入 `/new-context`。原生 `/compact` 仍可使用。

<details>
<summary>查看预算设置界面</summary>

![dsh 中的 Token Budget 设置页，显示总预算、新增额度和交接缓冲区的分配](./docs/settings.png)

</details>

[预算计算](./docs/GUIDE.md#预算如何计算) · [数据与隐私](./docs/GUIDE.md#数据与隐私) · [从源码构建](./docs/GUIDE.md#从源码构建) · [来源与许可](./NOTICE.md)
