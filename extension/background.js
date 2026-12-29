// Service worker: phát hiện video + điều phối trình tải (native host).
const HOST = "com.videodetector.host";
let detectQueue = Promise.resolve();
let stateQueue = Promise.resolve();
let port = null;
const running = new Set();

/* ---------------- Phát hiện video ---------------- */
const reqHeaders = new Map(); // requestId -> { referer, origin }
const MAX_REQ_CACHE = 500;

function rememberReqHeaders(id, ref, orig) {
  if (!ref && !orig) return;
  if (reqHeaders.size >= MAX_REQ_CACHE) {
    const first = reqHeaders.keys().next().value;
    reqHeaders.delete(first);
  }
  reqHeaders.set(id, { referer: ref || "", origin: orig || "" });
}

const SPLIT_EXT_RE = /\.(m4s|ts|cmfv|cmfa|aac|m4a|mp3|vtt|webvtt|srt|ass)(\/|$)/i;

function classify(url, contentType, contentDisposition) {
  if (/^magnet:\?xt=/i.test(url)) return "torrent";
  const clean = url.split("?")[0].split("#")[0].toLowerCase();
  const ct = (contentType || "").toLowerCase();
  const cd = (contentDisposition || "").toLowerCase();
  // Torrent / magnet
  if (/\.torrent(\/|$)/.test(clean) || ct.includes("x-bittorrent") || /filename\*?=(?:utf-8'')?"?[^;"]+\.torrent\b/.test(cd)) return "torrent";
  // Kiểm tra HLS/DASH TRƯỚC bộ lọc tên segment để không bỏ nhầm playlist dài
  if (/\.m3u8(\/|$)/.test(clean) || /[?&](?:format|type|ext)=m3u8\b/i.test(url) || ct.includes("mpegurl")) return "hls";
  if (/\.mpd(\/|$)/.test(clean) || /[?&](?:format|type|ext)=mpd\b/i.test(url) || ct.includes("dash+xml")) return "dash";
  // các mảnh nhỏ của luồng / track tách rời (chỉ hình hoặc chỉ tiếng) -> bỏ qua
  if (SPLIT_EXT_RE.test(clean)) return null;
  if (/(^|[\/_.-])(seg|segment|chunk|frag|fragment)[-_]?\d+/i.test(clean)) return null;
  if (/\.(mp4|webm|mkv|mov|flv|m4v|ogv)(\/|$)/.test(clean)) return "file";
  if (/filename\*?=(?:utf-8'')?"?[^;"]+\.(mp4|webm|mkv|mov|flv|m4v|ogv)\b/.test(cd)) return "file";
  if (ct.startsWith("video/") && !ct.includes("mp2t")) return "file";
  return null;
}
const tabKey = (id) => "tab_" + id;

const MIN_FILE_SIZE = 1024 * 1024; // bỏ qua video nhỏ hơn 1 MB
const smallSeen = new Set();

function addItem(tabId, item) {
  if (tabId < 0) return;
  if (item.type === "file" && smallSeen.has(item.url)) return;
  detectQueue = detectQueue
    .then(async () => {
      const k = tabKey(tabId);
      const data = await chrome.storage.session.get(k);
      const list = data[k] || [];
      const dup = list.find((x) => x.url === item.url);
      if (dup) {
        if (!dup.size && item.size) { dup.size = item.size; await chrome.storage.session.set({ [k]: list }); }
        return;
      }
      list.push(item);
      await chrome.storage.session.set({ [k]: list });
      chrome.action.setBadgeBackgroundColor({ tabId, color: "#d93025" });
      chrome.action.setBadgeText({ tabId, text: String(visibleCount(list)) });
      if (item.type === "hls" || item.type === "dash") enrich(tabId, item);
    })
    .catch(() => {});
}

// Số video thật sự hiển thị (không tính playlist con của một master).
function visibleCount(list) {
  const hidden = new Set(list.flatMap((i) => i.childUrls || []));
  return list.filter((i) => !hidden.has(i.url)).length;
}

function patchItem(tabId, url, patch) {
  detectQueue = detectQueue
    .then(async () => {
      const k = tabKey(tabId);
      const data = await chrome.storage.session.get(k);
      const list = data[k];
      if (!list) return;
      const it = list.find((x) => x.url === url);
      if (!it) return;
      Object.assign(it, patch);
      await chrome.storage.session.set({ [k]: list });
      chrome.action.setBadgeText({ tabId, text: String(visibleCount(list)) });
    })
    .catch(() => {});
}

