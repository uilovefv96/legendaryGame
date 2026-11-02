param(
    [string]$Protoc = "",
    [string]$OutputDirectory = "game-client/Assets/Scripts/Protocol/Generated"
)

$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent $PSScriptRoot
$protoFile = Join-Path $repoRoot "game-protocol/src/main/proto/game_protocol.proto"
$outputPath = Join-Path $repoRoot $OutputDirectory

if ([string]::IsNullOrWhiteSpace($Protoc)) {
    $Protoc = Get-Command protoc -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source
}

if ([string]::IsNullOrWhiteSpace($Protoc)) {
    $candidate = Join-Path $env:USERPROFILE ".m2/repository/com/google/protobuf/protoc/4.31.1/protoc-4.31.1-windows-x86_64.exe"
    if (Test-Path -LiteralPath $candidate) {
        $Protoc = $candidate
    }
}

if ([string]::IsNullOrWhiteSpace($Protoc) -or -not (Test-Path -LiteralPath $Protoc)) {
    throw "protoc was not found. Install protoc 4.31.1 or pass -Protoc."
}

New-Item -ItemType Directory -Force -Path $outputPath | Out-Null
$protoDirectory = Split-Path -Parent $protoFile
& $Protoc ("--proto_path={0}" -f $protoDirectory) ("--csharp_out={0}" -f $outputPath) $protoFile
if ($LASTEXITCODE -ne 0) {
    throw "protoc C# generation failed with exit code $LASTEXITCODE"
}

Write-Output "Generated Unity C# protocol code: $outputPath"
