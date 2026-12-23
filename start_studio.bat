@echo off
chcp 65001 >nul
title Mogu Novel Studio v4.0 - Local & Account Server
cd /d "%~dp0"

echo 正在启动墨骨写作台服务 (http://localhost:3888) ...

start "" /b powershell -NoProfile -ExecutionPolicy Bypass -Command "$t = Get-Date; while (((Get-Date) - $t).TotalSeconds -lt 20) { Start-Sleep -Milliseconds 300; try { $r = Invoke-WebRequest -Uri 'http://localhost:3888/api/health' -UseBasicParsing -TimeoutSec 1 -ErrorAction Stop; if ($r.StatusCode -eq 200) { Start-Process 'http://localhost:3888'; break } } catch {} }"

where node >nul 2>nul
if %ERRORLEVEL% EQU 0 (
  node "%~dp0server.mjs"
) else (
  echo [提示] 未检测到 Node.js，回退至单机版 PowerShell 服务...
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0server.ps1" -Port 3888
)
pause
