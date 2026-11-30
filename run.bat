@echo off
setlocal EnableExtensions
cd /d "%~dp0"

where dotnet >nul 2>&1
if errorlevel 1 (
  echo The .NET 8 SDK was not found.
  echo Install it from https://dotnet.microsoft.com/download/dotnet/8.0
  echo and then run this script again.
  exit /b 1
)

dotnet --list-sdks | findstr /r /c:"^8\." >nul
if errorlevel 1 (
  echo The .NET 8 SDK was not found. Installed SDKs:
  dotnet --list-sdks
  echo Install the .NET 8 SDK from https://dotnet.microsoft.com/download/dotnet/8.0
  echo and then run this script again.
  exit /b 1
)

if exist frontend\package.json (
  where node >nul 2>&1
  if errorlevel 1 (
    echo Node.js 22.22.3 or newer ^(also 24.15+, or 26+^) was not found.
    echo Angular 22 does not run on Node 18 or 20.
    echo Install it from https://nodejs.org/ and then run this script again.
    exit /b 1
  )

  node -e "const [maj,min,pat]=process.versions.node.split('.').map(n=>parseInt(n,10)); const ok=(maj===22&&(min>22||(min===22&&pat>=3)))||(maj===24&&min>=15)||maj>=26; if(!ok){ console.error('Node.js 22.22.3 or newer (also 24.15+, or 26+) is required.'); console.error('Angular 22 does not run on Node 18 or 20.'); console.error('Found: v'+process.versions.node); console.error('Install it from https://nodejs.org/ and then run this script again.'); process.exit(1); }"
  if errorlevel 1 exit /b 1
)

echo Restoring .NET projects...
dotnet restore
if errorlevel 1 exit /b 1

echo API:     http://localhost:5000
echo Swagger: http://localhost:5000/swagger
if exist frontend\package.json (
  echo UI:      http://localhost:4200
) else (
  echo UI:      frontend\ is not in this checkout, so it was not started.
)
echo.
echo Close the titled windows to stop.

start "Order Intake API" /D "%~dp0" cmd /k dotnet run --project src\OrderIntake.Api --launch-profile http

if not exist frontend\package.json exit /b 0

if not exist frontend\node_modules (
  start "Order Intake UI" /D "%~dp0frontend" cmd /k npm ci ^&^& npm start
) else (
  start "Order Intake UI" /D "%~dp0frontend" cmd /k npm start
)
exit /b 0