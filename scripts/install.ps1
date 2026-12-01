<#
.SYNOPSIS
  A HexaRPG keretrendszer telepítése Dockerbe (Windows): a kész image-et tölti le, nem kell hozzá a forráskód.

.DESCRIPTION
  Létrehoz egy mappát (alapból .\hexarpg) egy docker-compose.yml-lel és egy .env-vel, elindítja a szervert, megvárja, amíg válaszol,
  és ellenőrzi, hogy a főadmin be tud lépni. A főadmin telepíti utána a világot és a szabályokat zipből (Világszerkesztő -> Csomagok).
  Újrafuttatva (ugyanabba a mappába) frissít: új image-et tölt, és újraindítja; az adat a Docker-kötetben megmarad.

.PARAMETER Dir
  A telepítési mappa (alapból: .\hexarpg).
.PARAMETER Admin
  A főadmin felhasználóneve (3-24 karakter: betű, szám, pont, kötőjel, alsóvonás). Hiányában rákérdez.
.PARAMETER Password
  A főadmin jelszava (legalább 8 karakter). Hiányában rákérdez; üresen hagyva a script generál egyet, és egyszer kiírja.
.PARAMETER GeneratePassword
  Nem kérdez jelszót: a script generál egyet, és egyszer kiírja (felügyelet nélküli telepítéshez).
.PARAMETER Port
  Melyik porton érhető el a gépen (alapból 3001).
.PARAMETER Image
  Melyik image-et használja (alapból: ghcr.io/meceron/rpg-sandbox:latest).
.PARAMETER TrustProxy
  Reverse proxy (Caddy, Cloudflare Tunnel ...) mögött: hány proxy van a játék előtt (általában 1). Nélküle minden játékos egy IP-nek számít, és a korlátok (új fiók, kérések) mindenkinek közösek. Hiányában rákérdez.
.PARAMETER SignupBurst
  Óránként hány új fiók készülhet egy IP-ről (alapból 10).
.PARAMETER NoStart
  Csak a fájlokat írja meg, nem indítja el.

.EXAMPLE
  .\scripts\install.ps1
.EXAMPLE
  .\scripts\install.ps1 -Dir C:\hexarpg -Admin Mester -Port 8080
#>
param(
  [string]$Dir = (Join-Path (Get-Location) 'hexarpg'),
  [string]$Admin = '',
  [string]$Password = '',
  [switch]$GeneratePassword,
  [int]$Port = 3001,
  [string]$Image = 'ghcr.io/meceron/rpg-sandbox:latest',
  [string]$TrustProxy = '',
  [string]$SignupBurst = '',
  [switch]$NoStart
)

$ErrorActionPreference = 'Stop'
$utf8 = New-Object System.Text.UTF8Encoding $false   # BOM nélkül: egy BOM elrontaná a .env első sorát

function Fail([string]$msg) { Write-Host "`nHiba: $msg" -ForegroundColor Red; exit 1 }
function Step([string]$msg) { Write-Host "`n== $msg" -ForegroundColor Cyan }

function New-Password {
  # félreérthető karakterek nélkül (0/O, 1/l/I), kriptográfiai véletlenből, négyes csoportokban
  $alphabet = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  $limit = 256 - (256 % $alphabet.Length)   # ami fölötte van, eldobjuk: nincs torzítás
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
  $bytes = New-Object byte[] 1
  $out = New-Object System.Text.StringBuilder
  while ($out.Length -lt 12) {
    $rng.GetBytes($bytes)
    if ($bytes[0] -lt $limit) { [void]$out.Append($alphabet[$bytes[0] % $alphabet.Length]) }
  }
  return ($out.ToString() -replace '(.{4})(?=.)', '$1-')
}

function Read-EnvFile([string]$path) {
  $map = @{}
  if (Test-Path $path) {
    foreach ($line in Get-Content -LiteralPath $path -Encoding UTF8) {
      if ($line -match '^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$') { $map[$Matches[1]] = $Matches[2].Trim() }
    }
  }
  return $map
}

# ---------- 1. Docker ----------
Step 'Docker ellenőrzése'
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { Fail 'A Docker nincs telepítve (vagy nincs a PATH-on). Telepítsd a Docker Desktopot: https://www.docker.com/products/docker-desktop' }
docker info *> $null
if ($LASTEXITCODE -ne 0) { Fail 'A Docker nem fut. Indítsd el a Docker Desktopot, és futtasd újra a scriptet.' }
docker compose version *> $null
if ($LASTEXITCODE -ne 0) { Fail 'A "docker compose" parancs nem érhető el (a Docker Compose v2 kell; a Docker Desktop tartalmazza).' }
Write-Host 'Rendben.'

