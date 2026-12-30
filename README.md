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

- **进度只记一遍。** 模型在工作中更新进度笔记，写下已验证的结果、待办和证据编号。换窗时直接沿用笔记，需要原文时再按编号回查。
- **给交接留出空间。** 插件同时跟踪当前上下文总量和本窗口新增量，提前提醒模型整理进展。来不及交接时，插件用已有记录在本地换窗。
- **尽量复用缓存。** 窗口内保持系统提示稳定，换窗时尽量保留连续前缀。空间有限时，优先保留当前请求和尚未读到的工具结果。

## 工作原理

```mermaid
flowchart TD
    accTitle: Token Budget 如何在同一会话中换窗
    accDescr: 模型逐步维护笔记，主动请求换窗。预算到达上限时插件也可直接换窗。新窗口可以继续查阅会话历史。
    budget["双重预算"] -->|阶段提醒| model["模型"]
    log["dsh 会话日志"] --> memory[("笔记与历史索引")]
    budget -->|达到上限| rebuild["本地换窗"]
    model -->|更新笔记| memory
    model -->|请求换窗| rebuild
    memory -->|选取资料| rebuild
    rebuild --> nextWin["新窗口"]
    memory -.->|按需回读| nextWin
```

Token Budget 继承 dsh 的**智能体模式**。模型通过 `run_code` 调用工具，可以先在程序里筛选大段日志，再把关键结果放进上下文。插件给程序输出和内部工具结果分别编号，方便按需回查。

模型用 `write_note` 保存进展，用 `new_context` 请求换窗。插件等本批工具返回，优先带入当前进度和高优先级笔记。其他笔记提供标题、编号和预览。进度笔记里新引用的截图或日志只在下一窗尝试自动加载，以后仍能按编号回读。

插件只管理上下文。模型可以自主决定是否重新调用工具，换窗不会自动重启已经结束的任务。

## 快速开始

在 dsh 侧栏打开「插件 → 添加插件」，粘贴以下仓库地址，安装并启用插件。

```text
https://github.com/iDecisionTree/dsh-token-budget
```

按提示重启 dsh，在新任务的模式选择器中选择 **Token Budget**。这是独立预设，无需开启传统模式，也不会改变宿主默认模式。若升级宿主后入口消失，参见[宿主兼容与升级](./docs/GUIDE.md#宿主兼容与升级)。

在「设置 → Token Budget」查看或调整预算。需要手动换窗时，输入 `/new-context`。原生 `/compact` 仍可使用。

<details>
<summary>查看预算设置界面</summary>

![dsh 中的 Token Budget 设置页，显示总预算、新增额度和交接缓冲区的分配](./docs/settings.png)

</details>

[预算计算](./docs/GUIDE.md#预算如何计算) · [数据与隐私](./docs/GUIDE.md#数据与隐私) · [从源码构建](./docs/GUIDE.md#从源码构建) · [来源与许可](./NOTICE.md)
