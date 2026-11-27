import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register, ThemeSetArgs } from 'claude-code'

import type { Alert, VscodeBackup } from '../types'
import { makeColors } from './make-colors.js'

const NOTIFY_KEY = 'needs-you'

// Bump a shape tag whenever that value's fields change.
const alertAtom = atom({ plugin: 'needs-you', key: 'alert' } as const, null, {
  shape: 'alert-1',
})
const flashAtom = atom({ plugin: 'needs-you', key: 'flash' } as const, false)
const vscodeBackupAtom = atom({ plugin: 'needs-you', key: 'vscodeBackup' } as const, null, {
  shape: 'vscode-backup-1',
})
const isThemedAtom = atom({ plugin: 'needs-you', key: 'isThemed' } as const, false)

// ---- The whole-app highlight -------------------------------------------------

// Desktop app: every surface turns deep red, with amber accents.
const { theme: ALERT_COLORS } = makeColors({
  label: 'Needs you',
  only: 'dark',
  roles: { accent: '#f59e0b', danger: '#ef4444', success: '#22c55e', warning: '#f59e0b', pro: '#a78bfa' },
  dark: {
    gray: {
      anchors: {
        'surface-0': '#3a0d0d',
        'surface-1': '#451111',
        'surface-2': '#4f1414',
        'surface-3': '#551717',
        'text-primary': '#fff1e6',
        'text-secondary': '#f5d0c0',
        'text-muted': '#e0aa98',
      },
    },
  },
})
const ALERT_LOOK: ThemeSetArgs = {
  colors: ALERT_COLORS,
  backdrop: { gradient: { stops: ['#5c0f0f', '#3a0d0d', '#7a3a07'], angle: 135 } },
}

// VS Code: title bar, status bar, activity bar and the window border go red.
const VSCODE_COLORS = {
  'titleBar.activeBackground': '#b91c1c',
  'titleBar.activeForeground': '#ffffff',
  'titleBar.inactiveBackground': '#991b1b',
  'titleBar.inactiveForeground': '#ffe4e6',
  'statusBar.background': '#b91c1c',
  'statusBar.foreground': '#ffffff',
  'statusBar.noFolderBackground': '#b91c1c',
  'activityBar.background': '#7f1d1d',
  'activityBar.foreground': '#ffffff',
  'window.activeBorder': '#f59e0b',
  'window.inactiveBorder': '#f59e0b',
  'focusBorder': '#f59e0b',
  'panel.border': '#f59e0b',
  'sideBar.border': '#f59e0b',
}
const VSCODE_KEY = 'workbench.colorCustomizations'

// Module variables reset on reload; the alert itself lives in $.state.
let flasher: { cancel: () => void } | undefined
let now = 0
let lastTrace = ''
// A theme does not survive a reload of the mod, so each load applies its own.
let isHighlightedHere = false

// A short trace of what the mod did, in trace.log beside the manifest, so a
// banner that doesn't show can be diagnosed. Repeated lines are skipped.
async function trace($: EngineInterface, line: string): Promise<void> {
  if (line === lastTrace) return
  lastTrace = line
  try {
    const path = `${$.plugin.root}/trace.log`
    let old = ''
    try {
      old = await $.fs.read(path)
    } catch {
      old = ''
    }
    const stamp = new Date(await $.clock.now()).toISOString()
    const kept = old.split('\n').slice(-200).join('\n')
    await $.fs.write(path, `${kept}${kept === '' ? '' : '\n'}${stamp} ${line}`.trimStart())
  } catch {
    // tracing never gets in the way
  }
}

// The whole-app colour is on unless the person switched it off; kept across sessions.
async function isColorOn($: EngineInterface): Promise<boolean> {
  return (await $.store.get('color')) !== 'off'
}

function oneLine(text: string, max = 120): string {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length > max ? `${line.slice(0, max - 1)}…` : line
}

function formatWait(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  return m < 60 ? `${m}m ${s % 60}s` : `${Math.floor(m / 60)}h ${m % 60}m`
}

function baseName(path: string): string {
  const parts = path.split(/[\\/]/).filter(p => p !== '')
  return parts[parts.length - 1] ?? ''
}

async function readSettings(
  $: EngineInterface,
  path: string,
): Promise<Record<string, unknown> | null> {
  let text = ''
  try {
    text = await $.fs.read(path)
  } catch {
    return {} // no settings file yet
  }
  if (text.trim() === '') return {}
  try {
    const parsed: unknown = JSON.parse(text)
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null
  } catch {
    return null // has comments or is malformed: never touch it
  }
}

