# 0.1.1 实验复核

[完整分析](REPORT.md) · [汇总](results/summary.json) · [脱敏记录](results/evidence.json)

### 从已有数据复算

仓库根目录执行。以下操作不收费，Node.js 24 可用。

~~~powershell
node bench/v2/analyze.mjs
node --test bench/v2/test.mjs bench/test.mjs
npm run verify
~~~

第一条从已保存的记录生成 CSV 和统计汇总。测试对本次发布快照核对三组条件、请求费用、失败重试、第五批动作与仓库覆盖。设置环境变量 CHECK_TESTED_BUILD=1 可附加比对已构建的 lib/agent.js 和实测包指纹，重构或更换构建器后可能不同。

### 如何理解文件

- factorial.mjs 以三份来自 0.1.0 真实运行的交接作为固定输入。base 保留开场题和历史中的当前请求，fold 收起开场题，tail 将当前原文从历史移至交接后独立文本块，both 同时应用两项。每组四轮，各条件在四个位置上各出现一次。
- freeze.mjs 核验十个用户提示后，从第四批结束处分支，重放已知交接调用，提取请求模板。只在显式启用计费时真实生成下一步。历史会话从用户本机隔离测试目录读取，不随报告发布。
- long.mjs 执行原来的七批长任务，仅原生 Standard 和新版插件。中断的会话不会被当作完成样本。完整对照用实际成功的那次执行，账本保留此前所有有回执的使用量。
- repository.mjs 固定 Git 提交、公开 Rust 源文件列表和评分标准。code-review.mjs 为每个预设创建单独会话，允许原生 read、会话记忆工具和只记录进度的 submit_review。返回值不含标准答案。
- ledger.mjs 限制网络目的地、模型、输出和本轮预算。按当前测试采用的高峰价预留，缺回执请求另留足一次 512K 窗口和最大输出的费用。表格为估算，实际扣费以提供方为准。只有收到 ECONNRESET 且请求未被取消时才尝试一次传输重试，早期两次中断发生在加入该逻辑之前。

### 新实验的运行顺序

以下命令包含真实付费步骤。需使用带 DSH 凭据的新工作副本、已有依赖及包含指定提交的 OpenAI Codex Git 仓库。只从指定提交读取列出的公开文件，不读取其工作树变更。始终串行运行，同一轮共用 .scratch/v2 账本，避免并行争用预算。新的服务端采样结果可能不同。本机旧会话分支和服务端缓存均不能从脱敏记录重建。

1. 如需从头复现冻结消融，先用原版 57897f9 的代码在同一工作目录运行上轮三组主任务，保留 .scratch/benchmark 和隔离会话后再回到本版。上轮任务独立计费，见 [上轮说明](../README.md)。已有原始隔离会话时不要再执行上轮。没有旧会话时可仅作离线复算，或独立执行新版配对与仓库测试。
2. 构建本版。下例中的 CODEX_BENCH_REPO 应指向 OpenAI Codex 本地 Git 仓库根目录。省略 --use-api-credit 可离线核验模板、题目以及审查工具。离线编码器检查需要旧会话。

~~~powershell
npm run build
node bench/v2/factorial.mjs --verify-wire
node bench/v2/factorial.mjs --use-api-credit
foreach ($case in 'A','B','C') {
  node bench/v2/long.mjs $case --use-api-credit
  if ($LASTEXITCODE -ne 0) { throw "回归中断 $case" }
}
node bench/v2/code-review.mjs
node bench/v2/code-review.mjs --use-api-credit
node bench/v2/analyze.mjs --collect
~~~

3. 只有确认上一运行因传输失败而中断时，才在组名后加参数 2 启动第二次独立运行。已完整结束的同组对照臂会跳过。--collect 要求完整的消融、回归、仓库运行和对应源码，导出到 .scratch/v2/export，不覆盖随仓库交付的结果。原始私有会话、凭据和源码分卷不进入发布包。
