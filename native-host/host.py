#!/usr/bin/env python3
"""Trình hỗ trợ (native messaging host) cho extension Video Detector.

Nhận lệnh JSON từ extension qua stdin/stdout (giao thức native messaging của
Chrome). Có hai bộ máy tải:
  - "fast": file trực tiếp (mp4, mkv...) được chia nhiều phần, tải song song
    nhiều kết nối như IDM, ghi thẳng vào một file .part rồi đổi tên khi xong.
  - yt-dlp: luồng HLS/DASH và các trang web (tự tìm video).
Không in gì khác ra stdout.
"""
import collections
import glob
import json
import os
import platform
import queue
import re
import shutil
import struct
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request

VERSION = "2.8.0"
SYSTEM = platform.system()

# Giữ stdout nhị phân thật cho giao thức; mọi print vô tình sẽ đi vào stderr.
if SYSTEM == "Windows":
    import msvcrt

    msvcrt.setmode(sys.stdin.fileno(), os.O_BINARY)
    msvcrt.setmode(sys.stdout.fileno(), os.O_BINARY)
_IN = sys.stdin.buffer
_OUT = sys.stdout.buffer
sys.stdout = sys.stderr

# Chrome khởi chạy từ GUI thường có PATH rất ngắn (không thấy ffmpeg của Homebrew...).
for _p in ("/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"):
    if os.path.isdir(_p) and _p not in os.environ.get("PATH", "").split(os.pathsep):
        os.environ["PATH"] = os.environ.get("PATH", "") + os.pathsep + _p

QUALITIES = {
    "best": {"format": "bv*+ba/b"},
    "1080": {"format": "bv*[height<=1080]+ba/b[height<=1080]/b"},
    "720": {"format": "bv*[height<=720]+ba/b[height<=720]/b"},
    "480": {"format": "bv*[height<=480]+ba/b[height<=480]/b"},
    "mp3": {
        "format": "ba/b",
        "postprocessors": [
            {"key": "FFmpegExtractAudio", "preferredcodec": "mp3", "preferredquality": "192"}
        ],
    },
}

VIDEO_EXTS = {".mp4", ".webm", ".mkv", ".mov", ".flv", ".m4v", ".avi", ".ogv", ".mpg", ".mpeg", ".ts", ".wmv", ".3gp"}
CT_EXT = {
    "video/mp4": ".mp4",
    "video/webm": ".webm",
    "video/x-matroska": ".mkv",
    "video/quicktime": ".mov",
    "video/x-flv": ".flv",
    "video/x-m4v": ".m4v",
    "video/ogg": ".ogv",
    "video/mpeg": ".mpg",
    "video/x-msvideo": ".avi",
}

_send_lock = threading.Lock()
CANCELS = {}


class Cancelled(Exception):
    pass


class DlError(Exception):
    pass


def _pick_log_path():
    candidates = [
        os.path.join(os.path.expanduser("~"), ".video-detector", "host.log"),
        os.path.join(os.path.dirname(os.path.abspath(__file__)), "host.log"),
        os.path.join(tempfile.gettempdir(), "video-detector-host.log"),
    ]
    for p in candidates:
        try:
            os.makedirs(os.path.dirname(p), exist_ok=True)
            with open(p, "a", encoding="utf-8"):
                pass
            return p
        except Exception:  # noqa: BLE001
            continue
    return candidates[-1]


LOG = _pick_log_path()
_log_lock = threading.Lock()


def log(msg):
    """Ghi nhật ký chi tiết (giúp tìm lỗi khi tải hỏng). Tự xoay vòng khi quá 2 MB."""
    line = time.strftime("%Y-%m-%d %H:%M:%S ") + str(msg) + "\n"
    try:
        with _log_lock:
            os.makedirs(os.path.dirname(LOG), exist_ok=True)
            if os.path.exists(LOG) and os.path.getsize(LOG) > 2 * 1024 * 1024:
                os.replace(LOG, LOG + ".1")
            with open(LOG, "a", encoding="utf-8") as f:
                f.write(line)
                f.flush()
    except Exception:  # noqa: BLE001
        pass


def send(obj):
    data = json.dumps(obj, ensure_ascii=False).encode("utf-8")
    try:
        with _send_lock:
            _OUT.write(struct.pack("<I", len(data)))
            _OUT.write(data)
            _OUT.flush()
    except Exception:  # noqa: BLE001  (Chrome đã ngắt kết nối: vẫn để việc tải chạy tiếp)
        pass


def recv():
    raw = _IN.read(4)
    if len(raw) < 4:
        return None
    (n,) = struct.unpack("<I", raw)
    body = _IN.read(n)
    if len(body) < n:
        return None
    return json.loads(body.decode("utf-8"))


# ---------------------------------------------------------------- tiện ích
def default_dir():
    return os.path.join(os.path.expanduser("~"), "Downloads")


def ffmpeg_path():
    p = shutil.which("ffmpeg")
    if p:
        return p
    try:
        import imageio_ffmpeg

        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        return None