/* ---- Đọc playlist để biết thời lượng / các mức chất lượng ---- */
function parseM3U8(text, baseUrl) {
  const lines = text.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  if (!lines[0] || !lines[0].startsWith("#EXTM3U")) return null;
  const abs = (u) => { try { return new URL(u, baseUrl).href; } catch { return ""; } };
  if (lines.some((l) => l.startsWith("#EXT-X-STREAM-INF"))) {
    const variants = [];
    const audio = [];
    lines.forEach((l, i) => {
      if (l.startsWith("#EXT-X-STREAM-INF")) {
        const bw = +((/AVERAGE-BANDWIDTH=(\d+)/.exec(l) || /[:,]BANDWIDTH=(\d+)/.exec(l) || [])[1] || 0);
        const res = /RESOLUTION=(\d+)x(\d+)/.exec(l);
        const next = lines.slice(i + 1).find((x) => !x.startsWith("#"));
        variants.push({ url: next ? abs(next) : "", bandwidth: bw, height: res ? +res[2] : 0 });
      } else if (l.startsWith("#EXT-X-MEDIA")) {
        const m = /URI="([^"]+)"/.exec(l);
        if (m) audio.push(abs(m[1]));
      }
    });
    return { master: true, variants, audio };
  }
  let duration = 0;
  const segments = [];
  let pending = 0;
  for (const l of lines) {
    const m = /^#EXTINF:([\d.]+)/.exec(l);
    if (m) { pending = parseFloat(m[1]); duration += pending; }
    else if (!l.startsWith("#")) { segments.push({ uri: abs(l), dur: pending }); pending = 0; }
  }
  const ended = lines.some((l) => l.startsWith("#EXT-X-ENDLIST")) || lines.some((l) => /PLAYLIST-TYPE:VOD/.test(l));
  return { master: false, duration, live: !ended, segments };
}

function parseISODuration(s) {
  const m = /^P(?:(\d+)D)?T?(?:(\d+(?:\.\d+)?)H)?(?:(\d+(?:\.\d+)?)M)?(?:(\d+(?:\.\d+)?)S)?$/.exec(s || "");
  return m ? (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0) : 0;
}

function frameCall(tabId, frameId, msg) {
  const ask = (fid) =>
    new Promise((resolve) => {
      const timer = setTimeout(() => resolve(null), 10000);
      const cb = (r) => { clearTimeout(timer); resolve(chrome.runtime.lastError || !r ? null : r); };
      try {
        if (fid >= 0) chrome.tabs.sendMessage(tabId, msg, { frameId: fid }, cb);
        else chrome.tabs.sendMessage(tabId, msg, cb);
      } catch { clearTimeout(timer); resolve(null); }
    });
  return (async () => {
    let r = await ask(Number.isInteger(frameId) ? frameId : 0);
    if (r == null && frameId) r = await ask(0);
    return r;
  })();
}

// Đo thử vài mảnh (segment) để ước tính tốc độ bit thật -> dự đoán dung lượng cả video
async function sampleBytesPerSec(tabId, frameId, segs) {
  if (!segs || segs.length < 2) return 0;
  const idx = [...new Set([0, Math.floor(segs.length / 2), Math.max(0, segs.length - 2)])];
  let bytes = 0, secs = 0;
  for (const i of idx) {
    const s = segs[i];
    if (!s || !s.dur) continue;
    let size = 0;
    const r = await frameCall(tabId, frameId, { type: "headSize", url: s.uri });
    if (r && r.ok) size = r.size;
    else {
      try {
        const h = await fetch(s.uri, { method: "HEAD", credentials: "include" });
        size = parseInt(h.headers.get("content-length") || "0", 10);
      } catch {}
    }
    if (size > 0) { bytes += size; secs += s.dur; }
  }
  return secs ? bytes / secs : 0;
}

function fetchViaFrame(tabId, frameId, url) {
  const ask = (fid) =>
    new Promise((resolve) => {
      const timer = setTimeout(() => resolve(null), 20000);
      const cb = (r) => { clearTimeout(timer); resolve(chrome.runtime.lastError || !r || !r.ok ? null : r.text); };
      try {
        if (fid >= 0) chrome.tabs.sendMessage(tabId, { type: "fetchText", url }, { frameId: fid }, cb);
        else chrome.tabs.sendMessage(tabId, { type: "fetchText", url }, cb);
      } catch { clearTimeout(timer); resolve(null); }
    });
  return (async () => {
    let t = await ask(Number.isInteger(frameId) ? frameId : 0);
    if (t == null && frameId) t = await ask(0);
    if (t == null) {
      try {
        const r = await fetch(url, { credentials: "include" });
        if (r.ok) t = (await r.text()).slice(0, 10000000);
      } catch {}
    }
    return t;
  })();
}