# ---------- 2. a mappa, a beállítások ----------
$Dir = [System.IO.Path]::GetFullPath($Dir)
$envPath = Join-Path $Dir '.env'
$composePath = Join-Path $Dir 'docker-compose.yml'
$existing = Read-EnvFile $envPath
$update = Test-Path $composePath
Step ($(if ($update) { "Meglévő telepítés frissítése: $Dir" } else { "Új telepítés: $Dir" }))

if (-not $PSBoundParameters.ContainsKey('Port') -and $existing.ContainsKey('HEXA_PORT')) { $Port = [int]$existing['HEXA_PORT'] }
if (-not $PSBoundParameters.ContainsKey('Image') -and $existing.ContainsKey('HEXA_IMAGE')) { $Image = $existing['HEXA_IMAGE'] }
if (-not $Admin -and $existing.ContainsKey('ADMIN_USERNAME')) { $Admin = $existing['ADMIN_USERNAME'] }
if (-not $TrustProxy -and $existing.ContainsKey('TRUST_PROXY')) { $TrustProxy = $existing['TRUST_PROXY'] }
if (-not $SignupBurst -and $existing.ContainsKey('SIGNUP_BURST')) { $SignupBurst = $existing['SIGNUP_BURST'] }
if (-not $Admin) {
  $Admin = Read-Host 'Főadmin felhasználóneve [admin]'
  if (-not $Admin) { $Admin = 'admin' }
}
if ($Admin -notmatch '^[\p{L}\p{N}_.-]{3,24}$') { Fail 'A felhasználónév 3-24 karakter lehet: betű, szám, pont, kötőjel vagy alsóvonás.' }

$generated = $false
if (-not $update) {
  # a reverse proxy mögött minden játékos egy IP-nek látszik, ha ezt nem mondjuk meg (korlátok: új fiók, kérések): rákérdezünk
  if (-not $TrustProxy -and -not $GeneratePassword -and [Environment]::UserInteractive) {
    $answer = Read-Host 'Reverse proxy (Caddy, Cloudflare Tunnel, nginx...) mögött fut a játék? [i/N]'
    if ($answer -match '^[iIyY]') { $TrustProxy = '1' }
  }
  if (-not $Password -and -not $GeneratePassword) {
    $secure = Read-Host 'Főadmin jelszava (legalább 8 karakter; üresen hagyva generálok egyet)' -AsSecureString
    $Password = [Runtime.InteropServices.Marshal]::PtrToStringAuto([Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure))
  }
  if (-not $Password) { $Password = New-Password; $generated = $true }
  if ($Password.Length -lt 8) { Fail 'A jelszó legalább 8 karakter legyen.' }
  if ($Password -match '[\r\n]') { Fail 'A jelszó nem tartalmazhat sortörést.' }
}

# a port szabad-e (frissítésnél a saját példányunk foglalja)
if (-not $update -and -not $NoStart) {
  try {
    $l = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Any, $Port)
    $l.Start(); $l.Stop()
  } catch { Fail "A(z) $Port port foglalt. Add meg egy másikat: -Port 8080" }
}

# ---------- 3. a fájlok ----------
New-Item -ItemType Directory -Force -Path $Dir | Out-Null
$compose = @"
# HexaRPG: a kész image-et futtatja (nem kell a forráskód). A beállítások a mellette lévő .env-ben vannak.
# Frissítés:  docker compose pull; docker compose up -d      (vagy a telepítő script újrafuttatása)
name: hexarpg
services:
  app:
    image: `${HEXA_IMAGE:-ghcr.io/meceron/rpg-sandbox:latest}
    restart: unless-stopped
    ports: ['`${HEXA_PORT:-3001}:3001']
    environment:
      ADMIN_USERNAME: `${ADMIN_USERNAME:-}
      ADMIN_PASSWORD: `${ADMIN_PASSWORD:-}
      TRUST_PROXY: `${TRUST_PROXY:-}
      SIGNUP_BURST: `${SIGNUP_BURST:-}
    volumes:
      - rpg-data:/data
volumes:
  rpg-data:
"@
[System.IO.File]::WriteAllText($composePath, ($compose -replace "`r`n", "`n"), $utf8)

