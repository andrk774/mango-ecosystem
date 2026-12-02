$ErrorActionPreference = 'Stop'
$pidFile = Join-Path $PSScriptRoot 'agent.pid'
if (Test-Path -LiteralPath $pidFile) {
    $agentPid = [int](Get-Content -LiteralPath $pidFile)
    $existing = Get-CimInstance Win32_Process -Filter "ProcessId = $agentPid"
    if ($existing -and $existing.CommandLine -like "*$PSScriptRoot*agent.mjs*") { Stop-Process -Id $agentPid }
    Remove-Item -LiteralPath $pidFile
}
Write-Output 'Mango Lab stopped'
