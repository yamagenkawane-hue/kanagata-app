param([int]$Port=3100)
$ErrorActionPreference='Stop'
& (Join-Path $PSScriptRoot 'start-local-postgres.ps1')
if($LASTEXITCODE -ne 0){throw 'Local PostgreSQL startup failed.'}
Push-Location (Split-Path -Parent $PSScriptRoot)
try{
  $envFile=Join-Path $env:LOCALAPPDATA 'KPlan\Postgres18\app.env'
  $env:DATABASE_URL=([IO.File]::ReadAllText($envFile).Trim() -split '=',2)[1]
  & node node_modules/next/dist/bin/next start --hostname 127.0.0.1 -p $Port
}finally{Pop-Location}
