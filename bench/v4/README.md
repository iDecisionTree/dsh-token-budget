# 0.1.3 实验复核

[分析](REPORT.md) · [交互图](results/trace.html) · [脱敏证据](results/evidence.json) · [统计表](results/summary.json)

在项目根目录用 Node.js 24 运行以下命令，可从已保存记录离线复算，不需要 API 额度。

~~~powershell
node bench/v4/analyze.mjs
node --test bench/v4/test.mjs
npm run verify
~~~

测试针对发布快照。构建后设置 CHECK_TESTED_BUILD=1 可以核对本地 lib/agent.js 的 SHA-256 是否与实测新版相同。旧版指纹取上一轮已发布的 0.1.2 证据。时间字段使用 UTC，费用列为本轮空闲价估算。

## 重新实测

下列步骤会计费，需使用隔离工作副本、已有 DSH 凭据、两版的原始构建、上轮 A 组指定会话以及公开 Codex 仓库。测试限定北京时间 12:00 至 13:55 发起请求，按本次费率和新增 10 元计算。重新运行前请核对服务端定价和授权。所有调用串行使用 .scratch/v4 的单独账本，未返回用量时另计预留。原始会话、凭据及源文件分卷不随报告分发。

- 冻结现场需要 .scratch/v4/fixtures.json。它是两条记录组成的数组，每条包含 fixture（上轮隔离 test-* 目录名）、id（该目录中对应会话 ID）、growth 和 stages。原实验依次取 256 的 [3,5]、320 的 [4,7]，均为 0.1.2 的 A 组。脚本核对用户提示和历史记录，在恢复的交接后只生成一次动作，不执行提出的工具。省略 --use-api-credit 只做离线编码检查。
- 设置 CODEX_BENCH_REPO 指向包含上一轮固定 Git 提交的公开仓库。在保留本版实验脚本的测试目录中先使用已核验的旧版 lib 和版本信息，再恢复本版并构建。两版使用同一套仓库材料和评分逻辑，脚本校验旧版构建指纹。

~~~powershell
node --experimental-strip-types bench/v4/frozen.mjs --use-api-credit
node --experimental-strip-types bench/v4/frozen.mjs --fresh --use-api-credit
foreach ($g in 256,320,384) {
  node bench/v2/long.mjs A "--growth=$g" --receipts=v012 --use-api-credit
  if ($LASTEXITCODE -ne 0) { throw "旧版回归中断 $g" }
}
node bench/v2/code-review.mjs --trial=g384 --receipts=v012 --use-api-credit

# 在同一测试目录恢复新版并构建
npm run build
foreach ($g in 384,320,256) {
  node bench/v2/long.mjs A "--growth=$g" --receipts=v013 --use-api-credit
  if ($LASTEXITCODE -ne 0) { throw "新版回归中断 $g" }
}
node bench/v2/code-review.mjs --trial=g384 --receipts=v013 --use-api-credit
node bench/v2/long.mjs B --growth=384 --receipts=v013 --use-api-credit
node bench/v2/long.mjs C --growth=384 --receipts=v013 --use-api-credit
node bench/v4/check-events.mjs
node bench/v4/analyze.mjs --collect
~~~

最后两条离线命令从本机隔离会话核对操作记录，并导出到 .scratch/v4/export。保留测试目录直到核对完成。再次采样的换窗时间、费用和模型表现可能不同。
