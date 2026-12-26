@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0"

echo ==============================================
echo   Video Detector - Cai dat trinh ho tro (1 buoc)
echo ==============================================
echo.

set "PY_CMD="
py -3 -c "import sys; print(sys.version)" >nul 2>&1
if not errorlevel 1 (
  set "PY_CMD=py -3"
) else (
  python -c "import sys; print(sys.version)" >nul 2>&1
  if not errorlevel 1 set "PY_CMD=python"
)

if "%PY_CMD%"=="" (
  echo [!] May chua co Python 3.
  where winget >nul 2>&1
  if not errorlevel 1 (
    echo Dang tu dong cai Python 3.12 qua winget (co the mat 1-2 phut)...
    winget install -e --id Python.Python.3.12 --scope user --accept-package-agreements --accept-source-agreements
    echo.
    py -3 -c "import sys; print(sys.version)" >nul 2>&1
    if not errorlevel 1 (
      set "PY_CMD=py -3"
    ) else (
      echo [!] Da cai xong Python. Hay DONG cua so nay va mo lai cai-dat.bat mot lan nua.
      pause
      exit /b 0
    )
  ) else (
    echo [LOI] Khong tim thay Python 3 va winget.
    echo Hay tai Python 3 tu trang chu python.org, khi cai nho tick "Add Python to PATH",
    echo sau do chay lai file cai-dat.bat nay.
    pause
    exit /b 1
  )
)

echo [OK] Da tim thay Python (%PY_CMD%).
echo Dang cai dat trinh ho tro...
echo.
%PY_CMD% install.py
if errorlevel 1 (
  echo.
  echo [LOI] Cai dat chua thanh cong. Hay kiem tra ket noi mang va thu lai.
  pause
  exit /b 1
)

echo.
echo [XONG] Hoan tat! Hay dong han Chrome roi mo lai de su dung.
pause