async function enrich(tabId, item) {
  try {
    const text = await fetchViaFrame(tabId, item.frameId, item.url);
    if (!text) return;
    const patch = {};
    if (item.type === "hls") {
      const p = parseM3U8(text, item.url);
      if (!p) return;
      if (p.master) {
        const byH = new Map();
        for (const v of p.variants) {
          const prev = byH.get(v.height);
          if (!prev || prev.bandwidth < v.bandwidth) byH.set(v.height, v);
        }
        const best = [...byH.values()].sort((a, c) => c.height - a.height || c.bandwidth - a.bandwidth);
        patch.variants = best.map((v) => ({ height: v.height, bandwidth: v.bandwidth }));
        patch.childUrls = [...p.variants.map((v) => v.url), ...p.audio].filter(Boolean);
        if (best[0] && best[0].url) {
          const t2 = await fetchViaFrame(tabId, item.frameId, best[0].url);
          const p2 = t2 && parseM3U8(t2, best[0].url);
          if (p2 && !p2.master) {
            patch.duration = p2.duration;
            patch.live = p2.live;
            const bps = await sampleBytesPerSec(tabId, item.frameId, p2.segments);
            if (bps && best[0].bandwidth) patch.sizeFactor = Math.min(1.5, Math.max(0.2, bps / (best[0].bandwidth / 8)));
          }
        }
      } else {
        patch.duration = p.duration;
        patch.live = p.live;
        const bps = await sampleBytesPerSec(tabId, item.frameId, p.segments);
        if (bps && p.duration) patch.estSize = Math.round(bps * p.duration);
      }
    } else {
      const dur = /mediaPresentationDuration="([^"]+)"/.exec(text);
      if (dur) patch.duration = parseISODuration(dur[1]);
      patch.live = /type="dynamic"/.test(text);
      const reps = [...text.matchAll(/<Representation\b[^>]*>/g)].map((m) => ({
        height: +((/height="(\d+)"/.exec(m[0]) || [])[1] || 0),
        bandwidth: +((/bandwidth="(\d+)"/.exec(m[0]) || [])[1] || 0),
      })).filter((r) => r.height);
      const byH = new Map();
      for (const r of reps) { const p = byH.get(r.height); if (!p || p.bandwidth < r.bandwidth) byH.set(r.height, r); }
      if (byH.size) patch.variants = [...byH.values()].sort((a, c) => c.height - a.height);
    }
    if (Object.keys(patch).length) patchItem(tabId, item.url, patch);
  } catch {}
}

/* ---- Thông tin chung của trang (ảnh xem trước, thời lượng) ---- */
const metaKey = (id) => "meta_" + id;
function saveMeta(tabId, m) {
  detectQueue = detectQueue
    .then(async () => {
      const k = metaKey(tabId);
      const old = (await chrome.storage.session.get(k))[k] || {};
      const score = (x) => (x.duration || 0) + (x.thumb ? 1 : 0) + (x.poster ? 0.5 : 0);
      const next = score(m) >= score(old) ? { ...old, ...m } : { ...m, ...old };
      if (!next.thumb && old.thumb) next.thumb = old.thumb;
      await chrome.storage.session.set({ [k]: next });
    })
    .catch(() => {});
}

chrome.webRequest.onBeforeSendHeaders.addListener(
  (d) => {
    const hs = d.requestHeaders || [];
    const ref = hs.find((x) => x.name.toLowerCase() === "referer")?.value || "";
    const orig = hs.find((x) => x.name.toLowerCase() === "origin")?.value || "";
    rememberReqHeaders(d.requestId, ref, orig);
  },
  { urls: ["<all_urls>"] },
  ["requestHeaders", "extraHeaders"]
);
chrome.webRequest.onCompleted.addListener((d) => reqHeaders.delete(d.requestId), { urls: ["<all_urls>"] });
chrome.webRequest.onErrorOccurred.addListener((d) => reqHeaders.delete(d.requestId), { urls: ["<all_urls>"] });

