// Quét thẻ <video>/<source>, nhận sự kiện từ inject.js (MAIN world), chụp ảnh xem trước, lấy thời lượng, và đọc playlist giúp background.
(function () {
  const seen = new Set();
  function classify(url) {
    if (!url) return "file";
    if (/^magnet:/i.test(url)) return "torrent";
    if (url.startsWith("blob:")) return "blob";
    if (/\.torrent(\?|$|#)/i.test(url)) return "torrent";
    if (/\.m3u8(\?|$|#)/i.test(url)) return "hls";
    if (/\.mpd(\?|$|#)/i.test(url)) return "dash";
    return "file";
  }
  function report(url, kind) {
    if (!url || typeof url !== "string" || seen.has(url)) return;
    seen.add(url);
    try {
      chrome.runtime.sendMessage({ type: "found", url, kind: kind || classify(url), origin: location.origin });
    } catch {}
  }

  // Nhận URL video/HLS/DASH bắt được sớm từ inject.js (fetch/XHR trong MAIN world)
  window.addEventListener("message", (e) => {
    if (e.source !== window || !e.data || e.data.__vd !== 1) return;
    if (e.data.type === "found" && e.data.url) {
      report(e.data.url, e.data.kind);
    }
  });

  function scan() {
    if (!document.querySelectorAll) return;
    document.querySelectorAll("video").forEach((v) => {
      if (v.currentSrc) report(v.currentSrc);
      if (v.src) report(v.src);
      ["data-src", "data-video-src", "data-hls"].forEach((a) => {
        const val = v.getAttribute(a);
        if (val && /^https?:\/\//i.test(val)) report(val);
      });
      v.querySelectorAll("source").forEach((s) => {
        if (s.src) report(s.src);
        const ds = s.getAttribute("data-src");
        if (ds && /^https?:\/\//i.test(ds)) report(ds);
      });
    });
    document.querySelectorAll('a[href]').forEach((a) => {
      const href = a.getAttribute("href") || "";
      if (/^magnet:\?xt=/i.test(href)) {
        report(href, "torrent");
      } else if (/\.torrent(\?|$|#)/i.test(href)) {
        try { report(new URL(href, location.href).href, "torrent"); } catch {}
      }
    });
  }

  function mainVideo() {
    let best = null, score = -1;
    document.querySelectorAll("video").forEach((v) => {
      const s = (v.videoWidth || 0) * (v.videoHeight || 0) || (v.clientWidth * v.clientHeight) / 1000;
      if (s > score) { score = s; best = v; }
    });
    return best;
  }
  function snapshot(v) {
    try {
      if (!(v.readyState >= 2 && v.videoWidth)) return null;
      const w = 192, h = Math.max(1, Math.round((192 * v.videoHeight) / v.videoWidth));
      const c = document.createElement("canvas");
      c.width = w; c.height = h;
      c.getContext("2d").drawImage(v, 0, 0, w, h);
      return c.toDataURL("image/jpeg", 0.6);
    } catch { return null; } // video khác nguồn (cross-origin) thì không chụp được
  }
  let lastKey = "";
  function sendMeta() {
    if (!document.querySelector) return;
    const v = mainVideo();
    const ogEl = document.querySelector('meta[property="og:image"],meta[name="twitter:image"]');
    let poster = (v && v.poster) || (ogEl && ogEl.content) || "";
    try { if (poster) poster = new URL(poster, location.href).href; } catch { poster = ""; }
    const thumb = v ? snapshot(v) : null;
    const dur = v && isFinite(v.duration) ? v.duration : 0;
    const key = JSON.stringify([!!thumb, poster, Math.round(dur)]);
    if (key === lastKey || (!thumb && !poster && !dur)) return;
    lastKey = key;
    try {
      chrome.runtime.sendMessage({ type: "meta", thumb, poster, duration: dur, src: (v && v.currentSrc) || "" });
    } catch {}
  }

  function bootDom() {
    scan();
    sendMeta();
    const target = document.documentElement || document;
    new MutationObserver(scan).observe(target, { childList: true, subtree: true, attributes: true, attributeFilter: ["src", "data-src"] });
    let n = 0;
    const timer = setInterval(() => { sendMeta(); if (++n > 40) clearInterval(timer); }, 3000);
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", bootDom, { once: true });
  } else {
    bootDom();
  }
  document.addEventListener("loadedmetadata", () => { scan(); sendMeta(); }, true);
  ["loadeddata", "playing", "durationchange", "seeked"].forEach((e) => document.addEventListener(e, sendMeta, true));

  // background nhờ đọc playlist (m3u8/mpd) bằng chính trang web để có đúng Referer/cookie
  chrome.runtime.onMessage.addListener((m, s, reply) => {
    if (m && m.type === "headSize") {
      (async () => {
        try {
          let r = await fetch(m.url, { method: "HEAD", credentials: "include" });
          let n = r.ok ? parseInt(r.headers.get("content-length") || "0", 10) : 0;
          if (!n) {
            r = await fetch(m.url, { headers: { Range: "bytes=0-0" }, credentials: "include" });
            const cr = /\/(\d+)\s*$/.exec(r.headers.get("content-range") || "");
            n = cr ? +cr[1] : parseInt(r.headers.get("content-length") || "0", 10);
            try { r.body && r.body.cancel(); } catch {}
          }
          reply({ ok: n > 0, size: n });
        } catch { reply({ ok: false }); }
      })();
      return true;
    }
    if (m && m.type === "fetchText") {
      fetch(m.url, { credentials: "include" })
        .then((r) => (r.ok ? r.text() : Promise.reject(new Error("HTTP " + r.status))))
        .then((t) => reply({ ok: true, text: t.slice(0, 10000000) }))
        .catch((e) => reply({ ok: false, error: String(e) }));
      return true;
    }
  });
})();
