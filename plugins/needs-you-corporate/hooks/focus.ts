// CORPORATE version: runs nothing. No PowerShell, no scripts, no child
// processes, no keyboard or mouse access. The window is not brought forward and
// clicks are not watched; the alert clears when you type, send a message or
// press Got it. The standard version's focus.ts is the one that runs scripts.
import type { EngineInterface } from 'claude-code'

/** Whether this version can bring the window forward and notice a click in it. */
export const CAN_FOCUS = false

export function stopWatching(): void {
  // nothing is watching
}

export async function bringToFront(
  _$: EngineInterface,
  _surfaces: readonly string[],
  _onBack: () => Promise<void>,
  _log: (line: string) => void,
): Promise<void> {
  // deliberately empty
}
