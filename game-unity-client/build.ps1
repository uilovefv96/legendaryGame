param(
    [ValidateSet('Win64', 'WebGL')]
    [string]$Target = 'Win64',

    [Alias('Unity')]
    [string]$UnityExe = '',

    [switch]$Greybox,

    [switch]$DryRun
)

$ErrorActionPreference = 'Stop'

function Get-ExpectedUnityVersion {
    $versionFile = Join-Path $PSScriptRoot 'ProjectSettings\ProjectVersion.txt'
    if (Test-Path -LiteralPath $versionFile -PathType Leaf) {
        $match = Select-String -Path $versionFile -Pattern '^\s*m_EditorVersion:\s*(\S+)' | Select-Object -First 1
        if ($match) {
            return $match.Matches[0].Groups[1].Value.Trim()
        }
    }
    return '6000.0.30f1'
}

function Get-UnityHubFallbackPaths([string]$EditorVersion) {
    $candidates = New-Object System.Collections.Generic.List[string]
    $seen = New-Object 'System.Collections.Generic.HashSet[string]' ([System.StringComparer]::OrdinalIgnoreCase)

    $addCandidate = {
        param([string]$PathValue)
        if ([string]::IsNullOrWhiteSpace($PathValue)) { return }
        $trimmed = $PathValue.Trim()
        if ($seen.Add($trimmed)) {
            $candidates.Add($trimmed)
        }
    }

    $hubDir = if ($env:APPDATA) { Join-Path $env:APPDATA 'UnityHub' } else { '' }
    if ($hubDir -and (Test-Path -LiteralPath $hubDir -PathType Container)) {
        $secondaryFile = Join-Path $hubDir 'secondaryInstallPath.json'
        if (Test-Path -LiteralPath $secondaryFile -PathType Leaf) {
            try {
                $secondaryRoot = Get-Content -LiteralPath $secondaryFile -Raw -Encoding UTF8 | ConvertFrom-Json
                if ($secondaryRoot -is [string] -and -not [string]::IsNullOrWhiteSpace($secondaryRoot)) {
                    & $addCandidate (Join-Path $secondaryRoot "$EditorVersion\Editor\Unity.exe")
                }
            } catch {
                # 忽略损坏或空 JSON，继续尝试其他兜底路径
            }
        }

        foreach ($editorsJsonName in @('editors-v2.json', 'editors.json')) {
            $editorsFile = Join-Path $hubDir $editorsJsonName
            if (-not (Test-Path -LiteralPath $editorsFile -PathType Leaf)) { continue }
            try {
                $parsed = Get-Content -LiteralPath $editorsFile -Raw -Encoding UTF8 | ConvertFrom-Json
                $items = @()
                if ($parsed -is [System.Collections.IEnumerable] -and -not ($parsed -is [string])) {
                    $items = @($parsed)
                } elseif ($parsed.PSObject.Properties['data'] -and $parsed.data) {
                    $items = @($parsed.data)
                } elseif ($parsed.PSObject.Properties[$EditorVersion]) {
                    $items = @($parsed.PSObject.Properties[$EditorVersion].Value)
                }

                foreach ($item in $items) {
                    if ($null -eq $item) { continue }
                    $ver = if ($item.PSObject.Properties['version']) { [string]$item.version } else { '' }
                    if ($ver -and $ver -ne $EditorVersion) { continue }
                    $locs = @()
                    if ($item.PSObject.Properties['location'] -and $item.location) {
                        $locs = @($item.location)
                    }
                    foreach ($loc in $locs) {
                        if ([string]::IsNullOrWhiteSpace([string]$loc)) { continue }
                        $locStr = ([string]$loc).Trim()
                        if ($locStr -match 'Unity\.exe$') {
                            & $addCandidate $locStr
                        } else {
                            & $addCandidate (Join-Path $locStr 'Editor\Unity.exe')
                        }
                    }
                }
            } catch {
                # 忽略无法解析的 Hub 缓存文件，继续标准目录兜底
            }
        }
    }

    foreach ($baseDir in @($env:ProgramFiles, ${env:ProgramFiles(x86)}, $env:LOCALAPPDATA)) {
        if (-not [string]::IsNullOrWhiteSpace($baseDir)) {
            & $addCandidate (Join-Path $baseDir "Unity\Hub\Editor\$EditorVersion\Editor\Unity.exe")
        }
    }

    return ,$candidates.ToArray()
}

