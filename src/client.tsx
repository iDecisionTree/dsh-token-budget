import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type { ConfigForm } from '@deepseek-ai/dsh-client-ui-settings/client'
import type {} from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { defaults, invalid, K, workLimits, type Settings } from './policy.ts'
import { changelog, checkVersion, currentVersion, desktopUpdate, releaseNotes } from './updates.ts'

const css =
  '.tb-page{color:var(--dsw-alias-label-primary);font:inherit;max-width:690px;margin-inline:auto;padding:8px 2px 24px;font-variant-numeric:tabular-nums}' +
  '.tb-page *{box-sizing:border-box}.tb-page h2{font-size:20px;font-weight:600;margin:4px 0 14px}.tb-page strong{font-weight:550}' +
  '.tb-page .tb-head,.tb-page label,.tb-page footer,.tb-page .tb-flex{display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:space-between}' +
  '.tb-page label{border-bottom:1px solid var(--dsw-alias-border-l2);padding:13px 0;font-size:14px}.tb-page small,.tb-page .tb-soft{display:block;font-size:12px;color:var(--dsw-alias-label-secondary);margin-top:4px}' +
  '.tb-page input{width:84px;padding:7px 8px;text-align:right;border-radius:8px;font:inherit;border:1px solid var(--dsw-alias-border-l4);color:inherit;background:var(--dsw-alias-bg-layer-3)}' +
  '.tb-page .tb-preview{background:color-mix(in srgb,currentColor 5%,transparent);padding:14px 16px;border-radius:12px}.tb-page .tb-strip{height:9px;display:flex;gap:2px;border-radius:8px;overflow:hidden;margin:12px 0 8px}' +
  '.tb-page .tb-strip span{min-width:1px}.tb-page .tb-key{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:5px}.tb-page output{display:block;font-size:18px;font-weight:550;margin-top:3px}' +
  '.tb-page summary{padding:14px 0;cursor:pointer;font-weight:500}.tb-page details{border-bottom:1px solid var(--dsw-alias-border-l2)}.tb-page footer{margin:12px 0}' +
  '.tb-page button{cursor:pointer;font:inherit;padding:7px 13px;border:none;border-radius:8px;background:transparent;color:inherit}.tb-page button:disabled{opacity:.5;cursor:default}.tb-page button:enabled:hover{filter:brightness(.93);background-color:color-mix(in srgb,currentColor 8%,transparent)}' +
  '.tb-update{scroll-margin-bottom:22px;border-top:1px solid var(--dsw-alias-border-l2);padding-top:14px;font-size:13px;line-height:1.55;overflow-wrap:anywhere}.tb-update a{margin-inline-start:12px;color:inherit;text-decoration:underline;text-underline-offset:3px}.tb-update button{padding:5px 10px;border:1px solid var(--dsw-alias-border-l4)}' +
  '.tb-update .tb-result{margin-top:10px}.tb-update ul{list-style:disc;margin:8px 0;padding-inline-start:18px}.tb-update li{margin:4px 0}.tb-update code{display:block;user-select:all;white-space:pre-wrap;font-size:12px;border-radius:8px;padding:10px;background:color-mix(in srgb,currentColor 6%,transparent);margin:8px 0}' +
  '.tb-page .tb-save,.tb-page .tb-save:enabled:hover{background:var(--dsw-alias-button-primary-fill,#4167e9);color:var(--dsw-alias-label-primary-foreground,#fff)}.tb-page [role=alert]{color:var(--dsw-alias-state-error-primary,#cc4949);margin:10px 0;font-size:13px}'
