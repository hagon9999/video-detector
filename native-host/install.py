#!/usr/bin/env python3
"""Cài (hoặc gỡ) trình hỗ trợ tải video cho extension Video Detector.

    python install.py              # cài
    python install.py --uninstall  # gỡ
"""
import base64
import hashlib
import json
import os
import platform
import shutil
import stat
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
HOST_NAME = "com.videodetector.host"
SYSTEM = platform.system()
HOME = os.path.expanduser("~")
VENV = os.path.join(HERE, ".venv")
MANIFEST_JSON = os.path.join(HERE, HOST_NAME + ".json")


def extension_id():
    with open(os.path.join(HERE, "..", "extension", "manifest.json"), encoding="utf-8") as f:
        der = base64.b64decode(json.load(f)["key"])
    h = hashlib.sha256(der).hexdigest()[:32]
    return "".join(chr(ord("a") + int(c, 16)) for c in h)


def venv_python():
    sub = "Scripts" if SYSTEM == "Windows" else "bin"
    exe = "python.exe" if SYSTEM == "Windows" else "python"
    return os.path.join(VENV, sub, exe)


def targets():
    """(thư mục cấu hình trình duyệt, thư mục NativeMessagingHosts hoặc khoá registry)."""
    if SYSTEM == "Windows":
        return [
            ("Chrome", r"Software\Google\Chrome\NativeMessagingHosts"),
            ("Edge", r"Software\Microsoft\Edge\NativeMessagingHosts"),
            ("Brave", r"Software\BraveSoftware\Brave-Browser\NativeMessagingHosts"),
        ]
    if SYSTEM == "Darwin":
        base = os.path.join(HOME, "Library", "Application Support")
        names = [
            ("Chrome", "Google/Chrome"),
            ("Chromium", "Chromium"),
            ("Edge", "Microsoft Edge"),
            ("Brave", "BraveSoftware/Brave-Browser"),
        ]
    else:
        base = os.path.join(HOME, ".config")
        names = [
            ("Chrome", "google-chrome"),
            ("Chromium", "chromium"),
            ("Edge", "microsoft-edge"),
            ("Brave", "BraveSoftware/Brave-Browser"),
        ]
    return [(n, os.path.join(base, p)) for n, p in names]


def write_launcher():
    py = venv_python()
    host = os.path.join(HERE, "host.py")
    if SYSTEM == "Windows":
        path = os.path.join(HERE, "run_host.bat")
        with open(path, "w", encoding="utf-8") as f:
            f.write(f'@echo off\r\n"{py}" -u "{host}" %*\r\n')
    else:
        path = os.path.join(HERE, "run_host.sh")
        with open(path, "w", encoding="utf-8") as f:
            f.write(f'#!/bin/sh\nexec "{py}" -u "{host}" "$@"\n')
        os.chmod(path, os.stat(path).st_mode | stat.S_IXUSR | stat.S_IXGRP | stat.S_IXOTH)
    return path


def install():
    print("1/3  Tạo môi trường Python và cài yt-dlp (cần Internet)...")
    subprocess.check_call([sys.executable, "-m", "venv", VENV])
    subprocess.check_call(
        [venv_python(), "-m", "pip", "install", "-q", "--disable-pip-version-check", "-U", "yt-dlp", "imageio-ffmpeg", "pycryptodomex"]
    )

    print("2/3  Đăng ký trình hỗ trợ với trình duyệt...")
    launcher = write_launcher()
    ext = extension_id()
    manifest = {
        "name": HOST_NAME,
        "description": "Video Detector - trình hỗ trợ tải video",
        "path": launcher,
        "type": "stdio",
        "allowed_origins": [f"chrome-extension://{ext}/"],
    }
    with open(MANIFEST_JSON, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)

    done = []
    if SYSTEM == "Windows":
        import winreg

        for name, sub in targets():
            with winreg.CreateKey(winreg.HKEY_CURRENT_USER, sub + "\\" + HOST_NAME) as k:
                winreg.SetValueEx(k, "", 0, winreg.REG_SZ, MANIFEST_JSON)
            done.append(name)
    else:
        for name, cfg in targets():
            if os.path.isdir(cfg):
                d = os.path.join(cfg, "NativeMessagingHosts")
                os.makedirs(d, exist_ok=True)
                shutil.copyfile(MANIFEST_JSON, os.path.join(d, HOST_NAME + ".json"))
                done.append(name)
        if not done:  # chưa thấy trình duyệt nào -> vẫn đăng ký cho Chrome
            name, cfg = targets()[0]
            d = os.path.join(cfg, "NativeMessagingHosts")
            os.makedirs(d, exist_ok=True)
            shutil.copyfile(MANIFEST_JSON, os.path.join(d, HOST_NAME + ".json"))
            done.append(name)

    print("3/3  Xong! Đã đăng ký cho:", ", ".join(done))
    print(f"     ID extension: {ext}")
    print("\nBước cuối: mở chrome://extensions và bấm biểu tượng tải lại (↻) trên Video Detector.")


def uninstall():
    if SYSTEM == "Windows":
        import winreg

        for _, sub in targets():
            try:
                winreg.DeleteKey(winreg.HKEY_CURRENT_USER, sub + "\\" + HOST_NAME)
            except OSError:
                pass
    else:
        for _, cfg in targets():
            p = os.path.join(cfg, "NativeMessagingHosts", HOST_NAME + ".json")
            if os.path.exists(p):
                os.remove(p)
    for p in (MANIFEST_JSON, os.path.join(HERE, "run_host.bat"), os.path.join(HERE, "run_host.sh")):
        if os.path.exists(p):
            os.remove(p)
    shutil.rmtree(VENV, ignore_errors=True)
    print("Đã gỡ trình hỗ trợ.")


if __name__ == "__main__":
    if "--uninstall" in sys.argv:
        uninstall()
    else:
        install()
