// Site-specific video extractors (chạy trong MAIN world chỉ trên các nền tảng phổ biến).
// Lấy cảm hứng từ kiến trúc injected/* của File Download Helper nhưng gọn nhẹ và gửi thẳng về Video Detector.
(function () {
  if (window.__vdSiteHooked) return;
  window.__vdSiteHooked = true;

  const seen = new Set();
  const host = location.hostname.toLowerCase();

  const SPLIT_EXT_RE = /\.(m4s|ts|cmfv|cmfa|aac|m4a|mp3|vtt|webvtt|srt|ass)(\/|$)/;

  function emit(url, kind) {
    if (!url || typeof url !== "string") return;
    if (!/^https?:\/\//i.test(url)) return;
    const clean = url.split("?")[0].split("#")[0].toLowerCase();
    // Bỏ qua các mảnh/track tách rời (chỉ có hình hoặc chỉ có tiếng) để ưu tiên manifest hoàn chỉnh hoặc link trang (PAGE)
    if (SPLIT_EXT_RE.test(clean)) return;
    if (seen.has(url)) return;
    seen.add(url);
    window.postMessage({ __vd: 1, type: "found", url, kind: kind || classify(url) }, "*");
  }

  function classify(url) {
    const clean = url.split("?")[0].split("#")[0].toLowerCase();
    if (/\.m3u8(\/|$)/.test(clean)) return "hls";
    if (/\.mpd(\/|$)/.test(clean)) return "dash";
    return "file";
  }

  function scanGenericMeta() {
    try {
      document.querySelectorAll('meta[property="og:video"],meta[property="og:video:url"],meta[property="og:video:secure_url"]').forEach((m) => {
        const u = m.getAttribute("content");
        if (u && /\.(mp4|m3u8|mpd|webm)(\?|$|#)/i.test(u)) emit(u);
      });
      document.querySelectorAll('script[type="application/ld+json"]').forEach((s) => {
        try {
          const data = JSON.parse(s.textContent || "null");
          const walk = (node) => {
            if (!node || typeof node !== "object") return;
            if (Array.isArray(node)) { node.forEach(walk); return; }
            if (typeof node.contentUrl === "string" && /\.(mp4|m3u8|mpd|webm)(\?|$|#)/i.test(node.contentUrl)) {
              emit(node.contentUrl);
            }
            Object.values(node).forEach(walk);
          };
          walk(data);
        } catch {}
      });
    } catch {}
  }

  function extractYouTube() {
    try {
      const pr = window.ytInitialPlayerResponse;
      if (pr && pr.streamingData) {
        const sd = pr.streamingData;
        if (sd.hlsManifestUrl) emit(sd.hlsManifestUrl, "hls");
        if (sd.dashManifestUrl) emit(sd.dashManifestUrl, "dash");
        const formats = [...(sd.formats || []), ...(sd.adaptiveFormats || [])];
        formats.forEach((f) => {
          if (f && f.url && (!f.mimeType || f.mimeType.startsWith("video/"))) {
            emit(f.url, "file");
          }
        });
      }
    } catch {}
  }

  function extractVimeo() {
    try {
      const cfg = window.playerConfig;
      if (cfg && cfg.request && cfg.request.files) {
        const files = cfg.request.files;
        if (Array.isArray(files.progressive)) {
          files.progressive.forEach((f) => f && f.url && emit(f.url, "file"));
        }
        if (files.hls && files.hls.cdns) {
          Object.values(files.hls.cdns).forEach((c) => c && c.url && emit(c.url, "hls"));
        }
        if (files.dash && files.dash.cdns) {
          Object.values(files.dash.cdns).forEach((c) => c && c.url && emit(c.url, "dash"));
        }
      }
    } catch {}
  }

  function extractBilibili() {
    try {
      const pi = window.__playinfo__;
      const data = pi && pi.data;
      if (!data) return;
      // Chỉ lấy luồng progressive hoàn chỉnh (durl); bỏ qua các track DASH .m4s tách rời
      // để extension tự chuyển sang thẻ PAGE (yt-dlp ghép hình + tiếng).
      if (Array.isArray(data.durl)) {
        data.durl.forEach((d) => d && d.url && emit(d.url, "file"));
      }
    } catch {}
  }

  function run() {
    scanGenericMeta();
    if (host.includes("youtube.com")) extractYouTube();
    else if (host.includes("vimeo.com")) extractVimeo();
    else if (host.includes("bilibili.")) extractBilibili();
  }

  run();
  // Thử lại vài lần cho các player tải config bất đồng bộ
  let tries = 0;
  const timer = setInterval(() => {
    run();
    if (++tries >= 6) clearInterval(timer);
  }, 1500);

  // Hỗ trợ chuyển video trên SPA (YouTube, Facebook, Instagram, VK, Bilibili...)
  window.addEventListener("yt-navigate-finish", () => { seen.clear(); setTimeout(run, 800); });
  window.addEventListener("popstate", () => { setTimeout(run, 800); });
})();
