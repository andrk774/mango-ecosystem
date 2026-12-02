$ErrorActionPreference = 'Stop'
$labRoot = $PSScriptRoot
$pidFile = Join-Path $labRoot 'agent.pid'
if (Test-Path -LiteralPath $pidFile) {
    $agentPid = [int](Get-Content -LiteralPath $pidFile)
    $existing = Get-CimInstance Win32_Process -Filter "ProcessId = $agentPid"
    if ($existing -and $existing.CommandLine -like "*$labRoot*agent.mjs*") { Write-Output 'Mango Lab is already running'; exit }
}
$nodePath = (Get-Command node.exe).Source
$process = Start-Process -FilePath $nodePath -ArgumentList @('"' + (Join-Path $labRoot 'agent.mjs') + '"', '"' + (Join-Path $labRoot 'config.json') + '"') -WorkingDirectory $labRoot -WindowStyle Hidden -RedirectStandardOutput (Join-Path $labRoot 'agent.log') -RedirectStandardError (Join-Path $labRoot 'agent-error.log') -PassThru
Set-Content -LiteralPath $pidFile -Value $process.Id
Write-Output 'Mango Lab started: https://mangoecosystem.ru/lab'
