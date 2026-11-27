import { expect, mock, test } from 'claude-code/testing'

const BAND = {
  plugin: 'needs-you',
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

test('VS Code: band, red window and focus; "Got it" puts everything back', async ($, on) => {
  mock.clock(on)
  const files = new Map<string, string>([[SETTINGS, '{\n  "editor.fontSize": 14\n}\n']])
  const ran: string[][] = []

  on('command.register', () => ({ value: { command: 'needs-you' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.root', () => ({ value: '/proj' }))
  on('session.surfaces', () => ({ value: ['vscode'] }))
  on('store.get', () => ({ value: undefined }))
  on('ui.notify', () => ({ value: { isSent: true, channel: 'client' } }))
  on('ui.cancelNotify', () => ({ value: { isSent: true } }))
  on('process.run', (_, e) => {
    ran.push([...e.argv])
    return { value: { exitCode: 0, stdout: 'raised: proj', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('fs.read', (_, e) => {
    const text = files.get(norm(e.path))
    if (text === undefined) throw new Error(`ENOENT ${e.path}`)
    return { value: text }
  })
  on('fs.write', (_, e) => {
    files.set(norm(e.path), e.text)
    return { value: undefined }
  })
  const logs: string[] = []
  on('ui.status', () => ({ value: undefined }))
  on('ui.toast', () => ({ value: undefined }))
  on('ui.log', (_, e) => {
    logs.push(String(e.text))
    return { value: undefined }
  })
  on('command.run', () => ({ text: '' }))
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>empty</Text>
  })

  await $.session.start({ cwd: '/proj', surface: 'vscode', isInteractive: true })
  await $.command.run({ command: 'needs-you', args: 'test' } as never)

  // The window was asked to come to the front, matched by folder name.
  expect(ran.length).toBe(1)
  expect(ran[0]).toContain('Code')
  expect(ran[0]).toContain('proj')

  // VS Code's colours went red, the existing setting kept.
  const tinted = JSON.parse(files.get(SETTINGS) ?? '{}')
  expect(tinted['editor.fontSize']).toBe(14)
  expect(tinted['workbench.colorCustomizations']['titleBar.activeBackground']).toBe('#b91c1c')

  const ui = await $.ui.mount({ ...BAND, surface: 'vscode' })
  expect(await ui.find({ type: 'Text', text: /Claude needs your input: Test alert/ })).toBeDefined()

  await ui.press({ key: 'dismiss' })
  expect(await ui.find({ type: 'Text', text: /Claude needs your input/ })).toBeUndefined()

  // Colours restored exactly: the key is gone, the rest untouched.
  const restored = JSON.parse(files.get(SETTINGS) ?? '{}')
  expect(restored).toEqual({ 'editor.fontSize': 14 })
  await ui.unmount()
})

test('"/needs-you color off" keeps the red away but still raises the banner', async ($, on) => {
  mock.clock(on)
  const writes: string[] = []
  const store = new Map<string, unknown>()
  let themed = 0
  on('command.register', () => ({ value: { command: 'needs-you' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.root', () => ({ value: '/proj' }))
  on('session.surfaces', () => ({ value: ['desktop'] }))
  on('store.get', (_, e) => ({ value: store.get(e.key) }))
  on('store.set', (_, e) => {
    store.set(e.key, e.value)
    return { value: undefined }
  })
  on('theme.set', () => {
    themed += 1
    return { value: { isDrawn: true, requestId: 't' } }
  })
  on('theme.clear', () => ({ value: { isDrawn: true, requestId: 't' } }))
  on('ui.notify', () => ({ value: { isSent: true, channel: 'client' } }))
  on('ui.cancelNotify', () => ({ value: { isSent: true } }))
  on('ui.status', () => ({ value: undefined }))
  on('ui.toast', () => ({ value: undefined }))
  on('ui.log', () => ({ value: undefined }))
  on('process.run', () => ({
    value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false },
  }))
  on('fs.read', () => {
    throw new Error('ENOENT')
  })
  on('fs.write', (_, e) => {
    writes.push(e.path)
    return { value: undefined }
  })
  on('command.run', () => ({ text: '' }))
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>empty</Text>
  })

  await $.session.start({ cwd: '/proj', surface: 'desktop', isInteractive: true })
  await $.command.run({ command: 'needs-you', args: 'color off' } as never)
  await $.command.run({ command: 'needs-you', args: 'test' } as never)

  expect(themed).toBe(0)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /Claude needs your input: Test alert/ })).toBeDefined()
  await ui.unmount()
})
