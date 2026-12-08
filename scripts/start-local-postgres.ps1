param([int]$Port = 55439, [string]$PgBin = 'C:\Program Files\PostgreSQL\18\bin')
$ErrorActionPreference='Stop'
$root=Join-Path $env:LOCALAPPDATA 'KPlan\Postgres18'
$data=Join-Path $root 'data'
$adminFile=Join-Path $root 'admin.env'
$runtimeFile=Join-Path $root 'app.env'
if (!(Test-Path (Join-Path $PgBin 'initdb.exe'))) { throw 'PostgreSQL 18 tools missing.' }
New-Item -ItemType Directory -Force -Path $root | Out-Null
$sid=[System.Security.Principal.WindowsIdentity]::GetCurrent().User.Value
& icacls.exe $root /inheritance:r /grant:r ("*"+$sid+":(OI)(CI)F") '*S-1-5-18:(OI)(CI)F' | Out-Null
if ($LASTEXITCODE -ne 0) {throw 'Cannot protect local PostgreSQL directory.'}
function New-DatabasePassword {
  $bytes=New-Object byte[] 32
  $rng=[System.Security.Cryptography.RandomNumberGenerator]::Create()
  try {$rng.GetBytes($bytes)} finally { $rng.Dispose() }
  return [BitConverter]::ToString($bytes).Replace('-','')
}
if (!(Test-Path $adminFile)) {
  if (Test-Path $data) {throw 'Existing data directory: restore its admin.env before continuing.'}
  $adminPassword=New-DatabasePassword
  [IO.File]::WriteAllText($adminFile,("LOCAL_ADMIN_DATABASE_URL=postgresql://kplan_owner:"+$adminPassword+"@127.0.0.1:"+$Port+"/postgres"))
}
if (!(Test-Path $runtimeFile)) {
  [IO.File]::WriteAllText($runtimeFile,("DATABASE_URL=postgresql://kplan_app:"+(New-DatabasePassword)+"@127.0.0.1:"+$Port+"/kanagata"))
}
if (!(Test-Path (Join-Path $data 'PG_VERSION'))) {
  $pwFile=Join-Path $root 'init-password.tmp'
  try {
    $uri=[uri]([IO.File]::ReadAllText($adminFile).Split('=',2)[1])
    [IO.File]::WriteAllText($pwFile,($uri.UserInfo.Split(':',2)[1]))
    & (Join-Path $PgBin 'initdb.exe') -D $data -U kplan_owner --encoding=UTF8 --locale=C --auth=scram-sha-256 "--pwfile=$pwFile"
    if($LASTEXITCODE -ne 0){throw 'initdb failed.'}
  } finally { if(Test-Path $pwFile){Remove-Item -LiteralPath $pwFile} }
}
& (Join-Path $PgBin 'pg_ctl.exe') -D $data status | Out-Null
if ($LASTEXITCODE -eq 3) {
  & (Join-Path $PgBin 'pg_ctl.exe') -D $data -l (Join-Path $root 'server.log') -o "-h 127.0.0.1 -p $Port" -w start
  if($LASTEXITCODE -ne 0){throw 'PostgreSQL startup failed. See server.log.'}
} elseif ($LASTEXITCODE -ne 0) {throw 'Cannot check PostgreSQL status.'}
Write-Output "Local PostgreSQL is listening on 127.0.0.1:$Port"