chrome.webRequest.onHeadersReceived.addListener(
  (d) => {
    const h = (n) => (d.responseHeaders || []).find((x) => x.name.toLowerCase() === n)?.value;
    const type = classify(d.url, h("content-type"), h("content-disposition"));
    if (!type) return;
    let size = parseInt(h("content-length") || "0", 10);
    const total = /\/(\d+)\s*$/.exec(h("content-range") || ""); // "bytes 0-99999/12345678"
    if (total) size = parseInt(total[1], 10);
    if (type === "file" && size && size < MIN_FILE_SIZE) {
      smallSeen.add(d.url);
      patchItem(d.tabId, d.url, { size });
      return;
    }
    const cached = reqHeaders.get(d.requestId);
    const referer = (cached && cached.referer) || d.documentUrl || (d.initiator ? d.initiator + "/" : "");
    const origin = (cached && cached.origin) || "";
    addItem(d.tabId, { url: d.url, type, size, referer, origin, frameId: d.frameId, time: Date.now() });
  },
  { urls: ["<all_urls>"] },
  ["responseHeaders"]
);

chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (info.status === "loading" && info.url) {
    chrome.storage.session.remove([tabKey(tabId), metaKey(tabId)]);
    chrome.action.setBadgeText({ tabId, text: "" });
  }
});
chrome.tabs.onRemoved.addListener((tabId) => chrome.storage.session.remove([tabKey(tabId), metaKey(tabId)]));

/* ---------------- Trình tải (native host) ---------------- */
function patchDl(id, patch) {
  stateQueue = stateQueue
    .then(async () => {
      const { downloads = {} } = await chrome.storage.session.get("downloads");
      downloads[id] = { ...(downloads[id] || { id }), ...patch, updatedAt: Date.now() };
      await chrome.storage.session.set({ downloads });
    })
    .catch(() => {});
  return stateQueue;
}
function setHost(h) {
  return chrome.storage.session.set({ host: h });
}

async function collectCookies(urls) {
  const seen = new Map();
  for (const u of urls) {
    if (!u || !/^https?:/i.test(u)) continue;
    try {
      for (const c of await chrome.cookies.getAll({ url: u })) {
        seen.set(c.domain + "|" + c.path + "|" + c.name, {
          domain: c.domain, path: c.path, secure: c.secure, httpOnly: c.httpOnly,
          hostOnly: c.hostOnly, expirationDate: c.expirationDate || 0, name: c.name, value: c.value,
        });
      }
    } catch {}
  }
  return [...seen.values()];
}

function baseName(p) {
  return String(p || "").split(/[\\/]/).pop();
}
function notify(id, title, message) {
  try {
    chrome.notifications.create(id, { type: "basic", iconUrl: "icons/128.png", title, message, priority: 1 }, () => void chrome.runtime.lastError);
  } catch {}
}
chrome.notifications.onClicked.addListener(async (nid) => {
  chrome.notifications.clear(nid);
  if (!nid.startsWith("dl-")) return;
  const { downloads = {} } = await chrome.storage.session.get("downloads");
  const d = downloads[nid.slice(3)];
  if (d && d.filename && post({ action: "open", path: d.filename })) setTimeout(maybeIdle, 3000);
});

function maybeIdle() {
  if (running.size === 0 && port) {
    const p = port;
    port = null;
    try { p.disconnect(); } catch {}
  }
}

const dead = new Set(); // các lượt tải người dùng đã huỷ/xoá: bỏ qua mọi tin nhắn muộn từ trình tải
function stopDl(id) {
  dead.add(id);
  running.delete(id);
  post({ action: "cancel", id });
  // trình tải không phản hồi thì đóng hẳn nó (nếu không còn việc khác)
  setTimeout(() => { if (running.size === 0) maybeIdle(); }, 12000);
}

