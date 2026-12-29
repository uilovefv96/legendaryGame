param(
    [string]$Protoc = "",
    [string]$OutputDirectory = "game-unity-client/Assets/WuxiaNet/Protocol/Generated",
    [switch]$DryRun
)

$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent $PSScriptRoot
$protoFile = Join-Path $repoRoot "game-protocol/src/main/proto/game_protocol.proto"

if (-not (Test-Path -LiteralPath $protoFile -PathType Leaf)) {
    throw "未找到跨端协议真源文件：$protoFile"
}

$normalizedOutput = $OutputDirectory.Replace('\', '/')
if ($normalizedOutput -match '(^|/)game-client(/|$)') {
    throw "旧 Unity 2D 客户端目录 game-client/ 已移除，请改用唯一主力客户端目录 game-unity-client/Assets/WuxiaNet/Protocol/Generated（或传入其他有效 -OutputDirectory）。"
}

$outputPath = if ([System.IO.Path]::IsPathRooted($OutputDirectory)) {
    $OutputDirectory
} else {
    Join-Path $repoRoot $OutputDirectory
}

if ($normalizedOutput -match '(^|/)game-unity-client(/|$)') {
    $unityClientRoot = Join-Path $repoRoot "game-unity-client"
    if (-not (Test-Path -LiteralPath $unityClientRoot -PathType Container)) {
        throw "未找到 Unity 6 主力客户端根目录：$unityClientRoot，请确认当前工作树路径完整。"
    }
}

if (Test-Path -LiteralPath $outputPath -PathType Container) {
    Write-Output "[protocol] 目标输出目录已存在：$outputPath"
} else {
    Write-Output "[protocol] 目标输出目录尚不存在（如 M4 Assets/WuxiaNet 尚未初始化），将在生成时自动创建：$outputPath"
}

if ($DryRun) {
    Write-Output "[protocol] DryRun 模式：协议源=$protoFile；目标目录=$outputPath（未执行 protoc）"
    return
}

if ([string]::IsNullOrWhiteSpace($Protoc)) {
    $Protoc = Get-Command protoc -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source
}

if ([string]::IsNullOrWhiteSpace($Protoc)) {
    $candidate = Join-Path $env:USERPROFILE ".m2/repository/com/google/protobuf/protoc/4.31.1/protoc-4.31.1-windows-x86_64.exe"
    if (Test-Path -LiteralPath $candidate -PathType Leaf) {
        $Protoc = $candidate
    }
}

if ([string]::IsNullOrWhiteSpace($Protoc) -or -not (Test-Path -LiteralPath $Protoc -PathType Leaf)) {
    throw "未找到 protoc 可执行文件。请安装 protoc 4.31.1（或先在仓库执行 mvn test 缓存至 ~/.m2）或显式传入 -Protoc <路径>。"
}

New-Item -ItemType Directory -Force -Path $outputPath | Out-Null
$protoDirectory = Split-Path -Parent $protoFile
& $Protoc ("--proto_path={0}" -f $protoDirectory) ("--csharp_out={0}" -f $outputPath) $protoFile
if ($LASTEXITCODE -ne 0) {
    throw "protoc C# generation failed with exit code $LASTEXITCODE"
}

Write-Output "Generated Unity C# protocol code: $outputPath"
