# needs-you

**A Claude Code mod that calls you back when Claude is waiting for you.**

You ask Claude for something, switch to another window, and come back ten minutes later to find it has been sitting on a permission prompt the whole time. needs-you fixes that. The moment Claude needs you, it:

- **Brings the window to the front** (Windows) and flashes its taskbar button until you look.
- **Tints the whole app** in a colour and brightness you choose (red by default): the Claude desktop app switches to a matching theme; in VS Code the title bar, status bar and activity bar change colour, with a contrasting border.
- **Shows a flashing banner above the prompt** with the reason, a "waiting 2m 10s" timer and a **Got it** button.
- Puts a 🔔 line in the **status line** and sends a **desktop notification**.

It never times out. It clears the moment you come back: when you **click anywhere in the window**, **start typing** in the prompt box, send a message, or click **Got it** (or type `/needs-you clear`). Every colour is then put back exactly as it was.

## When it fires

| Claude is… | Banner says |
| --- | --- |
| asking permission to run a tool | Permission needed |
| asking you a multiple-choice question | Claude has a question |
| waiting for you to approve a plan | Plan ready for approval |
| done with its reply | Claude finished — your turn |
| idle and waiting (Claude Code's own "waiting for input" notice) | Claude is waiting |

Subagents working in the background never trigger it; only the main conversation does.

## Install

You need Claude Code installed. The mod installs once for your user and then works in every session: the terminal, VS Code and the Claude desktop app.

### Option 1: from a terminal (recommended)

Open any terminal and run:

```
claude plugin install needs-you --marketplace winovatelabs/needs-you
```

Or, inside a Claude Code session in a terminal, type:

```
/plugin install needs-you --marketplace winovatelabs/needs-you
```

When asked **Add marketplace?** answer `y`, then press Enter to choose the **user** scope. You'll see `Installed needs-you. Plugin is now active.`

### Option 2: in the Claude desktop app

1. Click **+** next to the prompt box, then **Plugins**.
2. **Add marketplace** and enter `winovatelabs/needs-you`.
3. **Add plugin** → **needs-you**.

### VS Code

Install with Option 1 from any terminal (VS Code's own terminal works). Then **fully restart VS Code** so the Claude Code extension picks the mod up.

### Check it works

In any Claude Code session type:

```
/needs-you test
```

The window changes colour and a flashing banner appears above the prompt. Click in the window, start typing, or click **Got it**, and everything goes back to normal.

## Commands

| Command | What it does |
| --- | --- |
| `/needs-you test` | Shows a sample alert so you can see it |
| `/needs-you clear` | Dismisses the alert (same as clicking **Got it**) |
| `/needs-you color <name>` | Sets the alert colour: `red`, `orange`, `amber`, `yellow`, `green`, `teal`, `blue`, `indigo`, `purple`, `pink`, or any hex such as `#ff6600` |
| `/needs-you brightness <1-100>` | How bright the tint is. `1` is a deep, dark tint; `100` is bright. Default `50` |
| `/needs-you color off` | Never tint the app; keep the banner, notification and window-to-front |
| `/needs-you color on` | Turn the tint back on |
| `/needs-you color` | Shows the current colour, brightness and whether the tint is on |

Colour and brightness are remembered across sessions. Change them while an alert is showing and the window repaints straight away, so you can try a few. Example:

```
/needs-you test
/needs-you color blue
/needs-you brightness 80
```

In the desktop app, very high brightness is toned down just enough to keep text readable.

## What it changes on your computer

Good to know before you install:

- **VS Code colours:** to tint VS Code, the mod writes `workbench.colorCustomizations` into your **workspace's** `.vscode/settings.json` (the folder Claude Code is working in). It saves what was there before and restores it exactly when the alert clears, or when the session ends. If that file contains comments (JSON with comments), the mod leaves it alone and skips the tint rather than risk breaking it. `/needs-you color off` stops it touching the file at all.
- **Window to the front (Windows only):** the mod runs `scripts/focus.ps1` with PowerShell. The script finds the VS Code window whose title contains your project folder's name (or the Claude desktop app's window), restores it if minimised, brings it forward and flashes its taskbar button. If Windows won't let it take the foreground, the flashing taskbar button is the fallback. While the alert is up, the same script watches for a mouse click while that window is in front, which is how clicking the window clears the alert; it stops as soon as the alert clears. On macOS and Linux this step is skipped (clicking the window won't clear the alert there; typing or **Got it** still does); everything else works.
- **Desktop app theme:** while an alert is up, the Claude desktop app uses the mod's alert theme. It is cleared when the alert clears. If you use another mod that sets a theme, dismissing needs-you clears that theme too.
- **trace.log:** the mod keeps a short log (last 200 lines) of what it did in `trace.log` inside its own folder, for troubleshooting. It never contains your messages beyond the first line of an alert's detail.

## Uninstall

```
claude plugin uninstall needs-you
```

Or in a Claude Code session: `/plugin` → **needs-you** → **Uninstall**. If you uninstall while an alert is showing in VS Code, delete the `workbench.colorCustomizations` block from `.vscode/settings.json` to get your colours back.

## Troubleshooting

- **No banner:** the band above the prompt may be collapsed. Click the `[-]` / collapsed strip above the prompt box, or press `Ctrl+X` then `Ctrl+A`.
- **Window stays tinted after the alert clears:** type `/needs-you test`, then click **Got it**. That resets the mod's record of what it changed.
- **VS Code didn't change colour:** check `trace.log` in the mod's folder. A line like `left …settings.json alone` means the file has comments; remove them or use `/needs-you color off`.
- **The window doesn't come to the front:** Windows sometimes blocks apps from stealing focus. The taskbar button flashes instead.

## For developers

The mod is a Claude Code hooks module:

```
.claude-plugin/plugin.json       manifest
.claude-plugin/marketplace.json  makes this repo installable with /plugin install
hooks/hooks.json                 points at the hooks module
hooks/register.tsx               the mod: events, banner, theme, VS Code colours
hooks/palette.ts                 builds the alert colours from a base colour and brightness
hooks/make-colors.js             Claude Code's theme colour builder (generated, don't edit)
hooks/band.test.tsx              tests
scripts/focus.ps1                brings the window to the front on Windows and watches for a click
types/index.d.ts                 the mod's state types
```

To work on it, clone the repo and run Claude Code with the folder loaded:

```
claude --plugin-dir ./needs-you
```

Check and test it with:

```
claude plugin validate .
claude plugin test .
```
