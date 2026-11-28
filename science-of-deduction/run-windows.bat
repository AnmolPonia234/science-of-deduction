@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js 20+ is required. Install it from https://nodejs.org/ & pause & exit /b 1)
if not exist node_modules (
  echo Installing dependencies...
  call npm install
  if errorlevel 1 (echo Dependency installation failed.& pause & exit /b 1)
)
call npm run dev
pause
