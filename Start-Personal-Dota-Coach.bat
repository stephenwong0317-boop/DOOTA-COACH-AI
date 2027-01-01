@echo off
title Personal Dota Coach
cd /d "%~dp0"

where node >nul 2>nul
if %ERRORLEVEL% neq 0 (
  echo Node.js is not installed. Please install Node.js LTS from https://nodejs.org/ and run this file again.
  pause
  exit /b 1
)

if not exist "node_modules" (
  echo Installing app dependencies ^(first time only^)...
  call npm install
  if %ERRORLEVEL% neq 0 (
    echo Failed to install dependencies.
    pause
    exit /b 1
  )
)

if not exist "node_modules\electron" (
  echo Installing Electron desktop overlay ^(first time only^)...
  call npm install -D electron electron-builder
  if %ERRORLEVEL% neq 0 (
    echo Failed to install Electron.
    pause
    exit /b 1
  )
)

echo Building Personal Dota Coach...
call npm run build
if %ERRORLEVEL% neq 0 (
  echo Build failed. Please inspect the error above.
  pause
  exit /b 1
)

echo Starting Personal Dota Coach in the system tray...
echo Overlay hotkey: F9  ^|  Minimap reader hotkey: Ctrl+Shift+M
start "" /b npm run app
exit /b 0
