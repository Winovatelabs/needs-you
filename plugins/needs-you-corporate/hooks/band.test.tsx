import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

import { CAN_FOCUS } from './focus'
import { PRESETS, desktopLook, parseBrightness, parseColor, vscodeColors } from './palette'

const BAND = {
  plugin: 'needs-you-corporate',
  component: 'AbovePrompt',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 12,
    bodyColumns: 80,
    scroll: { offset: 0, bodyRows: 12 },
    view: {},
  },
} as const

const SETTINGS = '/proj/.vscode/settings.json'
// The engine hands paths over in the platform's own spelling (C:\proj\...).
const norm = (p: string) => p.split(String.fromCharCode(92)).join('/').replace(/^[A-Za-z]:/, '')

type World = {
  files: Map<string, string>
  store: Map<string, unknown>
  spawned: string[][]
  themes: unknown[]
}

/** Stands in for the engine beneath the mod. `clickBack` makes the window watcher report a click. */
function world(on: On, surface: 'vscode' | 'desktop', clickBack = false): World {
  const w: World = {
    files: new Map([[SETTINGS, '{\n  "editor.fontSize": 14\n}\n']]),
    store: new Map(),
    spawned: [],
    themes: [],
  }
  mock.clock(on)
  on('command.register', () => ({ value: { command: 'needs-you' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.root', () => ({ value: '/proj' }))
  on('session.surfaces', () => ({ value: [surface] }))
  on('store.get', (_, e) => ({ value: w.store.get(e.key) }))
  on('store.set', (_, e) => {
    w.store.set(e.key, e.value)
    return { value: undefined }
  })
  on('theme.set', (_, e) => {
    w.themes.push(e)
    return { value: { isDrawn: true, requestId: 't' } }
  })
  on('theme.clear', () => ({ value: { isDrawn: true, requestId: 't' } }))
  on('ui.notify', () => ({ value: { isSent: true, channel: 'client' } }))
  on('ui.cancelNotify', () => ({ value: { isSent: true } }))
  on('ui.status', () => ({ value: undefined }))
  on('ui.toast', () => ({ value: undefined }))
  on('ui.log', () => ({ value: undefined }))
  on('process.spawn', async function* (_, e) {
    w.spawned.push([...e.argv])
    yield { stream: 'stdout' as const, text: 'raised: proj\n' }
    if (clickBack) yield { stream: 'stdout' as const, text: 'BACK\n' }
    return { value: { code: 0, signal: null } }
  })
  on('fs.read', (_, e) => {
    const text = w.files.get(norm(e.path))
    if (text === undefined) throw new Error(`ENOENT ${e.path}`)
    return { value: text }
  })
  on('fs.write', (_, e) => {
    w.files.set(norm(e.path), e.text)
    return { value: undefined }
  })
  on('command.run', () => ({ text: '' }))
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>empty</Text>
  })
  return w
}

async function command($: Engine, args: string): Promise<void> {
  await $.command.run({ command: 'needs-you', args } as never)
}

const colorsIn = (w: World) =>
  JSON.parse(w.files.get(SETTINGS) ?? '{}')['workbench.colorCustomizations'] as
    | Record<string, string>
    | undefined

test('VS Code: banner, coloured window and focus; "Got it" puts everything back', async ($, on) => {
  const w = world(on, 'vscode')
  await $.session.start({ cwd: '/proj', surface: 'vscode', isInteractive: true })
  await command($, 'test')

  if (CAN_FOCUS) {
    // Standard: the window script is asked for the VS Code window of this folder.
    expect(w.spawned.length).toBe(1)
    expect(w.spawned[0]).toContain('Code')
    expect(w.spawned[0]).toContain('proj')
  } else {
    // Corporate: nothing is ever run.
    expect(w.spawned.length).toBe(0)
  }
  expect(colorsIn(w)?.['titleBar.activeBackground']).toBe(vscodeColors(PRESETS.red ?? '', 50)['titleBar.activeBackground'])

  const ui = await $.ui.mount({ ...BAND, surface: 'vscode' })
  expect(await ui.find({ type: 'Text', text: /Claude needs your input: Test alert/ })).toBeDefined()
  await ui.press({ key: 'dismiss' })
  expect(await ui.find({ type: 'Text', text: /Claude needs your input/ })).toBeUndefined()
  expect(JSON.parse(w.files.get(SETTINGS) ?? '{}')).toEqual({ 'editor.fontSize': 14 })
  await ui.unmount()
})

test('colour and brightness commands repaint a showing alert and still restore cleanly', async ($, on) => {
  const w = world(on, 'vscode')
  await $.session.start({ cwd: '/proj', surface: 'vscode', isInteractive: true })
  await command($, 'test')
  await command($, 'color blue')
  await command($, 'brightness 90')

  const blue90 = vscodeColors(PRESETS.blue ?? '', 90)
  expect(colorsIn(w)?.['titleBar.activeBackground']).toBe(blue90['titleBar.activeBackground'])
  expect(w.store.get('hue')).toBe(PRESETS.blue)
  expect(w.store.get('brightness')).toBe(90)

  await command($, 'clear')
  expect(JSON.parse(w.files.get(SETTINGS) ?? '{}')).toEqual({ 'editor.fontSize': 14 })
})

test('typing in the prompt box dismisses the alert', async ($, on) => {
  world(on, 'desktop')
  on('prompt.edit', (_, e) => ({ text: e.text, cursor: e.cursor }))
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true })
  await command($, 'test')

  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /Claude needs your input/ })).toBeDefined()

  // The person's keystroke, as the editor raises it.
  const prompt = $.prompt as unknown as { edit: (e: unknown) => Promise<unknown> }
  await prompt.edit({
    origin: { kind: 'keyboard' },
    text: '',
    cursor: 0,
    start: 0,
    end: 0,
    inputText: 'o',
  } as never)
  await command($, 'color') // any later act lets the dismiss settle
  expect(await ui.find({ type: 'Text', text: /Claude needs your input/ })).toBeUndefined()
  await ui.unmount()
})

