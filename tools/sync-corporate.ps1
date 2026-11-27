# Rebuilds the corporate version's shared files from the standard version.
# Run from the repository root after changing plugins/needs-you:
#   powershell -NoProfile -File tools/sync-corporate.ps1
#
# The corporate version keeps its OWN copies of three things, never overwritten:
#   .claude-plugin/plugin.json   its name and description
#   hooks/focus.ts               the version that runs nothing
#   README.md                    its short readme
# and has no scripts/ folder at all.

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$src = Join-Path $root 'plugins/needs-you'
$dst = Join-Path $root 'plugins/needs-you-corporate'

$shared = @(
  'hooks/hooks.json',
  'hooks/register.tsx',
  'hooks/palette.ts',
  'hooks/make-colors.js',
  'hooks/make-colors.d.ts',
  'hooks/band.test.tsx',
  'types/index.d.ts',
  'tsconfig.json'
)

foreach ($file in $shared) {
  $from = Join-Path $src $file
  $to = Join-Path $dst $file
  New-Item -ItemType Directory -Force -Path (Split-Path -Parent $to) | Out-Null
  $text = [System.IO.File]::ReadAllText($from)
  # The mod's state is kept under the plugin's own name.
  $text = $text.Replace("plugin: 'needs-you'", "plugin: 'needs-you-corporate'")
  $text = $text.Replace("'needs-you': {", "'needs-you-corporate': {")
  [System.IO.File]::WriteAllText($to, $text, (New-Object System.Text.UTF8Encoding $false))
}

if (Test-Path (Join-Path $dst 'scripts')) {
  throw 'The corporate version must not have a scripts folder.'
}
Write-Output "Synced $($shared.Count) files into plugins/needs-you-corporate"