function onHost(msg) {
  if (msg.id && dead.has(msg.id)) { if (msg.event === "cancelled") maybeIdle(); return; }
  switch (msg.event) {
    case "pong":
      setHost({ ok: true, ytdlp: msg.ytdlp, ffmpeg: msg.ffmpeg, aria2: !!msg.aria2, dir: msg.dir, log: msg.log, version: msg.version, path: msg.path });
      maybeIdle();
      break;
    case "progress":
      patchDl(msg.id, { status: "downloading", percent: msg.percent, text: msg.text || "" });
      break;
    case "done":
      running.delete(msg.id);
      patchDl(msg.id, { status: "done", percent: 100, text: "", filename: msg.filename, warning: msg.warning || "" });
      notify("dl-" + msg.id, "Đã tải xong ✓", baseName(msg.filename) + "\nBấm để mở thư mục chứa file.");
      maybeIdle();
      break;
    case "error":
      running.delete(msg.id);
      patchDl(msg.id, { status: "error", error: msg.error || msg.message });
      notify("err-" + msg.id, "Tải không thành công", "Mở Video Detector để xem chi tiết.");
      maybeIdle();
      break;
    case "cancelled":
      running.delete(msg.id);
      patchDl(msg.id, { status: "cancelled" });
      maybeIdle();
      break;
    case "updated":
      chrome.storage.session.get("host").then(({ host }) =>
        setHost({ ...(host || { ok: true }), ytdlp: msg.version || host?.ytdlp, updating: false, updateMsg: msg.ok ? "Đã cập nhật yt-dlp" : "Cập nhật lỗi: " + msg.message })
      );
      maybeIdle();
      break;
  }
}

function connect() {
  if (port) return port;
  port = chrome.runtime.connectNative(HOST);
  port.onMessage.addListener(onHost);
  port.onDisconnect.addListener(() => {
    const err = chrome.runtime.lastError?.message || "";
    port = null;
    const missing = /not found|forbidden/i.test(err);
    setHost({ ok: false, missing, error: err });
    for (const id of running) patchDl(id, { status: "error", error: err || "Mất kết nối với trình tải." });
    running.clear();
  });
  return port;
}

function post(m) {
  try {
    connect().postMessage(m);
    return true;
  } catch {
    return false;
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  switch (msg.type) {
    case "found": {
      if (!sender.tab) break;
      const clean = String(msg.url || "").split("?")[0].split("#")[0].toLowerCase();
      if (msg.kind !== "blob" && SPLIT_EXT_RE.test(clean)) break;
      addItem(sender.tab.id, { url: msg.url, type: msg.kind, size: 0, referer: sender.url || "", origin: msg.origin || "", frameId: sender.frameId, time: Date.now() });
      break;
    }
    case "meta":
      if (sender.tab) saveMeta(sender.tab.id, { thumb: msg.thumb || "", poster: msg.poster || "", duration: msg.duration || 0, src: msg.src || "" });
      break;
    case "dismiss":
      detectQueue = detectQueue.then(async () => {
        const k = tabKey(msg.tabId);
        const list = ((await chrome.storage.session.get(k))[k] || []).filter((x) => x.url !== msg.url);
        await chrome.storage.session.set({ [k]: list });
        chrome.action.setBadgeText({ tabId: msg.tabId, text: list.length ? String(visibleCount(list)) : "" });
      }).catch(() => {});
      break;
    case "ping":
      chrome.storage.session.remove("host").then(() => post({ action: "ping" }));
      break;
    case "openSidePanel":
      if (chrome.sidePanel && msg.windowId) {
        chrome.sidePanel.open({ windowId: msg.windowId }).catch(() => {});
      }
      break;
    case "download": {
      (async () => {
        const id = crypto.randomUUID();
        running.add(id);
        await patchDl(id, { id, url: msg.url, name: msg.name || "", status: "starting", percent: 0, text: "Đang bắt đầu...", startedAt: Date.now() });
        const cookieList = msg.cookies ? await collectCookies([msg.url, msg.referer]) : [];
        const ok = post({
          action: "download",
          id,
          url: msg.url,
          referer: msg.referer,
          origin: msg.origin || "",
          title: msg.title,
          quality: msg.quality,
          engine: msg.engine,
          connections: msg.connections,
          cookieList,
          userAgent: navigator.userAgent,
        });
        if (!ok) {
          running.delete(id);
          patchDl(id, { status: "error", error: "Không kết nối được trình tải." });
        }
        sendResponse({ id });
      })();
      return true;
    }
    case "merge": {
      (async () => {
        const id = crypto.randomUUID();
        running.add(id);
        await patchDl(id, { id, url: "merge:" + id, name: msg.name || "Gộp video", status: "starting", percent: 0, text: "Đang bắt đầu...", startedAt: Date.now() });
        const cookieList = msg.cookies ? await collectCookies(msg.parts.flatMap((p) => [p.url, p.referer])) : [];
        const ok = post({
          action: "merge",
          id,
          parts: msg.parts,
          title: msg.title,
          referer: (msg.parts[0] || {}).referer,
          origin: (msg.parts[0] || {}).origin || "",
          connections: msg.connections,
          cookieList,
          userAgent: navigator.userAgent,
        });
        if (!ok) {
          running.delete(id);
          patchDl(id, { status: "error", error: "Không kết nối được trình tải." });
        }
        sendResponse({ id });
      })();
      return true;
    }
    case "cancel":
      stopDl(msg.id);
      patchDl(msg.id, { status: "cancelled", text: "", percent: null });
      break;
    case "removeDl":
      stopDl(msg.id);
      stateQueue = stateQueue.then(async () => {
        const { downloads = {} } = await chrome.storage.session.get("downloads");
        delete downloads[msg.id];
        await chrome.storage.session.set({ downloads });
      }).catch(() => {});
      break;
    case "open":
      post({ action: "open", path: msg.path });
      setTimeout(maybeIdle, 3000);
      break;
    case "update":
      chrome.storage.session.get("host").then(({ host }) => setHost({ ...(host || { ok: true }), updating: true, updateMsg: "Đang cập nhật yt-dlp..." }));
      post({ action: "update" });
      break;
    case "clearDone":
      chrome.storage.session.get("downloads").then(({ downloads = {} }) => {
        for (const [id, d] of Object.entries(downloads)) if (!["starting", "downloading"].includes(d.status)) delete downloads[id];
        chrome.storage.session.set({ downloads });
      });
      break;
    case "clear":
      chrome.storage.session.remove([tabKey(msg.tabId), metaKey(msg.tabId)]).then(() => {
        chrome.action.setBadgeText({ tabId: msg.tabId, text: "" });
        sendResponse(true);
      });
      return true;
  }
});

