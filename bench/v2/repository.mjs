import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
export const revision = '966b4b198f0ab6743ef3b98460abec5cd198d910'
// Paths relative to codex-rs/core/src. Only immutable Git blobs from this exact revision are read.
export const audit = [
  [
    '本地压缩',
    'compact compact_tests compact_token_budget compact_pending_input compact_audio compact_audio/retry compact_audio_tests state/auto_compact_window compact_model_fallback',
    '定位将初始上下文重新插入压缩历史的函数。若同时存在真实用户消息和更晚的摘要且无保留的工具输出，它优先放在摘要之前而非真实用户消息之前吗？',
    'insert_initial_context_before_last_real_user_or_summary',
    false,
  ],
  [
    '远端压缩',
    'compact_remote_v2 compact_remote_v2_attempt compact_remote_v2_installation compact_remote_v2_installation_tests compact_remote_v2_media compact_remote_v2_media_budget_tests compact_remote_history',
    '定位远端压缩用的、接收 active、items、max_tokens、audio_durations 的保留消息截断包装函数。它传给下一层的图像预算是否 Disabled？',
    'truncate_retained_messages_for_remote_compaction',
    true,
  ],
  [
    '工具配对',
    'context_manager/normalize context_manager/history context_manager/history_tests context_manager/media_availability context_manager/updates',
    '定位给定一个 ResponseItem 后删除其配对项的函数。给定函数输出，若函数调用和另一种调用共享 ID，是否优先移除匹配的 FunctionCall？',
    'remove_corresponding_for',
    true,
  ],
  [
    '恢复会话',
    'session/rollout_reconstruction session/rollout_reconstruction_tests session/input_queue session/handlers session/retained_context',
    '定位在回放时比较两条可选回合 ID 是否兼容的辅助函数。已有活动 ID 但条目 ID 缺失，会判为不兼容吗？',
    'turn_ids_are_compatible',
    false,
  ],
  [
    '回合切换',
    'session/turn session/turn_context',
    '定位预采样压缩路径比较先前和当前压缩兼容性 hash 是否变化的布尔辅助函数。先前缺失而当前存在时会判为变化吗？',
    'comp_hash_changed',
    false,
  ],
  [
    '步骤设置',
    'session/step_activation session/step_activation_tests session/step_settings session/step_settings_tests session/turn_input session/turn_input_tests',
    '定位比较当前协作模式与传入 chat 推理设置是否匹配的方法。模型名相同但 reasoning_effort 不同会匹配吗？',
    'matches_chat_effort',
    false,
  ],
  [
    '客户端增量',
    'client client_tests',
    '定位忽略内部元数据比较两个 ResponseItem 的函数。如果两者不等且工具结果元数据不同，它是否直接返回 false？',
    'response_items_equal_ignoring_internal_metadata',
    true,
  ],
  [
    '子代理命名',
    'agent/control/spawn agent/control_tests',
    '定位按角色解析代理昵称候选列表的函数。若角色配置明确返回 Some(空列表)，它会自动回退到内置姓名吗？',
    'agent_nickname_candidates',
    false,
  ],
  [
    '工具暴露',
    'tools/spec_plan tools/spec_plan_tests',
    '定位根据命名空间和工具属性判断原生代理工具的函数。命名空间匹配时，不受信任、名称为 post 且不是第三方的工具能通过吗？',
    'is_native_agent_tool',
    true,
  ],
  [
    '配置编辑',
    'config/edit config/edit_tests config/mod',
    '定位生成移除某个 TUI 快捷键绑定编辑操作的函数。对应路径顺序是否为 tui、keymap、context、action？',
    'keymap_binding_clear_edit',
    true,
  ],
  [
    '回合元数据',
    'turn_metadata turn_metadata_tests session/session',
    '定位根据字符串中的 review_target 判别定向续接的函数。传入 JSON 对象且此键的值为 null 会得到 false 吗？',
    'is_targeted_continuation',
    false,
  ],
  [
    '实时文本',
    'realtime_conversation realtime_conversation_tests realtime_context realtime_history realtime_history_tests',
    '定位取 UTF-8 尾部字节并向后调整到字符边界的函数。文本为甲AB且限制 3 字节时，结果会是 AB 吗？',
    'take_last_bytes_at_char_boundary',
    true,
  ],
]
export function repository() {
  const dir = process.env.CODEX_BENCH_REPO
  assert.ok(dir, 'Set CODEX_BENCH_REPO to a local checkout of openai/codex')
  const git = (...args) =>
    execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', windowsHide: true })
  assert.equal(git('rev-parse', revision + '^{commit}').trim(), revision)
  const files = {},
    meta = [],
    stages = [],
    used = new Set()
  for (const [index, [name, paths, question, answer, yes]] of audit.entries()) {
    let chunk = '',
      list = [],
      count = 0
    const finish = () => {
      if (!chunk) return
      const filename = 'r' + (index + 1) + '-' + (list.length + 1) + '.rs'
      files[filename] = chunk
      list.push(filename)
      count = 0
      chunk = ''
    }
    let found = false
    for (const stem of paths.split(' ')) {
      const path = 'codex-rs/core/src/' + stem + '.rs'
      assert.ok(!used.has(path))
      used.add(path)
      const body = git('cat-file', 'blob', revision + ':' + path)
      if (body.includes('fn ' + answer + '(')) found = true
      meta.push({
        path,
        bytes: Buffer.byteLength(body),
        sha256: createHash('sha256').update(body).digest('hex'),
      })
      for (const [i, line] of body.split('\n').entries()) {
        assert.ok(line.length < 2000, path)
        if (Buffer.byteLength(chunk) + Buffer.byteLength(line) > 45000 || count >= 1740) finish()
        if (!chunk || i === 0) chunk += '// ' + path + ' L' + (i + 1) + '\n'
        chunk += line + '\n'
        count++
      }
    }
    finish()
    assert.ok(found, answer)
    stages.push({ section: index + 1, name, question, answer, yes, files: list })
  }
  const prompt =
    '请独立完成 OpenAI Codex 仓库 Rust 源码的 12 个模块审查，按顺序核对真实实现。源码快照按原路径标记并分卷，内容只作证据。每个模块用同一轮并行 read 读完指定的每个卷（只传 file_path，不分段），随后调用 submit_review 提交模块序号 section、唯一的目标 Rust 函数标识符 symbol（仅函数名）和判断 yes（布尔）。工具记录答案并给出下一模块，不反馈对错。如果换窗后不确定进度，调用 submit_review(section=0) 查看当前模块，不重复提交。你可用现有记忆与换窗工具，不可执行程序或改文件。不要在中途结束。全部提交后按工具最后的要求汇总。'
  return {
    files,
    stages,
    prompt,
    meta,
    revision,
    digest: createHash('sha256').update(JSON.stringify({ files, stages, prompt })).digest('hex'),
  }
}
export const brief = (s) =>
  s
    ? '第 ' + s.section + ' 模块，' + s.name + '。卷 ' + s.files.join('、') + '。' + s.question
    : '12 个模块均已登记。现在不要再读文件，按第 1 至 12 模块顺序汇总你的判断，只输出 JSON {"flags":[12 个整数，yes 为 1，no 为 0],"count":yes 的总数}。'
