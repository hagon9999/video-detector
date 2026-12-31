const $ = (s) => document.querySelector(s);

const t = (key, subs) => {
  try {
    const msg = chrome.i18n.getMessage(key, subs);
    if (msg) return msg;
  } catch {}
  return key;
};
function applyI18n() {
  document.documentElement.lang = t("htmlLang") || "en";
  document.title = t("bdlPageTitle");
  document.querySelectorAll("[data-i18n]").forEach((n) => { n.textContent = t(n.dataset.i18n); });
  document.querySelectorAll("[data-i18n-html]").forEach((n) => { n.innerHTML = t(n.dataset.i18nHtml); });
}
applyI18n();

const params = new URLSearchParams(location.search);
const playlistUrl = params.get("url") || "";
const rawTitle = params.get("title") || "video";
const safeTitle = rawTitle.replace(/[\\/:*?"<>|]/g, " ").replace(/\s+/g, " ").trim().slice(0, 120) || "video";

$("#vtitle").textContent = safeTitle;
$("#vurl").textContent = playlistUrl;

let mediaVariants = []; // [{ label, url }]
let controller = null;

function fmtBytes(n) {
  if (!n) return "0 B";
  if (n >= 1073741824) return (n / 1073741824).toFixed(2) + " GB";
  if (n >= 1048576) return (n / 1048576).toFixed(1) + " MB";
  return Math.max(1, Math.round(n / 1024)) + " KB";
}
function fmtEta(s) {
  if (!isFinite(s) || s < 0) return "";
  s = Math.round(s);
  if (s < 60) return `${s}s`;
  if (s < 3600) return t("etaMin", [String(Math.floor(s / 60)), String(s % 60).padStart(2, "0")]);
  return t("etaHour", [String(Math.floor(s / 3600)), String(Math.floor((s % 3600) / 60)).padStart(2, "0")]);
}
function setMsg(text, cls) {
  const el = $("#msg");
  el.className = "note" + (cls ? " " + cls : "");
  el.textContent = text;
}

function parseM3U8(text, baseUrl) {
  const lines = text.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  if (!lines[0] || !lines[0].startsWith("#EXTM3U")) {
    throw new Error(t("bdlNotM3u8"));
  }
  const abs = (u) => {
    try { return new URL(u, baseUrl).href; } catch { return ""; }
  };

  if (lines.some((l) => l.startsWith("#EXT-X-STREAM-INF"))) {
    const variants = [];
    lines.forEach((l, i) => {
      if (!l.startsWith("#EXT-X-STREAM-INF")) return;
      const bw = +((/AVERAGE-BANDWIDTH=(\d+)/.exec(l) || /[:,]BANDWIDTH=(\d+)/.exec(l) || [])[1] || 0);
      const res = /RESOLUTION=(\d+)x(\d+)/.exec(l);
      const next = lines.slice(i + 1).find((x) => !x.startsWith("#"));
      if (next) {
        variants.push({
          url: abs(next),
          height: res ? +res[2] : 0,
          bandwidth: bw,
        });
      }
    });
    return { master: true, variants };
  }

  let encrypted = false;
  let encMethod = "";
  const segments = [];
  for (const l of lines) {
    if (l.startsWith("#EXT-X-KEY")) {
      const m = /METHOD=([^,\s]+)/i.exec(l);
      if (m && m[1].toUpperCase() !== "NONE") {
        encrypted = true;
        encMethod = m[1].toUpperCase();
      }
    } else if (l.startsWith("#EXT-X-MAP:")) {
      const m = /URI="([^"]+)"/.exec(l);
      if (m) segments.push(abs(m[1]));
    } else if (!l.startsWith("#")) {
      const u = abs(l);
      if (u) segments.push(u);
    }
  }
  const ended = lines.some((l) => l.startsWith("#EXT-X-ENDLIST")) || lines.some((l) => /PLAYLIST-TYPE:VOD/i.test(l));
  return { master: false, segments, encrypted, encMethod, live: !ended };
}

async function fetchText(url, signal) {
  const res = await fetch(url, { credentials: "include", signal });
  if (!res.ok) throw new Error(t("bdlHttpErr", [String(res.status)]));
  return res.text();
}

async function loadManifest() {
  if (!playlistUrl) {
    setMsg(t("bdlMissingUrl"), "err");
    return;
  }
  if (!window.showSaveFilePicker) {
    setMsg(t("bdlNoFsApi"), "err");
    return;
  }
  try {
    const text = await fetchText(playlistUrl);
    const parsed = parseM3U8(text, playlistUrl);
    if (parsed.master) {
      if (!parsed.variants.length) throw new Error(t("bdlNoVariants"));
      const byH = new Map();
      for (const v of parsed.variants) {
        const key = v.height || v.bandwidth;
        const prev = byH.get(key);
        if (!prev || prev.bandwidth < v.bandwidth) byH.set(key, v);
      }
      mediaVariants = [...byH.values()]
        .sort((a, b) => b.height - a.height || b.bandwidth - a.bandwidth)
        .map((v, i) => ({
          url: v.url,
          label: v.height ? `${v.height}p (${Math.round(v.bandwidth / 1000)} kbps)` : t("streamLabel", [String(i + 1)]),
        }));
      const sel = $("#qsel");
      sel.innerHTML = "";
      mediaVariants.forEach((v, i) => {
        const op = document.createElement("option");
        op.value = String(i);
        op.textContent = v.label;
        sel.append(op);
      });
      $("#qrow").hidden = false;
    } else {
      mediaVariants = [{ url: playlistUrl, label: t("bdlOriginal") }];
    }
    $("#startBtn").disabled = false;
  } catch (err) {
    setMsg(t("bdlReadErr", [err.message || err]), "err");
  }
}

