@echo off
cd /d "%~dp0"
if exist "%LOCALAPPDATA%\Framebox\Framebox-win32-x64\Framebox.exe" (
  start "" "%LOCALAPPDATA%\Framebox\Framebox-win32-x64\Framebox.exe"
  exit /b
)
if exist "dist\Framebox-win32-x64\Framebox.exe" (
  robocopy "dist\Framebox-win32-x64" "%LOCALAPPDATA%\Framebox\Framebox-win32-x64" /E /NFL /NDL /NJH /NJS >nul
  if errorlevel 8 (
    echo Could not install Framebox locally.
    pause
    exit /b 1
  )
  start "" "%LOCALAPPDATA%\Framebox\Framebox-win32-x64\Framebox.exe"
  exit /b
)
if not exist "node_modules\electron\dist\electron.exe" (
  call npm install
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
call npm start
