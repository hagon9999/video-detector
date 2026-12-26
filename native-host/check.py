#!/usr/bin/env python3
"""Kiểm tra trình hỗ trợ đã đăng ký đúng chưa:  python check.py"""
import json
import os
import struct
import subprocess
import sys
import threading

import install as I


def ok(m): print("  [OK]  " + m)
def bad(m): print("  [LỖI] " + m)


def manifest_paths():
    """Trả về [(tên trình duyệt, đường dẫn file manifest)] đã đăng ký."""
    found = []
    if I.SYSTEM == "Windows":
        import winreg

        for name, sub in I.targets():
            try:
                with winreg.OpenKey(winreg.HKEY_CURRENT_USER, sub + "\\" + I.HOST_NAME) as k:
                    found.append((name, winreg.QueryValueEx(k, "")[0]))
            except OSError:
                print(f"  [--]  {name}: chưa đăng ký (registry HKCU\\{sub}\\{I.HOST_NAME})")
    else:
        for name, cfg in I.targets():
            p = os.path.join(cfg, "NativeMessagingHosts", I.HOST_NAME + ".json")
            if os.path.exists(p):
                found.append((name, p))
            elif os.path.isdir(cfg):
                print(f"  [--]  {name}: chưa có {p}")
    return found


def ping(launcher):
    p = subprocess.Popen([launcher], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    body = json.dumps({"action": "ping"}).encode()
    p.stdin.write(struct.pack("<I", len(body)) + body)
    p.stdin.flush()
    res = {}

    def read():
        r = p.stdout.read(4)
        if len(r) == 4:
            res["msg"] = json.loads(p.stdout.read(struct.unpack("<I", r)[0]))

    t = threading.Thread(target=read, daemon=True)
    t.start()
    t.join(20)
    p.kill()
    return res.get("msg"), p.stderr.read().decode(errors="replace")[-600:]


def main():
    print("Hệ điều hành:", I.SYSTEM)
    expected = I.extension_id()
    print("ID extension đúng phải là:", expected)
    print("  -> So sánh với ID hiển thị ở chrome://extensions (phải GIỐNG HỆT).\n")

    print("1) Đăng ký với trình duyệt")
    found = manifest_paths()
    if not found:
        bad("Chưa đăng ký với trình duyệt nào. Hãy chạy:  python install.py")
        return
    for name, path in found:
        ok(f"{name}: {path}")
        if not os.path.exists(path):
            bad("File manifest không tồn tại. Chạy lại python install.py")
            continue
        with open(path, encoding="utf-8") as f:
            m = json.load(f)
        origin = f"chrome-extension://{expected}/"
        (ok if origin in m.get("allowed_origins", []) else bad)(f"allowed_origins = {m.get('allowed_origins')}")
        (ok if os.path.exists(m["path"]) else bad)(f"launcher: {m['path']}")

    print("\n2) Chạy thử trình hỗ trợ")
    launcher = json.load(open(found[0][1], encoding="utf-8"))["path"]
    try:
        msg, err = ping(launcher)
        if msg:
            ok(f"Trình hỗ trợ trả lời: yt-dlp {msg.get('ytdlp')}, ffmpeg={msg.get('ffmpeg')}, thư mục lưu: {msg.get('dir')}")
        else:
            bad("Trình hỗ trợ không trả lời.")
            if err:
                print(err)
    except Exception as e:  # noqa: BLE001
        bad(f"Không chạy được launcher: {e}")

    print("\nNếu cả hai bước đều OK mà extension vẫn báo lỗi: đóng HẲN Chrome (kể cả tiến trình nền) rồi mở lại.")


if __name__ == "__main__":
    main()