async function tintVscode($: EngineInterface): Promise<void> {
  if ((await read($, vscodeBackupAtom)) !== null) return // already tinted
  const root = await $.session.root()
  const path = `${root}/.vscode/settings.json`
  const settings = await readSettings($, path)
  if (settings === null) {
    $.ui.log(`needs-you: left ${path} alone (it has comments or is not plain JSON)`)
    return
  }
  const had = Object.prototype.hasOwnProperty.call(settings, VSCODE_KEY)
  const backup: VscodeBackup = { path, had, json: JSON.stringify(had ? settings[VSCODE_KEY] : null) }
  await update($, vscodeBackupAtom, () => backup)
  const previous = had && typeof settings[VSCODE_KEY] === 'object' ? settings[VSCODE_KEY] : {}
  settings[VSCODE_KEY] = { ...(previous as object), ...VSCODE_COLORS }
  await $.fs.write(path, `${JSON.stringify(settings, null, 2)}\n`)
}

async function untintVscode($: EngineInterface): Promise<void> {
  const backup = await read($, vscodeBackupAtom)
  if (backup === null) return
  const settings = await readSettings($, backup.path)
  if (settings !== null) {
    if (backup.had) settings[VSCODE_KEY] = JSON.parse(backup.json)
    else delete settings[VSCODE_KEY]
    await $.fs.write(backup.path, `${JSON.stringify(settings, null, 2)}\n`)
  }
  await update($, vscodeBackupAtom, () => null)
}

async function themeDesktop($: EngineInterface): Promise<void> {
  const set = await $.theme.set(ALERT_LOOK)
  void trace($, set.isDrawn ? 'theme drawn' : `theme not drawn: ${set.reason}`)
  if (set.isDrawn) await update($, isThemedAtom, () => true)
}

async function unthemeDesktop($: EngineInterface): Promise<void> {
  // Cleared whether or not the flag says it was set, so a lost flag can't strand the red.
  const surfaces = await $.session.surfaces()
  if (!(await read($, isThemedAtom)) && !surfaces.includes('desktop')) return
  await $.theme.clear()
  await update($, isThemedAtom, () => false)
}

// ---- Bring the window to the front -------------------------------------------

async function bringToFront($: EngineInterface, surfaces: readonly string[]): Promise<void> {
  const script = `${$.plugin.root}/scripts/focus.ps1`
  const targets: [string, string][] = []
  if (surfaces.includes('vscode')) targets.push(['Code', baseName(await $.session.root())])
  if (surfaces.includes('desktop')) targets.push(['claude', ''])
  for (const [proc, title] of targets) {
    const argv = ['powershell.exe', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
      '-File', script, '-Process', proc]
    if (title !== '') argv.push('-TitleMatch', title)
    const ran = await $.process.run(argv, { timeoutMs: 20000 })
    $.ui.log(`needs-you focus: ${ran.stdout.trim() || ran.stderr.trim()}`, { to: 'debug' })
  }
}

// ---- Raise and dismiss -------------------------------------------------------

async function tick($: EngineInterface): Promise<void> {
  now = await $.clock.now()
  await update($, flashAtom, isOn => !isOn)
}

function startFlashing($: EngineInterface): void {
  if (flasher) return
  flasher = $.clock.every(700, () => {
    void tick($)
  })
}

function stopFlashing(): void {
  flasher?.cancel()
  flasher = undefined
}

async function highlight($: EngineInterface): Promise<void> {
  const surfaces = await $.session.surfaces()
  const color = await isColorOn($)
  void trace($, `highlight surfaces=${surfaces.join(',')} color=${color ? 'on' : 'off'}`)
  const jobs: Promise<void>[] = [bringToFront($, surfaces)]
  if (color && surfaces.includes('vscode')) jobs.push(tintVscode($))
  if (color && (surfaces.includes('desktop') || surfaces.includes('mobile'))) {
    jobs.push(themeDesktop($))
  }
  const results = await Promise.allSettled(jobs)
  for (const r of results) {
    if (r.status === 'rejected') $.ui.log(`needs-you: ${String(r.reason)}`, { to: 'debug' })
  }
}

async function raise($: EngineInterface, reason: string, detail: string): Promise<void> {
  const at = await $.clock.now()
  now = at
  const before = await read($, alertAtom)
  const alert: Alert = {
    reason,
    detail: oneLine(detail),
    since: before?.since ?? at,
    count: (before?.count ?? 0) + 1,
  }
  await update($, alertAtom, () => alert)
  startFlashing($)
  void trace($, `raise ${reason}`)

  $.ui.status(`🔔 Claude needs you: ${reason}`)
  // Only ping again when something new happened, not on every repeat.
  if (before === null || before.reason !== reason || !isHighlightedHere) {
    $.ui.toast(`🔔 ${reason}${alert.detail ? ` — ${alert.detail}` : ''}`, {
      timeoutMs: 15000,
    })
    void $.ui
      .notify(alert.detail || reason, { title: `Claude: ${reason}`, key: NOTIFY_KEY })
      .catch(() => undefined)
    isHighlightedHere = true
    await highlight($)
  }
}

