// The alert's colours, built from one base colour and a brightness (1-100).
// Pure functions: no `$`, so they are easy to test.
import type { ThemeSetArgs } from 'claude-code'

import { makeColors } from './make-colors.js'

export const PRESETS: Readonly<Record<string, string>> = {
  red: '#dc2626',
  orange: '#ea580c',
  amber: '#d97706',
  yellow: '#ca8a04',
  green: '#16a34a',
  teal: '#0d9488',
  blue: '#2563eb',
  indigo: '#4f46e5',
  purple: '#9333ea',
  pink: '#db2777',
}

export const DEFAULT_COLOR = 'red'
export const DEFAULT_BRIGHTNESS = 50

/** A preset name or #rrggbb / #rgb, as a lowercase #rrggbb; null if neither. */
export function parseColor(input: string): string | null {
  const text = input.trim().toLowerCase()
  const preset = PRESETS[text]
  if (preset !== undefined) return preset
  const short = /^#?([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(text)
  if (short) return `#${short[1]}${short[1]}${short[2]}${short[2]}${short[3]}${short[3]}`
  const long = /^#?([0-9a-f]{6})$/.exec(text)
  return long ? `#${long[1]}` : null
}

/** 1-100 from text such as "70" or "70%"; null otherwise. */
export function parseBrightness(input: string): number | null {
  const m = /^(\d{1,3})%?$/.exec(input.trim())
  if (!m) return null
  const n = Number(m[1])
  return n >= 1 && n <= 100 ? n : null
}

/** The preset's name for a hex, or the hex itself. */
export function colorName(hex: string): string {
  const found = Object.entries(PRESETS).find(([, v]) => v === hex)
  return found ? found[0] : hex
}

type Hsl = { h: number; s: number; l: number }

function toHsl(hex: string): Hsl {
  const n = parseInt(hex.slice(1), 16)
  const r = ((n >> 16) & 255) / 255
  const g = ((n >> 8) & 255) / 255
  const b = (n & 255) / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l = (max + min) / 2
  if (max === min) return { h: 0, s: 0, l: l * 100 }
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  let h = 0
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0)
  else if (max === g) h = (b - r) / d + 2
  else h = (r - g) / d + 4
  return { h: h * 60, s: s * 100, l: l * 100 }
}

function hex({ h, s, l }: Hsl): `#${string}` {
  const sat = Math.min(100, Math.max(0, s)) / 100
  const lig = Math.min(100, Math.max(0, l)) / 100
  const k = (n: number) => (n + h / 30) % 12
  const a = sat * Math.min(lig, 1 - lig)
  const f = (n: number) => lig - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))
  const to = (x: number) => Math.round(x * 255).toString(16).padStart(2, '0')
  return `#${to(f(0))}${to(f(8))}${to(f(4))}`
}

function clampBrightness(b: number): number {
  return Math.min(100, Math.max(1, Math.round(b)))
}

/**
 * The desktop app's alert look. The page lightness rises with brightness; if
 * Desktop would refuse that look (text too faint), it steps darker until it
 * accepts one, so every colour and brightness paints.
 */
export function desktopLook(baseHex: string, brightness: number): ThemeSetArgs {
  const base = toHsl(baseHex)
  const s = Math.min(75, Math.max(30, base.s))
  let l = 6 + clampBrightness(brightness) * 0.24 // 6%..30%
  for (;;) {
    const surface = (dl: number) => hex({ h: base.h, s, l: l + dl })
    const { theme, problems } = makeColors({
      label: 'Needs you',
      only: 'dark',
      roles: {
        accent: hex({ h: base.h + 30, s: 90, l: 55 }),
        danger: '#ef4444',
        success: '#22c55e',
        warning: '#f59e0b',
        pro: '#a78bfa',
      },
      dark: {
        gray: {
          anchors: {
            'surface-0': surface(0),
            'surface-1': surface(2.5),
            'surface-2': surface(5),
            'surface-3': surface(6.5),
            'text-primary': hex({ h: base.h, s: 60, l: 97 }),
            'text-secondary': hex({ h: base.h, s: 45, l: 87 }),
            'text-muted': hex({ h: base.h, s: 35, l: 78 }),
          },
        },
      },
    })
    const isPainted = !problems.some(p => p.startsWith("Desktop won't paint"))
    if (isPainted || l <= 6) {
      return {
        colors: theme,
        backdrop: {
          gradient: {
            stops: [surface(6), surface(0), hex({ h: base.h + 25, s, l: l + 4 })],
            angle: 135,
          },
        },
      }
    }
    l -= 2
  }
}

/** VS Code's workbench colours for the alert. */
export function vscodeColors(baseHex: string, brightness: number): Record<string, string> {
  const base = toHsl(baseHex)
  const b = clampBrightness(brightness)
  const s = Math.min(85, Math.max(35, base.s))
  const bar = 14 + b * 0.36 // title/status bar lightness 14%..50%
  const text = bar > 45 ? '#111111' : '#ffffff'
  const edge = hex({ h: base.h + 30, s: 90, l: 55 })
  return {
    'titleBar.activeBackground': hex({ h: base.h, s, l: bar }),
    'titleBar.activeForeground': text,
    'titleBar.inactiveBackground': hex({ h: base.h, s, l: bar - 6 }),
    'titleBar.inactiveForeground': text,
    'statusBar.background': hex({ h: base.h, s, l: bar }),
    'statusBar.foreground': text,
    'statusBar.noFolderBackground': hex({ h: base.h, s, l: bar }),
    'activityBar.background': hex({ h: base.h, s, l: Math.max(8, bar - 12) }),
    'activityBar.foreground': '#ffffff',
    'window.activeBorder': edge,
    'window.inactiveBorder': edge,
    'focusBorder': edge,
    'panel.border': edge,
    'sideBar.border': edge,
  }
}
