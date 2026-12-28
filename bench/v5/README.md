# 复核 0.1.4 的换窗实验

[报告](REPORT.md) · [统计表](results/summary.json) · [精简后的实验记录](results/evidence.json) · [全部回执和未回执请求](results/requests.csv)

## 用公开记录离线重算

在仓库根目录使用 Node.js 24。以下命令不发出 API 请求，测试直接对实验记录评分。分析脚本从 `results/evidence.json` 重建汇总和 CSV。保留的原生 Standard 对照来自 `bench/v2`，0.1.3 构建指纹取自 `bench/v4`。运行前需保留这两个目录。

~~~powershell
node bench/v5/analyze.mjs
node --test bench/v5/test.mjs
~~~

如需核对本版本的产物，先执行 `npm.cmd ci --ignore-scripts` 和 `npm.cmd run verify`。在当前 PowerShell 进程中将 `$env:CHECK_TESTED_BUILD = '1'` 后单独执行 `node --test bench/v5/test.mjs`。该额外检查比较 `lib/agent.js` 与真实回执关联的构建指纹。

- [请求](results/requests.csv)按时间排序，时间戳为 UTC。唯一请求由实验、任务、方案、重复序号和 n 确定。连接重置记录沿用同一逻辑编号，缺失用量时对应列为空。
- [重放](results/replay.csv)的 source 为共同交接正文摘要，digest 为各处理条件下的正文摘要。resume 只评分首步，recall 允许最多 6 个模型请求、36 次历史操作。工具调用可并行发出，所以工具数可能多于模型请求数。
- [换窗](results/selection.csv)的 results 依次列出编号、优先级、保留请求、实际保留状态、带入字符数、原始字符数。旧版没有 mode 字段，表中的 auto 表示未显式选择。unread 统计尚未送给模型的结果。next 指该会话首次使用这份交接的请求编号。
- [回合](results/turns.csv)记录实际打开的文件、换窗、执行记录、回答和逐项得分。源码审查的逐模块作答和混合交接实测分别位于 evidence 的 answers 和 mixed。

## 真实运行所需的独立资料

完整重跑会生成新的模型输出和账单，必须使用新的隔离工作副本、已获授权的额度和适用的费率。实验脚本只在显式添加 `--use-api-credit` 后发送请求。配置来自隔离测试目录，复用已有 DSH 凭据。切勿发布 `.scratch` 下的原始会话、索引和本机路径。

1. 保留本版测试脚本，先加载 0.1.3 的 lib 和对应版本信息，运行完旧版后再还原 0.1.4 并构建。旧版可从本地提交 `304a35c` 构建。设置 CODEX_BENCH_REPO 指向包含 [Codex 固定提交](https://github.com/openai/codex/tree/966b4b198f0ab6743ef3b98460abec5cd198d910) 的仓库。源码分卷脚本核对 Git 对象及任务摘要。
2. 冻结重放额外依赖上轮隔离会话和 `.scratch/v4/sources.jsonl`。查找 A 组的 v013-384、v013-256，检查全部用户输入与选中的五份历史结果，保留原模型配置和当时的工具定义。原始会话不随仓库分发。没有它们仍可离线重算本报告或独立运行新任务，但不能逐字复原当时的提示。省略付费标志运行 replay 只检查请求编码。
3. 本轮按北京时间 12:00 至 13:55 限制发起时间，在 `.scratch/v5` 中串行记账。每次请求前为所有缺失回执和即将发出的请求按 512K 未命中输入及最大输出留足空间，总上限 10 元。不要并行启动这些脚本，或把本轮单价直接用于其他时段。

以下为原始执行顺序。每条命令都需检查退出状态，失败后先核对账本。完成一次新采样后，不能假定本次快照的精确分数和用量会再次出现。

~~~powershell
# 保留本版实验脚本，使用已核对的 0.1.3 构建
node bench/v2/long.mjs A --growth=384 --retention=v013 --use-api-credit
node bench/v2/long.mjs A --growth=256 --retention=v013 --use-api-credit
node bench/v2/code-review.mjs --trial=g384 --retention=v013 --use-api-credit
node --experimental-strip-types bench/v5/replay.mjs --use-api-credit
node bench/v2/long.mjs B --growth=384 --retention=v013 --use-api-credit
node bench/v2/long.mjs C --growth=384 --retention=v013 --use-api-credit

# 还原 0.1.4 版本和源码
npm.cmd run build
node bench/v2/long.mjs A --growth=256 --retention=v014 --use-api-credit
node bench/v2/long.mjs A --growth=384 --retention=v014 --use-api-credit
node bench/v2/code-review.mjs --trial=g384 --retention=v014 --use-api-credit
node bench/v2/long.mjs C --growth=384 --retention=v014 --use-api-credit
node bench/v2/long.mjs B --growth=384 --retention=v014 --use-api-credit
node bench/v5/explicit.mjs --use-api-credit

# 只读取本次隔离会话，导出至 .scratch/v5/export
node bench/v5/inspect.mjs
node bench/v5/analyze.mjs --collect
~~~

导出脚本不会复制会话 ID、凭据、完整提示、原始工具正文或模型思考内容。实验中的文件和工具限制只属于测试环境。