function Resolve-UnityEditorExe([string]$ExplicitPath, [string]$EditorVersion) {
    $checked = New-Object System.Collections.Generic.List[string]

    # 1. 显式参数 -UnityExe / -Unity（最高优先级）
    if (-not [string]::IsNullOrWhiteSpace($ExplicitPath)) {
        $trimmed = $ExplicitPath.Trim()
        if (Test-Path -LiteralPath $trimmed -PathType Leaf) {
            return [PSCustomObject]@{
                Path   = (Resolve-Path -LiteralPath $trimmed).Path
                Source = '显式参数 -UnityExe'
            }
        }
        throw "显式指定的 Unity 可执行文件不存在：$trimmed（期望版本：$EditorVersion）。请检查 -UnityExe 参数。"
    }

    # 2. 环境变量 UNITY_6000_0_30F1_EXE / UNITY_6000_EXE / UNITY_EDITOR_EXE
    foreach ($envName in @('UNITY_6000_0_30F1_EXE', 'UNITY_6000_EXE', 'UNITY_EDITOR_EXE')) {
        $envVal = [Environment]::GetEnvironmentVariable($envName)
        if ([string]::IsNullOrWhiteSpace($envVal)) { continue }
        $trimmed = $envVal.Trim()
        if (Test-Path -LiteralPath $trimmed -PathType Leaf) {
            return [PSCustomObject]@{
                Path   = (Resolve-Path -LiteralPath $trimmed).Path
                Source = "环境变量 `$env:$envName"
            }
        }
        $checked.Add("环境变量 `$env:$envName = $trimmed（文件不存在）")
        Write-Warning "环境变量 $envName 指向的路径不存在：$trimmed，继续探测后续候选路径。"
    }

    # 3. 6800 默认路径
    $path6800 = "D:\develop\Unity\Editors\$EditorVersion\Editor\Unity.exe"
    if (Test-Path -LiteralPath $path6800 -PathType Leaf) {
        return [PSCustomObject]@{
            Path   = (Resolve-Path -LiteralPath $path6800).Path
            Source = '6800 默认路径'
        }
    }
    $checked.Add("6800 默认路径：$path6800")

    # 4. 4060 默认路径
    $path4060 = "C:\Program Files\Unity\Hub\Editor\$EditorVersion\Editor\Unity.exe"
    if (Test-Path -LiteralPath $path4060 -PathType Leaf) {
        return [PSCustomObject]@{
            Path   = (Resolve-Path -LiteralPath $path4060).Path
            Source = '4060 默认路径'
        }
    }
    $checked.Add("4060 默认路径：$path4060")

    # 5. Unity Hub 配置目录兜底
    foreach ($candidate in (Get-UnityHubFallbackPaths -EditorVersion $EditorVersion)) {
        if ($candidate -ieq $path6800 -or $candidate -ieq $path4060) { continue }
        if (Test-Path -LiteralPath $candidate -PathType Leaf) {
            return [PSCustomObject]@{
                Path   = (Resolve-Path -LiteralPath $candidate).Path
                Source = 'Unity Hub 配置目录兜底'
            }
        }
        $checked.Add("Unity Hub 兜底：$candidate")
    }

    $checkedLines = ($checked | ForEach-Object { "  - $_" }) -join [Environment]::NewLine
    throw @"
未找到 Unity $EditorVersion 编辑器（Unity.exe）。
已按优先级探测以下路径：
$checkedLines
期望安装路径示例：
  - 6800：$path6800
  - 4060：$path4060
可通过以下任一方式显式指定：
  - 参数：./build.ps1 $Target -UnityExe "<Unity.exe 完整路径>"
  - 环境变量：`$env:UNITY_6000_0_30F1_EXE = "<Unity.exe 完整路径>"（或 `$env:UNITY_EDITOR_EXE）
"@
}

$expectedVersion = Get-ExpectedUnityVersion
$resolved = Resolve-UnityEditorExe -ExplicitPath $UnityExe -EditorVersion $expectedVersion
$log = Join-Path $env:TEMP "Linchuan-$Target.log"

Write-Output "[build] 目标平台：$Target | 期望 Unity 版本：$expectedVersion"
Write-Output "[build] Unity 路径：$($resolved.Path)（来源：$($resolved.Source)）"

if ($DryRun) {
    Write-Output "[build] DryRun 模式：已完成 Unity 路径探测，跳过资产同步与批处理构建（日志路径：$log）"
    return
}

$method = if ($Greybox) { 'WuxiaGame.Editor.ClientBuild.BuildGreybox' } else { 'WuxiaGame.Editor.ClientBuild.Build' }
if (-not $Greybox) {
    & "$PSScriptRoot/sync-assets.ps1"
}
# 已落盘的样板角套件只读复用；未同步该资产库的机器仍可使用原有地图。
if ($Target -eq 'Win64' -and $env:LEGENDARY_ASSETS_ROOT -and
    (Test-Path -LiteralPath (Join-Path $env:LEGENDARY_ASSETS_ROOT 'work/item43-sample-corner/repair/Ridge.fbx'))) {
    & python "$PSScriptRoot/stage-corner.py"
    if ($LASTEXITCODE -ne 0) { throw '清溪临川套件同步失败' }
}
$process = Start-Process $resolved.Path -WindowStyle Hidden -Wait -PassThru -ArgumentList @(
    '-batchmode', '-quit', '-projectPath', "`"$PSScriptRoot`"", '-buildTarget', $Target,
    '-executeMethod', $method, '-logFile', "`"$log`""
)
if ($process.ExitCode -ne 0) { throw "Unity 构建失败（退出码 $($process.ExitCode)）：$log" }
Get-Content $log | Select-String '^(RESULT|ISOLATION|WEBGL_)'
