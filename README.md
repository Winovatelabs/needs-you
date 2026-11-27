# needs-you

**A Claude Code mod that calls you back when Claude is waiting for you.**

You ask Claude for something, switch to another window, and come back ten minutes later to find it has been sitting on a permission prompt the whole time. needs-you fixes that. The moment Claude needs you, it:

- **Shows a flashing banner above the prompt** with the reason, a "waiting 2m 10s" timer and a **Got it** button.
- **Tints the whole app** in a colour and brightness you choose (red by default): the Claude desktop app switches to a matching theme; in VS Code the title bar, status bar and activity bar change colour, with a contrasting border.
- Puts a 🔔 line in the **status line** and sends a **desktop notification**.
- **Brings the window to the front** (Windows, standard version only) and flashes its taskbar button until you look.

It never times out. It clears the moment you come back: when you **start typing** in the prompt box, send a message, click **Got it** (or type `/needs-you clear`), or, in the standard version, **click anywhere in the window**. Every colour is then put back exactly as it was.

## Two versions: pick one

| | **needs-you** (standard) | **needs-you-corporate** |
| --- | --- | --- |
| Flashing banner with **Got it** | ✅ | ✅ |
| Status line and desktop notification | ✅ | ✅ |
| Whole-app tint, your colour and brightness | ✅ | ✅ |
| Clears when you type or send a message | ✅ | ✅ |
| **Brings the window to the front** | ✅ Windows | ❌ |
| **Clears when you click in the window** | ✅ Windows | ❌ |
| Runs PowerShell / scripts | Yes: `scripts/focus.ps1` | **No. None at all** |
| Reads mouse state, simulates a key press | Yes (to bring the window forward and notice a click) | **No** |
| Best for | Your own computer | Work laptops managed by IT |

**Why a corporate version?** On a managed work laptop, the standard version's window script is the part that can cause trouble:

- IT policy may **block it**. A PowerShell execution policy set by Group Policy, signed-scripts-only rules, AppLocker/WDAC, or PowerShell's Constrained Language Mode all stop it. The mod then quietly can't bring the window forward; nothing else breaks.
- Endpoint security (Defender for Endpoint, CrowdStrike, SentinelOne and similar) may **flag it**. The script starts PowerShell with `-ExecutionPolicy Bypass`, compiles a small piece of code that calls Windows directly (`Add-Type`), taps the Alt key so Windows lets it raise the window, and reads mouse-button state every 50 ms to notice your click. Keyloggers use that same mouse-state call (`GetAsyncKeyState`), so security tools can treat it as suspicious even though the script only checks the mouse buttons and never records anything. An alert could reach your security team, or the file could be quarantined.

**needs-you-corporate** removes all of that. It starts no processes, contains no scripts, and never touches the keyboard or mouse: everything it does happens inside Claude Code itself. You can confirm this with `claude plugin validate`: its list of calls has no `$.process`. It still writes the VS Code workspace colour setting (see *What it changes on your computer*); turn that off with `/needs-you color off` if your team shares `.vscode/settings.json`.

If unsure, ask your IT team before installing either. Some companies only allow approved Claude Code plugins.

**Install only one.** Both use the same `/needs-you` commands; with both installed you'd get two banners.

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

### From a terminal (recommended)

Open any terminal and run **one** of these:

Standard:

```
claude plugin install needs-you --marketplace Winovatelabs/needs-you
```

Corporate-safe:

```
claude plugin install needs-you-corporate --marketplace Winovatelabs/needs-you
```

Or, inside a Claude Code session in a terminal, type the same line starting with `/plugin install` instead of `claude plugin install`.

When asked **Add marketplace?** answer `y`, then press Enter to choose the **user** scope. You'll see `Installed needs-you. Plugin is now active.` (or `needs-you-corporate`).

### In the Claude desktop app

1. Click **+** next to the prompt box, then **Plugins**.
2. **Add marketplace** and enter `Winovatelabs/needs-you`.
3. **Add plugin**, then choose **needs-you** or **needs-you-corporate**.

### VS Code

