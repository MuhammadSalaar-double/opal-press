import { useState, useRef, useCallback, useEffect } from "react";

/* ═══════════════════════════════════════════
   CONSTANTS — all defined here, never split
═══════════════════════════════════════════ */
const CW = 1080, CH = 1350, PAD = 54, LOGO_W = 270, MAX_TW = 972, CFONT = "CustomUserFont";
const MAX_HEADLINE = 600, MAX_WATERMARK = 80;

const LANGUAGES = [
  { label: "English (Default)", code: "en", rtl: false },
  { label: "Urdu — اردو",       code: "ur", rtl: true  },
  { label: "Arabic — العربية",  code: "ar", rtl: true  },
  { label: "Spanish — Español", code: "es", rtl: false },
  { label: "French — Français", code: "fr", rtl: false },
];

const SYS_FONTS = [
  { label: "Arial (Default)",      family: "Arial, Helvetica, sans-serif" },
  { label: "Impact — Ultra Bold",  family: "Impact, Haettenschweiler, sans-serif" },
  { label: "Arial Black — Heavy",  family: "'Arial Black', Gadget, sans-serif" },
  { label: "Trebuchet MS",         family: "'Trebuchet MS', Helvetica, sans-serif" },
  { label: "Verdana",              family: "Verdana, Geneva, sans-serif" },
  { label: "Georgia — Serif",      family: "Georgia, 'Times New Roman', serif" },
  { label: "Times New Roman",      family: "'Times New Roman', Times, serif" },
  { label: "Palatino — Elegant",   family: "Palatino, 'Palatino Linotype', serif" },
  { label: "Courier New — Slab",   family: "'Courier New', Courier, monospace" },
];

const SIZES = [
  { label: "Small — 42px",       value: 42 },
  { label: "Medium — 48px",      value: 48 },
  { label: "Default — 54px",     value: 54 },
  { label: "Large — 64px",       value: 64 },
  { label: "Extra Large — 76px", value: 76 },
];

const ALIGNMENTS = [
  { label: "Center (Default)", value: "center" },
  { label: "Align Left",       value: "left"   },
  { label: "Align Right",      value: "right"  },
  { label: "Align Top",        value: "top"    },
  { label: "Align Bottom",     value: "bottom" },
];

// FIX: EXPORT_FMTS was missing — defined explicitly here
const EXPORT_FMTS = [
  { label: "PNG",  sublabel: "Lossless",    fmt: "png",  mime: "image/png",  ext: ".png" },
  { label: "JPEG", sublabel: "Smaller file",fmt: "jpeg", mime: "image/jpeg", ext: ".jpg" },
  { label: "WebP", sublabel: "Best ratio",  fmt: "webp", mime: "image/webp", ext: ".webp"},
];

/* ═══════════════════════════════════════════
   SAFE STORAGE — FIX: added missing `del`
═══════════════════════════════════════════ */
const ls = {
  get: (k, fb = null) => { try { const v = localStorage.getItem(k); return v != null ? JSON.parse(v) : fb; } catch { return fb; } },
  set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  del: (k) => { try { localStorage.removeItem(k); } catch {} },   // FIX: was missing
};

const IDB = {
  open: () => new Promise((res, rej) => {
    try {
      const r = indexedDB.open("OpalPressDB", 1);
      r.onupgradeneeded = e => { if (!e.target.result.objectStoreNames.contains("assets")) e.target.result.createObjectStore("assets"); };
      r.onsuccess = e => res(e.target.result);
      r.onerror = rej;
    } catch(e) { rej(e); }
  }),
  async get(k) { try { const db = await this.open(); return new Promise((res, rej) => { const r = db.transaction("assets","readonly").objectStore("assets").get(k); r.onsuccess = () => res(r.result ?? null); r.onerror = rej; }); } catch { return null; } },
  async set(k, v) { try { const db = await this.open(); return new Promise((res, rej) => { const t = db.transaction("assets","readwrite"); t.objectStore("assets").put(v, k); t.oncomplete = res; t.onerror = rej; }); } catch {} },
  async del(k) { try { const db = await this.open(); return new Promise((res, rej) => { const t = db.transaction("assets","readwrite"); t.objectStore("assets").delete(k); t.oncomplete = res; t.onerror = rej; }); } catch {} },
};

/* ═══════════════════════════════════════════
   SECURITY VALIDATORS
═══════════════════════════════════════════ */
const validateImage = async (file) => {
  if (!file) return { ok: false, msg: "No file selected." };
  if (file.size > 25 * 1024 * 1024) return { ok: false, msg: "Image too large (max 25MB). Please compress it first." };
  if (!file.type.startsWith("image/")) return { ok: false, msg: "File must be an image (JPG, PNG, WebP)." };
  // Magic byte check — prevents disguised non-image files
  try {
    const b = new Uint8Array(await file.slice(0, 8).arrayBuffer());
    const h = Array.from(b).map(x => x.toString(16).padStart(2, "0")).join("");
    const OK = ["ffd8ff","89504e47","52494646","47494638","424d"];
    if (!OK.some(s => h.startsWith(s))) return { ok: false, msg: "Unrecognized image. Use JPG, PNG, GIF, or WebP." };
  } catch {}
  // Decompression bomb check — a 20K×20K PNG can be <25MB compressed but ~1.6GB in RAM
  // Limit: 16,000,000 pixels (~4K resolution / 16MP)
  try {
    const blobUrl = URL.createObjectURL(file);
    const dims = await new Promise((res, rej) => {
      const img = new Image();
      img.onload  = () => { res({ w: img.naturalWidth, h: img.naturalHeight }); URL.revokeObjectURL(blobUrl); };
      img.onerror = () => { URL.revokeObjectURL(blobUrl); rej(); };
      img.src = blobUrl;
    });
    const pixels = dims.w * dims.h;
    if (pixels > 16_000_000)
      return { ok: false, msg: `Image dimensions too large (${dims.w}×${dims.h}px, ${Math.round(pixels/1_000_000)}MP). Max ~4K / 16MP to prevent memory crash.` };
  } catch { /* if dimension check fails, allow through — magic bytes already confirmed */ }
  return { ok: true };
};

const validateFont = async (file) => {
  if (!file) return { ok: false, msg: "No file." };
  if (file.size > 30 * 1024 * 1024) return { ok: false, msg: "Font too large (max 30MB)." };
  try {
    const b = new Uint8Array(await file.slice(0, 4).arrayBuffer());
    const h = Array.from(b).map(x => x.toString(16).padStart(2, "0")).join("");
    const OK = ["00010000","74727565","4f54544f","774f4646","774f4632"];
    if (!OK.some(s => h.startsWith(s))) return { ok: false, msg: "Invalid font. Use .ttf, .otf, or .woff." };
  } catch { return { ok: false, msg: "Could not read file." }; }
  return { ok: true };
};

/* ═══════════════════════════════════════════
   CANVAS HELPERS
═══════════════════════════════════════════ */
// FileReader → base64: reliable in all browsers including sandboxed iframes
const fileToDataURL = f => new Promise((res, rej) => {
  const r = new FileReader();
  r.onload = e => res(e.target.result);
  r.onerror = () => rej(new Error("File read failed"));
  r.readAsDataURL(f);
});

const loadImgFromFile = async (file) => {
  const url = await fileToDataURL(file);
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => rej(new Error("Image load failed"));
    img.src = url;
  });
};

