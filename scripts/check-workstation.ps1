# Windows PowerShell 5.1 / PowerShell 7。仅报告状态，不安装依赖、不改配置、不打印 MCP 参数。
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$web = Join-Path $root 'game-web-client'
$issues = @()

function Check-Web([string]$name, [bool]$ok, [string]$hint) {
    if ($ok) { Write-Host "[通过] $name" }
    else {
        Write-Host "[待处理] $name — $hint"
        $script:issues += $name
    }
}

function Has-Command([string]$name) {
    return [bool](Get-Command $name -CommandType Application -ErrorAction SilentlyContinue)
}

$package = Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $web 'package.json') | ConvertFrom-Json
$expected = $package.packageManager -replace '^pnpm@',''
$node = if (Has-Command 'node.exe') { node.exe --version }
$pnpm = if (Has-Command 'pnpm.cmd') { pnpm.cmd --version }
Check-Web "Node.js $node" ($node -match '^v(24|26)\.') '请对齐项目推荐版本 24 或 26'
Check-Web "pnpm $pnpm" ($pnpm -eq $expected) "请使用 pnpm $expected"
$chrome = @($env:LOCALAPPDATA, $env:ProgramFiles, ${env:ProgramFiles(x86)}) | Where-Object {
    $_ -and (Test-Path -LiteralPath (Join-Path $_ 'Google/Chrome/Application/chrome.exe') -PathType Leaf)
}
Check-Web 'Chrome' ([bool]$chrome -or (Has-Command 'chrome.exe')) '未在常用位置发现 Chrome，视觉测试需本机 Chrome'
foreach ($tool in 'vite','tsc','vitest','playwright') {
    Check-Web $tool (Test-Path -LiteralPath (Join-Path $web "node_modules/.bin/$tool.cmd")) '在 game-web-client 运行 pnpm install --frozen-lockfile'
}
foreach ($dir in 'public/assets/maps/a01','visual-a01') {
    foreach ($layer in 'scene','floor','height','light') {
        $file = "$dir/$layer.png"
        if (!(Test-Path -LiteralPath (Join-Path $web $file) -PathType Leaf)) {
            Check-Web $file $false '检查仓库版本或交接包完整性'
        }
    }
}

Write-Host '辅助工具（按任务选用，仅检查 PATH）：'
foreach ($tool in 'git','rg','npx.cmd','python','blender','ffmpeg','ffprobe','gltf-transform.cmd','java','mvn.cmd','docker') {
    if (Has-Command $tool) { Write-Host "  $tool 已发现" } else { Write-Host "  $tool 未发现" }
}
$assetPath = ([string]$env:LEGENDARY_ASSETS_ROOT).Trim()
if (!$assetPath) { $assetPath = Join-Path $root '../legendaryGame-assets' }
$assetsRoot = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($assetPath)
Write-Host "  资产根目录：$assetsRoot"
if (!(Test-Path -LiteralPath (Join-Path $assetsRoot 'maps/city/A01/A01-court-v1.blend'))) {
    Write-Host '  缺少 A01 母版，仅影响重导和美术制作。'
}
Write-Host 'Codex MCP（仅配置状态，不代表连接成功）：'
if (Has-Command 'codex') {
    try {
        $servers = codex mcp list --json 2>$null | Out-String | ConvertFrom-Json
        if ($LASTEXITCODE -ne 0) { throw '读取失败' }
        foreach ($name in 'context7','playwright','chrome-devtools','blender','codebase-memory-mcp','idea','github') {
            $entry = $servers | Where-Object { $_.name -eq $name }
            $state = if (!$entry) { '未登记' } elseif ($entry.enabled) { '已启用' } else { '未启用' }
            Write-Host "  $name $state"
        }
    } catch { Write-Host '  无法读取配置，请在 Codex 内核对 MCP 设置。' }
} else { Write-Host '  未发现 Codex CLI，可在桌面端核对。' }
if ($issues.Count) { Write-Host "Web 预检有 $($issues.Count) 项待处理，请查阅 docs/04-运行与交接手册/本地运行.md"; exit 1 }
Write-Host 'Web 预检通过。实际渲染请运行 pnpm test:visual。'
