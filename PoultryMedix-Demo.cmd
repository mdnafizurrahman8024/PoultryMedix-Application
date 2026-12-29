@echo off
rem Double-click to show PoultryMedix from this laptop as the vet: starts the web app and opens it in the browser.
rem Close this window to stop it. Port 5175 is kept for the demo vet's account, so your own account can stay
rem signed in on 5173. Google sign-in accepts both addresses.
title PoultryMedix demo - keep this window open
cd /d "%~dp0poultry-medix"
curl -s -o nul --max-time 2 http://localhost:5175/
if not errorlevel 1 (
  echo PoultryMedix is already running.
  if not defined DEMO_NO_BROWSER start "" http://localhost:5175/
  exit /b 0
)
echo Starting PoultryMedix. The browser opens by itself in a few seconds.
if not defined DEMO_NO_BROWSER start "" /b cmd /c "for /l %%i in (1,1,60) do @(curl -s -o nul --max-time 1 http://localhost:5175/ && start http://localhost:5175/ && exit || ping -n 2 127.0.0.1 >nul)"
rem The small server may already run in another window: then only the page is started.
curl -s -o nul --max-time 2 http://127.0.0.1:8787/api/health
if errorlevel 1 (
  call npx --no-install concurrently -k -n api,vite "npm:dev:api" "vite --port 5175 --strictPort"
) else (
  call npx --no-install vite --port 5175 --strictPort
)
echo.
echo PoultryMedix has stopped. If you did not stop it, take a photo of the lines above.
pause