Install from any terminal as above (VS Code's own terminal works). Then **fully restart VS Code** so the Claude Code extension picks the mod up.

### Switching versions

Uninstall one, then install the other:

```
claude plugin uninstall needs-you
claude plugin install needs-you-corporate --marketplace Winovatelabs/needs-you
```

Your colour and brightness are stored per version, so set them again after switching.

### Check it works

In any Claude Code session type:

```
/needs-you test
```

The window changes colour and a flashing banner appears above the prompt. Start typing or click **Got it** (or, in the standard version, click in the window) and everything goes back to normal.

## Commands

The same in both versions:

| Command | What it does |
| --- | --- |
| `/needs-you test` | Shows a sample alert so you can see it |
| `/needs-you clear` | Dismisses the alert (same as clicking **Got it**) |
| `/needs-you color <name>` | Sets the alert colour: `red`, `orange`, `amber`, `yellow`, `green`, `teal`, `blue`, `indigo`, `purple`, `pink`, or any hex such as `#ff6600` |
| `/needs-you brightness <1-100>` | How bright the tint is. `1` is a deep, dark tint; `100` is bright. Default `50` |
| `/needs-you color off` | Never tint the app; keep the banner and notification (and window-to-front in the standard version) |
| `/needs-you color on` | Turn the tint back on |
| `/needs-you color` | Shows the current colour, brightness and whether the tint is on |

Colour and brightness are remembered across sessions. Change them while an alert is showing and the window repaints straight away, so you can try a few:

```
/needs-you test
/needs-you color blue
/needs-you brightness 80
```

In the desktop app, very high brightness is toned down just enough to keep text readable.

## What it changes on your computer

Good to know before you install:

- **VS Code colours (both versions):** to tint VS Code, the mod writes `workbench.colorCustomizations` into your **workspace's** `.vscode/settings.json` (the folder Claude Code is working in). It saves what was there before and restores it exactly when the alert clears, or when the session ends. If that file contains comments (JSON with comments), the mod leaves it alone and skips the tint rather than risk breaking it. If your team commits `.vscode/settings.json`, add it to `.gitignore` or use `/needs-you color off`, so a tint showing at commit time doesn't get committed.
- **Desktop app theme (both versions):** while an alert is up, the Claude desktop app uses the mod's alert theme. It is cleared when the alert clears. If you use another mod that sets a theme, dismissing needs-you clears that theme too.
- **Window to the front (standard version, Windows only):** the mod runs `scripts/focus.ps1` with PowerShell. The script finds the VS Code window whose title contains your project folder's name (or the Claude desktop app's window), restores it if minimised, brings it forward and flashes its taskbar button. If Windows won't let it take the foreground, the flashing taskbar button is the fallback. While the alert is up, the same script watches for a mouse click while that window is in front, which is how clicking the window clears the alert; it stops as soon as the alert clears. On macOS and Linux this step is skipped; everything else works.
- **trace.log (both versions):** the mod keeps a short log (last 200 lines) of what it did in `trace.log` inside its own folder, for troubleshooting. It records the alert's reason, never your messages.

## Uninstall

```
claude plugin uninstall needs-you
```

(or `needs-you-corporate`). Or in a Claude Code session: `/plugin` → choose the mod → **Uninstall**. If you uninstall while an alert is showing in VS Code, delete the `workbench.colorCustomizations` block from `.vscode/settings.json` to get your colours back.

## Troubleshooting

- **No banner:** the band above the prompt may be collapsed. Click the `[-]` / collapsed strip above the prompt box, or press `Ctrl+X` then `Ctrl+A`.
- **Window stays tinted after the alert clears:** type `/needs-you test`, then click **Got it**. That resets the mod's record of what it changed.
- **VS Code didn't change colour:** check `trace.log` in the mod's folder. A line like `left …settings.json alone` means the file has comments; remove them or use `/needs-you color off`.
- **The window doesn't come to the front (standard):** Windows sometimes blocks apps from stealing focus; the taskbar button flashes instead. On a managed laptop the script may be blocked by policy: switch to **needs-you-corporate**.

## For developers

The repository is one marketplace with two plugins:

```
.claude-plugin/marketplace.json            lists both plugins
plugins/needs-you/                         standard version
  .claude-plugin/plugin.json               manifest
  hooks/hooks.json                         points at the hooks module
  hooks/register.tsx                       the mod: events, banner, theme, VS Code colours
  hooks/focus.ts                           window to the front + click watch (runs scripts/focus.ps1)
  hooks/palette.ts                         builds the alert colours from a colour and brightness
  hooks/make-colors.js                     Claude Code's theme colour builder (generated, don't edit)
  hooks/band.test.tsx                      tests
  scripts/focus.ps1                        the Windows window script
  types/index.d.ts                         the mod's state types
plugins/needs-you-corporate/               corporate version: the same files, except
  hooks/focus.ts                           a version that runs nothing
  (no scripts/ folder)
tools/sync-corporate.ps1                   copies the shared files from standard to corporate
```

Make changes in `plugins/needs-you`, then copy them to the corporate version:

```
powershell -NoProfile -File tools/sync-corporate.ps1
```

The script never overwrites the corporate version's own `plugin.json` or `hooks/focus.ts`, and it refuses to run if a `scripts/` folder appears there.

To try a version, run Claude Code with its folder loaded:

```
claude --plugin-dir ./plugins/needs-you
```

Check and test both:

```
claude plugin validate .
claude plugin validate plugins/needs-you
claude plugin validate plugins/needs-you-corporate
claude plugin test plugins/needs-you
claude plugin test plugins/needs-you-corporate
```
