# 앱 서명 키를 만들어 GitHub 비밀값으로 넣습니다. 저장소 주인이 한 번만 실행하세요.
# 키와 비밀번호는 이 PC의 사용자 폴더에도 보관됩니다. 잃어버리면 설치한 앱을 업데이트할 수 없어요.
$ErrorActionPreference = 'Stop'
# 값을 gh로 넘길 때 앞에 보이지 않는 글자(BOM)가 붙지 않게 합니다.
$OutputEncoding = New-Object System.Text.ASCIIEncoding
$gh = (Get-Command gh -ErrorAction SilentlyContinue).Source
if (-not $gh) { $gh = "$env:ProgramFiles\GitHub CLI\gh.exe" }
$openssl = "$env:ProgramFiles\Git\mingw64\bin\openssl.exe"
if (-not (Test-Path $openssl)) { $openssl = "$env:ProgramFiles\Git\usr\bin\openssl.exe" }
$conf = "$env:ProgramFiles\Git\mingw64\etc\ssl\openssl.cnf"
if (Test-Path $conf) { $env:OPENSSL_CONF = $conf }
$keep = Join-Path $env:USERPROFILE 'DraftLab-signing'
$p12 = Join-Path $keep 'draftlab.p12'
$pwFile = Join-Path $keep 'password.txt'

if (Test-Path $p12) {
  Write-Host '전에 만든 키를 다시 씁니다.'
  $pw = (Get-Content $pwFile -Raw).Trim()
} else {
  New-Item -ItemType Directory -Force $keep | Out-Null
  $bytes = New-Object byte[] 24
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  $pw = -join ($bytes | ForEach-Object { $_.ToString('x2') })
  $key = Join-Path $keep 'key.pem'
  $cert = Join-Path $keep 'cert.pem'
  # openssl은 진행 상황을 오류 스트림에 쓰므로 종료 코드로 판단합니다.
  $ErrorActionPreference = 'Continue'
  & $openssl req -x509 -newkey rsa:3072 -sha256 -days 12000 -nodes -subj '/CN=DraftLab' -keyout $key -out $cert 2>$null
  if ($LASTEXITCODE -ne 0) { throw '키를 만들지 못했습니다.' }
  & $openssl pkcs12 -export -name draftlab -inkey $key -in $cert -out $p12 -passout "pass:$pw" 2>$null
  if ($LASTEXITCODE -ne 0) { throw '키 저장소를 만들지 못했습니다.' }
  $ErrorActionPreference = 'Stop'
  Remove-Item $key, $cert
  Set-Content -Path $pwFile -Value $pw -Encoding ascii
}
$b64 = [Convert]::ToBase64String([IO.File]::ReadAllBytes($p12))
Push-Location (Split-Path $PSScriptRoot)
try {
  $b64 | & $gh secret set SIGNING_STORE_B64
  if ($LASTEXITCODE -ne 0) { throw 'GitHub에 넣지 못했습니다. gh auth login을 먼저 해 주세요.' }
  $pw | & $gh secret set SIGNING_PASSWORD
  if ($LASTEXITCODE -ne 0) { throw 'GitHub에 넣지 못했습니다.' }
} finally { Pop-Location }
Write-Host "완료. 키는 $keep 에 보관했어요. 이 폴더를 지우지 마세요."
