# Aurora code-signing helper (self-signed dev certificate + Authenticode)
# Usage:
#   powershell -ExecutionPolicy Bypass -File tools\sign.ps1 -Exe dist\Aurora-win32-x64\Aurora.exe
#   powershell -ExecutionPolicy Bypass -File tools\sign.ps1 -Exe installer\Aurora-Setup-2.3.0.exe -New
# Notes:
#   * This creates a SELF-SIGNED certificate. It proves the binary was not modified after signing,
#     but it does NOT make SmartScreen trust the publisher. A commercial EV/OV certificate is required for that.
#   * The certificate is stored in CurrentUser\My and exported to tools\certs\aurora-dev.pfx (password below).
param(
  [Parameter(Mandatory = $true)][string]$Exe,
  [string]$Subject = 'CN=ArcDream Aurora, O=ArcDream, OU=Desktop, C=CN',
  [string]$PfxPassword = 'aurora-dev',
  [switch]$New,
  [switch]$Trust,
  [string]$Timestamp = 'http://timestamp.digicert.com'
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$certDir = Join-Path $PSScriptRoot 'certs'
$pfx = Join-Path $certDir 'aurora-dev.pfx'
$cer = Join-Path $certDir 'aurora-dev.cer'
if (-not (Test-Path $certDir)) { New-Item -ItemType Directory -Path $certDir | Out-Null }

function Get-DevCert {
  $c = Get-ChildItem Cert:\CurrentUser\My | Where-Object { $_.Subject -eq $Subject -and $_.HasPrivateKey } | Select-Object -First 1
  return $c
}

$cert = $null
if (-not $New) { $cert = Get-DevCert }

if (-not $cert) {
  Write-Host '[sign] creating self-signed code-signing certificate...'
  $cert = New-SelfSignedCertificate `
    -Type CodeSigningCert `
    -Subject $Subject `
    -KeyUsage DigitalSignature `
    -KeyLength 3072 `
    -HashAlgorithm SHA256 `
    -CertStoreLocation 'Cert:\CurrentUser\My' `
    -NotAfter (Get-Date).AddYears(5) `
    -TextExtension @('2.5.29.37={text}1.3.6.1.5.5.7.3.3', '2.5.29.19={text}')
  $secure = ConvertTo-SecureString -String $PfxPassword -Force -AsPlainText
  Export-PfxCertificate -Cert $cert -FilePath $pfx -Password $secure | Out-Null
  Export-Certificate -Cert $cert -FilePath $cer | Out-Null
  Write-Host ('[sign] certificate thumbprint: ' + $cert.Thumbprint)
} else {
  Write-Host ('[sign] reusing certificate: ' + $cert.Thumbprint)
}

# Optional: trust this dev certificate for the current user, so Get-AuthenticodeSignature
# reports Valid instead of UnknownError. Never do this with a certificate you did not create.
if ($Trust) {
  $inRoot = Get-ChildItem Cert:\CurrentUser\Root | Where-Object { $_.Thumbprint -eq $cert.Thumbprint }
  if (-not $inRoot) {
    $cerForTrust = Join-Path $certDir 'aurora-dev.cer'
    if (-not (Test-Path $cerForTrust)) { Export-Certificate -Cert $cert -FilePath $cerForTrust | Out-Null }
    Import-Certificate -FilePath $cerForTrust -CertStoreLocation 'Cert:\CurrentUser\Root' | Out-Null
    Write-Host '[sign] certificate added to CurrentUser\Root (trusted for this user)'
  } else {
    Write-Host '[sign] certificate already trusted'
  }
}

$target = $Exe
if (-not [System.IO.Path]::IsPathRooted($target)) { $target = Join-Path $root $Exe }
if (-not (Test-Path $target)) { throw ('target not found: ' + $target) }

# make a writable copy first: the original may be locked by a running instance
$tmp = $target + '.signing'
Copy-Item -LiteralPath $target -Destination $tmp -Force
Write-Host ('[sign] signing ' + $target)
try {
  $sig = Set-AuthenticodeSignature -FilePath $tmp -Certificate $cert -HashAlgorithm SHA256 -TimestampServer $Timestamp
} catch {
  Write-Host '[sign] timestamp failed, signing without timestamp'
  $sig = Set-AuthenticodeSignature -FilePath $tmp -Certificate $cert -HashAlgorithm SHA256
}
if ($sig.Status -ne 'Valid' -and $sig.Status -ne 'UnknownError' -and $sig.Status -ne 'NotTrusted') {
  throw ('signature failed: ' + $sig.Status + ' ' + $sig.StatusMessage)
}
Move-Item -LiteralPath $tmp -Destination $target -Force

$check = Get-AuthenticodeSignature -FilePath $target
Write-Host ('[sign] status=' + $check.Status + ' signer=' + $check.SignerCertificate.Subject)
Write-Host ('[sign] done: ' + $target)