if (-not $update) {
  $envText = "ADMIN_USERNAME=$Admin`nADMIN_PASSWORD=$Password`nHEXA_PORT=$Port`nHEXA_IMAGE=$Image`nTRUST_PROXY=$TrustProxy`nSIGNUP_BURST=$SignupBurst`n"
  [System.IO.File]::WriteAllText($envPath, $envText, $utf8)
} else {
  # frissítésnél a jelszót nem írjuk újra (az első indítás után kikerül a fájlból); a port és az image igen, ha megadták
  $keep = $existing.Clone()
  $keep['HEXA_PORT'] = "$Port"
  $keep['HEXA_IMAGE'] = $Image
  $keep['TRUST_PROXY'] = $TrustProxy
  $keep['SIGNUP_BURST'] = $SignupBurst
  $envText = ($keep.GetEnumerator() | Sort-Object Name | ForEach-Object { "$($_.Name)=$($_.Value)" }) -join "`n"
  [System.IO.File]::WriteAllText($envPath, $envText + "`n", $utf8)
}
Write-Host "Megírtam: $composePath, $envPath"
if ($NoStart) { Write-Host "`nElindítás: cd `"$Dir`"; docker compose up -d"; exit 0 }

# ---------- 4. indítás ----------
Step 'Az image letöltése és a szerver indítása'
Push-Location $Dir
try {
  # a docker a haladást a stderr-re írja: ez nem hiba (a Windows PowerShell 5.1 különben azzá tenné), a kilépési kód dönt
  $ErrorActionPreference = 'Continue'
  docker compose pull
  if ($LASTEXITCODE -ne 0) { Fail "Az image ($Image) nem tölthető le. Van internet? Ha privát image, előbb: docker login ghcr.io" }
  docker compose up -d
  if ($LASTEXITCODE -ne 0) { Fail 'A szerver nem indult el: docker compose logs' }
} finally {
  $ErrorActionPreference = 'Stop'
  Pop-Location
}

Step 'Várakozás a szerverre'
$base = "http://localhost:$Port"
$up = $false
for ($i = 0; $i -lt 60; $i++) {
  try { if ((Invoke-RestMethod -Uri "$base/api/health" -TimeoutSec 3).ok) { $up = $true; break } } catch { }
  Start-Sleep -Seconds 2
}
if (-not $up) { Fail "A szerver 2 percen belül sem válaszolt. Nézd meg: cd `"$Dir`"; docker compose logs" }
Write-Host 'A szerver fut.'

# ---------- 5. a főadmin belépésének ellenőrzése ----------
$loginOk = $false
if (-not $update) {
  try {
    $r = Invoke-RestMethod -Uri "$base/api/auth/login" -Method Post -ContentType 'application/json' -Body (@{ username = $Admin; password = $Password } | ConvertTo-Json)
    $loginOk = [bool]$r.token -and ($r.user.roles -contains 'admin')
  } catch { }
  if ($loginOk) {
    # az admin létrejött: a jelszóra a szervernek már nincs szüksége, ne maradjon sima szövegben a .env-ben
    $lines = Get-Content -LiteralPath $envPath -Encoding UTF8 | ForEach-Object { if ($_ -like 'ADMIN_PASSWORD=*') { 'ADMIN_PASSWORD=' } else { $_ } }
    [System.IO.File]::WriteAllText($envPath, (($lines -join "`n") + "`n"), $utf8)
  }
}

# ---------- 6. összefoglaló ----------
Write-Host ''
Write-Host '======================================================' -ForegroundColor Green
Write-Host " HexaRPG: $base" -ForegroundColor Green
Write-Host '======================================================' -ForegroundColor Green
if ($update) {
  Write-Host " Frissítve. A főadmin: $Admin (a jelszava nem változott)."
} elseif ($loginOk) {
  Write-Host " Főadmin: $Admin"
  if ($generated) { Write-Host " Jelszó:  $Password   <- most látod utoljára, jegyezd fel (a .env-ből kikerült)" -ForegroundColor Yellow }
  else { Write-Host ' Jelszó:  amit megadtál (a .env-ből kikerült)' }
} else {
  Write-Host " A főadmin ($Admin) belépését nem sikerült ellenőrizni (talán már létezett ilyen fiók más jelszóval)." -ForegroundColor Yellow
  Write-Host ' A jelszó a .env-ben maradt; nézd meg a naplót: docker compose logs'
}
Write-Host ''
Write-Host ' Következő lépés: lépj be adminként, és a "Világszerkesztő" -> "Csomagok" fülön telepítsd a zipeket'
Write-Host ' (pl. wow-dnd-5e-world.zip, wow-dnd-5e-rules.zip), a "Felhasználók" oldalon (/admin/users) hozz létre fiókokat, és adj szerepet.'
Write-Host ''
Write-Host " Mappa:     $Dir"
Write-Host ' Leállítás: docker compose stop     Indítás: docker compose up -d     Napló: docker compose logs -f'
Write-Host ' Frissítés: futtasd újra ezt a scriptet (az adat a Docker-kötetben megmarad)'