DANGEROUS_EXTS = {
    ".exe", ".msi", ".bat", ".cmd", ".ps1", ".vbs", ".vbe", ".js", ".jse",
    ".wsf", ".wsh", ".scr", ".hta", ".lnk", ".reg", ".com", ".pif", ".jar", ".dll",
}


def _clean_hdr(v):
    return re.sub(r"[\r\n]+", "", str(v or "")).strip()


def _redact_url(u):
    return re.sub(r"([?&](?:sign|sig|token|key|auth|cookie|password)=)[^&]+", r"\1***", str(u or ""), flags=re.I)


def scan_dangerous_files(target):
    """Quét tên file thực thi/kịch bản nguy hiểm trong file hoặc thư mục torrent vừa tải."""
    found = []
    try:
        if os.path.isfile(target):
            if os.path.splitext(target)[1].lower() in DANGEROUS_EXTS:
                found.append(os.path.basename(target))
        elif os.path.isdir(target):
            for root, _dirs, files in os.walk(target):
                for fn in files:
                    if os.path.splitext(fn)[1].lower() in DANGEROUS_EXTS:
                        found.append(fn)
                        if len(found) >= 5:
                            return found
    except Exception:  # noqa: BLE001
        pass
    return found


def aria2_path():
    p = shutil.which("aria2c")
    if p:
        return p
    here = os.path.dirname(os.path.abspath(__file__))
    for name in ("aria2c.exe", "aria2c"):
        cand = os.path.join(here, name)
        if os.path.isfile(cand):
            return cand
    return None


def ytdlp_version():
    try:
        from importlib.metadata import version

        return version("yt-dlp")
    except Exception:
        return None


def unique_base(folder, base):
    name, n = base, 2
    while glob.glob(os.path.join(glob.escape(folder), glob.escape(name) + ".*")):
        name = f"{base} ({n})"
        n += 1
    return name


def fmt_bytes(n):
    n = float(n)
    for u in ("B", "KB", "MB", "GB", "TB"):
        if n < 1024 or u == "TB":
            return f"{n:.0f} {u}" if u in ("B", "KB") else f"{n:.1f} {u}"
        n /= 1024


def fmt_eta(s):
    s = int(s)
    if s < 60:
        return f"{s}s"
    if s < 3600:
        return f"{s // 60}p {s % 60:02d}s"
    return f"{s // 3600}g {s % 3600 // 60:02d}p"


def progress_text(done, total, speed, eta):
    parts = []
    if total:
        parts.append(f"{fmt_bytes(done)} / {fmt_bytes(total)}")
    elif done:
        parts.append(fmt_bytes(done))
    if speed:
        parts.append(f"{fmt_bytes(speed)}/s")
    if eta is not None and eta >= 0:
        parts.append(f"còn {fmt_eta(eta)}")
    return " · ".join(parts)


def safe_name(s):
    s = re.sub(r'[\\/:*?"<>|\x00-\x1f]', " ", s or "")
    return re.sub(r"\s+", " ", s).strip(" .")[:150]


# ---------------------------------------------------------------- cookie
def cookie_header(cookies, url):
    """Chọn cookie phù hợp với url (cùng miền, đúng đường dẫn, https nếu 'secure')."""
    u = urllib.parse.urlparse(url)
    host = (u.hostname or "").lower()
    path = u.path or "/"
    out = []
    for c in cookies or []:
        d = (c.get("domain") or "").lower().lstrip(".")
        if not d:
            continue
        if c.get("hostOnly"):
            if host != d:
                continue
        elif not (host == d or host.endswith("." + d)):
            continue
        if not path.startswith(c.get("path") or "/"):
            continue
        if c.get("secure") and u.scheme != "https":
            continue
        out.append(f"{c.get('name')}={c.get('value')}")
    return "; ".join(out)


def write_cookiefile(cookies, path):
    """Ghi cookie ra định dạng Netscape để yt-dlp dùng (đúng miền, không rò sang miền khác)."""
    lines = ["# Netscape HTTP Cookie File"]
    for c in cookies or []:
        dom = c.get("domain") or ""
        if not dom or "\t" in str(c.get("value")) or "\n" in str(c.get("value")):
            continue
        sub = "FALSE" if c.get("hostOnly") else "TRUE"
        if sub == "TRUE" and not dom.startswith("."):
            dom = "." + dom
        pre = "#HttpOnly_" if c.get("httpOnly") else ""
        exp = int(c.get("expirationDate") or 0)
        lines.append(
            "\t".join(
                [pre + dom, sub, c.get("path") or "/", "TRUE" if c.get("secure") else "FALSE", str(exp), str(c.get("name")), str(c.get("value"))]
            )
        )
    with open(path, "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")
    try:
        os.chmod(path, 0o600)
    except OSError:
        pass


# ---------------------------------------------------------------- bộ máy "fast"
def quote_url(u):
    return urllib.parse.quote(u, safe="%/:=&?~#+!$,;'@()*[]")


