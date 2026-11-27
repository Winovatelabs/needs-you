// STANDARD version: brings the window to the front with scripts/focus.ps1 and
// watches for a click in it. The corporate version swaps this file for one
// that runs nothing (see plugins/needs-you-corporate/hooks/focus.ts).
import type { EngineInterface } from 'claude-code'

/** Whether this version can bring the window forward and notice a click in it. */
export const CAN_FOCUS = true

// Each alert's watchers carry its generation; stopWatching() moves it on, and
// a watcher of an older generation stops, ending its PowerShell.
let watchGen = 0

export function stopWatching(): void {
  watchGen += 1
}

function baseName(path: string): string {
  const parts = path.split(/[\\/]/).filter(p => p !== '')
  return parts[parts.length - 1] ?? ''
}

async function watchWindow(
  $: EngineInterface,
  argv: string[],
  gen: number,
  onBack: () => Promise<void>,
  log: (line: string) => void,
): Promise<void> {
  const child = $.process.spawn({ argv })
  for await (const { stream, text } of child) {
    if (gen !== watchGen) break
    if (stream === 'stdout' && text.includes('BACK')) {
      await onBack()
      break
    }
    if (stream === 'stdout' && /raised|already|none/.test(text)) {
      log(`focus: ${text.trim().split(/\r?\n/)[0] ?? ''}`)
    }
  }
}

/**
 * Brings the Claude / VS Code window forward (Windows), then keeps watching in
 * the background and calls onBack when the person clicks inside it.
 */
export async function bringToFront(
  $: EngineInterface,
  surfaces: readonly string[],
  onBack: () => Promise<void>,
  log: (line: string) => void,
): Promise<void> {
  const script = `${$.plugin.root}/scripts/focus.ps1`
  const targets: [string, string][] = []
  if (surfaces.includes('vscode')) targets.push(['Code', baseName(await $.session.root())])
  if (surfaces.includes('desktop')) targets.push(['claude', ''])
  const gen = watchGen
  for (const [proc, title] of targets) {
    const argv = ['powershell.exe', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
      '-File', script, '-Process', proc, '-WatchSeconds', '21600']
    if (title !== '') argv.push('-TitleMatch', title)
    void watchWindow($, argv, gen, onBack, log).catch(error => log(`watch failed: ${String(error)}`))
  }
}
