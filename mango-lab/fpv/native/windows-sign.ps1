# Run on the publisher's Windows machine with Windows SDK installed.
param(
    [Parameter(Mandatory)][string]$Exe,
    [Parameter(Mandatory)][ValidatePattern("^[A-Fa-f0-9]{40}$")][string]$Thumbprint,
    [Parameter(Mandatory)][ValidatePattern("^https://")][string]$TimestampUrl
)
$ErrorActionPreference = 'Stop'
$source = (Resolve-Path -LiteralPath $Exe).Path
$dest = [IO.Path]::ChangeExtension($source,'signed.exe')
if (Test-Path -LiteralPath $dest) { throw 'Signed output already exists' }
Copy-Item -LiteralPath $source -Destination $dest
try {
    & signtool.exe sign /sha1 $Thumbprint /fd SHA256 /tr $TimestampUrl /td SHA256 $dest
    if ($LASTEXITCODE) { throw "Signing failed" }
    & signtool.exe verify /pa /all /v $dest
    if ($LASTEXITCODE) { throw "Verification failed" }
    $signature = Get-AuthenticodeSignature -LiteralPath $dest
    if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Thumbprint -ne $Thumbprint -or !$signature.TimeStamperCertificate) {
        throw 'Publisher or timestamp mismatch'
    }
    Get-FileHash -LiteralPath $dest -Algorithm SHA256
} catch {
    Remove-Item -LiteralPath $dest
    throw
}
