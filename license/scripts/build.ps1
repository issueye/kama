# ls 授权签发台 一键构建脚本（前端 → 内嵌产物 → 单二进制）
$ErrorActionPreference = "Stop"
Set-Location (Join-Path $PSScriptRoot "..")

Write-Host "==> 1/2 Build frontend..."
Push-Location web
npm run build
Pop-Location

Write-Host "==> 2/2 Build backend..."
Push-Location server
go build -o ..\bin\license.exe .\cmd\license
Pop-Location

Write-Host "==> Success: bin\license.exe"