// Service worker vừa khởi động lại: các lượt tải đang dang dở không còn được theo dõi nữa
chrome.storage.session.get("downloads").then(({ downloads = {} }) => {
  let changed = false;
  for (const d of Object.values(downloads)) {
    if ((d.status === "starting" || d.status === "downloading") && !running.has(d.id)) {
      d.status = "error";
      d.error = "Tiến trình tải bị ngắt giữa chừng (trình duyệt đã dừng tiến trình nền). Hãy kiểm tra thư mục tải về trước, nếu chưa có file thì tải lại.";
      changed = true;
    }
  }
  if (changed) chrome.storage.session.set({ downloads });
});

/* ---------------- Side Panel, Menu chuột phải & Phím tắt ---------------- */
function setupContextMenus() {
  if (!chrome.contextMenus) return;
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: "vd-open-side",
      title: "Mở Video Detector (Side Panel)",
      contexts: ["page", "video", "link"],
    });
    chrome.contextMenus.create({
      id: "vd-download-target",
      title: "Tải video này bằng Video Detector",
      contexts: ["video", "link", "page"],
    });
  });
}

chrome.runtime.onInstalled.addListener(setupContextMenus);
chrome.runtime.onStartup.addListener(setupContextMenus);

chrome.contextMenus?.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId === "vd-open-side") {
    if (chrome.sidePanel && tab?.windowId) {
      chrome.sidePanel.open({ windowId: tab.windowId }).catch(() => {});
    }
    return;
  }
  if (info.menuItemId === "vd-download-target") {
    const url = info.srcUrl || info.linkUrl || info.pageUrl || tab?.url || "";
    if (!url || !/^https?:/i.test(url)) return;
    const saved = await chrome.storage.local.get(["cookies", "connections"]);
    const id = crypto.randomUUID();
    running.add(id);
    await patchDl(id, { id, url, name: tab?.title || "", status: "starting", percent: 0, text: "Đang bắt đầu...", startedAt: Date.now() });
    const cookieList = saved.cookies !== false ? await collectCookies([url, tab?.url]) : [];
    const ok = post({
      action: "download",
      id,
      url,
      referer: tab?.url || "",
      title: tab?.title || "",
      quality: "best",
      engine: "auto",
      connections: parseInt(saved.connections, 10) || 4,
      cookieList,
      userAgent: navigator.userAgent,
    });
    if (!ok) {
      running.delete(id);
      patchDl(id, { status: "error", error: "Không kết nối được trình tải." });
    }
  }
});

chrome.commands?.onCommand.addListener(async (command) => {
  if (command === "open-side-panel" && chrome.sidePanel) {
    const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (active?.windowId) chrome.sidePanel.open({ windowId: active.windowId }).catch(() => {});
  }
});