// Unicode-safe — preserves é, ñ, ç, Arabic, Urdu
const sp = w => { try { return w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""); } catch { return w.replace(/^[^a-zA-Z0-9\u0600-\u06FF]+|[^a-zA-Z0-9\u0600-\u06FF]+$/g, ""); } };

function wrapText(ctx, text, maxW) {
  const ws = text.split(/\s+/).filter(Boolean); const lines = []; let cur = "";
  for (const w of ws) { const t = cur ? `${cur} ${w}` : w; if (ctx.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t; }
  if (cur) lines.push(cur);
  return lines.length ? lines : [""];
}

function drawCover(ctx, img, cw, ch, align = "center") {
  const sc = Math.max(cw / img.width, ch / img.height);
  const iw = img.width * sc, ih = img.height * sc;
  let x = (cw - iw) / 2, y = (ch - ih) / 2;
  if (align === "left") x = 0; else if (align === "right") x = cw - iw;
  else if (align === "top") y = 0; else if (align === "bottom") y = ch - ih;
  ctx.drawImage(img, x, y, iw, ih);
}

/* THREE-PASS RENDERER
   P1 — outlines (no shadow)
   P2 — per-word black shadow at exact same drawX as P1/P3 (eliminates misalignment)
   P3 — colored fills (no shadow) */
function drawColoredText(ctx, lines, highlights, startY, fontSize, isRTL, shadowEnabled, lineH) {
  const safeLineH = Math.max(fontSize, Math.min(fontSize * 3, lineH));
  const lkp = {};
  highlights.forEach(h => { if (h.words.trim()) h.words.trim().split(/\s+/).forEach(w => { const k = sp(w).toLowerCase(); if (k) lkp[k] = h.color; }); });
  ctx.textBaseline = "top";

  lines.forEach((line, li) => {
    const y = startY + li * safeLineH;
    const words = line.split(" ").filter(w => w.length > 0);

    if (isRTL) {
      ctx.direction = "rtl"; ctx.textAlign = "right";
      const anchor = CW - PAD - 22;
      const pos = words.map((word, wi) => {
        const pre = wi > 0 ? words.slice(0, wi).join(" ") + " " : "";
        return { word, drawX: anchor - (pre ? ctx.measureText(pre).width : 0), color: lkp[sp(word).toLowerCase()] || "#FFFFFF" };
      });
      // P1: strokes
      ctx.shadowColor = "transparent"; ctx.shadowBlur = 0; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0;
      ctx.lineWidth = 7; ctx.strokeStyle = "rgba(0,0,0,0.95)"; ctx.lineJoin = "round";
      pos.forEach(({ word, drawX }) => ctx.strokeText(word, drawX, y));
      // P2: per-word shadows at exact drawX coords
      if (shadowEnabled) {
        ctx.shadowColor = "rgba(0,0,0,0.85)"; ctx.shadowBlur = 16; ctx.shadowOffsetX = 2; ctx.shadowOffsetY = 2;
        ctx.fillStyle = "black";
        pos.forEach(({ word, drawX }) => ctx.fillText(word, drawX, y));
        ctx.shadowColor = "transparent"; ctx.shadowBlur = 0; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0;
      }
      // P3: colored fills
      pos.forEach(({ word, drawX, color }) => { ctx.fillStyle = color; ctx.fillText(word, drawX, y); });

    } else {
      ctx.direction = "ltr"; ctx.textAlign = "left";
      const anchor = PAD + 22; let acc = "";
      const pos = words.map((word, wi) => {
        const drawX = anchor + ctx.measureText(acc).width;
        const color = lkp[sp(word).toLowerCase()] || "#FFFFFF";
        acc += word + (wi < words.length - 1 ? " " : "");
        return { word, drawX, color };
      });
      // P1: strokes
      ctx.shadowColor = "transparent"; ctx.shadowBlur = 0; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0;
      ctx.lineWidth = 7; ctx.strokeStyle = "rgba(0,0,0,0.95)"; ctx.lineJoin = "round";
      pos.forEach(({ word, drawX }) => ctx.strokeText(word, drawX, y));
      // P2: per-word shadows at exact drawX coords
      if (shadowEnabled) {
        ctx.shadowColor = "rgba(0,0,0,0.85)"; ctx.shadowBlur = 16; ctx.shadowOffsetX = 2; ctx.shadowOffsetY = 2;
        ctx.fillStyle = "black";
        pos.forEach(({ word, drawX }) => ctx.fillText(word, drawX, y));
        ctx.shadowColor = "transparent"; ctx.shadowBlur = 0; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0;
      }
      // P3: colored fills
      pos.forEach(({ word, drawX, color }) => { ctx.fillStyle = color; ctx.fillText(word, drawX, y); });
    }
  });
  ctx.shadowColor = "transparent"; ctx.shadowBlur = 0; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0;
}

/* ═══════════════════════════════════════════
   GUIDE & ABOUT CONTENT
═══════════════════════════════════════════ */
const GUIDE = [
  { icon: "📐", title: "Base Poster & Alignment",   body: "1080×1350 px portrait ideal. JPG/PNG/WebP up to 25MB — auto-cropped to fill canvas. Images are validated by magic bytes before loading. Use the Background Alignment dropdown to shift the crop if your subject is cut off." },
  { icon: "🏷️", title: "Brand Logo",                body: "PNG with transparent background, min 300×300 px. Placed top-left at 270 px wide, aspect ratio preserved automatically. A logo without transparency will show a white box on the poster." },
  { icon: "🌐", title: "Multi-Language & RTL",       body: "Urdu/Arabic switch the input textarea and canvas to native RTL mode — glyph shaping, word order, and accent bar all adjust automatically. You type your own translated text; no translation API is used." },
  { icon: "💧", title: "Custom Watermark",           body: "Type any text (max 80 chars). Toggle On/Off with the switch. If the box is empty, no watermark appears even if toggled on. Auto-saved between sessions." },
  { icon: "🔤", title: "Font & Custom Upload",       body: "9 system fonts work offline. Upload your own .ttf/.otf/.woff (e.g. Nastaliq for Urdu). Font is validated by magic bytes, persists in IndexedDB, and auto-loads on next visit. If headline is too tall or wide, font auto-shrinks to 24px minimum." },
  { icon: "🎨", title: "Word Highlights",            body: "Type a word → tap the colour square → OS colour picker → any colour. Up to 6 rules. Punctuation stripped automatically so 'Pakistan,' matches 'Pakistan'. Works for accented chars (é, ñ). Rules auto-saved." },
  { icon: "🎛️", title: "Layout Style Controls",     body: "Gradient Strength: controls how dark the bottom scrim is (0%=transparent, 100%=maximum). Line Height: spacing between headline lines. Shadow Toggle: enables/disables text drop shadow. All saved between sessions." },
  { icon: "📤", title: "Export Formats",             body: "PNG (lossless), JPEG (smaller file), WebP (best ratio). Use Ctrl+Enter / ⌘+Enter to generate — only works outside text fields. WebP auto-falls back to PNG if your browser doesn't support it." },
  { icon: "🔍", title: "Zoom Preview",               body: "1× / 1.5× / 2× buttons let you inspect text quality after generating. Does not affect export — always full 1080×1350 px." },
  { icon: "💾", title: "Saving the Poster",          body: "Tap ⬇️ Download. Mobile: long-press image → Save to Photos. PC: right-click → Save Image As. Always full resolution 1080×1350 px." },
];

const ABOUT = [
  { icon: "🗞️", title: "What Is Opal Press?",       body: "A professional Social Media News Poster Generator — 100% browser-based. Upload a background, logo, and headline; it composites a ready-to-publish 1080×1350 px (4:5) poster for Instagram, Facebook, and WhatsApp." },
  { icon: "⚙️", title: "How It Works",               body: "Uses the HTML5 Canvas API — a browser drawing engine — to layer images and text pixel by pixel. No server, no cloud, no AI. Everything runs in your own browser using JavaScript only." },
  { icon: "🌐", title: "Multi-Language & RTL",       body: "Supports English, Urdu, Arabic, Spanish, French. Urdu/Arabic use the browser's native text shaping engine for correct glyph and ligature rendering. Zero translation APIs." },
  { icon: "🔒", title: "Privacy & Security",         body: "Your files never leave your device. Images and fonts validated by magic bytes. Settings in localStorage only. No tracking, no analytics, no external network calls. Works fully offline after first page load." },
];

/* ═══════════════════════════════════════════
   UI COMPONENTS
═══════════════════════════════════════════ */
function ChevronIcon({ open, d }) {
  return <svg className={`w-4 h-4 transition-transform shrink-0 ml-2 ${open ? "rotate-180" : ""} ${d ? "text-gray-400" : "text-gray-500"}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}><path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7"/></svg>;
}

function StepCard({ id, title, badge, isOpen, onToggle, dark: d, children }) {
  return (
    <div className={`rounded-2xl border overflow-hidden ${d ? "bg-gray-900 border-gray-800" : "bg-white border-gray-200 shadow-sm"}`}>
      <button type="button" onClick={onToggle} className="w-full flex items-center justify-between px-5 py-4 min-h-[56px]">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <span className="text-xs font-black text-green-400 shrink-0">{id}</span>
          <span className={`text-sm font-bold truncate ${d ? "text-gray-200" : "text-gray-700"}`}>{title}</span>
          {badge && <span className={`text-xs px-2 py-0.5 rounded-full font-semibold shrink-0 hidden sm:block truncate max-w-[160px] ${d ? "bg-green-900/40 text-green-400" : "bg-green-100 text-green-700"}`}>{badge}</span>}
        </div>
        <ChevronIcon open={isOpen} d={d}/>
      </button>
      {isOpen && <div className="px-5 pb-5 space-y-4 border-t border-gray-800/30">{children}</div>}
    </div>
  );
}

function UploadCard({ label, icon, file, preview, inputId, onChange, onDrop, dark: d }) {
  const box = `rounded-xl border-2 transition-all ${d ? `bg-gray-800 border-gray-700 hover:border-green-500${file ? " border-green-500" : ""}` : `bg-gray-50 border-gray-300 hover:border-green-500${file ? " border-green-500" : ""}`}`;
  return (
    <div className={box} onDragOver={e => e.preventDefault()} onDrop={onDrop}>
      <div className="flex items-center gap-3 px-4 pt-4 pb-2">
        <span className="text-2xl shrink-0">{icon}</span>
        <div className="flex-1 min-w-0">
          <p className={`text-sm font-bold ${d ? "text-gray-200" : "text-gray-700"}`}>{label}</p>
          <p className={`text-xs mt-0.5 truncate ${d ? "text-gray-500" : "text-gray-400"}`}>{file ? `✓ ${file.name}` : "No file chosen"}</p>
        </div>
        {preview && <img src={preview} alt="preview" className="w-12 h-12 rounded-lg object-cover border-2 border-green-500 shrink-0"/>}
      </div>
      <div className="px-4 pb-4 mt-1">
        {/* MOBILE WEBVIEW FIX: input physically overlays the button at opacity:0.
            display:none inputs are silently blocked by strict WebViews (Claude app, WKWebView).
            With this pattern the user's finger directly touches the <input> — no programmatic
            click involved — so the file picker opens on every browser and WebView. */}
        <div style={{ position: "relative", minHeight: 44 }}>
          <div
            className="flex items-center justify-center gap-2 w-full py-3 rounded-xl text-sm font-bold bg-gradient-to-r from-green-600 to-emerald-500 text-white"
            style={{ minHeight: 44, userSelect: "none", pointerEvents: "none" }}
          >
            📂 Choose File (Gallery / Files)
          </div>
          <input
            id={inputId}
            type="file"
            accept="image/*"
            style={{ position: "absolute", inset: 0, opacity: 0, width: "100%", height: "100%", cursor: "pointer", fontSize: 0 }}
            onChange={e => { if (e.target.files?.[0]) { onChange(e.target.files[0]); e.target.value = null; } }}
          />
        </div>
      </div>
    </div>
  );
}

function Toggle({ checked, onChange }) {
  return (
    <div onClick={() => onChange(!checked)} role="switch" aria-checked={checked} style={{ width: 44, height: 26, borderRadius: 13, cursor: "pointer", position: "relative", background: checked ? "#22c55e" : "#4b5563", transition: "background 0.2s", flexShrink: 0 }}>
      <div style={{ position: "absolute", top: 3, left: checked ? 21 : 3, width: 20, height: 20, borderRadius: 10, background: "white", boxShadow: "0 1px 4px rgba(0,0,0,0.3)", transition: "left 0.2s" }}/>
    </div>
  );
}

function HighlightRule({ rule, index, onChange, onRemove, dark: d }) {
  const inp = d ? "bg-gray-700 border-gray-600 text-white placeholder-gray-400" : "bg-gray-100 border-gray-300 text-gray-900 placeholder-gray-400";
  return (
    <div className={`flex items-center gap-2 p-3 rounded-xl border ${d ? "bg-gray-800 border-gray-700" : "bg-gray-50 border-gray-200"}`}>
      <div className="flex-1 min-w-0">
        <input type="text" value={rule.words} onChange={e => onChange(index, "words", e.target.value)} placeholder={`Word(s) e.g. "Breaking"`} maxLength={100} className={`w-full border rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-500 transition-all ${inp}`}/>
      </div>
      <div style={{ position: "relative", width: 42, height: 42, flexShrink: 0 }}>
        <input type="color" value={rule.color} onChange={e => onChange(index, "color", e.target.value)} style={{ position: "absolute", inset: 0, width: "100%", height: "100%", opacity: 0, cursor: "pointer", border: "none", padding: 0 }}/>
        <div style={{ width: 42, height: 42, borderRadius: 8, background: rule.color, border: "2px solid rgba(255,255,255,0.3)", boxShadow: "0 0 0 1px rgba(0,0,0,0.4)", pointerEvents: "none" }}/>
      </div>
      <button type="button" onClick={() => onRemove(index)} className="text-red-400 hover:text-red-300 text-xl leading-none shrink-0 w-8 h-8 flex items-center justify-center">✕</button>
    </div>
  );
}

function SliderRow({ label, value, min, max, step, onChange, format, dark: d }) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <label className={`text-xs font-semibold ${d ? "text-gray-400" : "text-gray-500"}`}>{label}</label>
        <span className={`text-xs font-mono font-bold ${d ? "text-green-400" : "text-green-600"}`}>{format(value)}</span>
      </div>
      <input type="range" min={min} max={max} step={step} value={value} onChange={e => onChange(Number(e.target.value))} className="w-full h-2 rounded-full appearance-none cursor-pointer" style={{ accentColor: "#22c55e" }}/>
    </div>
  );
}

function Modal({ show, onClose, title, sections, dark: d, green }) {
  if (!show) return null;
  const bg = d ? "bg-gray-900 border-gray-700 text-white" : "bg-white border-gray-200 text-gray-900";
  const sub = d ? "text-gray-400" : "text-gray-600";
  const div = d ? "border-gray-700" : "border-gray-200";
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/70 backdrop-blur-sm p-4 overflow-y-auto">
      <div className={`w-full max-w-xl rounded-2xl border mt-6 mb-10 shadow-2xl ${bg}`}>
        <div className={`flex items-center justify-between px-6 pt-5 pb-4 border-b ${div}`}>
          <h2 className="text-base font-black">{title}</h2>
          <button type="button" onClick={onClose} className="text-xl opacity-50 hover:opacity-100 font-bold w-8 h-8 flex items-center justify-center">✕</button>
        </div>
        <div className="px-6 py-5 space-y-5">
          {sections.map((s, i) => (
            <div key={i}>
              <h3 className="font-bold text-green-400 flex items-center gap-2 mb-1"><span>{s.icon}</span>{s.title}</h3>
              <p className={`text-sm leading-relaxed ${sub}`}>{s.body}</p>
            </div>
          ))}
        </div>
        <div className="px-6 pb-5">
          <button type="button" onClick={onClose} className={`w-full py-3 rounded-xl font-bold text-sm ${green}`}>Got It — Close</button>
        </div>
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════
   MAIN APP
═══════════════════════════════════════════ */
export default function App() {
  const [dark, setDark] = useState(true);
  const [showGuide, setShowGuide] = useState(false);
  const [showAbout, setShowAbout] = useState(false);
  const [openSteps, setOpenSteps] = useState({ s1: true, s2: true, s3: false, s4: false });
  const toggleStep = k => setOpenSteps(p => ({ ...p, [k]: !p[k] }));

  const [selectedLang, setSelectedLang] = useState(LANGUAGES[0]);
  const [bgFile, setBgFile] = useState(null);
  const [logoFile, setLogoFile] = useState(null);
  const [bgPreview, setBgPreview] = useState(null);
  const [logoPreview, setLogoPreview] = useState(null);
  const [bgAlign, setBgAlign] = useState("center");

  const [watermarkText, setWatermarkText] = useState(() => ls.get("watermarkText", "Opal Press"));
  const [includeWatermark, setIncludeWatermark] = useState(() => ls.get("includeWatermark", true));
  const [customFont, setCustomFont] = useState(null);
  const [fontLoading, setFontLoading] = useState(false);
  const [fontMsg, setFontMsg] = useState("");
  const [selectedFont, setSelectedFont] = useState(() => { const s = ls.get("selectedFont"); return SYS_FONTS.find(f => f.label === s?.label) || SYS_FONTS[0]; });
  const [selectedSize, setSelectedSize] = useState(() => { const s = ls.get("selectedSize"); return SIZES.find(x => x.value === s?.value) || SIZES[2]; });
  const [gradientStrength, setGradientStrength] = useState(() => ls.get("gradientStrength", 0.86));
  const [shadowEnabled, setShadowEnabled] = useState(() => ls.get("shadowEnabled", true));
  const [lineHeightMult, setLineHeightMult] = useState(() => ls.get("lineHeightMult", 1.32));
  const [headline, setHeadline] = useState("");
  const [highlights, setHighlights] = useState(() => { const s = ls.get("highlights"); return Array.isArray(s) && s.length > 0 ? s : [{ words: "", color: "#FFD700" }]; });

  // FIX: exportFmt never mutated inside generate — only the status message notes a fallback
  const [exportFmt, setExportFmt] = useState(EXPORT_FMTS[0]);
  const [outputSrc, setOutputSrc] = useState(null);
  const [zoomLevel, setZoomLevel] = useState(1);
  const [status, setStatus] = useState({ type: "", msg: "" });
  const [loading, setLoading] = useState(false);
  const [pasteFile, setPasteFile] = useState(null);
  const [showPasteModal, setShowPasteModal] = useState(false);
  const [dlMsg, setDlMsg] = useState("");
  const [imgErr, setImgErr] = useState("");

  /* ── Refs ── */
  const trackedURLs = useRef([]);
  const fontMsgTimer = useRef(null);
  const dlMsgTimer = useRef(null);
  const imgErrTimer = useRef(null);
  const isMounted = useRef(true);
  const outputRef = useRef(null);
  const d = dark;
  const FONTS = customFont ? [{ label: "✨ Custom Uploaded Font", family: CFONT }, ...SYS_FONTS] : SYS_FONTS;

  /* ── Timed message helpers — clear previous before setting ── */
  const showFontMsg = useCallback((msg, ms = 4000) => { clearTimeout(fontMsgTimer.current); setFontMsg(msg); if (msg) fontMsgTimer.current = setTimeout(() => { if (isMounted.current) setFontMsg(""); }, ms); }, []);
  const showDlMsg   = useCallback((msg, ms = 3000) => { clearTimeout(dlMsgTimer.current);   setDlMsg(msg);   if (msg) dlMsgTimer.current   = setTimeout(() => { if (isMounted.current) setDlMsg("");   }, ms); }, []);
  const showImgErr  = useCallback((msg, ms = 4000) => { clearTimeout(imgErrTimer.current);  setImgErr(msg);  if (msg) imgErrTimer.current  = setTimeout(() => { if (isMounted.current) setImgErr("");  }, ms); }, []);

  /* ── Mount / unmount ── */
  useEffect(() => {
    isMounted.current = true;
    return () => {
      isMounted.current = false;
      clearTimeout(fontMsgTimer.current);
      clearTimeout(dlMsgTimer.current);
      clearTimeout(imgErrTimer.current);
      trackedURLs.current.forEach(u => URL.revokeObjectURL(u));
    };
  }, []);

  /* ── Restore custom font from IndexedDB ── */
  useEffect(() => {
    (async () => {
      const saved = await IDB.get("customFont");
      if (!saved?.base64 || !saved?.name) return;
      try {
        const face = new FontFace(CFONT, `url(${saved.base64})`);
        await face.load();
        document.fonts.add(face);
        if (!isMounted.current) return;
        setCustomFont({ name: saved.name, base64: saved.base64 });
        if (ls.get("selectedFont")?.family === CFONT)
          setSelectedFont({ label: "✨ Custom Uploaded Font", family: CFONT });
      } catch {
        // Font failed — clean up to prevent silent canvas fallback
        await IDB.del("customFont");
        if (ls.get("selectedFont")?.family === CFONT) {
          ls.del("selectedFont");
          if (isMounted.current) setSelectedFont(SYS_FONTS[0]);
        }
      }
    })();
  }, []);

  /* ── Persist settings ── */
  useEffect(() => { ls.set("watermarkText", watermarkText); }, [watermarkText]);
  useEffect(() => { ls.set("includeWatermark", includeWatermark); }, [includeWatermark]);
  useEffect(() => { ls.set("selectedFont", { label: selectedFont.label, family: selectedFont.family }); }, [selectedFont]);
  useEffect(() => { ls.set("selectedSize", { label: selectedSize.label, value: selectedSize.value }); }, [selectedSize]);
  useEffect(() => { ls.set("highlights", highlights); }, [highlights]);
  useEffect(() => { ls.set("gradientStrength", gradientStrength); }, [gradientStrength]);
  useEffect(() => { ls.set("shadowEnabled", shadowEnabled); }, [shadowEnabled]);
  useEffect(() => { ls.set("lineHeightMult", lineHeightMult); }, [lineHeightMult]);

  /* ── URL tracking ── */
  const trackURL = url => { trackedURLs.current.push(url); return url; };

  const setFileWithPreview = useCallback(async (file, setFile, setPreview, cur) => {
    const v = await validateImage(file);
    if (!v.ok) { showImgErr(v.msg); return; }
    setImgErr("");
    if (cur) { URL.revokeObjectURL(cur); trackedURLs.current = trackedURLs.current.filter(u => u !== cur); }
    setFile(file);
    setPreview(trackURL(URL.createObjectURL(file)));
  }, [showImgErr]);

  /* ── Paste listener ── */
  useEffect(() => {
    const h = e => {
      const tag = e.target?.tagName?.toUpperCase();
      if (tag === "INPUT" || tag === "TEXTAREA" || e.target?.isContentEditable) return;
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) { if (item.type.startsWith("image/")) { const f = item.getAsFile(); if (f) { setPasteFile(f); setShowPasteModal(true); } break; } }
    };
    document.addEventListener("paste", h);
    return () => document.removeEventListener("paste", h);
  }, []);

  const applyPaste = useCallback(async (target) => {
    if (!pasteFile) return;
    const v = await validateImage(pasteFile);
    if (!v.ok) { showImgErr(v.msg); setShowPasteModal(false); setPasteFile(null); return; }
    const url = trackURL(URL.createObjectURL(pasteFile));
    if (target === "bg") {
      if (bgPreview) { URL.revokeObjectURL(bgPreview); trackedURLs.current = trackedURLs.current.filter(u => u !== bgPreview); }
      setBgFile(pasteFile); setBgPreview(url);
    } else {
      if (logoPreview) { URL.revokeObjectURL(logoPreview); trackedURLs.current = trackedURLs.current.filter(u => u !== logoPreview); }
      setLogoFile(pasteFile); setLogoPreview(url);
    }
    setPasteFile(null); setShowPasteModal(false);
  }, [pasteFile, bgPreview, logoPreview, showImgErr]);

  /* ── Drag & drop — properly awaited async ── */
  const handleBgDrop   = useCallback(async e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f?.type.startsWith("image/")) await setFileWithPreview(f, setBgFile,   setBgPreview,   bgPreview);   }, [bgPreview,   setFileWithPreview]);
  const handleLogoDrop = useCallback(async e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f?.type.startsWith("image/")) await setFileWithPreview(f, setLogoFile, setLogoPreview, logoPreview); }, [logoPreview, setFileWithPreview]);

  /* ── Custom font upload ── */
  const handleFontUpload = useCallback(async (file) => {
    if (!file) return;
    setFontLoading(true);
    const v = await validateFont(file);
    if (!v.ok) { showFontMsg("❌ " + v.msg); setFontLoading(false); return; }
    try {
      const base64 = await fileToDataURL(file);
      const face = new FontFace(CFONT, `url(${base64})`);
      await face.load();
      document.fonts.forEach(f => { if (f.family === CFONT) document.fonts.delete(f); });
      document.fonts.add(face);
      if (!isMounted.current) return;
      setCustomFont({ name: file.name, base64 });
      setSelectedFont({ label: "✨ Custom Uploaded Font", family: CFONT });
      await IDB.set("customFont", { name: file.name, base64 });
      showFontMsg("✅ Loaded: " + file.name);
    } catch { showFontMsg("❌ Failed to load font. Try a different file."); }
    finally { if (isMounted.current) setFontLoading(false); }
  }, [showFontMsg]);

  const clearCustomFont = useCallback(async () => {
    document.fonts.forEach(f => { if (f.family === CFONT) document.fonts.delete(f); });
    if (selectedFont.family === CFONT) setSelectedFont(SYS_FONTS[0]);
    setCustomFont(null);
    await IDB.del("customFont");
    ls.del("selectedFont");
    showFontMsg("🗑️ Custom font cleared.", 2500);
  }, [selectedFont, showFontMsg]);

  /* ── Highlights ── */
  const addRule    = () => { if (highlights.length < 6) setHighlights(p => [...p, { words: "", color: "#FF3B3B" }]); };
  const updateRule = (i, k, v) => setHighlights(p => p.map((r, idx) => idx === i ? { ...r, [k]: v } : r));
  const removeRule = i => setHighlights(p => p.filter((_, idx) => idx !== i));

  /* ── Generate ── */
  const generate = useCallback(async () => {
    if (loading) return;
    if (!bgFile)       return setStatus({ type: "error", msg: "Please upload a Base Poster image first." });
    if (!headline.trim()) return setStatus({ type: "error", msg: "Please enter a news headline." });
    setLoading(true); setStatus({ type: "", msg: "" }); setOutputSrc(null); setZoomLevel(1);
    try {
      const bgImg   = await loadImgFromFile(bgFile);
      const logoImg = logoFile ? await loadImgFromFile(logoFile) : null;
      if (!isMounted.current) return;

      const canvas = document.createElement("canvas");
      canvas.width = CW; canvas.height = CH;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas 2D not supported in this browser.");
      ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";

      const isRTL     = selectedLang.rtl;
      const ff        = selectedFont.family;
      const safeGrad  = Math.min(1, Math.max(0, gradientStrength));
      const safeLineH = Math.min(2.0, Math.max(1.0, lineHeightMult));
      const maxSafeH  = CH - PAD * 2 - 40;

      /* Auto-shrink: guards BOTH height AND width overflow */
      let fSize = selectedSize.value, lines, totalH, lineH;
      ctx.direction = isRTL ? "rtl" : "ltr";
      while (true) {
        lineH = fSize * safeLineH;
        ctx.font = `bold ${fSize}px ${ff}`;
        lines = wrapText(ctx, headline.trim(), MAX_TW);
        totalH = lines.length * lineH;
        const maxW = Math.max(...lines.map(l => ctx.measureText(l).width));
        if ((totalH <= maxSafeH && maxW <= MAX_TW) || fSize <= 24) break;
        fSize -= 2;
      }

      drawCover(ctx, bgImg, CW, CH, bgAlign);

      const scrim = ctx.createLinearGradient(0, CH * 0.5, 0, CH);
      scrim.addColorStop(0, "rgba(0,0,0,0)");
      scrim.addColorStop(1, `rgba(0,0,0,${safeGrad})`);
      ctx.fillStyle = scrim; ctx.fillRect(0, CH * 0.5, CW, CH * 0.5);

      if (logoImg) { const lh = LOGO_W * (logoImg.height / logoImg.width); ctx.drawImage(logoImg, PAD, PAD, LOGO_W, lh); }

      const startY = Math.max(PAD + 10, (CH - PAD - 40) - totalH);

      ctx.fillStyle = "#22c55e";
      ctx.fillRect(isRTL ? (CW - PAD - 6) : PAD, startY, 6, totalH);

      ctx.font = `bold ${fSize}px ${ff}`;
      ctx.direction = isRTL ? "rtl" : "ltr";
      ctx.textAlign = isRTL ? "right" : "left";
      ctx.textBaseline = "top";
      drawColoredText(ctx, lines, highlights.filter(h => h.words.trim()), startY, fSize, isRTL, shadowEnabled, lineH);

      if (includeWatermark && watermarkText.trim()) {
        ctx.font = `bold 22px ${ff}`;
        ctx.fillStyle = "rgba(255,255,255,0.5)";
        ctx.direction = "ltr"; ctx.textAlign = "right"; ctx.textBaseline = "bottom";
        ctx.shadowColor = "transparent"; ctx.shadowBlur = 0; ctx.shadowOffsetX = 0; ctx.shadowOffsetY = 0;
        ctx.fillText(watermarkText.trim().slice(0, MAX_WATERMARK), CW - PAD, CH - PAD);
      }

      /* WebP fallback — detect silent fallback (browser returns PNG even when WebP requested) */
      let dataURL, fmtLabel = exportFmt.label, fmtNote = "";
      try {
        dataURL = canvas.toDataURL(exportFmt.mime, exportFmt.fmt === "png" ? undefined : 0.92);
        if (exportFmt.fmt !== "png" && dataURL.startsWith("data:image/png")) {
          fmtLabel = "PNG"; fmtNote = " (WebP not supported here — saved as PNG)";
        }
      } catch { dataURL = canvas.toDataURL("image/png"); fmtLabel = "PNG"; fmtNote = " (format error — saved as PNG)"; }

      if (!isMounted.current) return;
      setOutputSrc(dataURL);
      const shrinkNote = fSize < selectedSize.value ? ` · Font auto-shrunk to ${fSize}px` : "";
      setStatus({ type: "success", msg: `✅ ${fmtLabel} ready!${shrinkNote}${fmtNote}` });
      setTimeout(() => outputRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 120);
    } catch (err) {
      if (isMounted.current) setStatus({ type: "error", msg: `Error: ${err.message}` });
    } finally {
      if (isMounted.current) setLoading(false);
    }
  }, [bgFile, logoFile, headline, highlights, selectedFont, selectedSize, selectedLang, watermarkText, includeWatermark, bgAlign, gradientStrength, shadowEnabled, lineHeightMult, exportFmt, loading]);

  /* ── Keyboard shortcut: Ctrl/⌘+Enter — fires only outside text fields ── */
  useEffect(() => {
    const h = e => {
      if (!(e.ctrlKey || e.metaKey) || e.key !== "Enter") return;
      const tag = e.target?.tagName?.toUpperCase();
      if (tag === "INPUT" || tag === "TEXTAREA" || e.target?.isContentEditable) return;
      e.preventDefault(); generate();
    };
    document.addEventListener("keydown", h);
    return () => document.removeEventListener("keydown", h);
  }, [generate]);

  /* ── Download ── */
  const downloadImage = useCallback(() => {
    if (!outputSrc) return;
    const ext = outputSrc.startsWith("data:image/jpeg") ? ".jpg" : outputSrc.startsWith("data:image/webp") ? ".webp" : ".png";
    try {
      const a = document.createElement("a"); a.href = outputSrc; a.download = `opal-press-poster${ext}`;
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      showDlMsg("⬇️ Download started!");
    } catch { showDlMsg("❌ Failed — right-click the image → Save Image As."); }
  }, [outputSrc, showDlMsg]);

  /* ── Badges ── */
  const s1Badge = [bgFile ? "BG ✓" : "", logoFile ? "Logo ✓" : ""].filter(Boolean).join(" · ") || null;
  const s2Badge = headline.trim() ? (headline.trim().length > 30 ? headline.trim().slice(0, 30) + "…" : headline.trim()) : null;
  const s3Badge = `${selectedFont.label.split("—")[0].trim().split(" ")[0]} · ${selectedSize.value}px`;
  const activeRules = highlights.filter(h => h.words.trim()).length;
  const s4Badge = activeRules > 0 ? `${activeRules} rule${activeRules > 1 ? "s" : ""} active` : null;

  /* ── Theme ── */
  const page = d ? "bg-gray-950 text-white" : "bg-slate-100 text-gray-900";
  const inp  = d ? "bg-gray-800 border-gray-700 text-white placeholder-gray-500 focus:ring-green-500" : "bg-gray-100 border-gray-300 text-gray-900 placeholder-gray-400 focus:ring-green-600";
  const sel  = d ? "bg-gray-800 border-gray-700 text-white" : "bg-gray-100 border-gray-300 text-gray-900";
  const sub  = d ? "text-gray-500" : "text-gray-400";
  const secH = d ? "text-gray-200" : "text-gray-700";
  const hint = d ? "bg-gray-800 text-gray-400" : "bg-gray-100 text-gray-500";
  const ic   = d ? "bg-gray-800 border-gray-700" : "bg-gray-50 border-gray-200";
  const green = "bg-gradient-to-r from-green-600 to-emerald-500 hover:from-green-500 hover:to-emerald-400 text-white";
  const gray  = d ? "bg-gray-700 hover:bg-gray-600 text-gray-200" : "bg-gray-200 hover:bg-gray-300 text-gray-700";
  const hBtn  = "px-2.5 py-1.5 rounded-lg bg-white/20 hover:bg-white/30 text-white text-xs font-bold transition-all shrink-0";

  return (
    <div className={`min-h-screen font-sans transition-colors duration-300 ${page}`}>

      {/* Paste Modal */}
      {showPasteModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className={`w-full max-w-xs rounded-2xl border shadow-2xl p-6 space-y-4 ${d ? "bg-gray-900 border-gray-700 text-white" : "bg-white border-gray-200 text-gray-900"}`}>
            <h3 className="font-black text-base text-center">📋 Paste Image As…</h3>
            <button type="button" onClick={() => applyPaste("bg")}   className={`w-full py-3 rounded-xl font-bold text-sm ${green}`}>🖼️ Base Poster (Background)</button>
            <button type="button" onClick={() => applyPaste("logo")} className={`w-full py-3 rounded-xl font-bold text-sm ${green}`}>🏷️ Brand Logo</button>
            <button type="button" onClick={() => { setShowPasteModal(false); setPasteFile(null); }} className={`w-full py-2.5 rounded-xl text-sm font-semibold ${gray}`}>Cancel</button>
          </div>
        </div>
      )}

      <Modal show={showAbout} onClose={() => setShowAbout(false)} title="ℹ️ What Is Opal Press?" sections={ABOUT} dark={d} green={green}/>
      <Modal show={showGuide} onClose={() => setShowGuide(false)} title="📖 How To Use"           sections={GUIDE} dark={d} green={green}/>

      {/* Header */}
      <div className="bg-gradient-to-r from-green-700 via-green-600 to-emerald-500 px-4 py-4 shadow-lg">
        <div className="max-w-2xl mx-auto flex items-center gap-2">
          <div className="flex items-center gap-2.5 flex-1 min-w-0">
            <div className="w-9 h-9 rounded-full bg-white flex items-center justify-center text-green-700 font-black text-sm shadow shrink-0">OP</div>
            <div>
              <h1 className="text-base font-black tracking-tight leading-none text-white">Opal Press</h1>
              <p className="text-green-100 text-xs mt-0.5 hidden sm:block">News Poster Compositor</p>
            </div>
          </div>
          <button type="button" onClick={() => setDark(p => !p)} className={hBtn} aria-label="Toggle theme">{d ? "☀️" : "🌙"}</button>
          <button type="button" onClick={() => setShowAbout(true)} className={hBtn}>ℹ️ What Is It?</button>
          <button type="button" onClick={() => setShowGuide(true)} className={hBtn}>❓ How To Use</button>
        </div>
      </div>

      <div className="max-w-2xl mx-auto px-4 py-5 space-y-3">

        {imgErr && <div className="rounded-xl px-4 py-3 text-sm font-medium border bg-red-950 border-red-700 text-red-300">{imgErr}</div>}

        {/* STEP 1 */}
        <StepCard id="STEP 1" title="Upload Assets" badge={s1Badge} isOpen={openSteps.s1} onToggle={() => toggleStep("s1")} dark={d}>
          <div className="pt-3 space-y-4">
            <UploadCard label="Base Poster (Background)" icon="🖼️" file={bgFile} preview={bgPreview} inputId="inp-bg-v13"
              onChange={f => setFileWithPreview(f, setBgFile, setBgPreview, bgPreview)} onDrop={handleBgDrop} dark={d}/>
            <div className="space-y-1.5">
              <label className={`text-xs font-semibold ${sub}`}>🎯 Background Alignment</label>
              <select value={bgAlign} onChange={e => setBgAlign(e.target.value)} className={`w-full border rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-500 transition-all ${sel}`}>
                {ALIGNMENTS.map(a => <option key={a.value} value={a.value}>{a.label}</option>)}
              </select>
            </div>
            <UploadCard label="Brand Logo (Transparent PNG)" icon="🏷️" file={logoFile} preview={logoPreview} inputId="inp-logo-v13"
              onChange={f => setFileWithPreview(f, setLogoFile, setLogoPreview, logoPreview)} onDrop={handleLogoDrop} dark={d}/>
            <div className={`rounded-xl border p-4 space-y-3 ${ic}`}>
              <div className="flex items-center justify-between gap-3">
                <p className={`text-sm font-bold ${secH}`}>💧 Custom Watermark</p>
                <div className="flex items-center gap-2"><span className={`text-xs font-semibold ${sub}`}>{includeWatermark ? "On" : "Off"}</span><Toggle checked={includeWatermark} onChange={setIncludeWatermark}/></div>
              </div>
              <input type="text" value={watermarkText} onChange={e => setWatermarkText(e.target.value.slice(0, MAX_WATERMARK))}
                placeholder="e.g. Opal Press" disabled={!includeWatermark} maxLength={MAX_WATERMARK}
                className={`w-full border rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-500 transition-all ${inp} ${!includeWatermark ? "opacity-40 cursor-not-allowed" : ""}`}/>
              <p className={`text-xs ${sub}`}>{watermarkText.length}/{MAX_WATERMARK} chars · Appears bottom-right · Auto-saved</p>
            </div>
            <div className={`rounded-xl px-4 py-3 text-xs ${hint}`}>💡 <strong className={d ? "text-gray-300" : "text-gray-600"}>PC:</strong> Ctrl+V / ⌘+V outside text fields to paste a copied image.</div>
          </div>
        </StepCard>

        {/* STEP 2 */}
        <StepCard id="STEP 2" title="Language & Headline" badge={s2Badge} isOpen={openSteps.s2} onToggle={() => toggleStep("s2")} dark={d}>
          <div className="pt-3 space-y-3">
            <div className="space-y-1.5">
              <label className={`text-xs font-semibold ${sub}`}>🌐 Language</label>
              <select value={selectedLang.code} onChange={e => { const f = LANGUAGES.find(l => l.code === e.target.value); if (f) setSelectedLang(f); }}
                className={`w-full border rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-500 transition-all ${sel}`}>
                {LANGUAGES.map(l => <option key={l.code} value={l.code}>{l.label}</option>)}
              </select>
              {selectedLang.rtl && <p className="text-xs text-green-400 font-semibold">↩️ RTL active — native Arabic/Urdu glyph shaping on canvas.</p>}
            </div>
            <div className="space-y-1.5">
              <label className={`text-xs font-semibold ${sub}`}>Headline Text</label>
              <textarea value={headline} onChange={e => setHeadline(e.target.value.slice(0, MAX_HEADLINE))}
                placeholder={selectedLang.rtl ? "یہاں سرخی درج کریں…" : "Enter your news headline here…"}
                dir={selectedLang.rtl ? "rtl" : "ltr"} rows={4} maxLength={MAX_HEADLINE}
                className={`w-full border rounded-xl px-4 py-3 text-sm resize-none focus:outline-none focus:ring-2 transition-all ${inp}`}/>
              <p className={`text-xs ${sub}`}>{headline.length}/{MAX_HEADLINE} chars · Auto-wraps · Font auto-shrinks if too tall/wide (min 24px)</p>
            </div>
          </div>
        </StepCard>

        {/* STEP 3 */}
        <StepCard id="STEP 3" title="Font, Size & Style" badge={s3Badge} isOpen={openSteps.s3} onToggle={() => toggleStep("s3")} dark={d}>
          <div className="pt-3 space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label className={`text-xs font-semibold ${sub}`}>Headline Font</label>
                <select value={selectedFont.label} onChange={e => { const f = FONTS.find(x => x.label === e.target.value); if (f) setSelectedFont(f); }}
                  className={`w-full border rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-500 transition-all ${sel}`}>
                  {FONTS.map(f => <option key={f.label} value={f.label}>{f.label}</option>)}
                </select>
              </div>
              <div className="space-y-1.5">
                <label className={`text-xs font-semibold ${sub}`}>Headline Size</label>
                <select value={selectedSize.value} onChange={e => { const s = SIZES.find(x => x.value === Number(e.target.value)); if (s) setSelectedSize(s); }}
                  className={`w-full border rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-green-500 transition-all ${sel}`}>
                  {SIZES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
                </select>
              </div>
            </div>
            <div className={`rounded-xl px-4 py-3 text-center overflow-hidden ${hint}`}>
              <span style={{ fontFamily: selectedFont.family, fontSize: `${Math.round(selectedSize.value * 0.48)}px`, fontWeight: "bold", color: d ? "#fff" : "#111" }}>Opal Press — اردو</span>
            </div>
            <div className={`rounded-xl border p-4 space-y-3 ${ic}`}>
              <div><p className={`text-sm font-bold ${secH}`}>✨ Upload Custom Font</p>              <p className={`text-xs mt-0.5 ${sub}`}>.ttf / .otf / .woff / .woff2 — max 30MB · magic-byte validated · persists in browser</p></div>
              <div className="flex gap-2">
                {/* Same overlay fix for font upload */}
                <div style={{ position: "relative", flex: 1, minHeight: 44 }}>
                  <div
                    className={`flex items-center justify-center py-3 rounded-xl text-sm font-bold ${green} ${fontLoading ? "opacity-50" : ""}`}
                    style={{ minHeight: 44, userSelect: "none", pointerEvents: "none" }}
                  >
                    {fontLoading ? "⏳ Loading…" : "📁 Upload Font File"}
                  </div>
                  <input
                    type="file"
                    accept=".ttf,.otf,.woff,.woff2"
                    disabled={fontLoading}
                    style={{ position: "absolute", inset: 0, opacity: 0, width: "100%", height: "100%", cursor: fontLoading ? "not-allowed" : "pointer", fontSize: 0 }}
                    onChange={e => { if (e.target.files?.[0]) { handleFontUpload(e.target.files[0]); e.target.value = null; } }}
                  />
                </div>
                {customFont && <button type="button" onClick={clearCustomFont} className={`px-4 py-2 rounded-xl text-sm font-bold transition-all ${d ? "bg-red-900 hover:bg-red-800 text-red-300" : "bg-red-100 hover:bg-red-200 text-red-700"}`} aria-label="Clear custom font">🗑️</button>}
              </div>
              {customFont && <p className={`text-xs font-semibold ${d ? "text-green-400" : "text-green-600"}`}>✅ Active: {customFont.name}</p>}
              {fontMsg    && <p className={`text-xs font-semibold ${fontMsg.startsWith("❌") ? (d ? "text-red-400" : "text-red-600") : (d ? "text-green-400" : "text-green-600")}`}>{fontMsg}</p>}
            </div>
            <div className={`rounded-xl border p-4 space-y-4 ${ic}`}>
              <p className={`text-sm font-bold ${secH}`}>🎛️ Layout Style</p>
              <SliderRow label="Gradient Strength" value={gradientStrength} min={0}   max={1}   step={0.05} onChange={setGradientStrength} format={v => `${Math.round(v * 100)}%`}  dark={d}/>
              <SliderRow label="Line Height"        value={lineHeightMult}  min={1.0} max={2.0} step={0.05} onChange={setLineHeightMult}   format={v => `${v.toFixed(2)}×`}          dark={d}/>
              <div className="flex items-center justify-between">
                <div><p className={`text-xs font-semibold ${sub}`}>Text Shadow</p><p className={`text-xs ${sub} mt-0.5`}>Drop shadow behind headline</p></div>
                <div className="flex items-center gap-2"><span className={`text-xs font-semibold ${sub}`}>{shadowEnabled ? "On" : "Off"}</span><Toggle checked={shadowEnabled} onChange={setShadowEnabled}/></div>
              </div>
            </div>
          </div>
        </StepCard>

        {/* STEP 4 */}
        <StepCard id="STEP 4" title="Word Highlights" badge={s4Badge} isOpen={openSteps.s4} onToggle={() => toggleStep("s4")} dark={d}>
          <div className="pt-3 space-y-3">
            <p className={`text-xs ${sub}`}>Tap colour square → OS colour picker → any colour in the world. Up to 6 rules. Punctuation auto-stripped. Rules auto-saved.</p>
            <div className="space-y-2">{highlights.map((rule, i) => <HighlightRule key={i} rule={rule} index={i} onChange={updateRule} onRemove={removeRule} dark={d}/>)}</div>
            {highlights.length < 6 && (
              <button type="button" onClick={addRule} className={`w-full py-3 rounded-xl text-sm font-bold border-2 border-dashed transition-all ${d ? "border-gray-600 text-gray-400 hover:border-green-500 hover:text-green-400" : "border-gray-300 text-gray-400 hover:border-green-500 hover:text-green-600"}`}>
                + Add Highlight Rule ({highlights.length}/6)
              </button>
            )}
          </div>
        </StepCard>

        {/* Export format */}
        <div className={`rounded-2xl border overflow-hidden ${d ? "bg-gray-900 border-gray-800" : "bg-white border-gray-200 shadow-sm"}`}>
          <div className="px-5 py-4"><p className={`text-sm font-bold ${secH}`}>📤 Export Format</p></div>
          <div className="px-5 pb-4 space-y-2">
            <div className="grid grid-cols-3 gap-2">
              {EXPORT_FMTS.map(f => (
                <button key={f.fmt} type="button" onClick={() => setExportFmt(f)}
                  className={`py-3 px-2 rounded-xl text-center text-xs font-bold border-2 transition-all ${exportFmt.fmt === f.fmt ? (d ? "border-green-500 bg-green-900/30 text-green-300" : "border-green-500 bg-green-50 text-green-700") : (d ? "border-gray-700 text-gray-400 hover:border-gray-500" : "border-gray-200 text-gray-500 hover:border-gray-400")}`}>
                  <span className="block text-sm">{f.label}</span>
                  <span className="block opacity-70 font-normal">{f.sublabel}</span>
                </button>
              ))}
            </div>
            <p className={`text-xs ${sub}`}>WebP auto-falls back to PNG if unsupported by your browser.</p>
          </div>
        </div>

        {/* Generate */}
        <button type="button" onClick={generate} disabled={loading}
          className={`w-full py-4 rounded-2xl font-black text-base tracking-wide shadow-lg transition-all active:scale-95 disabled:opacity-50 disabled:cursor-not-allowed ${green}`}>
          {loading
            ? <span className="flex items-center justify-center gap-2"><svg className="animate-spin w-5 h-5" viewBox="0 0 24 24" fill="none"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8z"/></svg>Compositing…</span>
            : "⚡ Generate Final Poster"}
        </button>
        <p className={`text-center text-xs ${sub}`}>Keyboard shortcut: <strong>Ctrl+Enter</strong> (⌘+Enter on Mac) · only outside text fields</p>

        {status.msg && (
          <div className={`rounded-xl px-5 py-3 text-sm font-medium border ${status.type === "error" ? "bg-red-950 border-red-700 text-red-300" : "bg-green-950 border-green-700 text-green-300"}`}>
            {status.msg}
          </div>
        )}

        {/* Output */}
        {outputSrc && (
          <div className="space-y-3" ref={outputRef}>
            <div className="flex items-center justify-between">
              <p className={`text-sm font-bold ${secH}`}>🖼️ Final Poster</p>
              <div className="flex items-center gap-1.5">
                <span className={`text-xs ${sub}`}>Zoom:</span>
                {[1, 1.5, 2].map(z => (
                  <button key={z} type="button" onClick={() => setZoomLevel(z)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all ${zoomLevel === z ? (d ? "bg-green-600 text-white" : "bg-green-500 text-white") : (d ? "bg-gray-700 text-gray-300" : "bg-gray-200 text-gray-600")}`}>
                    {z}×
                  </button>
                ))}
              </div>
            </div>
            {/* FIX: constrained height container prevents layout explosion on mobile at 2× */}
            <div style={{ overflow: zoomLevel > 1 ? "auto" : "visible", borderRadius: 16, border: "2px solid #22c55e", maxHeight: zoomLevel > 1 ? "70vh" : "none" }}>
              <div style={{ transformOrigin: "top left", transform: `scale(${zoomLevel})`, width: `${100 / zoomLevel}%`, transition: "transform 0.25s" }}>
                <img src={outputSrc} alt="Generated Opal Press poster" className="w-full block" style={{ borderRadius: zoomLevel > 1 ? 0 : 14 }}/>
              </div>
            </div>
            <button type="button" onClick={downloadImage} className={`w-full py-4 rounded-2xl font-black text-base shadow-lg transition-all active:scale-95 ${green}`}>
              ⬇️ Download Poster (1080×1350)
            </button>
            {dlMsg && <p className="text-center text-sm font-semibold text-green-400">{dlMsg}</p>}
            <div className={`rounded-xl px-4 py-3 text-xs text-center ${hint}`}>
              <strong className={d ? "text-gray-300" : "text-gray-600"}>Mobile:</strong> Long-press image → Save to Photos &nbsp;|&nbsp;
              <strong className={d ? "text-gray-300" : "text-gray-600"}>PC:</strong> Right-click → Save Image As
            </div>
          </div>
        )}
      </div>
      <p className={`text-center text-xs pb-8 ${sub}`}>100% local · No AI · No internet · No data leaves your device</p>
    </div>
  );
}