def make_headers(req, url):
    h = {
        "User-Agent": _clean_hdr(req.get("userAgent") or "Mozilla/5.0"),
        "Accept": "*/*",
        "Accept-Encoding": "identity",
    }
    if req.get("referer"):
        h["Referer"] = _clean_hdr(quote_url(req["referer"]))
    if req.get("origin"):
        h["Origin"] = _clean_hdr(req["origin"])
    ck = cookie_header(req.get("cookieList"), url)
    if ck:
        h["Cookie"] = _clean_hdr(ck.encode("latin-1", "ignore").decode("latin-1"))
    return h


def _open(url, headers, timeout=30):
    return urllib.request.urlopen(urllib.request.Request(quote_url(url), headers=headers), timeout=timeout)


def probe(url, req):
    """Hỏi server: có hỗ trợ tải theo đoạn (Range) không, tổng dung lượng bao nhiêu."""
    h = make_headers(req, url)
    h["Range"] = "bytes=0-0"
    with _open(url, h) as r:
        status = r.status
        hd = r.headers
        final = r.geturl()
        ctype = (hd.get("Content-Type") or "").lower()
        m = re.search(r"/(\d+)\s*$", hd.get("Content-Range") or "")
        total = int(m.group(1)) if m and status == 206 else 0
        disp = hd.get("Content-Disposition") or ""
    fn = None
    m2 = re.search(r"filename\*\s*=\s*(?:UTF-8'')?([^;]+)", disp, re.I)
    if m2:
        fn = urllib.parse.unquote(m2.group(1).strip(' "'))
    else:
        m3 = re.search(r'filename\s*=\s*"?([^";]+)"?', disp, re.I)
        if m3:
            fn = m3.group(1).strip()
    if status != 206 or not total or ctype.startswith(("text/", "application/json")):
        return None
    return {"total": total, "url": final, "ctype": ctype, "filename": fn}


def pick_ext(info, url):
    for cand in (info.get("filename"), urllib.parse.urlparse(url).path):
        if cand:
            e = os.path.splitext(cand)[1].lower()
            if e in VIDEO_EXTS:
                return e
    return CT_EXT.get((info.get("ctype") or "").split(";")[0].strip(), ".mp4")