test('a click in the window (standard) clears the alert; corporate runs no watcher', async ($, on) => {
  const w = world(on, 'desktop', true)
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true })
  await command($, 'test')
  await command($, 'color')

  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  const banner = await ui.find({ type: 'Text', text: /Claude needs your input/ })
  if (CAN_FOCUS) expect(banner).toBeUndefined()
  else {
    expect(banner).toBeDefined()
    expect(w.spawned.length).toBe(0)
  }
  await ui.unmount()
})

test('"/needs-you color off" keeps the colour away but still raises the banner', async ($, on) => {
  const w = world(on, 'desktop')
  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true })
  await command($, 'color off')
  await command($, 'test')

  expect(w.themes.length).toBe(0)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /Claude needs your input: Test alert/ })).toBeDefined()
  await ui.unmount()
})

// One test per colour, so each stays well inside the per-test time limit.
for (const [name, hex] of Object.entries(PRESETS)) {
  test(`${name} paints in the desktop app at every brightness`, () => {
    for (const level of [1, 50, 100]) {
      expect(desktopLook(hex, level).colors).toBeDefined()
      expect(Object.keys(vscodeColors(hex, level)).length).toBeGreaterThan(5)
    }
  })
}

test('colour and brightness parsing', () => {
  expect(parseColor('Blue')).toBe(PRESETS.blue)
  expect(parseColor('#F60')).toBe('#ff6600')
  expect(parseColor('ff6600')).toBe('#ff6600')
  expect(parseColor('nope')).toBeNull()
  expect(parseBrightness('70%')).toBe(70)
  expect(parseBrightness('0')).toBeNull()
  expect(parseBrightness('101')).toBeNull()
})
