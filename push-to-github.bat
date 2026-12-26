@echo off
chcp 65001 >nul
setlocal enabledelayedexpansion
cd /d "%~dp0"

set "GIT_CMD=git"
where git >nul 2>&1
if errorlevel 1 (
  if exist "E:\Program Files\Git\cmd\git.exe" (
    set "GIT_CMD=E:\Program Files\Git\cmd\git.exe"
  ) else if exist "C:\Program Files\Git\cmd\git.exe" (
    set "GIT_CMD=C:\Program Files\Git\cmd\git.exe"
  ) else (
    echo [LOI] Khong tim thay git.exe. Hay cai Git hoac them Git vao PATH.
    pause
    exit /b 1
  )
)

echo === Day ma nguon Video Detector len GitHub ===
if not exist ".git" (
  "%GIT_CMD%" init -b main
  if errorlevel 1 exit /b 1
)

"%GIT_CMD%" remote get-url origin >nul 2>&1
if errorlevel 1 (
  set /p "REPO_URL=Dan URL repo GitHub moi (vd https://github.com/user/repo.git): "
  if "!REPO_URL!"=="" (
    echo [HUY] Chua nhap URL repo.
    pause
    exit /b 1
  )
  "%GIT_CMD%" remote add origin "!REPO_URL!"
)

"%GIT_CMD%" add -A
set /p "MSG=Nhap ghi chu commit (Enter de dung 'Cap nhat v2.13.0'): "
if "!MSG!"=="" set "MSG=Cap nhat v2.13.0"
"%GIT_CMD%" commit -m "!MSG!"

echo Dang day len nhanh main...
"%GIT_CMD%" push -u origin main
if errorlevel 1 (
  echo.
  echo [LOI] Push that bai. Hay kiem tra quyen dang nhap GitHub hoac URL repo.
) else (
  echo.
  echo [XONG] Da day ma nguon len GitHub thanh cong!
)
pause
