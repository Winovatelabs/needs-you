import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Alert, VscodeBackup } from '../types'
import {
  DEFAULT_BRIGHTNESS,
  DEFAULT_COLOR,
  PRESETS,
  colorName,
  desktopLook,
  parseBrightness,
  parseColor,
  vscodeColors,
} from './palette'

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

// The colour and brightness come from palette.ts; the person picks them with
// "/needs-you color <name|#hex>" and "/needs-you brightness <1-100>".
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

async function lookSettings($: EngineInterface): Promise<{ hex: string; brightness: number }> {
  const hex = parseColor(String((await $.store.get('hue')) ?? '')) ?? PRESETS[DEFAULT_COLOR] ?? '#dc2626'
  const brightness = parseBrightness(String((await $.store.get('brightness')) ?? '')) ?? DEFAULT_BRIGHTNESS
  return { hex, brightness }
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
  const existing = await read($, vscodeBackupAtom)
  const path = existing?.path ?? `${await $.session.root()}/.vscode/settings.json`
  const settings = await readSettings($, path)
  if (settings === null) {
    $.ui.log(`needs-you: left ${path} alone (it has comments or is not plain JSON)`)
    return
  }
  // Back up only the person's own value, the first time; a recolour keeps it.
  let backup = existing
  if (backup === null) {
    const had = Object.prototype.hasOwnProperty.call(settings, VSCODE_KEY)
    backup = { path, had, json: JSON.stringify(had ? settings[VSCODE_KEY] : null) }
    await update($, vscodeBackupAtom, () => backup)
  }
  const original: unknown = backup.had ? JSON.parse(backup.json) : null
  const previous = original !== null && typeof original === 'object' ? original : {}
  const { hex, brightness } = await lookSettings($)
  settings[VSCODE_KEY] = { ...previous, ...vscodeColors(hex, brightness) }
  await $.fs.write(path, `${JSON.stringify(settings, null, 2)}
`)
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
  const { hex, brightness } = await lookSettings($)
  const set = await $.theme.set(desktopLook(hex, brightness))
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

// Each alert's window watchers carry its generation; a dismiss moves it on,
// and a watcher of an older generation stops (ending its PowerShell).
let watchGen = 0

async function watchWindow($: EngineInterface, argv: string[], gen: number): Promise<void> {
  const child = $.process.spawn({ argv })
  for await (const { stream, text } of child) {
    if (gen !== watchGen) break
    if (stream === 'stdout' && text.includes('BACK')) {
      await dismiss($, 'clicked the window')
      break
    }
    if (stream === 'stdout' && /raised|already|none/.test(text)) {
      void trace($, `focus: ${text.trim().split(/\r?\n/)[0] ?? ''}`)
    }
  }
}

async function bringToFront($: EngineInterface, surfaces: readonly string[]): Promise<void> {
  const script = `${$.plugin.root}/scripts/focus.ps1`
  const targets: [string, string][] = []
  if (surfaces.includes('vscode')) targets.push(['Code', baseName(await $.session.root())])
  if (surfaces.includes('desktop')) targets.push(['claude', ''])
  const gen = watchGen
  for (const [proc, title] of targets) {
    const argv = ['powershell.exe', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
      '-File', script, '-Process', proc, '-WatchSeconds', '21600']
    if (title !== '') argv.push('-TitleMatch', title)
    // Runs on in the background: it brings the window forward, then waits for a click in it.
    void watchWindow($, argv, gen).catch(error => trace($, `watch failed: ${String(error)}`))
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

// After a colour or brightness change: repaint now if an alert is showing.
async function recolor($: EngineInterface): Promise<void> {
  if ((await read($, alertAtom)) === null || !(await isColorOn($))) return
  const surfaces = await $.session.surfaces()
  const jobs: Promise<void>[] = []
  if (surfaces.includes('vscode')) jobs.push(tintVscode($))
  if (surfaces.includes('desktop') || surfaces.includes('mobile')) jobs.push(themeDesktop($))
  await Promise.allSettled(jobs)
}

async function dismiss($: EngineInterface, why = 'Got it'): Promise<void> {
  if ((await read($, alertAtom)) === null) return
  void trace($, `dismiss (${why})`)
  watchGen += 1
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
      description: 'needs-you: clear · test · color <name|#hex|on|off> · brightness <1-100>',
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
      const value = args[1] ?? ''
      if (value === 'off') {
        await $.store.set('color', 'off')
        await Promise.allSettled([untintVscode($), unthemeDesktop($)])
        return { text: 'needs-you: whole-app colour is off. Banner, toast and window-to-front stay on.' }
      }
      if (value === 'on') {
        await $.store.set('color', 'on')
        await recolor($)
        return { text: 'needs-you: whole-app colour is on.' }
      }
      if (value === '') {
        const { hex, brightness } = await lookSettings($)
        return {
          text: `needs-you: colour ${(await isColorOn($)) ? 'on' : 'off'}, ${colorName(hex)}, brightness ${brightness}. Colours: ${Object.keys(PRESETS).join(', ')} or any #hex.`,
        }
      }
      const hex = parseColor(value)
      if (hex === null) {
        return { text: `needs-you: "${value}" isn't a colour. Use one of ${Object.keys(PRESETS).join(', ')}, or a hex like #ff6600.` }
      }
      await $.store.set('hue', hex)
      await $.store.set('color', 'on')
      await recolor($)
      return { text: `needs-you: alert colour is now ${colorName(hex)}. Try it with /needs-you test.` }
    }
    if (args[0] === 'brightness' || args[0] === 'bright') {
      const level = parseBrightness(args[1] ?? '')
      if (level === null) {
        const { brightness } = await lookSettings($)
        return { text: `needs-you: brightness is ${brightness}. Set it with /needs-you brightness <1-100> (higher is brighter).` }
      }
      await $.store.set('brightness', level)
      await recolor($)
      return { text: `needs-you: brightness is now ${level}. Try it with /needs-you test.` }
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

  // Typing in the prompt box, or sending a message, means you're back.
  on('prompt.edit', async ($, e, next) => {
    if ((await read($, alertAtom)) !== null) void dismiss($, 'typing').catch(() => undefined)
    return next(e)
  }).catch(($, e, next) => next(e))

  on('prompt.submit', async ($, e, next) => {
    if ((await read($, alertAtom)) !== null) void dismiss($, 'sent a message').catch(() => undefined)
    return next(e)
  })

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