const text = {
  zh: {
    title: '上下文预算',
    total: '上下文总预算',
    growth: '单窗口新增预算',
    margin: '交接缓冲区',
    first: '检查笔记',
    second: '准备换窗',
    early: '进入交接',
    shared: '计入两项预算，只预留一次',
    init: '初始内容上限',
    work: '正常新增',
    spare: '交接预留',
    preview: '换窗后可用空间',
    reminders: '阶段提醒',
    or: '或新增',
    overall: '总量',
    reset: '恢复默认',
    cancel: '撤销',
    save: '保存',
    saved: '已保存',
    saving: '正在保存',
    error: '保存失败或设置已更新，请撤销并重试。',
    readonly: '当前配置只读',
    basis: '按扣除交接缓冲区后的可工作额度计算，任一项先到就提醒。',
    installed: '当前版本',
    check: '检查更新',
    checking: '正在检查…',
    log: '更新日志',
    available: '发现新版本',
    current: '已是最新版本',
    ahead: '当前版本较新，GitHub 最新版本为',
    failed: '无法从 GitHub 获取版本，请检查网络后重试。',
    instructions:
      '仅适用于从 GitHub 默认分支安装的桌面版。请先复制命令，等待任务结束并完全退出 DSH，在终端执行后重新打开。',
    copy: '复制更新命令',
    copied: '已复制',
    manual: '请选中上方命令手动复制。',
    wait: '加载设置中…',
  },
  en: {
    title: 'Context budgets',
    total: 'Total context budget',
    growth: 'New tokens per window',
    margin: 'Handoff reserve',
    first: 'Review notes',
    second: 'Prepare handoff',
    early: 'Handoff at',
    shared: 'One shared reserve inside both budgets',
    init: 'Initial content cap',
    work: 'Working tokens',
    spare: 'Handoff reserve',
    preview: 'Window allocation',
    reminders: 'Reminders',
    or: 'or new',
    overall: 'Total',
    reset: 'Restore defaults',
    cancel: 'Discard',
    save: 'Save',
    saved: 'Saved',
    saving: 'Saving',
    error: 'Settings changed or save failed. Discard and retry.',
    readonly: 'Read-only settings',
    basis: 'Percentages exclude the reserve. The first limit reached triggers the reminder.',
    installed: 'Current version',
    check: 'Check for updates',
    checking: 'Checking…',
    log: 'Changelog',
    available: 'Update available',
    current: 'Up to date',
    ahead: 'Local version is newer. Latest on GitHub',
    failed: 'Could not read the version from GitHub. Check your connection and try again.',
    instructions:
      'Desktop installs from the default GitHub branch only. Copy the command, wait for tasks to finish and quit DSH. Run the command in a terminal, then reopen DSH.',
    copy: 'Copy update command',
    copied: 'Copied',
    manual: 'Select and copy the command above manually.',
    wait: 'Loading settings…',
  },
}
type Key = keyof typeof text.en
type Field = keyof Settings
const keys = Object.keys(defaults) as Field[]
declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    'settings.tokenBudget': Key
  }
}
function UpdatePanel({ t }: { t: (k: Key) => string }) {
  const [result, show] = useState<
    'idle' | 'checking' | 'failed' | Awaited<ReturnType<typeof checkVersion>>
  >('idle')
  const [notes, setNotes] = useState<string[]>([])
  const [copy, setCopy] = useState<'copy' | 'copied' | 'manual'>('copy')
  const request = useRef<AbortController | null>(null)
  const panel = useRef<HTMLDivElement>(null)
  useEffect(() => () => request.current?.abort(), [])
  useEffect(() => {
    if (result !== 'idle' && result !== 'checking') panel.current?.scrollIntoView({ block: 'nearest' })
  }, [result, notes, copy])
  async function check() {
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    const { signal } = controller
    show('checking')
    setNotes([])
    setCopy('copy')
    try {
      const found = await checkVersion(signal)
      if (signal.aborted) return
      show(found)
      if (found.status === 'available') {
        const bullets = await releaseNotes(found.latest, signal).catch(() => [])
        if (!signal.aborted && bullets.length) setNotes(bullets)
      }
    } catch {
      if (!signal.aborted) show('failed')
    }
  }
  async function copyCommand() {
    try {
      await navigator.clipboard.writeText(desktopUpdate)
      setCopy('copied')
    } catch {
      setCopy('manual')
    }
  }
  return (
    <div className="tb-update" ref={panel}>
      <div className="tb-flex">
        <span>
          {t('installed')} {currentVersion}
          <a href={changelog} target="_blank" rel="noopener noreferrer">
            {t('log')} ↗
          </a>
        </span>
        <button type="button" onClick={check} disabled={result === 'checking'}>
          {t(result === 'checking' ? 'checking' : 'check')}
        </button>
      </div>
      <div role="status">
        {result === 'failed' && <div className="tb-result">{t('failed')}</div>}
        {typeof result === 'object' && (
          <div className="tb-result">
            <strong>
              {t(result.status)} {result.latest}
            </strong>
          </div>
        )}
      </div>
      {typeof result === 'object' && result.status === 'available' && (
        <>
          {!!notes.length && (
            <ul>
              {notes.map((line, i) => (
                <li key={i}>{line}</li>
              ))}
            </ul>
          )}
          <small>{t('instructions')}</small>
          <code>{desktopUpdate}</code>
          <button type="button" onClick={copyCommand}>
            {t(copy === 'copied' ? 'copied' : 'copy')}
          </button>
          {copy === 'manual' && <small role="status">{t('manual')}</small>}
        </>
      )}
    </div>
  )
}

