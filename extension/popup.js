const $ = (s) => document.querySelector(s);
const FULL = new URLSearchParams(location.search).has("full");
const SIDE = new URLSearchParams(location.search).has("side");
if (FULL) document.body.classList.add("full");
if (SIDE) document.body.classList.add("side");

const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};
const NS = "http://www.w3.org/2000/svg";
function ic(name) {
  const s = document.createElementNS(NS, "svg");
  s.setAttribute("class", "ic");
  const u = document.createElementNS(NS, "use");
  u.setAttribute("href", "#i-" + name);
  s.append(u);
  return s;
}

let tab = null; // tab hiện tại (chế độ popup)
let tabsInfo = {}; // id -> {title,url} (chế độ toàn màn hình)
let snap = {}; // bản sao chrome.storage.session
let settings = { cookies: true, connections: "4" };
let query = "";
let kind = "all";
let view = "main";
let editing = false; // đang gõ đổi tên -> tạm không dựng lại danh sách
let lastItemsSig = "";
let lastDlSig = "";
let lastStripSig = "";
const fmtSel = {}; // url -> giá trị chất lượng đang chọn
let selected = []; // các video được chọn để gộp (theo thứ tự bấm)

const send = (m) => chrome.runtime.sendMessage(m);
const downloads = () => snap.downloads || {};
const renames = () => snap.renames || {};
const host = () => snap.host;
const hostOk = () => host() && host().ok;
const isActive = (d) => d && (d.status === "starting" || d.status === "downloading");

