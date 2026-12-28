# 0.1.2 实验复核

[实测分析](REPORT.md) · [逐请求图](results/trace.html) · [回执与中断](results/requests.csv) · [交接记录](results/windows.csv) · [消融动作](results/choices.csv) · [审查答案](results/answers.csv)

## 离线复算

在仓库根目录运行以下命令。Node.js 24，无须 API 额度。

~~~powershell
node bench/v3/analyze.mjs
node --test bench/v3/test.mjs
npm run verify
~~~

analyze.mjs 从本轮 evidence.json 和上一轮仓库材料清单重新生成 CSV、汇总和离线图。测试针对发布快照。设置 CHECK_TESTED_BUILD=1 可核对已构建的 lib/agent.js 与本轮受测版本哈希。仓库换窗点通过实际 DSH 交接事件和逐请求输入下降超过 100,000 的位置按顺序配对，并校验次数。直接正确提交要求下一次请求就产生该模块的正确提交。正文记录了任务结果，不能从单个标记推断其他请求失败。

## 使用本机历史回放

frozen.mjs 和 boundary.mjs 需要上轮经过验证的第 11 模块历史。它们只接受指定隔离工作目录和会话，先核对用户问题、事件位置和交接。真实会话 ID、凭据、思考原文和源码分卷均未提交。

- DSH_BENCH_FIXTURE 取上轮 .scratch 下专用 test-* 目录名，DSH_BENCH_SESSION 取该目录内 0.1.1 仓库审查的隔离会话 ID。
- CODEX_BENCH_REPO 指向包含固定提交的本地 openai/codex 仓库。审查只读取 Git 对象。用量表已脱敏，另一次运行中的缓存状态和生成内容可能不同。
- node bench/v3/frozen.mjs 离线校验四种请求编码。node --experimental-strip-types bench/v3/boundary.mjs 重建选定事件之前的内存会话，使用 DSH 原生计量和本版重建逻辑，比较三档初始化上限。没有对应旧会话时，可用已发布证据复算。

## 重新计费实测

以下命令使用真实凭据并收费。不同轮次的账本分别放在 .scratch/v2 和 .scratch/v3。测试串行执行，禁止在两个进程中同时消耗同一账本。v3 在发请求前检查已知用量、未返回回执的预留以及下一次请求预留。预估按本次 20 元与高峰价，重跑前应核对单价和额度。已有相同运行时会跳过或拒绝重复。

1. 在隔离工作副本中准备上轮 0.1.1 的构建产物和历史，保留本版测试脚本。先做冻结交接消融，再用 --trial=v011 和 --trial=standard 测试。v011 会核对上轮构建指纹。构建本版后再测三档，不要覆盖真实配置。
2. 按以下顺序执行，先确认各条命令成功、剩余额度足够，再继续下一项。每轮模型行为会变化，完整重跑未必重复出现本次的自然兜底。

~~~powershell
node bench/v3/frozen.mjs --use-api-credit
node bench/v2/code-review.mjs --trial=v011 --use-api-credit
node bench/v2/code-review.mjs --trial=standard --use-api-credit
npm run build
node --experimental-strip-types bench/v3/boundary.mjs
foreach ($g in 320,384,256) {
  node bench/v2/code-review.mjs "--trial=g$g" --use-api-credit
  if ($LASTEXITCODE -ne 0) { throw "仓库任务中断 $g" }
}
foreach ($k in 'A','B','C') {
  node bench/v2/long.mjs $k --growth=384 --use-api-credit
  if ($LASTEXITCODE -ne 0) { throw "默认配置中断 $k" }
}
node bench/v2/long.mjs A --growth=256 --use-api-credit
node bench/v2/long.mjs A --growth=320 --use-api-credit
node bench/v3/analyze.mjs --collect
~~~

--collect 导出到 .scratch/v3/export。新样本若换窗前后的输入差小于该报告的识别阈值，脚本会中止校验，需按会话事件逐项核对。不要把隔离会话数据库、绝对路径和本机源会话定位文件作为报告分发。