function Panel({ form, t }: { form: ConfigForm<Settings>; t: (k: Key) => string }) {
  const state = useSyncExternalStore(
    (cb) => form.subscribe(cb),
    () => form.getSnapshot(),
  )
  const [draft, setDraft] = useState<{
    values: Settings
    revision: number | undefined
    reset: boolean
  }>()
  const [status, report] = useState<'saved' | 'error' | 'saving' | ''>('')
  if (state.status !== 'ready') return <p>{t('wait')}</p>
  const s = draft?.values ?? state.value ?? defaults
  const { total, growth, margin, first, second } = s
  const error = invalid(s)
  const disabled = !state.writable || status === 'saving'
  function change(k: Field, v: number) {
    report('')
    setDraft({ values: { ...s, [k]: v }, revision: draft?.revision ?? state.revision, reset: false })
  }
  async function save() {
    if (!draft || error || disabled) return
    report('saving')
    try {
      const ok = await form.mutate(
        keys.map((k) =>
          draft.reset
            ? { op: 'unset' as const, path: [k] }
            : { op: 'set' as const, path: [k], value: s[k] },
        ),
        draft.revision,
      )
      if (ok) setDraft(undefined)
      report(ok ? 'saved' : 'error')
    } catch {
      report('error')
    }
  }
  const limits = workLimits(s)
  const threshold = (p: typeof limits.first) =>
    error
      ? '—'
      : t('overall') +
        ' ' +
        Number((p.context / K).toFixed(2)) +
        'K ' +
        t('or') +
        ' ' +
        Number((p.window / K).toFixed(2)) +
        'K'
  const field = (k: Field, hint: string, unit = 'K') => (
    <label>
      <span>
        {t(k)}
        <small>{hint}</small>
      </span>
      <span>
        <input
          disabled={disabled}
          aria-label={t(k)}
          type="number"
          step="1"
          min="1"
          max={unit === 'K' ? 1024 : 99}
          value={Number.isNaN(s[k]) ? '' : s[k]}
          onChange={(e) => change(k, e.currentTarget.valueAsNumber)}
        />{' '}
        {unit}
      </span>
    </label>
  )
  const parts = [total - growth, growth - margin, margin]
  const colors = ['#86aaf9', '#456cf4', '#e09b39']
  return (
    <section className="tb-page">
      <style>{css}</style>
      <div className="tb-head">
        <h2>{t('title')}</h2>
        <small>1K = 1,024 tokens</small>
      </div>
      <div className="tb-preview" aria-live="polite">
        <div className="tb-flex">
          <strong>{t('preview')}</strong>
          <small>Token Budget</small>
        </div>
        <div className="tb-strip">
          {parts.map((n, i) => (
            <span
              key={i}
              style={{ flexGrow: error ? 1 : n, background: colors[i], opacity: error ? 0.2 : 1 }}
            />
          ))}
        </div>
        <div className="tb-flex">
          {(['init', 'work', 'spare'] as const).map((k, i) => (
            <div key={k}>
              <small>
                <i className="tb-key" style={{ background: colors[i] }} />
                {t(k)}
              </small>
              <output>{error ? '—' : parts[i] + 'K'}</output>
            </div>
          ))}
        </div>
      </div>
      {field('total', error ? '—' : t('early') + ' · ' + (total - margin) + 'K')}
      {field('growth', error ? '—' : t('early') + ' · ' + (growth - margin) + 'K')}
      {field('margin', t('shared'))}
      <details>
        <summary>
          {t('reminders')}　{error ? '' : first + '% · ' + second + '%'}
        </summary>
        <small>{t('basis')}</small>
        {field('first', threshold(limits.first), '%')}
        {field('second', threshold(limits.second), '%')}
      </details>
      {(error || status === 'error') && <div role="alert">{error ?? t('error')}</div>}
      <footer>
        <button
          disabled={disabled}
          onClick={() => {
            report('')
            setDraft({
              values: { ...defaults, ...(state.base as Partial<Settings>) },
              revision: state.revision,
              reset: true,
            })
          }}
        >
          {t('reset')}
        </button>
        <div className="tb-flex">
          <small role="status">
            {!state.writable ? t('readonly') : status && status !== 'error' ? t(status) : ''}
          </small>
          {draft && (
            <button
              disabled={disabled}
              onClick={() => {
                setDraft(undefined)
                report('')
              }}
            >
              {t('cancel')}
            </button>
          )}
          <button className="tb-save" disabled={disabled || !draft || !!error} onClick={save}>
            {t('save')}
          </button>
        </div>
      </footer>
      <UpdatePanel t={t} />
    </section>
  )
}
export const inject = ['slots', 'locale', 'configForms']
export function apply(ctx: Context) {
  const id = 'token-budget',
    ns = 'settings.tokenBudget'
  ctx.effect(() => ctx.locale.register(ns, text), 'token-budget translations')
  const form = ctx.configForms.get<Settings>(id)
  const t = ctx.locale.bind(ns)
  ctx.effect(
    () =>
      ctx.configForms.whileServed([id], () =>
        ctx.slots.inject('settings.section', () =>
          ctx.slots.register(
            {
              name: 'settings.section',
              id,
              order: 24,
              label: () => 'Token Budget',
              locale: ns,
            },
            () => <Panel form={form} t={t} />,
          ),
        ),
      ),
    'token-budget settings',
  )
}
