@echo off
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is required. Install Node.js with npm, then run this file again.
  pause
  exit /b 1
)

where npx >nul 2>nul
if errorlevel 1 (
  echo npx is required. Install or repair the Node.js/npm installation, then try again.
  pause
  exit /b 1
)

echo Starting PermissionGate locally...
echo The first run may download Wrangler. Keep this window open while using the site.
echo Press Ctrl+C to stop the local server.
echo.

call npx --yes wrangler pages dev .
set "server_exit_code=%errorlevel%"

if not "%server_exit_code%"=="0" (
  echo.
  echo The local server stopped with exit code %server_exit_code%.
  pause
)

exit /b %server_exit_code%