def run_fast(req, cancel, folder, title, progress):
    """Tải file trực tiếp bằng nhiều kết nối. Trả về đường dẫn file, hoặc None nếu không phù hợp (để dùng yt-dlp)."""
    url = req["url"]
    conns = max(1, min(16, int(req.get("connections") or 8)))
    try:
        info = probe(url, req)
    except Exception:  # noqa: BLE001
        return None
    if not info or info["total"] < 4 * 1048576:
        return None

    total, final = info["total"], info["url"]
    ext = pick_ext(info, url)
    stem = title or os.path.splitext(info.get("filename") or "")[0] or os.path.splitext(os.path.basename(urllib.parse.urlparse(url).path))[0]
    base = unique_base(folder, safe_name(stem) or "video")
    final_path = os.path.join(folder, base + ext)
    part = final_path + ".part"

    if shutil.disk_usage(folder).free < total + 64 * 1048576:
        raise DlError(f"Ổ đĩa không đủ chỗ trống (cần khoảng {fmt_bytes(total)}).")

    bs = min(16 * 1048576, max(2 * 1048576, total // (conns * 4)))
    blocks = queue.Queue()
    for s in range(0, total, bs):
        blocks.put((s, min(s + bs, total) - 1))

    with open(part, "wb") as f0:
        f0.truncate(total)
    f = open(part, "r+b")
    lock = threading.Lock()
    st = {"done": 0, "err": None}
    stop = threading.Event()
    headers = make_headers(req, final)

    def worker():
        while not stop.is_set() and not cancel.is_set():
            try:
                s, e = blocks.get_nowait()
            except queue.Empty:
                return
            pos, tries = s, 0
            while pos <= e:
                if stop.is_set() or cancel.is_set():
                    return
                try:
                    h = dict(headers)
                    h["Range"] = f"bytes={pos}-{e}"
                    with _open(final, h) as r:
                        if r.status != 206:
                            raise IOError(f"Server không hỗ trợ tải theo đoạn (HTTP {r.status})")
                        m = re.match(r"bytes (\d+)-", r.headers.get("Content-Range") or "")
                        if not m or int(m.group(1)) != pos:
                            raise IOError("Server trả sai đoạn dữ liệu")
                        while pos <= e:
                            buf = r.read(min(262144, e - pos + 1))
                            if not buf:
                                raise IOError("Mất kết nối giữa chừng")
                            with lock:
                                f.seek(pos)
                                f.write(buf)
                                st["done"] += len(buf)
                            pos += len(buf)
                            if stop.is_set() or cancel.is_set():
                                return
                    tries = 0
                except Exception as ex:  # noqa: BLE001
                    tries += 1
                    fatal = isinstance(ex, urllib.error.HTTPError) and ex.code in (401, 403, 404, 410)
                    if fatal or tries > 6:
                        st["err"] = st["err"] or str(ex)
                        stop.set()
                        return
                    time.sleep(min(2 * tries, 10))

    threads = [threading.Thread(target=worker, daemon=True) for _ in range(conns)]
    for t in threads:
        t.start()
    samples = collections.deque()
    try:
        while any(t.is_alive() for t in threads):
            time.sleep(0.5)
            with lock:
                done = st["done"]
            now = time.time()
            samples.append((now, done))
            while samples and now - samples[0][0] > 6:
                samples.popleft()
            speed = (done - samples[0][1]) / max(0.001, now - samples[0][0]) if len(samples) > 1 else 0
            eta = (total - done) / speed if speed > 0 else None
            progress(done / total * 100, progress_text(done, total, speed, eta))
    finally:
        stop.set()
        for t in threads:
            t.join(timeout=5)
        f.close()

    if cancel.is_set():
        _rm(part)
        raise Cancelled()
    if st["err"] or st["done"] < total:
        _rm(part)
        raise DlError((st["err"] or "Tải không đủ dung lượng")[:300])
    os.replace(part, final_path)
    return final_path


def _rm(p):
    try:
        os.remove(p)
    except OSError:
        pass


# ---------------------------------------------------------------- bộ máy yt-dlp
class _Logger:
    """Ghi chi tiết warning/error và các thông tin debug quan trọng của yt-dlp vào host.log."""

    def __init__(self, rid):
        self.rid = rid
        self._seen = collections.deque(maxlen=40)

    def _write(self, level, m):
        s = str(m).replace("\r", " ").strip()
        if not s:
            return
        if len(s) > 400:
            s = s[:400] + "..."
        # tránh spam dòng tiến trình lặp lại
        if level == "DBG" and ("[download] " in s and "%" in s and "ETA" in s):
            return
        key = (level, s)
        if key in self._seen and level == "DBG":
            return
        self._seen.append(key)
        log(f"[yt-dlp:{self.rid[:8]}:{level}] {s}")

    def debug(self, m):
        s = str(m)
        if any(k in s for k in ("[hlsnative]", "[dashsegments]", "[Merger]", "[ExtractAudio]", "[Fixup", "Retrying", "Got server HTTP error", "ERROR", "WARNING", "fragment", "Skipping", "timeout", "Unable to")):
            self._write("DBG", s)

    def info(self, m):
        self._write("INF", m)

    def warning(self, m):
        self._write("WRN", m)

    def error(self, m):
        self._write("ERR", m)


STALL_TIMEOUT = float(os.environ.get("VD_STALL_TIMEOUT", "45"))


def ytdlp_download(req, cancel, folder, title, progress, tmpdir, conns=None):
    """Tải bằng yt-dlp (luồng HLS/DASH, trang web). Trả về đường dẫn file.
    Chạy trong luồng riêng để phát hiện tình trạng treo (không có dữ liệu mới)."""
    try:
        import yt_dlp
        from yt_dlp.utils import DownloadCancelled, sanitize_filename
    except Exception as e:  # noqa: BLE001
        raise DlError(f"Chưa cài yt-dlp: {e}")

    if title:
        base = unique_base(folder, sanitize_filename(title)[:150] or "video")
        tmpl = base.replace("%", "%%") + ".%(ext)s"
    else:
        tmpl = "%(title).150B [%(id)s].%(ext)s"

    abort = threading.Event()
    st = {"mark": None, "t": time.time(), "phase": "extract"}
    last = [0.0]

    def hook(d):
        if cancel.is_set() or abort.is_set():
            raise DownloadCancelled()
        s = d.get("status")
        if s == "downloading":
            mark = (d.get("downloaded_bytes"), d.get("fragment_index"))
            if mark != st["mark"] or st["phase"] != "download":
                st["mark"], st["t"] = mark, time.time()
            st["phase"] = "download"
            now = time.time()
            if now - last[0] < 0.25:
                return
            last[0] = now
            total = d.get("total_bytes") or d.get("total_bytes_estimate")
            done = d.get("downloaded_bytes") or 0
            if total:
                pct = done / total * 100
            elif d.get("fragment_count"):
                pct = (d.get("fragment_index") or 0) / d["fragment_count"] * 100
            else:
                pct = None
            progress(pct, progress_text(done, total, d.get("speed"), d.get("eta")))
        elif s == "finished":
            st["phase"], st["t"] = "post", time.time()
            progress(99, "Đang ghép/xử lý file bằng ffmpeg...")

    def pp_hook(d):
        if cancel.is_set() or abort.is_set():
            raise DownloadCancelled()
        st["phase"], st["t"] = "post", time.time()
        if d.get("status") == "started":
            progress(99, "Đang ghép/xử lý file bằng ffmpeg...")

    headers = {}
    if req.get("referer"):
        headers["Referer"] = req["referer"]
    if req.get("origin"):
        headers["Origin"] = req["origin"]
    if req.get("userAgent"):
        headers["User-Agent"] = req["userAgent"]

    if conns is None:
        conns = min(max(1, min(16, int(req.get("connections") or 4))), 6)
    rid = str(req.get("id") or "no-id")
    log(
        f"[dl:{rid[:8]}] BẮT ĐẦU url={req.get('url')} conns={conns} "
        f"quality={req.get('quality')} referer={req.get('referer') or '-'} "
        f"origin={req.get('origin') or '-'} cookies={len(req.get('cookieList') or [])} "
        f"tmpdir={tmpdir}"
    )
    opts = {
        "outtmpl": tmpl,
        "paths": {"home": folder, "temp": tmpdir},
        "noplaylist": True,
        "continuedl": True,
        "progress_hooks": [hook],
        "postprocessor_hooks": [pp_hook],
        "merge_output_format": "mp4",
        "quiet": False,
        "verbose": False,
        "no_warnings": False,
        "logger": _Logger(rid),
        "windowsfilenames": True,
        "http_headers": headers,
        "concurrent_fragment_downloads": conns,
        "socket_timeout": 15,
        "retries": 5,
        "fragment_retries": 6,
        "file_access_retries": 3,
        "extractor_retries": 3,
        "skip_unavailable_fragments": True,
        "retry_sleep_functions": {"fragment": lambda n: min(1 + n, 3)},
    }
    q = req.get("quality")
    mh = re.fullmatch(r"h(\d{3,4})", q or "")
    if mh:
        hh = int(mh.group(1))
        opts["format"] = f"bv*[height<={hh}]+ba/b[height<={hh}]/b"
    else:
        opts.update(QUALITIES.get(q, QUALITIES["best"]))
    ff = ffmpeg_path()
    if ff:
        opts["ffmpeg_location"] = ff
    if req.get("cookieList"):
        cf = os.path.join(tmpdir, "cookies.txt")
        write_cookiefile(req["cookieList"], cf)
        opts["cookiefile"] = cf

    box = {}

    def work():
        try:
            with yt_dlp.YoutubeDL(opts) as ydl:
                info = ydl.extract_info(req["url"], download=True)
                path = None
                try:
                    rd = info.get("requested_downloads") or []
                    if rd:
                        path = rd[0].get("filepath")
                    if not path:
                        path = ydl.prepare_filename(info)
                except Exception:  # noqa: BLE001
                    pass
                box["path"] = path
        except BaseException as e:  # noqa: BLE001
            box["exc"] = e

    t = threading.Thread(target=work, daemon=True)
    t.start()
    cancel_since = None
    while t.is_alive():
        t.join(1)
        if cancel.is_set():
            abort.set()
            cancel_since = cancel_since or time.time()
            if time.time() - cancel_since > 10:  # luồng tải đang treo, bỏ qua nó
                raise Cancelled()
        elif st["phase"] == "download" and time.time() - st["t"] > STALL_TIMEOUT:
            abort.set()
            raise DlError(f"Tải bị treo: {int(STALL_TIMEOUT)} giây không có dữ liệu mới (website không phản hồi hoặc link đã hết hạn).")

    exc = box.get("exc")
    if isinstance(exc, DownloadCancelled):
        raise Cancelled()
    if exc is not None:
        msg = str(exc)
        for prefix in ("ERROR: ", "\x1b[0;31mERROR:\x1b[0m "):
            msg = msg.replace(prefix, "")
        raise DlError(msg[:500])
    return box.get("path") or folder


def aria2_download(req, cancel, folder, progress):
    """Tải link magnet: hoặc file .torrent bằng aria2c (cách ly vào thư mục con và quét file nguy hiểm)."""
    exe = aria2_path()
    if not exe:
        raise DlError(
            "Chưa có aria2c để tải torrent. Hãy đặt aria2c.exe vào thư mục native-host "
            "hoặc cài aria2c vào PATH hệ thống rồi thử lại."
        )
    url = str(req.get("url") or "").strip()
    if not (url.lower().startswith("magnet:?xt=") or url.lower().startswith(("http://", "https://"))):
        raise DlError("Link torrent/magnet không hợp lệ.")
    rid = str(req.get("id") or "no-id")
    torrent_dir = os.path.join(folder, "VideoDetector-Torrents")
    os.makedirs(torrent_dir, exist_ok=True)
    log(f"[torrent:{rid[:8]}] BẮT ĐẦU url={_redact_url(url)[:200]} dir={torrent_dir} aria2={exe}")
    cmd = [
        exe,
        "--no-conf=true",
        "--seed-time=0",
        "--bt-stop-timeout=300",
        "--bt-remove-unselected-file=true",
        "--allow-overwrite=false",
        "--auto-file-renaming=true",
        "--summary-interval=1",
        "--console-log-level=warn",
        "--file-allocation=none",
        "--continue=true",
        "--enable-dht=true",
        "--dir", torrent_dir,
        "--",
        url,
    ]
    creationflags = subprocess.CREATE_NO_WINDOW if SYSTEM == "Windows" else 0
    proc = subprocess.Popen(
        cmd,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        text=True,
        errors="replace",
        creationflags=creationflags,
    )
    last_lines = collections.deque(maxlen=10)
    last_pct = [None]
    try:
        for raw in proc.stdout:
            if cancel.is_set():
                proc.terminate()
                try:
                    proc.wait(timeout=5)
                except subprocess.TimeoutExpired:
                    proc.kill()
                raise Cancelled()
            line = raw.strip()
            if not line:
                continue
            last_lines.append(line)
            # Ví dụ: [#abc123 12MiB/100MiB(12%) CN:5 SD:2 DL:2.3MiB ETA:38s]
            m = re.search(r"(\d+)%", line)
            if m:
                pct = float(m.group(1))
                last_pct[0] = pct
                info = []
                sz = re.search(r"([0-9.]+[KMGT]?i?B/[0-9.]+[KMGT]?i?B)", line)
                if sz:
                    info.append(sz.group(1))
                dl = re.search(r"DL:([0-9.]+[KMGT]?i?B)", line)
                if dl:
                    info.append(dl.group(1) + "/s")
                eta = re.search(r"ETA:([^\]]+)", line)
                if eta:
                    info.append("còn " + eta.group(1).strip())
                sd = re.search(r"SD:(\d+)", line)
                if sd:
                    info.append(f"{sd.group(1)} seed")
                progress(pct, " · ".join(info) or "Đang tải torrent...")
            elif "Download complete:" in line:
                m_path = re.search(r"Download complete:\s*(.+)", line)
                if m_path:
                    last_lines.append("FILE:" + m_path.group(1).strip())
        rc = proc.wait()
        if cancel.is_set():
            raise Cancelled()
        if rc != 0:
            raise DlError("aria2c lỗi: " + " | ".join(list(last_lines)[-3:])[:350])
        out_path = torrent_dir
        for line in reversed(last_lines):
            if line.startswith("FILE:"):
                out_path = line[5:]
                break
        risky = scan_dangerous_files(out_path)
        if risky:
            warn = f"Phát hiện file thực thi/kịch bản ({', '.join(risky)}). Hãy quét virus trước khi mở."
            log(f"[torrent:{rid[:8]}] CẢNH BÁO: {warn}")
            WARNINGS[rid] = warn
        return out_path
    except Cancelled:
        raise
    except Exception as e:
        if proc.poll() is None:
            proc.kill()
        if isinstance(e, DlError):
            raise
        raise DlError(f"Lỗi chạy aria2c: {e}")


def download_one(req, cancel, folder, title, progress, tmpdir):
    url = str(req.get("url") or "")
    low = url.lower()
    is_torrent = (
        req.get("engine") == "torrent"
        or low.startswith("magnet:")
        or bool(re.search(r"\.torrent(\?|#|$)", low))
    )
    if is_torrent:
        return aria2_download(req, cancel, folder, progress)
    if not low.startswith(("http://", "https://")):
        raise DlError("Link không hợp lệ.")
    # File trực tiếp: tải nhiều kết nối như IDM
    if req.get("engine") == "fast" and req.get("quality") != "mp3":
        p = run_fast(req, cancel, folder, title, progress)
        if p:
            return p
    try:
        return ytdlp_download(req, cancel, folder, title, progress, tmpdir)
    except DlError as e:
        if cancel.is_set() or re.search(r"DRM|Unsupported URL|chỗ trống|Chưa cài|Sign in|log ?in", str(e), re.I):
            raise
        log(f"Lỗi lần 1 ({_redact_url(req.get('url'))}): {e}. Tiếp tục tải phần còn thiếu với 1 kết nối trong {tmpdir}.")
        progress(None, "Gặp lỗi ở cuối, đang tiếp tục tải phần còn thiếu (1 kết nối)...")
        return ytdlp_download(req, cancel, folder, title, progress, tmpdir, conns=1)


WARNINGS = {}


def _finish(rid, fn):
    """Chạy fn() và gửi sự kiện done/error/cancelled tương ứng."""
    try:
        path = fn()
        warn = WARNINGS.pop(rid, "")
        log(f"XONG {rid}: {path}")
        msg = {"event": "done", "id": rid, "filename": path}
        if warn:
            msg["warning"] = warn
        send(msg)
    except Cancelled:
        log(f"HUỶ {rid}")
        send({"event": "cancelled", "id": rid})
    except DlError as e:
        log(f"LỖI {rid}: {e}")
        send({"event": "error", "id": rid, "message": str(e)[:500]})
    except Exception as e:  # noqa: BLE001
        import traceback

        log(f"LỖI {rid}: {traceback.format_exc()}")
        send({"event": "error", "id": rid, "message": str(e)[:300]})


def run_download(req):
    rid = req.get("id")
    cancel = threading.Event()
    CANCELS[rid] = cancel
    tmpdir = None

    def job():
        nonlocal tmpdir
        folder = default_dir()
        os.makedirs(folder, exist_ok=True)
        # File tạm (các mảnh .part-Frag...) nằm ở thư mục tạm, chỉ file cuối được chuyển vào Downloads.
        tmpdir = tempfile.mkdtemp(prefix="VideoDetector-")
        progress = lambda pct, text: send({"event": "progress", "id": rid, "percent": pct, "text": text})  # noqa: E731
        return download_one(req, cancel, folder, (req.get("title") or "").strip(), progress, tmpdir)

    try:
        _finish(rid, job)
    finally:
        CANCELS.pop(rid, None)
        WARNINGS.pop(rid, None)
        if tmpdir:
            shutil.rmtree(tmpdir, ignore_errors=True)


# ---------------------------------------------------------------- gộp nhiều phần thành một file
def stream_info(ff, path):
    """Đọc codec/độ phân giải/âm thanh của một file (qua ffmpeg -i)."""
    r = subprocess.run([ff, "-hide_banner", "-i", path], capture_output=True, text=True, errors="replace")
    v = a = None
    w = hh = 0
    for line in r.stderr.splitlines():
        line = line.strip()
        if "Stream #" in line and "Video:" in line and v is None:
            m = re.search(r"Video: (\w+)", line)
            v = m.group(1) if m else "?"
            m = re.search(r", (\d{2,5})x(\d{2,5})", line)
            if m:
                w, hh = int(m.group(1)), int(m.group(2))
        elif "Stream #" in line and "Audio:" in line and a is None:
            m = re.search(r"Audio: (\w+).*?, (\d+) Hz", line)
            a = (m.group(1), m.group(2)) if m else "?"
    return {"v": v, "w": w, "h": hh, "a": a}


def _run_ff(cmd, cancel):
    proc = subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    while proc.poll() is None:
        if cancel.is_set():
            proc.kill()
            raise Cancelled()
        time.sleep(0.3)
    return proc.returncode, proc.stderr.read().decode(errors="replace")


def concat_files(files, out, cancel, progress):
    """Nối các file thành một. Cùng định dạng -> ghép thẳng (nhanh, không mất chất lượng);
    khác định dạng -> mã hoá lại về cùng độ phân giải. Trả về đường dẫn file kết quả."""
    ff = ffmpeg_path()
    if not ff:
        raise DlError("Máy thiếu ffmpeg nên không nối được các phần.")
    infos = [stream_info(ff, p) for p in files]
    key = lambda i: (i["v"], i["w"], i["h"], i["a"])  # noqa: E731
    same = all(key(i) == key(infos[0]) for i in infos)
    faststart = lambda o: ["-movflags", "+faststart"] if o.lower().endswith((".mp4", ".mov")) else []  # noqa: E731

    if same:
        lst = out + ".list.txt"
        with open(lst, "w", encoding="utf-8") as f:
            for p in files:
                f.write("file '" + p.replace("\\", "/").replace("'", "'\\''") + "'\n")
        try:
            rc, err = _run_ff([ff, "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", lst, "-c", "copy"] + faststart(out) + [out], cancel)
        finally:
            _rm(lst)
        if rc == 0:
            return out
        _rm(out)

    # mã hoá lại: đưa tất cả về độ phân giải của phần đầu tiên
    progress(95, "Các phần khác định dạng, đang mã hoá lại (có thể lâu)...")
    if not out.lower().endswith((".mp4", ".mkv", ".mov")):
        out = os.path.splitext(out)[0] + ".mp4"
    W, H = (infos[0]["w"] or 1280), (infos[0]["h"] or 720)
    W, H = W - W % 2, H - H % 2
    audio = all(i["a"] for i in infos)
    cmd = [ff, "-y", "-loglevel", "error"]
    for p in files:
        cmd += ["-i", p]
    fc = ""
    for i in range(len(files)):
        fc += f"[{i}:v]scale={W}:{H}:force_original_aspect_ratio=decrease,pad={W}:{H}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30,format=yuv420p[v{i}];"
        if audio:
            fc += f"[{i}:a]aresample=44100,aformat=channel_layouts=stereo[a{i}];"
    fc += "".join(f"[v{i}]" + (f"[a{i}]" if audio else "") for i in range(len(files)))
    fc += f"concat=n={len(files)}:v=1:a={1 if audio else 0}[v]" + ("[a]" if audio else "")
    cmd += ["-filter_complex", fc, "-map", "[v]"] + (["-map", "[a]"] if audio else [])
    cmd += ["-c:v", "libx264", "-preset", "veryfast", "-crf", "23"] + (["-c:a", "aac", "-b:a", "160k"] if audio else []) + faststart(out) + [out]
    rc, err = _run_ff(cmd, cancel)
    if rc != 0:
        _rm(out)
        raise DlError("Không nối được các phần: " + err.strip()[-250:])
    return out


def run_merge(req):
    rid = req.get("id")
    cancel = threading.Event()
    CANCELS[rid] = cancel
    work = None

    def job():
        nonlocal work
        parts = req.get("parts") or []
        n = len(parts)
        if n < 2:
            raise DlError("Cần ít nhất 2 phần để gộp.")
        folder = default_dir()
        os.makedirs(folder, exist_ok=True)
        work = tempfile.mkdtemp(prefix="VideoDetector-merge-")
        files = []
        for i, part in enumerate(parts):
            sub = os.path.join(work, f"p{i}")
            tmp = os.path.join(work, f"t{i}")
            os.makedirs(sub)
            os.makedirs(tmp)
            preq = dict(req)
            preq.update(
                url=part.get("url"),
                referer=part.get("referer") or req.get("referer"),
                quality=part.get("quality") or "best",
                engine=part.get("engine") or "auto",
            )

            def progress(pct, text, i=i):
                frac = (i + (pct or 0) / 100) / n * 92
                send({"event": "progress", "id": rid, "percent": frac, "text": f"Phần {i + 1}/{n} · {text}"})

            files.append(download_one(preq, cancel, sub, f"part{i}", progress, tmp))

        send({"event": "progress", "id": rid, "percent": 94, "text": "Đang nối các phần thành một file..."})
        exts = {os.path.splitext(p)[1].lower() for p in files}
        ext = exts.copy().pop() if len(exts) == 1 and exts <= {".mp4", ".mkv", ".webm", ".mov"} else ".mp4"
        base = unique_base(folder, safe_name(req.get("title") or "") or "Video gop")
        out_tmp = os.path.join(work, "merged" + ext)
        out_tmp = concat_files(files, out_tmp, cancel, lambda pct, text: send({"event": "progress", "id": rid, "percent": pct, "text": text}))
        ext = os.path.splitext(out_tmp)[1]
        final = os.path.join(folder, base + ext)
        shutil.move(out_tmp, final)
        return final

    try:
        _finish(rid, job)
    finally:
        CANCELS.pop(rid, None)
        if work:
            shutil.rmtree(work, ignore_errors=True)


def open_path(path):
    if not path or not os.path.exists(path):
        return
    try:
        real = os.path.realpath(path)
        allowed_roots = [os.path.realpath(default_dir()), os.path.realpath(os.path.dirname(LOG))]
        in_allowed = any(
            real == root or real.startswith(root + os.sep)
            for root in allowed_roots
        )
        if not in_allowed:
            log(f"Từ chối mở đường dẫn ngoài phạm vi cho phép: {real}")
            return
        if SYSTEM == "Windows":
            if os.path.isfile(real):
                subprocess.Popen(["explorer", "/select,", os.path.normpath(real)])
            else:
                os.startfile(real)  # noqa: S606
        elif SYSTEM == "Darwin":
            subprocess.Popen(["open", "-R", real] if os.path.isfile(real) else ["open", real])
        else:
            subprocess.Popen(["xdg-open", real if os.path.isdir(real) else os.path.dirname(real)])
    except Exception:  # noqa: BLE001
        pass


def update_ytdlp():
    try:
        r = subprocess.run(
            [sys.executable, "-m", "pip", "install", "-U", "yt-dlp", "pycryptodomex"],
            capture_output=True,
            text=True,
            timeout=300,
        )
        ok = r.returncode == 0
        send({"event": "updated", "ok": ok, "version": ytdlp_version(), "message": "" if ok else r.stderr[-300:]})
    except Exception as e:  # noqa: BLE001
        send({"event": "updated", "ok": False, "message": str(e)})


def main():
    log(
        f"Khởi động host v{VERSION} pid={os.getpid()} python={sys.executable} "
        f"ytdlp={ytdlp_version()} ffmpeg={ffmpeg_path() or 'MISSING'} "
        f"file={os.path.abspath(__file__)} log={LOG}"
    )
    while True:
        try:
            msg = recv()
        except Exception as e:  # noqa: BLE001
            log(f"Lỗi đọc stdin: {e}")
            break
        if msg is None:
            log("Chrome đã đóng kết nối stdin.")
            break
        act = msg.get("action")
        if act != "ping":
            log(f"Nhận lệnh action={act} id={msg.get('id', '-')}")
        if act == "ping":
            send(
                {
                    "event": "pong",
                    "version": VERSION,
                    "ytdlp": ytdlp_version(),
                    "ffmpeg": bool(ffmpeg_path()),
                    "aria2": bool(aria2_path()),
                    "dir": default_dir(),
                    "log": LOG,
                    "path": os.path.abspath(__file__),
                }
            )
        elif act == "download":
            threading.Thread(target=run_download, args=(msg,), daemon=True).start()
        elif act == "merge":
            threading.Thread(target=run_merge, args=(msg,), daemon=True).start()
        elif act == "cancel":
            cid = msg.get("id")
            ev = CANCELS.get(cid)
            if ev:
                ev.set()

                def _force(cid=cid):
                    # nếu sau 8 giây tác vụ vẫn chưa dừng thì bỏ nó, để trình tải còn thoát được
                    time.sleep(8)
                    if CANCELS.pop(cid, None) is not None:
                        log(f"huỷ cưỡng bức {cid}")
                        send({"event": "cancelled", "id": cid})
                threading.Thread(target=_force, daemon=True).start()
        elif act == "open":
            open_path(msg.get("path"))
        elif act == "update":
            threading.Thread(target=update_ytdlp, daemon=True).start()
    # Chrome đã đóng kết nối: nếu còn video đang tải thì chờ tải xong để file vẫn được lưu
    while CANCELS:
        time.sleep(1)
    # thoát dứt khoát (kể cả khi còn luồng mạng bị treo của yt-dlp)
    try:
        _OUT.flush()
    except Exception:  # noqa: BLE001
        pass
    os._exit(0)


if __name__ == "__main__":
    main()
