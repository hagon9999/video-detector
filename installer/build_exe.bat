@echo off
chcp 65001 >nul
setlocal

echo === Dong goi VideoDetectorHost.exe (khong can Python cho nguoi dung cuoi) ===
set "ROOT=%~dp0.."
set "PY=python"
if exist "%ROOT%\native-host\.venv\Scripts\python.exe" (
    set "PY=%ROOT%\native-host\.venv\Scripts\python.exe"
)

echo [1/3] Cai PyInstaller + thu vien can thiet vao moi truong build...
"%PY%" -m pip install -U pyinstaller yt-dlp imageio-ffmpeg pycryptodomex
if errorlevel 1 (
    echo [LOI] Khong cai duoc thu vien. Hay kiem tra ket noi mang hoac Python.
    pause
    exit /b 1
)

echo [2/3] Dang bien dich host.py thanh VideoDetectorHost.exe...
if exist "%~dp0build" rmdir /s /q "%~dp0build"
if exist "%~dp0dist" rmdir /s /q "%~dp0dist"

"%PY%" -m PyInstaller ^
  --noconfirm ^
  --clean ^
  --onefile ^
  --console ^
  --name "VideoDetectorHost" ^
  --distpath "%~dp0dist" ^
  --workpath "%~dp0build" ^
  --specpath "%~dp0build" ^
  --collect-all yt_dlp ^
  --collect-all Cryptodome ^
  --collect-all imageio_ffmpeg ^
  "%ROOT%\native-host\host.py"

if errorlevel 1 (
    echo [LOI] Build EXE that bai.
    pause
    exit /b 1
)

echo [3/3] XONG! File EXE nam tai:
echo     %~dp0dist\VideoDetectorHost.exe
echo.
echo Buoc tiep theo: Mo file installer\VideoDetector.iss bang Inno Setup va bam Compile (F9)
echo de xuat file VideoDetectorSetup.exe cho nguoi dung.
pause
