# DSH 长任务配对实验

[实测分析](REPORT.md) · [离线逐请求图](results/trace.html) · [逐请求 CSV](results/requests.csv) · [逐阶段回答和评分](results/stages.csv) · [脱敏原始记录](results/evidence.json) · [统计汇总](results/summary.json)

## 离线复核

在仓库根目录运行。下列命令不会消耗 API 额度。

~~~powershell
node bench/analyze.mjs
node --test bench/test.mjs
~~~

前一条从已发布的 evidence.json 重新计算汇总、两份 CSV 和离线图。后一条会核对本次快照的数据完整性、计费口径、题目指纹、评分与分支归属。tests 使用本次快照的实际条件，包括一次输出截断。预检真实 DSH 文件读取、用本地脚本替代模型时可在构建后运行以下命令。

~~~powershell
npm run build
node bench/run.mjs ABC
~~~

## 重新实测

以下命令会产生真实费用。用新的工作副本和已有 DSH 凭据，先装好锁文件指定的依赖并完成构建。建议使用 Node.js 24，保留 LF 换行，代码题通过函数源码生成。每组单独启动、按顺序执行，同一个账本记录所有请求。运行目录已存在相同实验时，脚本拒绝覆盖。不要并发运行多份计费脚本。

~~~powershell
foreach ($case in 'A','B','C') {
  node bench/run.mjs $case --use-api-credit
  if ($LASTEXITCODE -ne 0) { throw "主实验中断 $case" }
  node bench/inspect.mjs $case
  if ($LASTEXITCODE -ne 0) { throw "会话校验失败 $case" }
}
foreach ($mode in '--recover','--probes') {
  foreach ($case in 'A','B','C') {
    node bench/run.mjs $case $mode --use-api-credit
    if ($LASTEXITCODE -ne 0) { throw "分支实验中断 $case $mode" }
  }
}
node bench/analyze.mjs --collect
~~~

新结果导出到 .scratch/benchmark/export。--partial 可在主实验完成后用来查看初步数值。原始实验的首次校准触及 4,096 输出限制，记录为 probe0。正式代码题均使用 12,288，记录为 probe0-12k、probe3-12k、probe5-12k。再次实测只运行正式题。

### 运行与数据隔离

- run.mjs 用原生 Standard 和 Token Budget 两个预设，在独立的 .scratch/test-* 目录生成日志。DSH 从既有凭据路由取用密钥，不接入日常会话。基准只允许读取本组生成的文件和使用会话记忆工具。代码题与跨批复核不能读文件。关闭自动标题、重试和遥测。
- 只放行指定 Flash 模型的官方 Messages 请求。按本次高峰价累计到 20 元后停止发新请求。最后一次请求和服务端未返回 usage 的费用会造成偏差。改价后应先复核费率。摘要使用 DSH 原生上限，任务请求和独立代码题分别限制输出。
- tasks.mjs 固定随机种子，在发出请求前生成题目、标准答案与摘要指纹。两个预设共享同一组材料。inspect.mjs 通过会话事件核验交接前后的问题、输出与文件引用。probe.mjs 只从与合成问题完整匹配的会话创建分支。
- .scratch/benchmark/sources.jsonl 仅供本机定位本次实验的隔离会话。请保留该目录直到分支测试完成。发布结果省略绝对路径、会话 ID、密钥、请求头、思考原文和完整消息。requests.csv 的 time_utc 为 UTC，耗时为毫秒。
- 原始结果按阶段原样评分。重发路径从首次缺文件的批次结束处新建分支，原题再发一次，接着执行剩余阶段。同一路径里失败请求仍计费，评分用重发后的结果。正式代码题分支互不继承答案，实际花费按请求账本去重，不能把不同路径的总价相加。