/* ---------- tiện ích ---------- */
function fmtSize(n) {
  if (!n) return "";
  if (n >= 1073741824) return (n / 1073741824).toFixed(2) + " GB";
  if (n >= 1048576) return (n / 1048576).toFixed(n >= 1e8 ? 0 : 1) + " MB";
  return Math.max(1, Math.round(n / 1024)) + " KB";
}
function fmtDur(s) {
  s = Math.round(s);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  const p = (x) => String(x).padStart(2, "0");
  return h ? `${p(h)}:${p(m)}:${p(r)}` : `${p(m)}:${p(r)}`;
}
function nameOf(url) {
  try {
    const u = new URL(url);
    return decodeURIComponent(u.pathname.split("/").filter(Boolean).pop() || u.hostname);
  } catch { return "video"; }
}
const hostOf = (url) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; } };
const baseName = (p) => String(p || "").split(/[\\/]/).pop();
function ytCmd(url, referer) {
  const q = (s) => '"' + s.replace(/"/g, '\\"') + '"';
  return `yt-dlp --referer ${q(referer || "")} ${q(url)}`;
}
async function copy(text, btn) {
  await navigator.clipboard.writeText(text);
  if (btn) {
    const old = btn.textContent;
    btn.textContent = "✓";
    setTimeout(() => (btn.textContent = old), 1200);
  }
}
function latestDl(url) {
  return Object.values(downloads()).filter((d) => d.url === url).sort((a, b) => b.startedAt - a.startedAt)[0];
}
function friendlyError(m = "") {
  if (/403|forbidden/i.test(m)) return "Website từ chối cho tải. Hãy tải lại trang, bấm phát video rồi thử lại.";
  if (/404|not found/i.test(m)) return "Link video không còn tồn tại hoặc đã hết hạn. Hãy tải lại trang rồi thử lại.";
  if (/DRM/i.test(m)) return "Video được bảo vệ bản quyền (DRM) nên không tải được.";
  if (/Unsupported URL/i.test(m)) return "Công cụ chưa nhận ra video trên trang này. Hãy thử nút “Tải” ở thẻ video bên dưới.";
  if (/sign in|log ?in|cookies|private|members/i.test(m)) return "Video cần đăng nhập. Hãy đăng nhập trên trang, bật “Dùng đăng nhập trình duyệt” (⚙) rồi thử lại.";
  if (/chỗ trống|bị ngắt giữa chừng/i.test(m)) return m;
  if (/treo|không có dữ liệu mới/i.test(m)) return "Tải bị treo (website ngừng gửi dữ liệu). Hãy tải lại trang, bấm phát video rồi tải lại. Nếu vẫn lỗi, giảm “Tăng tốc” trong ⚙ xuống 1–4 kết nối.";
  if (/nối được các phần/i.test(m)) return "Không nối được các phần thành một file. Chi tiết: " + m.slice(-120);
  if (/aria2c/i.test(m)) return m;
  if (/ffmpeg/i.test(m)) return "Máy thiếu ffmpeg nên không ghép được video.";
  if (/Mất kết nối|exited|disconnected/i.test(m)) return "Mất kết nối với trình tải. Hãy thử lại.";
  return "Tải không thành công.";
}
function startDownload(url, referer, title, label, engine, quality, origin) {
  send({
    type: "download", url, referer: referer || "", origin: origin || "", title: title || "",
    name: label || title || nameOf(url),
    quality: quality || "best", cookies: settings.cookies,
    engine: engine || "auto", connections: parseInt(settings.connections, 10) || 4,
  });
}

/* ---------- thông tin của từng video ---------- */
const metaOf = (it) => snap["meta_" + it.tabId] || {};
const pageTitleOf = (it) => (FULL ? tabsInfo[it.tabId]?.title : tab?.title) || "";
const pageUrlOf = (it) => (FULL ? tabsInfo[it.tabId]?.url : tab?.url) || it.referer || "";
const titleOf = (it) => pageTitleOf(it).replace(/\s+/g, " ").trim().slice(0, 160) || nameOf(it.url);
const displayName = (it) => renames()[it.url] || titleOf(it);
const isStream = (it) => it.type === "hls" || it.type === "dash";
const isTorrent = (it) => it.type === "torrent";
function magnetName(url) {
  try {
    const dn = new URL(url).searchParams.get("dn");
    if (dn) return dn.replace(/\+/g, " ");
  } catch {}
  return "";
}
function tagOf(it) {
  if (it.type === "torrent") return /^magnet:/i.test(it.url) ? "MAGNET" : "TORRENT";
  if (it.type === "hls") return "HLS";
  if (it.type === "dash") return "DASH";
  if (it.type === "blob") return "PAGE";
  return "HTTP";
}
function extOf(it) {
  if (it.type === "torrent") return "TORRENT";
  if (it.type !== "file") return "MP4";
  const e = (new URL(it.url, "http://x").pathname.match(/\.([a-z0-9]{2,4})$/i) || [])[1];
  return e ? e.toUpperCase() : "MP4";
}
function durationOf(it) {
  if (it.live || isTorrent(it)) return 0;
  if (it.duration) return it.duration;
  const m = metaOf(it);
  if (it.type === "file") return m.src === it.url ? m.duration || 0 : 0;
  return m.duration || 0;
}
function formatOptions(it) {
  if (isTorrent(it)) return [{ value: "torrent", label: /^magnet:/i.test(it.url) ? "MAGNET" : "TORRENT" }];
  const dur = durationOf(it);
  const sz = (n) => fmtSize(n).replace(" ", "");
  const opts = [];
  if (it._alts) {
    it._alts
      .map((m, i) => ({ i, ...altLabel(m, i) }))
      .sort((a, b) => b.h - a.h || a.i - b.i)
      .forEach((a) => {
        const est = it._alts[a.i].estSize || 0;
        opts.push({ value: "alt:" + a.i, label: a.label + (est ? ` · ~${sz(est)}` : ""), est });
      });
    return opts;
  }
  (it.variants || []).filter((v) => v.height).forEach((v) => {
    const est = dur && v.bandwidth ? (v.bandwidth * dur * (it.sizeFactor || 1)) / 8 : 0;
    opts.push({ value: "h" + v.height, label: `${v.height}p` + (est ? ` · ~${sz(est)}` : ""), est });
  });
  if (!opts.length) {
    const est = it.type === "file" ? it.size || 0 : it.estSize || 0;
    opts.push({ value: "best", label: extOf(it) + (est ? ` · ${it.type === "file" ? "" : "~"}${sz(est)}` : " · gốc"), est });
  }
  return opts;
}
// dung lượng (ước tính) của lựa chọn đang được chọn trong thẻ
function estimateOf(it) {
  const opts = formatOptions(it);
  const o = opts.find((x) => x.value === (fmtSel[it.url] || opts[0].value)) || opts[0];
  return o && o.est ? o.est : 0;
}

/* ---------- menu nhỏ ---------- */
function openMenu(anchor, entries) {
  const m = $("#menu");
  m.innerHTML = "";
  entries.forEach((e) => {
    const b = el("button", "", e.label);
    b.onclick = () => { m.hidden = true; e.fn(); };
    m.append(b);
  });
  const r = anchor.getBoundingClientRect();
  m.hidden = false;
  m.style.left = Math.max(4, Math.min(r.right - m.offsetWidth, innerWidth - m.offsetWidth - 4)) + "px";
  m.style.top = Math.min(r.bottom + 4, innerHeight - m.offsetHeight - 4) + "px";
}
document.addEventListener("click", (e) => { if (!e.target.closest("#menu") && !e.target.closest(".more")) $("#menu").hidden = true; });

/* ---------- thông báo trình hỗ trợ ---------- */
const HOST_MIN = "2.8.0";
// Dán đường dẫn GitHub Releases mới nhất của repo vào đây (vd: .../hagon9999/video-detector/releases/latest)
const RELEASES_URL = "https://github.com/hagon9999/video-detector/releases/latest";
const verNum = (v) => String(v || "0").split(".").reduce((a, x) => a * 1000 + (parseInt(x, 10) || 0), 0);
const hostOld = (h) => h && h.ok && verNum(h.version) < verNum(HOST_MIN);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
function renderNotice() {
  const n = $("#notice");
  const h = host();
  if (h === undefined || (h.ok && !hostOld(h))) { n.hidden = true; return; }
  n.hidden = false;
  n.textContent = "";
  if (hostOld(h)) {
    const dir = h.path ? h.path.replace(/[\\/][^\\/]*$/, "") : "thư mục native-host đã cài lần đầu";
    n.innerHTML = `⚠ Trình tải đang chạy <b>bản cũ (${esc(h.version || "2.0")})</b>. Hãy chép đè file <code>host.py</code> mới vào đúng thư mục này: <code>${esc(dir)}</code>, rồi đóng hẳn Chrome và mở lại.`;
    return;
  }
  const id = chrome.runtime.id;
  if (h.missing && /forbidden/i.test(h.error || "")) {
    n.innerHTML = `<div class="notice-title">⚠ Trình hỗ trợ chưa nhận diện extension này</div><div>ID hiện tại: <code>${esc(id)}</code>. Tải bản cài mới nhất hoặc nhấp đúp <code>cai-dat.bat</code> trong <code>native-host</code> để đăng ký lại rồi mở lại Chrome.</div>`;
  } else if (h.missing) {
    n.innerHTML =
      `<div class="notice-title">Chưa cài trình hỗ trợ tải video</div>` +
      `<div>Hiện chỉ tải được file trực tiếp. Để tải HLS/DASH, Torrent và tăng tốc đa luồng:</div>` +
      `<ol class="notice-steps">` +
        `<li>Bấm <b>Tải trình hỗ trợ (Windows)</b> bên dưới (hoặc chạy <code>native-host\\cai-dat.bat</code>).</li>` +
        `<li>Mở file vừa tải để cài đặt một lần duy nhất.</li>` +
        `<li>Đóng hẳn Chrome rồi mở lại.</li>` +
      `</ol>`;
  } else {
    n.textContent = "Không kết nối được trình tải: " + (h.error || "lỗi không rõ");
  }
  const acts = el("div", "notice-acts");
  if (h.missing && RELEASES_URL) {
    const dl = el("button", "btn primary", "Tải trình hỗ trợ (Windows)");
    dl.onclick = () => chrome.tabs.create({ url: RELEASES_URL });
    acts.append(dl);
  }
  const b = el("button", "btn" + (h.missing && RELEASES_URL ? "" : " primary"), "Kiểm tra lại");
  b.onclick = () => send({ type: "ping" });
  acts.append(b);
  n.append(acts);
}
function renderHostLine() {
  const e = $("#hostline");
  const h = host();
  e.textContent = "";
  if (h === undefined) { e.textContent = "Đang kiểm tra..."; return; }
  if (!h.ok) {
    e.append(el("div", "", "Chưa kết nối trình tải."));
    e.append(el("div", "path", "Tải bộ cài mới nhất trên GitHub Releases hoặc nhấp đúp native-host\\cai-dat.bat để cài tự động."));
    if (RELEASES_URL) {
      const dl = el("button", "link", "Tải trình hỗ trợ (Windows)");
      dl.onclick = () => chrome.tabs.create({ url: RELEASES_URL });
      e.append(dl, " · ");
    }
    const b = el("button", "link", "Kiểm tra lại");
    b.onclick = () => send({ type: "ping" });
    e.append(b);
    return;
  }
  e.append(el("div", "", h.updateMsg || `✓ Sẵn sàng · yt-dlp ${h.ytdlp || "?"}` + (h.ffmpeg ? "" : " · thiếu ffmpeg") + (h.aria2 ? " · aria2c ✓" : " · chưa có aria2c")));
  e.append(el("div", "path", "Trình tải: v" + (h.version || "cũ") + (h.path ? " · " + h.path : "")));
  e.append(el("div", "path", "File lưu vào: " + (h.dir || "Downloads")));
  if (h.log) {
    e.append(el("div", "path", "Nhật ký lỗi: " + h.log));
    const ob = el("button", "link", "Mở file nhật ký");
    ob.onclick = () => send({ type: "open", path: h.log });
    e.append(ob, " · ");
  }
  const b = el("button", "link", "Cập nhật yt-dlp");
  b.disabled = !!h.updating;
  b.onclick = () => send({ type: "update" });
  e.append(b);
}

/* ---------- thẻ tải xuống (lịch sử / dải trên cùng) ---------- */
function buildDlCard(d) {
  const card = el("div", "card");
  card.dataset.id = d.id;
  const body = el("div", "body");
  body.append(el("div", "title", d.name || baseName(d.filename) || nameOf(d.url)));
  if (isActive(d)) {
    const bar = el("div", "bar"); bar.append(document.createElement("i"));
    const row = el("div", "prow");
    row.append(el("span", "txt"));
    const c = el("button", "btn", "Huỷ"); c.onclick = () => send({ type: "cancel", id: d.id });
    const x = el("button", "btn", "✕"); x.title = "Xoá thẻ này"; x.onclick = () => send({ type: "removeDl", id: d.id });
    row.append(c, x);
    body.append(bar, row);
  } else if (d.status === "done") {
    const row = el("div", "prow");
    row.append(el("span", "ok-txt", "✓ Đã tải xong"));
    const o = el("button", "btn primary", "Mở thư mục"); o.onclick = () => send({ type: "open", path: d.filename });
    row.append(o);
    body.append(row, el("div", "path", d.filename || ""));
    if (d.warning) body.append(el("div", "warn-box", "⚠ " + d.warning));
  } else if (d.status === "error") {
    body.append(el("div", "err-txt", friendlyError(d.error)), el("div", "raw", d.error || ""));
  } else {
    body.append(el("div", "sub", "Đã huỷ"));
  }
  card.append(body);
  return card;
}
function updateDlProgress(root) {
  root.querySelectorAll(".card[data-id]").forEach((card) => {
    const d = downloads()[card.dataset.id];
    const bar = card.querySelector(".bar");
    if (!d || !bar) return;
    const p = d.percent;
    bar.classList.toggle("indet", p == null || d.status === "starting");
    bar.firstElementChild.style.width = (p == null ? 0 : Math.min(100, p)) + "%";
    const txt = card.querySelector(".txt");
    const idle = d.updatedAt ? Math.round((Date.now() - d.updatedAt) / 1000) : 0;
    if (idle > 45) {
      txt.textContent = `⚠ ${idle}s không có tiến triển — có thể bị treo. Bấm Huỷ rồi tải lại.`;
      txt.classList.add("warn");
    } else {
      txt.classList.remove("warn");
      txt.textContent = (p != null && d.status !== "starting" ? p.toFixed(0) + "% · " : "") + (d.text || "Đang tải...");
    }
  });
}
function renderHistory() {
  const list = Object.values(downloads()).sort((a, b) => b.startedAt - a.startedAt).slice(0, 40);
  const sig = JSON.stringify(list.map((d) => [d.id, d.status, d.warning || ""]));
  const box = $("#dls");
  if (sig !== lastDlSig) {
    lastDlSig = sig;
    box.innerHTML = "";
    if (!list.length) box.append(el("div", "empty", "Chưa có video nào được tải."));
    list.forEach((d) => box.append(buildDlCard(d)));
  }
  updateDlProgress(box);
}

/* ---------- danh sách video ---------- */
function allItems() {
  let out = [];
  if (FULL) {
    for (const [k, v] of Object.entries(snap)) {
      if (k.startsWith("tab_")) out.push(...(v || []).map((i) => ({ ...i, tabId: Number(k.slice(4)) })));
    }
  } else if (tab) {
    out = (snap["tab_" + tab.id] || []).map((i) => ({ ...i, tabId: tab.id }));
  }
  // ẩn video nhỏ hơn 1 MB (thường là quảng cáo/đoạn xem trước); size = 0 nghĩa là chưa biết nên vẫn giữ
  out = out.filter((i) => !(i.type === "file" && i.size && i.size < 1048576));
  // ẩn các playlist con thuộc về một playlist chính (master)
  const children = new Set(out.flatMap((i) => i.childUrls || []));
  out = out.filter((i) => !children.has(i.url));
  // blob chỉ hiện khi tab đó không có video nào khác
  const realTabs = new Set(out.filter((i) => i.type !== "blob").map((i) => i.tabId));
  const blobSeen = new Set();
  out = out.filter((i) => {
    if (i.type !== "blob") return true;
    if (realTabs.has(i.tabId) || blobSeen.has(i.tabId)) return false;
    blobSeen.add(i.tabId);
    return true;
  });
  // ẩn luồng quá ngắn (quảng cáo / đoạn giới thiệu dưới 10 giây)
  out = out.filter((i) => !(isStream(i) && !i.live && i.duration && i.duration < 10));
  // gom các playlist HLS rời (không có master) cùng thời lượng thành MỘT video có nhiều lựa chọn chất lượng
  const groups = [];
  const merged = new Set();
  for (const it of out) {
    if (it.type !== "hls" || it.live || !it.duration || (it.variants || []).length) continue;
    const g = groups.find((x) => x.head.tabId === it.tabId && Math.abs(x.head.duration - it.duration) <= Math.max(3, x.head.duration * 0.01));
    if (g) { g.members.push(it); merged.add(it.url); } else groups.push({ head: it, members: [it] });
  }
  groups.forEach((g) => { if (g.members.length > 1) g.head._alts = g.members; });
  out = out.filter((i) => !merged.has(i.url));
  return out.sort((a, b) => (b.time || 0) - (a.time || 0));
}

function altLabel(m, i) {
  let u = m.url.split("?")[0];
  try { u = decodeURIComponent(u); } catch {}
  const h = (/(?:^|[^\d])(2160|1440|1080|720|576|480|360|240|144)p?(?:[^\d]|$)/.exec(u) || [])[1];
  return { h: h ? +h : 0, label: h ? h + "p" : "Luồng " + (i + 1) };
}

function matches(it) {
  if (kind === "video" && (isStream(it) || isTorrent(it))) return false;
  if (kind === "stream" && !isStream(it)) return false;
  if (kind === "torrent" && !isTorrent(it)) return false;
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const hay = [displayName(it), magnetName(it.url), nameOf(it.url), hostOf(it.url), it.url, tagOf(it), pageUrlOf(it)].join(" ").toLowerCase();
  return q.split(/\s+/).every((w) => hay.includes(w));
}

const dlUrlOf = (it) => (it.type === "blob" ? pageUrlOf(it) : it.url);

function doDownload(it) {
  const q = fmtSel[it.url] || formatOptions(it)[0].value;
  const page = pageUrlOf(it);
  const title = renames()[it.url] || (isTorrent(it) ? magnetName(it.url) || titleOf(it) : titleOf(it));
  if (isTorrent(it)) {
    return hostOk() ? startDownload(it.url, it.referer || page, title, title, "torrent", "best", "") : copy(it.url);
  }
  if (q.startsWith("alt:") && it._alts && it._alts[+q.slice(4)]) {
    const m = it._alts[+q.slice(4)];
    return hostOk() ? startDownload(m.url, m.referer || page, title, title, "auto", "best", m.origin || it.origin || "") : copy(ytCmd(m.url, m.referer || page));
  }
  if (it.type === "blob") return startDownload(page, "", "", title, "auto", q, "");
  if (hostOk()) return startDownload(it.url, it.referer || page, title, title, it.type === "file" ? "fast" : "auto", q, it.origin || "");
  if (it.type === "file") return chrome.downloads.download({ url: it.url, saveAs: true });
  return copy(ytCmd(it.url, it.referer || page));
}

function buildCard(it) {
  const card = el("div", "card");
  card.dataset.url = it.url;
  card.dataset.dlurl = dlUrlOf(it);
  const meta = metaOf(it);

  // ảnh xem trước + thời lượng
  const th = el("div", "thumb");
  th.append(ic("film"));
  const src = meta.thumb || meta.poster;
  if (src) {
    const img = new Image();
    img.referrerPolicy = "no-referrer";
    img.onerror = () => img.remove();
    img.src = src;
    th.append(img);
  }
  const dur = durationOf(it);
  if (it.live) th.append(el("span", "dur live", "live"));
  else if (dur) th.append(el("span", "dur", fmtDur(dur)));
  else if (it.type === "file" && it.size) th.append(el("span", "dur", fmtSize(it.size).replace(" ", "")));
  if (it.type !== "blob" && !isTorrent(it)) {
    const idx = selected.indexOf(it.url);
    const s = el("button", "sel" + (idx >= 0 ? " on" : ""), idx >= 0 ? String(idx + 1) : "");
    s.title = "Chọn để gộp nhiều phần thành một file";
    s.onclick = (e) => { e.stopPropagation(); toggleSel(it.url); };
    th.append(s);
  }
  card.append(th);

  const body = el("div", "body");
  // dòng tiêu đề
  const top = el("div", "top");
  const title = el("div", "title");
  const tLabel = tagOf(it);
  const tCls = tLabel === "MAGNET" || tLabel === "TORRENT" ? "torrent" : tLabel.toLowerCase();
  title.append(el("span", "tag tag-" + tCls, tLabel), document.createTextNode(displayName(it)));
  title.title = it.url;
  top.append(title);
  const x = el("button", "x");
  x.title = "Ẩn video này khỏi danh sách";
  x.append(ic("close"));
  x.onclick = () => (it._alts || [it]).forEach((m) => send({ type: "dismiss", tabId: it.tabId, url: m.url }));
  top.append(x);
  body.append(top);

  const est = isStream(it) || it.type === "blob" ? estimateOf(it) : 0;
  const sub = [
    hostOf(dlUrlOf(it)),
    it.type === "file" ? fmtSize(it.size) : "",
    est ? `≈ ${fmtSize(est)}` : isStream(it) && !it.live ? "chưa đoán được dung lượng" : "",
    it._alts ? `${it._alts.length} chất lượng gom thành một video` : "",
  ].filter(Boolean).join(" · ");
  if (sub) body.append(el("div", "sub", sub));

  // trạng thái tải
  const dl = latestDl(dlUrlOf(it));
  if (isActive(dl)) {
    const wrap = el("div", "");
    wrap.dataset.id = dl.id;
    wrap.className = "card-in";
    const bar = el("div", "bar"); bar.append(document.createElement("i"));
    const row = el("div", "prow");
    row.append(el("span", "txt"));
    const c = el("button", "btn", "Huỷ"); c.onclick = () => send({ type: "cancel", id: dl.id });
    const x = el("button", "btn", "✕"); x.title = "Xoá thẻ này"; x.onclick = () => send({ type: "removeDl", id: dl.id });
    row.append(c, x);
    wrap.append(bar, row);
    card.dataset.id = dl.id;
    body.append(wrap);
    card.append(body);
    return card;
  }
  if (dl && dl.status === "done") {
    const row = el("div", "prow");
    row.append(el("span", "ok-txt", "✓ Đã tải xong"));
    const o = el("button", "btn primary", "Mở thư mục"); o.onclick = () => send({ type: "open", path: dl.filename });
    row.append(o);
    body.append(row);
    if (dl.warning) body.append(el("div", "warn-box", "⚠ " + dl.warning));
  } else if (dl && dl.status === "error") {
    body.append(el("div", "err-txt", friendlyError(dl.error)));
  }

  // hàng thao tác: ✎  [định dạng]  [Tải xuống ⌄]
  const acts = el("div", "acts");
  const pen = el("button", "sq"); pen.title = "Đổi tên file"; pen.append(ic("pencil"));
  pen.onclick = () => startRename(it, title);
  acts.append(pen);

  const sel = el("select", "fmt");
  formatOptions(it).forEach((o) => { const op = el("option", "", o.label); op.value = o.value; sel.append(op); });
  if (fmtSel[it.url]) sel.value = fmtSel[it.url];
  sel.onchange = () => { fmtSel[it.url] = sel.value; };
  acts.append(sel);

  const split = el("div", "split");
  const main = el("button", "main");
  const label = dl && dl.status === "done" ? "Tải lại" : dl && dl.status === "error" ? "Thử lại" : hostOk() || it.type === "file" ? "Tải xuống" : "Copy lệnh";
  main.append(ic("download"), document.createTextNode(label));
  main.onclick = () => doDownload(it);
  const more = el("button", "more");
  more.append(ic("chevron"));
  more.onclick = (e) => {
    e.stopPropagation();
    const entries = [];
    if (it.type === "hls") {
      entries.push({
        label: "Tải trong trình duyệt (ít RAM, .ts)",
        fn: () => {
          const targetUrl = (fmtSel[it.url] || "").startsWith("alt:") && it._alts
            ? (it._alts[+fmtSel[it.url].slice(4)]?.url || it.url)
            : it.url;
          const u = chrome.runtime.getURL(
            "browser_dl.html?url=" + encodeURIComponent(targetUrl) + "&title=" + encodeURIComponent(displayName(it))
          );
          chrome.tabs.create({ url: u });
        },
      });
    }
    if (it.type !== "blob") entries.push({ label: "Sao chép link video", fn: () => copy(it.url) });
    entries.push({ label: "Sao chép lệnh yt-dlp", fn: () => copy(it.type === "blob" ? `yt-dlp "${pageUrlOf(it)}"` : ytCmd(it.url, it.referer || pageUrlOf(it))) });
    if (pageUrlOf(it)) entries.push({ label: "Mở trang chứa video", fn: () => chrome.tabs.create({ url: pageUrlOf(it) }) });
    openMenu(more, entries);
  };
  split.append(main, more);
  acts.append(split);
  body.append(acts);
  card.append(body);
  return card;
}

function toggleSel(url) {
  const i = selected.indexOf(url);
  if (i >= 0) selected.splice(i, 1); else selected.push(url);
  lastItemsSig = "";
  renderItems();
  renderMergeBar();
}

function resolveDownload(it) {
  const q = fmtSel[it.url] || formatOptions(it)[0].value;
  const page = pageUrlOf(it);
  if (q.startsWith("alt:") && it._alts && it._alts[+q.slice(4)]) {
    const m = it._alts[+q.slice(4)];
    return { url: m.url, referer: m.referer || page, quality: "best", engine: "auto" };
  }
  return { url: it.url, referer: it.referer || page, quality: q, engine: it.type === "file" ? "fast" : "auto" };
}

function renderMergeBar() {
  const byUrl = new Map(allItems().map((i) => [i.url, i]));
  selected = selected.filter((u) => byUrl.has(u));
  const bar = $("#mergebar");
  bar.hidden = !selected.length || view !== "main";
  if (bar.hidden) { $("#mname").dataset.touched = ""; return; }
  $("#mcount").textContent = `Đã chọn ${selected.length}`;
  const btn = $("#mbtn");
  btn.disabled = selected.length < 2;
  btn.textContent = selected.length < 2 ? "Chọn thêm ≥1 video" : `Gộp ${selected.length} phần thành 1 file`;
  const inp = $("#mname");
  if (!inp.dataset.touched) inp.value = titleOf(byUrl.get(selected[0]));
}

function startRename(it, titleEl) {
  editing = true;
  const input = el("input", "rename");
  input.value = displayName(it);
  const done = (save) => {
    if (!editing) return;
    editing = false;
    if (save) {
      const v = input.value.trim().replace(/[\\/:*?"<>|]/g, " ");
      const r = { ...renames() };
      if (v && v !== titleOf(it)) r[it.url] = v; else delete r[it.url];
      snap.renames = r;
      chrome.storage.session.set({ renames: r });
    }
    lastItemsSig = "";
    renderItems();
  };
  input.onkeydown = (e) => { if (e.key === "Enter") done(true); if (e.key === "Escape") done(false); };
  input.onblur = () => done(true);
  titleEl.replaceWith(input);
  input.focus();
  input.select();
}

function renderItems() {
  if (editing) return;
  const all = allItems();
  const vis = all.filter(matches);
  const cnt = $("#count");
  cnt.hidden = !all.length;
  cnt.textContent = all.length;

  $("#toolbar").hidden = !(FULL || all.length >= 4 || query);

  const sig = JSON.stringify([
    hostOk(), query, kind, renames(), selected,
    vis.map((i) => {
      const d = latestDl(dlUrlOf(i)) || {};
      const m = metaOf(i);
      return [i.url, i.duration, i.live, i.estSize, i.sizeFactor, (i.variants || []).length, (i._alts || []).map((m) => m.url), !!(m.thumb || m.poster), m.duration && 1, pageTitleOf(i), d.status, d.id, d.warning || ""];
    }),
  ]);
  if (sig !== lastItemsSig) {
    lastItemsSig = sig;
    const list = $("#list");
    list.innerHTML = "";
    if (!all.length) {
      list.append(el("div", "empty", FULL ? "Chưa phát hiện video nào. Hãy bấm phát video ở một tab khác rồi quay lại đây." : "Chưa phát hiện video nào.\nHãy bấm phát video trên trang rồi mở lại."));
      list.firstChild.style.whiteSpace = "pre-line";
    } else if (!vis.length) {
      list.append(el("div", "empty", "Không có video nào khớp tìm kiếm."));
    } else {
      vis.forEach((it) => list.append(buildCard(it)));
    }
  }
  updateDlProgress($("#list"));

  // tải xuống không gắn với thẻ nào (vd: tải cả trang, dán link) -> hiện ở dải trên cùng
  const shown = new Set(vis.map(dlUrlOf));
  const extra = Object.values(downloads()).filter((d) => isActive(d) && !shown.has(d.url)).sort((a, b) => b.startedAt - a.startedAt);
  const ssig = JSON.stringify(extra.map((d) => d.id));
  const strip = $("#strip");
  if (ssig !== lastStripSig) {
    lastStripSig = ssig;
    strip.innerHTML = "";
    extra.forEach((d) => strip.append(buildDlCard(d)));
  }
  updateDlProgress(strip);
}

function setView(v) {
  view = view === v && v !== "main" ? "main" : v;
  for (const n of ["main", "history", "settings", "help"]) $("#v-" + n).hidden = n !== view;
  $("#bSettings").classList.toggle("on", view === "settings");
  $("#bHistory").classList.toggle("on", view === "history");
  $("#bHelp").classList.toggle("on", view === "help");
  lastDlSig = "";
  render();
}

function render() {
  renderNotice();
  if (view === "settings") renderHostLine();
  if (view === "history") renderHistory();
  if (view === "main") { renderItems(); renderMergeBar(); }
}

/* ---------- khởi động ---------- */
async function refreshTabs() {
  const all = await chrome.tabs.query({});
  tabsInfo = Object.fromEntries(all.map((t) => [t.id, { title: t.title, url: t.url }]));
}

async function init() {
  const ver = chrome.runtime.getManifest().version;
  const verEl = $("#extver");
  if (verEl) verEl.textContent = "v" + ver;
  if (FULL) {
    document.title = `Video Detector v${ver} — Trình quản lý`;
    $("#bFull").hidden = true;
    $("#bSide").hidden = true;
    $("#addbar").hidden = false;
    await refreshTabs();
    chrome.tabs.onUpdated.addListener((id, info, t) => { tabsInfo[id] = { title: t.title, url: t.url }; lastItemsSig = ""; render(); });
  } else {
    [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (SIDE) {
      $("#bSide").hidden = true;
      chrome.tabs.onActivated.addListener(async ({ tabId }) => {
        try {
          tab = await chrome.tabs.get(tabId);
          lastItemsSig = "";
          render();
        } catch {}
      });
      chrome.tabs.onUpdated.addListener((id, info, t) => {
        if (tab && id === tab.id) { tab = t; lastItemsSig = ""; render(); }
      });
    }
  }
  const saved = await chrome.storage.local.get(["cookies", "connections"]);
  settings = { ...settings, ...saved };
  $("#conns").value = String(settings.connections);
  $("#cookies").checked = !!settings.cookies;

  snap = await chrome.storage.session.get(null);
  send({ type: "ping" });
  render();

  chrome.storage.onChanged.addListener((ch, area) => {
    if (area !== "session") return;
    for (const [k, v] of Object.entries(ch)) {
      if (v.newValue === undefined) delete snap[k]; else snap[k] = v.newValue;
    }
    render();
  });
}

/* ---------- sự kiện ---------- */
$("#q").addEventListener("input", (e) => { query = e.target.value; renderItems(); });
$("#chips").addEventListener("click", (e) => {
  const b = e.target.closest(".chip");
  if (!b) return;
  kind = b.dataset.k;
  document.querySelectorAll(".chip").forEach((c) => c.classList.toggle("on", c === b));
  renderItems();
});
document.querySelectorAll("[data-back]").forEach((b) => (b.onclick = () => setView("main")));
$("#bSettings").onclick = () => setView("settings");
$("#bHistory").onclick = () => setView("history");
$("#bHelp").onclick = () => setView("help");
$("#bFolder").onclick = () => {
  const d = host() && host().dir;
  if (hostOk() && d) send({ type: "open", path: d });
  else alert("Cần cài trình hỗ trợ trước (xem hướng dẫn trong README).");
};
$("#bTrash").onclick = () => {
  if (FULL) Object.keys(snap).filter((k) => k.startsWith("tab_")).forEach((k) => send({ type: "clear", tabId: Number(k.slice(4)) }));
  else if (tab) send({ type: "clear", tabId: tab.id });
  lastItemsSig = "";
};
$("#clearHist").onclick = () => { send({ type: "clearDone" }); lastDlSig = ""; };
$("#bSide").onclick = () => {
  if (tab && tab.windowId) {
    send({ type: "openSidePanel", windowId: tab.windowId });
    window.close();
  }
};
$("#bFull").onclick = () => { chrome.tabs.create({ url: chrome.runtime.getURL("popup.html?full=1") }); window.close(); };
$("#conns").onchange = (e) => { settings.connections = e.target.value; chrome.storage.local.set({ connections: settings.connections }); };
$("#cookies").onchange = (e) => { settings.cookies = e.target.checked; chrome.storage.local.set({ cookies: settings.cookies }); };
$("#mname").addEventListener("input", (e) => { e.target.dataset.touched = "1"; });
$("#mclear").onclick = () => { selected = []; lastItemsSig = ""; render(); };
$("#mbtn").onclick = () => {
  const by = new Map(allItems().map((i) => [i.url, i]));
  const parts = selected.map((u) => by.get(u)).filter(Boolean).map(resolveDownload).map((r) => ({ url: r.url, referer: r.referer, quality: r.quality, engine: r.engine }));
  if (parts.length < 2) return;
  if (!hostOk()) { alert("Cần cài trình hỗ trợ trước (xem dòng thông báo ở đầu trang)."); return; }
  const name = $("#mname").value.trim().replace(/[\\/:*?"<>|]/g, " ") || "Video gop";
  send({ type: "merge", parts, title: name, name: `Gộp ${parts.length} phần: ${name}`, cookies: settings.cookies, connections: parseInt(settings.connections, 10) || 4 });
  selected = []; $("#mname").dataset.touched = ""; lastItemsSig = ""; render();
};
setInterval(() => { updateDlProgress($("#list")); updateDlProgress($("#strip")); updateDlProgress($("#dls")); }, 5000);
$("#page").onclick = (e) => {
  if (!tab) return;
  if (hostOk()) { startDownload(tab.url, "", "", tab.title, "auto", $("#pq").value); setView("main"); }
  else copy(`yt-dlp "${tab.url}"`, e.currentTarget);
};
function addUrl() {
  const u = $("#addurl").value.trim();
  const isMagnet = /^magnet:\?xt=/i.test(u);
  if (!isMagnet && !/^https?:\/\//i.test(u)) { $("#addurl").focus(); return; }
  if (!hostOk()) { alert("Cần cài trình hỗ trợ trước (xem dòng thông báo ở đầu trang)."); return; }
  const isTorrent = isMagnet || /\.torrent(\?|#|$)/i.test(u);
  if (isTorrent) {
    startDownload(u, "", magnetName(u) || "", magnetName(u) || nameOf(u), "torrent", "best", "");
  } else {
    const isFile = /\.(mp4|webm|mkv|mov|flv|m4v|avi|ts|wmv|3gp)(\?|#|$)/i.test(u);
    startDownload(u, "", "", "", isFile ? "fast" : "auto", "best", "");
  }
  $("#addurl").value = "";
}
$("#addbtn").onclick = addUrl;
$("#addurl").addEventListener("keydown", (e) => { if (e.key === "Enter") addUrl(); });

/* ---------- Buy Me a Coffee (PayPal / MoMo) ---------- */
// Lưu email PayPal / link PayPal.Me dạng Base64 để tránh bot quét chữ thường trực tiếp.
// PayPal không hỗ trợ đường dẫn /donate/ cho tài khoản Việt Nam, nên ưu tiên PayPal.Me nếu có.
const DONATE_B64 = {
  paypal_email: "dGhhbmhob2FuZzI2MTExOTg4QGdtYWlsLmNvbQ==",
  paypal_me: "",
};
function decodeB64(b64) {
  if (!b64) return "";
  try { return atob(b64.trim()); } catch { return ""; }
}
function decodeDonateUrl(b64) {
  try {
    const parsed = new URL(decodeB64(b64));
    return parsed.protocol === "https:" ? parsed.href : "";
  } catch { return ""; }
}
const bDonate = $("#bDonate");
const donatePopover = $("#donatePopover");
bDonate.onclick = (e) => {
  e.stopPropagation();
  donatePopover.hidden = !donatePopover.hidden;
  if (donatePopover.hidden) $("#donatePanel").hidden = true;
};
document.addEventListener("click", (e) => {
  if (!e.target.closest("#donatePopover") && !e.target.closest("#bDonate")) {
    donatePopover.hidden = true;
  }
});
function openDonate(method) {
  const panel = $("#donatePanel");
  if (method === "paypal") {
    const meUrl = decodeDonateUrl(DONATE_B64.paypal_me);
    if (meUrl) {
      chrome.tabs.create({ url: meUrl });
      return;
    }
    const email = decodeB64(DONATE_B64.paypal_email);
    if (email) {
      copy(email);
      panel.hidden = false;
      panel.textContent = "";
      panel.append(
        el("strong", "", "PayPal: "),
        document.createTextNode(email),
        document.createElement("br"),
        document.createTextNode("✓ Đã copy email — bạn có thể gửi qua app/web PayPal.")
      );
      return;
    }
  }
  if (method === "momo") {
    panel.hidden = false;
    panel.textContent = "";
    const img = el("img", "momo-qr");
    img.src = "icons/momo-qr.jpg";
    img.alt = "MoMo VietQR";
    img.onerror = () => {
      panel.textContent = "";
      panel.append(
        el("strong", "", "MoMo: "),
        document.createTextNode("hãy lưu ảnh QR vào "),
        el("code", "", "extension/icons/momo-qr.jpg"),
        document.createTextNode(".")
      );
    };
    panel.append(img);
    return;
  }
}
$("#btnPaypal").onclick = () => openDonate("paypal");
$("#btnMomo").onclick = () => openDonate("momo");

init();