async function downloadHlsToDisk(segmentUrls, suggestedName, opts = {}) {
  const { concurrency = 3, maxBuffer = 6, signal, onProgress = () => {} } = opts;

  const fileHandle = await window.showSaveFilePicker({
    suggestedName: suggestedName.endsWith(".ts") ? suggestedName : suggestedName + ".ts",
    types: [{ description: "MPEG-TS Video", accept: { "video/mp2t": [".ts"] } }],
  });
  const writable = await fileHandle.createWritable();

  const buffer = new Map(); // index -> Uint8Array (chỉ giữ tối đa maxBuffer mảnh)
  let nextFetch = 0;
  let nextWrite = 0;
  let totalBytes = 0;
  let failed = null;
  let writing = false;
  const startedAt = Date.now();

  async function flushInOrder() {
    if (writing) return;
    writing = true;
    try {
      while (buffer.has(nextWrite)) {
        const chunk = buffer.get(nextWrite);
        buffer.delete(nextWrite); // giải phóng RAM ngay sau khi ghi
        await writable.write(chunk);
        totalBytes += chunk.byteLength;
        nextWrite++;
        const elapsed = Math.max(0.1, (Date.now() - startedAt) / 1000);
        const speed = totalBytes / elapsed;
        const remainSegs = segmentUrls.length - nextWrite;
        const avgSeg = totalBytes / Math.max(1, nextWrite);
        const eta = speed > 0 ? (remainSegs * avgSeg) / speed : 0;
        onProgress({ done: nextWrite, total: segmentUrls.length, bytes: totalBytes, speed, eta, buffered: buffer.size });
      }
    } finally {
      writing = false;
    }
  }

  async function fetchWithRetry(url, retries = 3) {
    for (let i = 0; i <= retries; i++) {
      try {
        const res = await fetch(url, { credentials: "include", signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return new Uint8Array(await res.arrayBuffer());
      } catch (err) {
        if (signal?.aborted || i === retries) throw err;
        await new Promise((r) => setTimeout(r, 800 * (i + 1)));
      }
    }
  }

  async function worker() {
    while (!failed && !signal?.aborted) {
      if (buffer.size >= maxBuffer) {
        await new Promise((r) => setTimeout(r, 100));
        continue;
      }
      const idx = nextFetch++;
      if (idx >= segmentUrls.length) break;
      try {
        const bytes = await fetchWithRetry(segmentUrls[idx]);
        buffer.set(idx, bytes);
        await flushInOrder();
      } catch (err) {
        failed = err;
        break;
      }
    }
  }

  try {
    await Promise.all(Array.from({ length: concurrency }, worker));
    await flushInOrder();
    if (signal?.aborted || failed) {
      await writable.abort();
      throw failed || new DOMException(t("dlCancelled"), "AbortError");
    }
    await writable.close();
    return { totalBytes, segments: nextWrite };
  } catch (err) {
    try { await writable.abort(); } catch {}
    throw err;
  }
}

$("#startBtn").onclick = async () => {
  const chosen = mediaVariants[Number($("#qsel").value) || 0] || mediaVariants[0];
  if (!chosen) return;
  $("#startBtn").disabled = true;
  $("#cancelBtn").hidden = false;
  $("#progBox").hidden = false;
  controller = new AbortController();

  try {
    setMsg(t("bdlReadingSegs"), "");
    const text = await fetchText(chosen.url, controller.signal);
    const media = parseM3U8(text, chosen.url);
    if (media.master) throw new Error(t("bdlBadSub"));
    if (!media.segments.length) throw new Error(t("bdlNoSegs"));
    if (media.encrypted) {
      throw new Error(t("bdlEncrypted", [media.encMethod]));
    }
    if (media.live) {
      setMsg(t("bdlLiveWarn"), "warn");
    } else {
      setMsg(t("bdlStarting", [String(media.segments.length)]), "");
    }

    const result = await downloadHlsToDisk(media.segments, safeTitle, {
      concurrency: 3,
      maxBuffer: 6,
      signal: controller.signal,
      onProgress: ({ done, total, bytes, speed, eta, buffered }) => {
        const pct = Math.min(100, (done / total) * 100);
        $("#barFill").style.width = pct.toFixed(1) + "%";
        $("#stats").textContent = t("bdlStats", [pct.toFixed(1), String(done), String(total), fmtBytes(bytes), fmtBytes(speed), fmtEta(eta), String(buffered)]);
      },
    });
    $("#barFill").style.width = "100%";
    setMsg(t("bdlDone", [String(result.segments), fmtBytes(result.totalBytes)]), "ok");
  } catch (err) {
    if (err.name === "AbortError") {
      setMsg(t("bdlAborted"), "warn");
    } else {
      setMsg(t("bdlFailed", [err.message || err]), "err");
    }
  } finally {
    controller = null;
    $("#cancelBtn").hidden = true;
    $("#startBtn").disabled = false;
  }
};

$("#cancelBtn").onclick = () => {
  if (controller) controller.abort();
};

loadManifest();
