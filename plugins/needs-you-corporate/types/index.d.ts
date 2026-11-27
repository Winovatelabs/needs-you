export type Alert = {
  /** Short reason shown in bold, e.g. "Permission needed". */
  reason: string
  /** One extra line of context (tool name, question, last answer). */
  detail: string
  /** Epoch ms when Claude first started waiting. */
  since: number
  /** How many times Claude asked since the last dismiss. */
  count: number
}

/** What the workspace's VS Code colour setting held before the alert tinted it. */
export type VscodeBackup = {
  /** The settings file the mod changed. */
  path: string
  /** Whether workbench.colorCustomizations was set before. */
  had: boolean
  /** Its earlier value, as JSON text ("null" when it had none). */
  json: string
}

declare module 'claude-code' {
  interface PluginState {
    'needs-you-corporate': {
      alert: Shaped<Alert | null>
      flash: boolean
      vscodeBackup: Shaped<VscodeBackup | null>
      isThemed: boolean
    }
  }
}
