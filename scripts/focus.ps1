# Brings a window of the given process to the front and flashes its taskbar
# button until the person looks at it. Used by the needs-you mod.
#   -Process     process name without .exe (Code, Claude)
#   -TitleMatch  optional text the window title must contain (e.g. the folder name)
#   -WatchSeconds  after raising, keep running up to this long and print BACK
#                  once the person clicks inside a window of that process.
#                  Prints a dot every 2 s so the caller can stop it.
param(
  [Parameter(Mandatory = $true)][string]$Process,
  [string]$TitleMatch = '',
  [int]$WatchSeconds = 0
)

$ErrorActionPreference = 'Stop'

Add-Type -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

public static class NeedsYouWin {
  public delegate bool EnumProc(IntPtr h, IntPtr p);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr p);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int vk);

  public static bool IsMouseDown() {
    return (GetAsyncKeyState(0x01) & 0x8000) != 0 || (GetAsyncKeyState(0x02) & 0x8000) != 0;
  }

  public static bool IsForegroundIn(HashSet<uint> pids) {
    uint pid; GetWindowThreadProcessId(GetForegroundWindow(), out pid);
    return pids.Contains(pid);
  }

  [StructLayout(LayoutKind.Sequential)]
  public struct FLASHWINFO { public uint cbSize; public IntPtr hwnd; public uint dwFlags; public uint uCount; public uint dwTimeout; }
  [DllImport("user32.dll")] public static extern bool FlashWindowEx(ref FLASHWINFO fi);

  public static List<IntPtr> Windows(HashSet<uint> pids) {
    var found = new List<IntPtr>();
    EnumWindows((h, p) => {
      uint pid; GetWindowThreadProcessId(h, out pid);
      if (pids.Contains(pid) && IsWindowVisible(h)) found.Add(h);
      return true;
    }, IntPtr.Zero);
    return found;
  }

  public static string Title(IntPtr h) {
    var s = new StringBuilder(512); GetWindowText(h, s, 512); return s.ToString();
  }

  public static void Raise(IntPtr h) {
    if (IsIconic(h)) ShowWindow(h, 9);          // SW_RESTORE
    keybd_event(0x12, 0, 0, UIntPtr.Zero);      // tap Alt so Windows lets us take the foreground
    keybd_event(0x12, 0, 2, UIntPtr.Zero);
    BringWindowToTop(h);
    SetForegroundWindow(h);
    var fi = new FLASHWINFO();
    fi.cbSize = (uint)Marshal.SizeOf(fi);
    fi.hwnd = h;
    fi.dwFlags = 3 | 12;                        // FLASHW_ALL | FLASHW_TIMERNOFG: until focused
    FlashWindowEx(ref fi);
  }
}
'@

$pids = New-Object 'System.Collections.Generic.HashSet[uint32]'
Get-Process -Name $Process -ErrorAction SilentlyContinue | ForEach-Object { [void]$pids.Add([uint32]$_.Id) }
if ($pids.Count -eq 0) { Write-Output "none: no $Process process"; exit 0 }

$windows = [NeedsYouWin]::Windows($pids) | Where-Object { [NeedsYouWin]::Title($_) -ne '' }
$match = $null
if ($TitleMatch -ne '') {
  $match = $windows | Where-Object { [NeedsYouWin]::Title($_) -like "*$TitleMatch*" } | Select-Object -First 1
}
if ($null -eq $match) { $match = $windows | Select-Object -First 1 }
if ($null -eq $match) { Write-Output "none: no visible $Process window"; exit 0 }

if ([NeedsYouWin]::GetForegroundWindow() -eq $match) {
  Write-Output "already: $([NeedsYouWin]::Title($match))"
} else {
  [NeedsYouWin]::Raise($match)
  Write-Output "raised: $([NeedsYouWin]::Title($match))"
}
if ($WatchSeconds -le 0) { exit 0 }

# Wait for a mouse click while one of this process's windows is in front.
# A button already held when watching starts is ignored until released.
$deadline = (Get-Date).AddSeconds($WatchSeconds)
$nextDot = (Get-Date).AddSeconds(2)
$armed = -not [NeedsYouWin]::IsMouseDown()
while ((Get-Date) -lt $deadline) {
  $down = [NeedsYouWin]::IsMouseDown()
  if (-not $down) { $armed = $true }
  elseif ($armed -and [NeedsYouWin]::IsForegroundIn($pids)) { Write-Output 'BACK'; exit 0 }
  if ((Get-Date) -ge $nextDot) { Write-Output '.'; $nextDot = (Get-Date).AddSeconds(2) }
  Start-Sleep -Milliseconds 50
}
Write-Output 'TIMEOUT'