async function dismiss($: EngineInterface): Promise<void> {
  void trace($, 'dismiss')
  isHighlightedHere = false
  stopFlashing()
  await update($, alertAtom, () => null)
  await update($, flashAtom, () => false)
  $.ui.status(undefined)
  void $.ui.cancelNotify(NOTIFY_KEY).catch(() => undefined)
  await Promise.allSettled([untintVscode($), unthemeDesktop($)])
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'needs-you',
      description: 'needs-you: "clear" dismisses the alert, "color off|on" switches the red, "test" shows a sample',
    })
    // Carry an un-dismissed alert across a reload.
    if ((await read($, alertAtom)) !== null) {
      now = await $.clock.now()
      startFlashing($)
      isHighlightedHere = true
      void highlight($).catch(() => undefined)
    }
    return next(e)
  })

  // Put VS Code's colours back if the session ends with the alert still up.
  on('session.end', async ($, e, next) => {
    await untintVscode($).catch(() => undefined)
    return next(e)
  })

  on('command.run', { command: 'needs-you' }, async ($, e) => {
    const args = e.args.trim().toLowerCase().split(/\s+/)
    if (args[0] === 'clear') {
      await dismiss($)
      return { text: 'needs-you: alert dismissed.' }
    }
    if (args[0] === 'color' || args[0] === 'colour') {
      if (args[1] === 'off') {
        await $.store.set('color', 'off')
        await Promise.allSettled([untintVscode($), unthemeDesktop($)])
        return { text: 'needs-you: whole-app colour is off. Banner, toast and window-to-front stay on.' }
      }
      if (args[1] === 'on') {
        await $.store.set('color', 'on')
        return { text: 'needs-you: whole-app colour is on again from the next alert.' }
      }
      return { text: `needs-you: whole-app colour is ${(await isColorOn($)) ? 'on' : 'off'}. Use "/needs-you color on" or "/needs-you color off".` }
    }
    await raise($, 'Test alert', 'This is what it looks like when Claude waits for you.')
    return { text: 'needs-you: test alert raised. Click "Got it" on the band to dismiss.' }
  })

  // A permission dialog is about to be shown.
  on('classic.PermissionRequest', async ($, e, next) => {
    void raise($, 'Permission needed', `Allow ${e.tool_name}?`).catch(() => undefined)
    return next(e)
  }).catch(($, e, next) => next(e))

  // The engine's own "Claude is waiting" notifications (idle prompt, etc.).
  on('classic.Notification', async ($, e, next) => {
    void raise($, e.title ? oneLine(e.title, 60) : 'Claude is waiting', e.message).catch(
      () => undefined,
    )
    return next(e)
  }).catch(($, e, next) => next(e))

  // Claude asks a multiple-choice question.
  on('tool.call', { tool: 'AskUserQuestion' }, async ($, e, next) => {
    if (e.agentId === undefined) {
      const first = e.questions[0]?.question ?? ''
      void raise($, 'Claude has a question', first).catch(() => undefined)
    }
    return next(e)
  }).catch(($, e, next) => (next.called ? { deny: 'needs-you hook failed' } : next(e)))

  // Claude wants a plan approved.
  on('tool.call', { tool: 'ExitPlanMode' }, async ($, e, next) => {
    if (e.agentId === undefined) {
      void raise($, 'Plan ready for approval', 'Review the plan and approve or reject it.').catch(
        () => undefined,
      )
    }
    return next(e)
  }).catch(($, e, next) => (next.called ? { deny: 'needs-you hook failed' } : next(e)))

  // The main conversation finished a turn: it is your move.
  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    if (e.agentId === undefined && !e.isAborted) {
      void raise($, 'Claude finished — your turn', e.answer).catch(() => undefined)
    }
    return result
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const alert = await read($, alertAtom)
    void trace(
      $,
      `band surface=${e.surface} alert=${alert === null ? 'none' : alert.reason} survey=${e.props.hasSurvey} collapsed=${e.props.isCollapsed} maxRows=${e.props.maxRows}`,
    )
    if (alert === null || e.props.hasSurvey) {
      return next(e)
    }

    const flash = await read($, flashAtom)
    const { Box, Text, Button } = $.ui.resolve(e)
    const tone = flash ? 'warning' : 'error'
    const waited = formatWait((now || alert.since) - alert.since)

    return (
      <Box flexDirection="column" borderStyle="round" borderColor={tone} paddingX={1}>
        {/* The button comes first so long text can never push it out of view. */}
        <Box flexDirection="row" alignItems="center">
          <Button key="dismiss" label="Got it" variant="primary" onPress={() => dismiss($)} />
          <Text bold color={tone} wrap="truncate-end">
            {'  '}
            {flash ? '🔔' : '🔕'} Claude needs your input: {alert.reason}
            {alert.count > 1 ? ` (×${alert.count})` : ''}
          </Text>
        </Box>
        {alert.detail !== '' && (
          <Text dimColor wrap="wrap" maxLines={2}>
            {alert.detail}
          </Text>
        )}
        <Text dimColor>Waiting {waited}</Text>
      </Box>
    )
  })
}
