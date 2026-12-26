// Chạy trong MAIN world ở document_start để bắt URL video/HLS/DASH được player gọi qua fetch/XHR.
(function () {
  if (window.__vdHooked) return;
  window.__vdHooked = true;

  const seen = new Set();
  const MAX_SEEN = 400;

  function emit(url, kind) {
    if (!url || typeof url !== "string") return;
    if (/^(data:|chrome-extension:|moz-extension:)/i.test(url)) return;
    let abs = url;
    if (!/^blob:/i.test(url)) {
      try {
        abs = new URL(url, location.href).href;
      } catch {
        return;
      }
    }
    if (seen.has(abs)) return;
    if (seen.size >= MAX_SEEN) {
      const first = seen.values().next().value;
      seen.delete(first);
    }
    seen.add(abs);
    window.postMessage({ __vd: 1, type: "found", url: abs, kind }, "*");
  }

  function classifyUrl(url) {
    if (!url || typeof url !== "string") return null;
    if (url.startsWith("blob:")) return "blob";
    const clean = url.split("?")[0].split("#")[0].toLowerCase();
    // Kiểm tra playlist TRƯỚC bộ lọc segment để không bao giờ bỏ nhầm playlist thật
    if (/\.m3u8(\/|$)/.test(clean) || /[?&](?:format|type|ext)=m3u8\b/i.test(url)) return "hls";
    if (/\.mpd(\/|$)/.test(clean) || /[?&](?:format|type|ext)=mpd\b/i.test(url)) return "dash";
    if (/\.(m4s|ts|cmfv|cmfa|aac|vtt|webvtt|srt|ass|png|jpe?g|gif|webp|svg|woff2?|css|js|json|ico)$/.test(clean)) return null;
    if (/(^|[\/_.-])(seg|segment|chunk|frag|fragment)[-_]?\d+/i.test(clean)) return null;
    if (/\.(mp4|webm|mkv|mov|flv|m4v|ogv)(\/|$)/.test(clean)) return "file";
    return null;
  }

  function sniffText(url, text) {
    if (!text || typeof text !== "string") return;
    const head = text.trimStart().slice(0, 512);
    if (head.startsWith("#EXTM3U") && (head.includes("#EXTINF") || head.includes("#EXT-X-STREAM-INF") || head.includes("#EXT-X-TARGETDURATION") || head.includes("#EXT-X-VERSION"))) {
      emit(url, "hls");
    } else if (/^<\?xml[\s\S]*?<MPD\b/i.test(head) || /^<MPD\b/i.test(head)) {
      emit(url, "dash");
    }
  }

  async function sniffStreamHead(res, url) {
    try {
      const clone = res.clone();
      if (clone.body && clone.body.getReader) {
        const reader = clone.body.getReader();
        const { value } = await reader.read();
        try { await reader.cancel(); } catch {}
        if (value && value.length) {
          const text = new TextDecoder("utf-8", { fatal: false }).decode(value.subarray(0, 1024));
          sniffText(url, text);
        }
        return;
      }
      const t = await clone.text();
      sniffText(url, t);
    } catch {}
  }

  // Hook fetch()
  const origFetch = window.fetch;
  if (typeof origFetch === "function") {
    window.fetch = function (input, init) {
      let reqUrl = "";
      try {
        reqUrl = typeof input === "string" ? input : input && input.url ? input.url : "";
        const k = classifyUrl(reqUrl);
        if (k && k !== "blob") emit(reqUrl, k);
      } catch {}
      const p = origFetch.apply(this, arguments);
      if (reqUrl && !/^blob:/i.test(reqUrl)) {
        p.then((res) => {
          try {
            if (!res || !res.ok) return;
            const finalUrl = res.url || reqUrl;
            const ct = (res.headers.get("content-type") || "").toLowerCase();
            if (ct.includes("mpegurl")) { emit(finalUrl, "hls"); return; }
            if (ct.includes("dash+xml")) { emit(finalUrl, "dash"); return; }
            if (ct.startsWith("video/") && !ct.includes("mp2t")) { emit(finalUrl, "file"); return; }
            // Đọc đúng chunk đầu để bắt cả playlist HLS > 2 tiếng (dung lượng lớn hơn 512 KB)
            if (ct.includes("text/") || ct.includes("octet-stream") || !ct) {
              const clean = finalUrl.split("?")[0].split("#")[0].toLowerCase();
              if (!/\.(html?|css|js|json|xml|svg|png|jpe?g|gif|webp|woff2?|ttf|m4s|ts|aac|vtt)$/.test(clean)) {
                sniffStreamHead(res, finalUrl);
              }
            }
          } catch {}
        }).catch(() => {});
      }
      return p;
    };
  }

  // Hook XMLHttpRequest
  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url) {
    try {
      this.__vdUrl = typeof url === "string" ? url : String(url || "");
      const k = classifyUrl(this.__vdUrl);
      if (k && k !== "blob") emit(this.__vdUrl, k);
    } catch {}
    return origOpen.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function () {
    const xhr = this;
    try {
      if (xhr.__vdUrl && !/^blob:/i.test(xhr.__vdUrl)) {
        xhr.addEventListener("load", function () {
          try {
            if (xhr.status < 200 || xhr.status >= 300) return;
            const ct = (xhr.getResponseHeader("content-type") || "").toLowerCase();
            const finalUrl = xhr.responseURL || xhr.__vdUrl;
            if (ct.includes("mpegurl")) { emit(finalUrl, "hls"); return; }
            if (ct.includes("dash+xml")) { emit(finalUrl, "dash"); return; }
            if (ct.startsWith("video/") && !ct.includes("mp2t")) { emit(finalUrl, "file"); return; }
            if ((!xhr.responseType || xhr.responseType === "text") && typeof xhr.responseText === "string" && xhr.responseText.length < 10 * 1024 * 1024) {
              sniffText(finalUrl, xhr.responseText.slice(0, 1024));
            }
          } catch {}
        }, { once: true });
      }
    } catch {}
    return origSend.apply(this, arguments);
  };
})();
