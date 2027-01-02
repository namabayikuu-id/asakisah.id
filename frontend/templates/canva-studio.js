(() => {
  if (window.__CANVA_STUDIO_BOOTED__) return;
  window.__CANVA_STUDIO_BOOTED__ = true;
  window.__CANVA_STUDIO_ACTIVE__ = true;

  const cfg = window.CANVA_STUDIO_CONFIG || {};
  const params = new URLSearchParams(location.search);
  const pathMatch = location.pathname.match(/\/templates\/([^/]+)\//i);
  const slug = (cfg.slug || (pathMatch ? decodeURIComponent(pathMatch[1]) : 'template')).toLowerCase();
  const titleLabel = cfg.name || cfg.title || slug.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
  const clientId = Number(params.get('clientId')) || null;
  const isClientPortal = params.get('portal') === 'client' && Boolean(clientId);
  const publicSlug = (params.get('invitation') || '').trim().toLowerCase() || null;
  const guestParam = (params.get('to') || '').trim();
  const editMode = params.get('edit') === '1' && !publicSlug;

  const apiOrigin = location.protocol === 'file:'
    ? 'http://localhost:4000'
    : /^(localhost|127\.0\.0\.1)$/i.test(location.hostname) ? `${location.protocol}//${location.hostname}:4000` : location.origin;
  const apiUrl = `${apiOrigin}/api`;
  const designPath = clientId
    ? (isClientPortal ? `/client-portal/orders/${clientId}/design` : `/client-workspace/${clientId}/design`)
    : `/invitation-templates/${slug}/design`;
  const revisionsPath = clientId
    ? (isClientPortal ? `/client-portal/orders/${clientId}/revisions` : `/client-workspace/${clientId}/revisions`)
    : `/invitation-templates/${slug}/revisions`;
  const assetsPath = isClientPortal ? `/client-portal/orders/${clientId}/assets` : `/client-workspace/${clientId}/assets`;
  const uploadsListPath = isClientPortal ? `/client-portal/orders/${clientId}/uploads` : `/workspace-uploads?clientId=${clientId}`;
  const uploadsPostPath = isClientPortal ? `/client-portal/orders/${clientId}/uploads` : '/workspace-uploads';
  const uploadDownloadUrl = (uploadId) => (
    isClientPortal
      ? `${apiUrl}/client-portal/orders/${clientId}/uploads/${uploadId}/download`
      : `${apiUrl}/workspace-uploads/${uploadId}/download`
  );
  const storageKey = clientId
    ? `invitation-design:${slug}:v2:client:${clientId}`
    : `invitation-design:${slug}:v2`;
  const legacyStorageKey = clientId
    ? `invitation-design:${slug}:client:${clientId}`
    : `invitation-design:${slug}`;

  const GOOGLE_FONTS = [
    { label: 'Default Template', value: '' },
    { label: 'Cormorant Garamond (Serif Elegan)', value: "'Cormorant Garamond', Georgia, serif" },
    { label: 'Playfair Display (Klasik)', value: "'Playfair Display', Georgia, serif" },
    { label: 'Cinzel (Kerajaan)', value: "'Cinzel', Georgia, serif" },
    { label: 'Marcellus (Adat Klasik)', value: "'Marcellus', Georgia, serif" },
    { label: 'Lora (Editorial)', value: "'Lora', Georgia, serif" },
    { label: 'Great Vibes (Kaligrafi)', value: "'Great Vibes', cursive" },
    { label: 'Dancing Script (Romantis)', value: "'Dancing Script', cursive" },
    { label: 'Alex Brush (Skrip Halus)', value: "'Alex Brush', cursive" },
    { label: 'Sacramento (Minimal Script)', value: "'Sacramento', cursive" },
    { label: 'Plus Jakarta Sans (Modern)', value: "'Plus Jakarta Sans', sans-serif" },
    { label: 'Montserrat (Rapi)', value: "'Montserrat', sans-serif" },
    { label: 'Manrope (Bersih)', value: "'Manrope', sans-serif" },
    { label: 'Poppins (Ramah)', value: "'Poppins', sans-serif" },
    { label: 'Work Sans (Ringkas)', value: "'Work Sans', sans-serif" }
  ];

  const PALETTES = [
    { name: 'Royal Gold', primary: '#1f1a17', accent: '#c9a24b', text: '#f8f2e4', font: "'Cormorant Garamond', Georgia, serif" },
    { name: 'Sogan Jawa', primary: '#2d1c12', accent: '#d4a84f', text: '#fff7e8', font: "'Marcellus', Georgia, serif" },
    { name: 'Romantic Sage', primary: '#2f4538', accent: '#c5d6c0', text: '#f6faf5', font: "'Playfair Display', Georgia, serif" },
    { name: 'Maroon Klasik', primary: '#5c141c', accent: '#e7c17a', text: '#fff5f5', font: "'Cinzel', Georgia, serif" },
    { name: 'Ivory Minimalis', primary: '#faf7f2', accent: '#8b6f47', text: '#241f1c', font: "'Lora', Georgia, serif" },
    { name: 'Ocean Navy', primary: '#162844', accent: '#93c5fd', text: '#f0f7ff', font: "'Playfair Display', Georgia, serif" },
    { name: 'Dusty Rose', primary: '#4a2531', accent: '#f3b8c8', text: '#fff4f7', font: "'Great Vibes', cursive" },
    { name: 'Emerald Velvet', primary: '#12352c', accent: '#e2c275', text: '#f2fbf7', font: "'Cormorant Garamond', Georgia, serif" }
  ];

  const state = {
    elements: [],
    sections: [],
    customElements: [],
    selected: null,
    selectedCustomId: null,
    activeSectionIndex: 0,
    activeTab: 'pages',
    elementFilter: 'all',
    elementSearch: '',
    viewport: 'mobile',
    zoom: 100,
    showGuides: false,
    originalSnapshot: null,
    history: [],
    historyIndex: -1,
    hasLocalEdits: false,
    workspaceMeta: null,
    uploads: [],
    uploadUrls: new Map(),
    musicLibrary: [],
    backsoundUploadId: null,
    backsoundPreset: null,
    backsoundUrl: null,
    backsoundExternal: null,
    externalAudioCtrl: null,
    revisions: [],
    gallery: null,
    hidePhotos: false,
    theme: { primaryColor: '', accentColor: '', fontFamily: '' }
  };

  function token() {
    return localStorage.getItem('admin_dashboard_token');
  }

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>'"]/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'
    })[c]);
  }

  let _colorProbeCtx = null;
  function parseCssColor(value) {
    if (!value) return null;
    const raw = String(value).trim();
    if (!raw || raw === 'transparent' || raw === 'none') return null;
    const hex3 = raw.match(/^#([0-9a-f]{3})$/i);
    if (hex3) {
      const h = hex3[1];
      return { r: parseInt(h[0] + h[0], 16), g: parseInt(h[1] + h[1], 16), b: parseInt(h[2] + h[2], 16), a: 1 };
    }
    const hex6 = raw.match(/^#([0-9a-f]{6})([0-9a-f]{2})?$/i);
    if (hex6) {
      const h = hex6[1];
      const a = hex6[2] ? parseInt(hex6[2], 16) / 255 : 1;
      return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a };
    }
    const srgb = raw.match(/^color\(\s*srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+%?))?\s*\)$/i);
    if (srgb) {
      const clamp = (v) => Math.max(0, Math.min(255, Math.round(v * 255)));
      let a = 1;
      if (srgb[4] !== undefined) a = srgb[4].endsWith('%') ? parseFloat(srgb[4]) / 100 : parseFloat(srgb[4]);
      return { r: clamp(parseFloat(srgb[1])), g: clamp(parseFloat(srgb[2])), b: clamp(parseFloat(srgb[3])), a };
    }
    const rgba = raw.match(/^rgba?\(\s*([\d.]+%?)[,\s]+([\d.]+%?)[,\s]+([\d.]+%?)(?:[,/\s]+([\d.]+%?))?\s*\)$/i);
    if (rgba) {
      const chan = (tok) => Math.max(0, Math.min(255, Math.round(tok.endsWith('%') ? (parseFloat(tok) / 100) * 255 : parseFloat(tok))));
      let a = 1;
      if (rgba[4] !== undefined) a = rgba[4].endsWith('%') ? parseFloat(rgba[4]) / 100 : parseFloat(rgba[4]);
      return { r: chan(rgba[1]), g: chan(rgba[2]), b: chan(rgba[3]), a };
    }
    try {
      if (!_colorProbeCtx) {
        const c = document.createElement('canvas');
        c.width = 1;
        c.height = 1;
        _colorProbeCtx = c.getContext('2d', { willReadFrequently: true });
      }
      if (_colorProbeCtx) {
        _colorProbeCtx.clearRect(0, 0, 1, 1);
        _colorProbeCtx.fillStyle = '#000000';
        _colorProbeCtx.fillStyle = raw;
        _colorProbeCtx.fillRect(0, 0, 1, 1);
        const d = _colorProbeCtx.getImageData(0, 0, 1, 1).data;
        return { r: d[0], g: d[1], b: d[2], a: d[3] / 255 };
      }
    } catch { /* ignore */ }
    return null;
  }

  function relativeLuminance(rgb) {
    const ch = (v) => {
      const s = Math.max(0, Math.min(1, v / 255));
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * ch(rgb.r) + 0.7152 * ch(rgb.g) + 0.0722 * ch(rgb.b);
  }

  function contrastRatio(rgb1, rgb2) {
    const l1 = relativeLuminance(rgb1);
    const l2 = relativeLuminance(rgb2);
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  }

  function rgbToHex(value, fallback = '#111827') {
    if (!value) return fallback;
    if (/^#[0-9a-f]{6}$/i.test(String(value).trim())) return String(value).trim();
    const parsed = parseCssColor(value);
    if (!parsed) return fallback;
    return `#${[parsed.r, parsed.g, parsed.b].map((n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0')).join('')}`;
  }

  function injectAssets() {
    if (!document.querySelector('#canva-studio-css')) {
      const link = document.createElement('link');
      link.id = 'canva-studio-css';
      link.rel = 'stylesheet';
      link.href = window.__ASAKISAH_STATIC_SNAPSHOT__?.studioCssUrl || '../canva-studio.css?v=20270102-03';
      document.head.appendChild(link);
    }
    if (!document.querySelector('#canva-studio-fonts')) {
      const fonts = document.createElement('link');
      fonts.id = 'canva-studio-fonts';
      fonts.rel = 'stylesheet';
      fonts.href = 'https://fonts.googleapis.com/css2?family=Alex+Brush&family=Cinzel:wght@400;600;700&family=Cormorant+Garamond:ital,wght@0,400;0,600;0,700;1,400&family=Dancing+Script:wght@500;700&family=Great+Vibes&family=Lora:ital,wght@0,400;0,600;1,400&family=Manrope:wght@400;600;700&family=Marcellus&family=Montserrat:wght@400;600;700&family=Playfair+Display:ital,wght@0,400;0,600;0,700;1,400&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=Poppins:wght@400;600;700&family=Sacramento&family=Work+Sans:wght@400;600&display=swap';
      document.head.appendChild(fonts);
    }
  }

  async function apiRequest(path, options = {}, requiresAuth = true) {
    const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
    if (requiresAuth && token()) headers.Authorization = `Bearer ${token()}`;
    const response = await fetch(`${apiUrl}${path}`, { ...options, headers });
    const data = response.status === 204 ? null : await response.json().catch(() => ({}));
    if (!response.ok) {
      const err = new Error(data?.message || 'Permintaan gagal diproses.');
      err.status = response.status;
      err.code = data?.code || null;
      throw err;
    }
    return data;
  }

  function showToast(message) {
    let toast = document.querySelector('#cs-studio-toast');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'cs-studio-toast';
      toast.className = 'cs-studio-toast';
      document.body.appendChild(toast);
    }
    toast.textContent = message;
    toast.classList.add('is-visible');
    clearTimeout(toast._timer);
    toast._timer = setTimeout(() => toast.classList.remove('is-visible'), 2600);
  }

  function setSaveStatus(text, type = '') {
    const el = document.querySelector('#cs-save-status');
    if (!el) return;
    el.textContent = text;
    el.className = `cs-save-pill ${type ? `is-${type}` : ''}`;
  }

  function formatBytesShort(bytes) {
    const n = Number(bytes || 0);
    if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MB`;
    if (n >= 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
    return `${n} B`;
  }

  function canvasToBlobAsync(canvas, mime, quality) {
    return new Promise((resolve) => {
      canvas.toBlob((blob) => resolve(blob || null), mime, quality);
    });
  }

  function replaceFileExt(name, mime) {
    const ext = mime === 'image/webp' ? '.webp' : mime === 'image/png' ? '.png' : '.jpg';
    const base = String(name || 'photo').replace(/\.[^.]+$/, '');
    return `${base}${ext}`;
  }

  async function compressImageFile(file, options = {}) {
    if (!file?.type?.startsWith('image/')) throw new Error('Pilih file gambar yang valid.');
    if (file.size > 25 * 1024 * 1024) throw new Error('Ukuran file foto asli terlalu besar (maks 25 MB).');

    // Support legacy positional args (file, maxDim, quality) as well as options object
    const opts = typeof options === 'number'
      ? { maxDim: options, quality: arguments[2] ?? 0.82 }
      : (options || {});
    const preset = opts.preset || 'photo';
    const presets = {
      gallery: { maxDim: 1200, quality: 0.78, targetMaxBytes: 170 * 1024 },
      background: { maxDim: 1600, quality: 0.80, targetMaxBytes: 320 * 1024 },
      photo: { maxDim: 1400, quality: 0.82, targetMaxBytes: 260 * 1024 }
    };
    const baseCfg = presets[preset] || presets.photo;
    let maxDim = opts.maxDim || baseCfg.maxDim;
    const startQuality = opts.quality || baseCfg.quality;
    const targetMaxBytes = opts.targetMaxBytes || baseCfg.targetMaxBytes;

    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      const objUrl = URL.createObjectURL(file);
      el.onload = () => { URL.revokeObjectURL(objUrl); resolve(el); };
      el.onerror = () => { URL.revokeObjectURL(objUrl); reject(new Error('File gambar tidak dapat dibuka.')); };
      el.src = objUrl;
    });

    const renderToCanvas = (limit) => {
      const scale = Math.min(1, limit / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      return canvas;
    };

    const encodeBest = async (canvas, q) => {
      // Prefer WebP (supports transparency + 60-85% smaller than PNG/JPEG), fallback to JPEG
      const webpBlob = await canvasToBlobAsync(canvas, 'image/webp', q);
      if (webpBlob && webpBlob.type === 'image/webp') {
        return { blob: webpBlob, mimeType: 'image/webp' };
      }
      const fallbackMime = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
      const fallbackBlob = await canvasToBlobAsync(canvas, fallbackMime, q);
      if (!fallbackBlob) throw new Error('Gambar tidak dapat diproses.');
      return { blob: fallbackBlob, mimeType: fallbackBlob.type || fallbackMime };
    };

    let canvas = renderToCanvas(maxDim);
    const qualities = [startQuality, 0.72, 0.64, 0.56];
    let result = await encodeBest(canvas, qualities[0]);

    for (let i = 1; i < qualities.length && result.blob.size > targetMaxBytes; i += 1) {
      result = await encodeBest(canvas, qualities[i]);
    }

    // One extra gentle downscale pass if still over target size
    if (result.blob.size > targetMaxBytes && maxDim > 900) {
      maxDim = Math.round(maxDim * 0.78);
      canvas = renderToCanvas(maxDim);
      result = await encodeBest(canvas, 0.68);
    }

    const dataUrl = await blobToDataUrl(result.blob);
    return {
      dataUrl,
      blob: result.blob,
      mimeType: result.mimeType,
      originalName: replaceFileExt(file.name, result.mimeType),
      originalBytes: file.size,
      compressedBytes: result.blob.size,
      width: canvas.width,
      height: canvas.height
    };
  }

  function fileToBase64(fileOrBlob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(',')[1]);
      reader.onerror = () => reject(new Error('File tidak dapat dibaca.'));
      reader.readAsDataURL(fileOrBlob);
    });
  }

  function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error('File tidak dapat dikonversi.'));
      reader.readAsDataURL(blob);
    });
  }

  // ===========================================================================
  // UNIVERSAL ELEMENT & SECTION DISCOVERY (Works for ALL 13+ templates)
  // ===========================================================================
  function discoverStageAndElements() {
    // Identify primary stage container for viewport switching & zoom
    const stageCandidate = document.querySelector('main#app')
      || document.querySelector('#satuMomen')
      || document.querySelector('main')
      || document.body.firstElementChild;
    if (stageCandidate && stageCandidate.id !== 'canva-studio-root') {
      stageCandidate.setAttribute('data-cs-stage', 'true');
    }

    // Identify sections/slides for Pages Navigator & custom element anchoring
    let sections = [...document.querySelectorAll('li.satumomen_slide')];
    if (!sections.length) {
      sections = [...document.querySelectorAll('main section, body > section, header.hero, footer.footer')];
    }
    if (!sections.length && stageCandidate) {
      sections = [stageCandidate];
    }
    state.sections = sections;
    sections.forEach((sec, idx) => {
      sec.dataset.csSectionIndex = String(idx);
      if (getComputedStyle(sec).position === 'static') {
        sec.style.position = 'relative';
      }
    });

    // Discover editable elements with full backward compatibility
    const hasSatumomenEditable = document.querySelectorAll('.editable').length > 0;
    const galleryImages = [...document.querySelectorAll('img.lightbox')];
    const portraitImages = [...document.querySelectorAll('.rounded-full img, .profile img, .gallery img')];
    const bgSessions = [...document.querySelectorAll('.container-mobile[style*="background-image"], li.satumomen_slide[style*="background-image"]')];
    const whatsappLinks = [...document.querySelectorAll('a[href*="wa.me"], a[href*="api.whatsapp.com"]')];
    const mapFrames = [...document.querySelectorAll('iframe.maps-embed, iframe#map-frame, iframe[src*="google.com/maps"], iframe[src*="maps.google"], iframe[src*="place.html"]')];
    const mapLinks = [...document.querySelectorAll('a.btn-maps-link, a#map-link, a[href*="google.com/maps"], a[href*="maps.google"], a[href*="maps.app.goo.gl"], a[href*="goo.gl/maps"]')]
      .filter((a) => !whatsappLinks.includes(a));

    let textNodes = [];
    let imageNodes = [];

    if (cfg.textSelector) {
      textNodes = [...document.querySelectorAll(cfg.textSelector)];
    } else if (hasSatumomenEditable) {
      textNodes = [...document.querySelectorAll('.editable')];
    } else {
      // Semantic fallback for custom HTML templates (like adat-jawa or future templates)
      textNodes = [...document.querySelectorAll(
        '.hero h1, .hero h2, .hero p, .quote h2, .quote p, .profile h3, .profile p, .event-card h3, .event-card p, .map-card h3, .map-card p, .section-heading h2, .section-heading p:not(.eyebrow), .gift-card h3, .gift-card code, .footer p, .footer strong, main h1, main h2, main h3, main p'
      )].filter((el) => !el.closest('#canva-studio-root, nav, dialog, form, .toast'));
    }

    if (cfg.imageSelector) {
      imageNodes = [...document.querySelectorAll(cfg.imageSelector)];
    } else if (hasSatumomenEditable) {
      imageNodes = [...document.querySelectorAll('.image-editable img'), ...galleryImages, ...portraitImages];
    } else {
      imageNodes = [...document.querySelectorAll('.profile img, .gallery img, main img')]
        .filter((img) => !img.closest('#canva-studio-root, dialog'));
    }

    state.elements = [...new Set([
      ...textNodes,
      ...imageNodes,
      ...bgSessions,
      ...whatsappLinks,
      ...mapFrames,
      ...mapLinks
    ])].filter((el) => el && !el.closest('#canva-studio-root'));

    state.elements.forEach((el, idx) => {
      el.dataset.csId = String(idx);
      el.dataset.csEditable = 'true';
      let kind = 'text';
      if (mapFrames.includes(el)) kind = 'map';
      else if (mapLinks.includes(el)) kind = 'map-link';
      else if (whatsappLinks.includes(el)) kind = 'whatsapp';
      else if (bgSessions.includes(el)) kind = 'background';
      else if (galleryImages.includes(el)) kind = 'gallery';
      else if (el.matches('img')) kind = 'image';
      el.dataset.csKind = kind;
      if (kind === 'text') el.contentEditable = 'false';
    });
  }

  // ===========================================================================
  // COMPACT STICKER FLOATING BOTTOM NAVBAR (ALL TEMPLATES)
  // ===========================================================================
  const NAV_STICKER_SVGS = {
    sampul: '<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M4 10.5L12 4.5L20 10.5V18.5C20 19.6 19.1 20.5 18 20.5H6C4.9 20.5 4 19.6 4 18.5V10.5Z" fill="currentColor" fill-opacity="0.2" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round"/><path d="M12 15.6C12 15.6 9.3 13.9 9.3 12.1C9.3 11.2 10 10.5 10.9 10.5C11.4 10.5 11.8 10.8 12 11.2C12.2 10.8 12.6 10.5 13.1 10.5C14 10.5 14.7 11.2 14.7 12.1C14.7 13.9 12 15.6 12 15.6Z" fill="currentColor"/></svg>',
    mempelai: '<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><circle cx="9.2" cy="13.2" r="4.6" fill="currentColor" fill-opacity="0.18" stroke="currentColor" stroke-width="1.75"/><circle cx="14.8" cy="13.2" r="4.6" fill="currentColor" fill-opacity="0.18" stroke="currentColor" stroke-width="1.75"/><path d="M12 8.2L10.3 6.5C9.6 5.8 9.7 4.7 10.5 4.2C11.1 3.8 11.7 4.1 12 4.6C12.3 4.1 12.9 3.8 13.5 4.2C14.3 4.7 14.4 5.8 13.7 6.5L12 8.2Z" fill="currentColor"/></svg>',
    acara: '<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><rect x="3.5" y="5.5" width="17" height="15" rx="3.5" fill="currentColor" fill-opacity="0.18" stroke="currentColor" stroke-width="1.75"/><path d="M3.5 10H20.5" stroke="currentColor" stroke-width="1.6"/><path d="M8 3.5V6.8M16 3.5V6.8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M12 17.3C12 17.3 9.4 15.7 9.4 14C9.4 13.2 10 12.6 10.8 12.6C11.3 12.6 11.7 12.9 12 13.3C12.3 12.9 12.7 12.6 13.2 12.6C14 12.6 14.6 13.2 14.6 14C14.6 15.7 12 17.3 12 17.3Z" fill="currentColor"/></svg>',
    lokasi: '<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M12 21C12 21 18.2 15.4 18.2 10.2C18.2 6.8 15.4 4 12 4C8.6 4 5.8 6.8 5.8 10.2C5.8 15.4 12 21 12 21Z" fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round"/><circle cx="12" cy="10" r="2.4" fill="currentColor"/></svg>',
    kisah: '<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M4.5 6.5C4.5 5.4 5.4 4.5 6.5 4.5H10.5C11.3 4.5 12 5.2 12 6V19.5C12 18.7 11.3 18 10.5 18H5.5C4.9 18 4.5 17.6 4.5 17V6.5Z" fill="currentColor" fill-opacity="0.18" stroke="currentColor" stroke-width="1.65" stroke-linejoin="round"/><path d="M19.5 6.5C19.5 5.4 18.6 4.5 17.5 4.5H13.5C12.7 4.5 12 5.2 12 6V19.5C12 18.7 12.7 18 13.5 18H18.5C19.1 18 19.5 17.6 19.5 17V6.5Z" fill="currentColor" fill-opacity="0.18" stroke="currentColor" stroke-width="1.65" stroke-linejoin="round"/><circle cx="16" cy="9.5" r="1.3" fill="currentColor"/></svg>',
    galeri: '<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><rect x="3.5" y="4.5" width="17" height="15" rx="3.2" fill="currentColor" fill-opacity="0.18" stroke="currentColor" stroke-width="1.75"/><circle cx="9" cy="9.5" r="1.6" fill="currentColor"/><path d="M4.5 16.8L9.2 12.4C9.7 11.9 10.5 11.9 11 12.4L13.4 14.7L15.3 13C15.8 12.5 16.6 12.5 17.1 13L19.8 15.8" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    doa: '<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M15.4 4.2C14.7 4.07 14 4 13.3 4C8.9 4 5.4 7.5 5.4 11.9C5.4 16.3 8.9 19.8 13.3 19.8C15.8 19.8 18 18.6 19.4 16.8C18.5 17.1 17.5 17.2 16.5 17.1C12.8 16.6 10.2 13.2 10.7 9.5C11.1 7.1 12.9 5.1 15.4 4.2Z" fill="currentColor" fill-opacity="0.24" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M17.5 7L18.1 8.6L19.7 9.2L18.1 9.8L17.5 11.4L16.9 9.8L15.3 9.2L16.9 8.6L17.5 7Z" fill="currentColor"/></svg>',
    angpao: '<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><rect x="4" y="10" width="16" height="10" rx="2.4" fill="currentColor" fill-opacity="0.18" stroke="currentColor" stroke-width="1.75"/><rect x="3" y="7" width="18" height="3.5" rx="1.4" fill="currentColor" fill-opacity="0.28" stroke="currentColor" stroke-width="1.65"/><path d="M12 7V20" stroke="currentColor" stroke-width="1.7"/><path d="M12 7C12 7 8.5 6.8 8.3 4.8C8.1 3.6 9.4 3 10.5 3.9C11.3 4.5 12 7 12 7ZM12 7C12 7 15.5 6.8 15.7 4.8C15.9 3.6 14.6 3 13.5 3.9C12.7 4.5 12 7 12 7Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
    rsvp: '<svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg"><rect x="3.5" y="5.5" width="17" height="13" rx="3" fill="currentColor" fill-opacity="0.18" stroke="currentColor" stroke-width="1.75"/><path d="M4.5 7.5L11.1 12.4C11.6 12.8 12.4 12.8 12.9 12.4L19.5 7.5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><path d="M14.8 15.5L16.2 16.9L19 14" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>'
  };

  function resolveNavStickerKey(href, labelText) {
    const h = String(href || '').toLowerCase();
    const t = String(labelText || '').toLowerCase();
    if (t.includes('doa')) return 'doa';
    if (h.includes('sampul') || h.includes('home') || h.includes('cover') || t.includes('sampul') || t.includes('beranda')) return 'sampul';
    if (h.includes('mempelai') || h.includes('couple') || t.includes('mempelai') || t.includes('pasangan') || t.includes('profil') || t.includes('ortu') || t.includes('host') || t.includes('keluarga')) return 'mempelai';
    if (h.includes('acara') || h.includes('event') || h.includes('jadwal') || t.includes('acara') || t.includes('jadwal')) return 'acara';
    if (h.includes('lokasi') || h.includes('map') || h.includes('peta') || t.includes('lokasi') || t.includes('peta')) return 'lokasi';
    if (h.includes('kisah') || h.includes('story') || t.includes('kisah')) return 'kisah';
    if (h.includes('galeri') || h.includes('gallery') || t.includes('galeri') || t.includes('foto') || t.includes('ilustrasi')) return 'galeri';
    if (h.includes('angpao') || h.includes('hadiah') || h.includes('gift') || t.includes('angpao') || t.includes('hadiah') || t.includes('kado') || t.includes('kasih')) return 'angpao';
    if (h.includes('rsvp') || h.includes('konfirmasi') || h.includes('ucapan') || t.includes('rsvp') || t.includes('ucapan')) return 'rsvp';
    return 'sampul';
  }

  function enhanceBottomNavbars() {
    const candidates = [...document.querySelectorAll('nav')].filter((nav) => {
      if (nav.closest('#canva-studio-root, header, .site-header')) return false;
      if (nav.classList.contains('desktop-nav')) return false;
      const links = nav.querySelectorAll('a[href^="#"]');
      if (links.length < 3) return false;
      const cls = nav.className || '';
      const cs = getComputedStyle(nav);
      return cls.includes('-nav') || nav.classList.contains('mobile-nav') || cs.position === 'fixed';
    });

    if (!candidates.length) return;

    candidates.forEach((nav) => {
      if (nav.dataset.csStickerNav === 'true') return;
      const links = [...nav.querySelectorAll('a[href^="#"]')];
      const navStyle = getComputedStyle(nav);
      const firstLink = links[0];
      const linkStyle = firstLink ? getComputedStyle(firstLink) : null;

      // Preserve template palette while refining into frosted glass sticker dock
      const rawBg = navStyle.backgroundColor;
      const rawBorder = navStyle.borderTopColor || navStyle.borderColor;
      const rawInk = linkStyle?.color || '#f8e9c0';

      const parsedBg = parseCssColor(rawBg);
      const effectiveBg = parsedBg && parsedBg.a > 0.05 ? parsedBg : { r: 16, g: 20, b: 28, a: 0.9 };
      if (parsedBg && parsedBg.a > 0.05) {
        nav.style.setProperty('--cs-dock-bg', `rgba(${parsedBg.r}, ${parsedBg.g}, ${parsedBg.b}, 0.92)`);
      }
      const parsedBorder = parseCssColor(rawBorder);
      if (parsedBorder && parsedBorder.a > 0.05) {
        const borderAlpha = Math.max(0.28, Math.min(0.65, parsedBorder.a));
        nav.style.setProperty('--cs-dock-border', `rgba(${parsedBorder.r}, ${parsedBorder.g}, ${parsedBorder.b}, ${borderAlpha.toFixed(2)})`);
      }
      let parsedInk = parseCssColor(rawInk) || { r: 248, g: 233, b: 192, a: 1 };
      if (contrastRatio(effectiveBg, parsedInk) < 4.5) {
        // Enforce crisp icon legibility against dock surface
        parsedInk = relativeLuminance(effectiveBg) < 0.36
          ? { r: 251, g: 245, b: 230, a: 1 }
          : { r: 28, g: 21, b: 16, a: 1 };
      }
      nav.style.setProperty('--cs-dock-ink', `rgb(${parsedInk.r}, ${parsedInk.g}, ${parsedInk.b})`);
      nav.style.setProperty('--cs-dock-hover-bg', `rgba(${parsedInk.r}, ${parsedInk.g}, ${parsedInk.b}, 0.14)`);
      nav.style.setProperty('--cs-dock-active-bg', `rgba(${parsedInk.r}, ${parsedInk.g}, ${parsedInk.b}, 0.22)`);
      nav.style.setProperty('--cs-dock-active-ring', `rgba(${parsedInk.r}, ${parsedInk.g}, ${parsedInk.b}, 0.42)`);

      links.forEach((a, idx) => {
        const label = a.textContent.replace(/\s+/g, ' ').trim() || a.getAttribute('aria-label') || `Bagian ${idx + 1}`;
        const href = a.getAttribute('href') || '#';
        const iconKey = resolveNavStickerKey(href, label);
        const svg = NAV_STICKER_SVGS[iconKey] || NAV_STICKER_SVGS.sampul;
        a.dataset.label = label;
        a.setAttribute('aria-label', label);
        a.setAttribute('title', label);
        a.innerHTML = `<span class="cs-nav-sticker" aria-hidden="true">${svg}</span><span class="cs-nav-sr">${escapeHtml(label)}</span>`;
        if (idx === 0) a.classList.add('is-active');

        a.addEventListener('click', (e) => {
          const targetId = href.startsWith('#') ? href.slice(1) : '';
          const targetEl = targetId ? document.getElementById(targetId) : null;
          if (!targetEl) return;
          e.preventDefault();
          links.forEach((l) => l.classList.toggle('is-active', l === a));
          targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
        });
      });

      nav.classList.add('cs-sticker-nav');
      nav.dataset.csStickerNav = 'true';
      document.body.classList.add('cs-has-sticker-nav');

      // ScrollSpy to highlight active section sticker smoothly
      const targets = links
        .map((a) => {
          const href = a.getAttribute('href') || '';
          const id = href.startsWith('#') ? href.slice(1) : '';
          const sec = id ? document.getElementById(id) : null;
          return sec ? { link: a, sec } : null;
        })
        .filter(Boolean);

      if ('IntersectionObserver' in window && targets.length) {
        const io = new IntersectionObserver((entries) => {
          const visible = entries
            .filter((entry) => entry.isIntersecting)
            .sort((a, b) => b.intersectionRatio - a.intersectionRatio);
          if (!visible.length) return;
          const activeSec = visible[0].target;
          const match = targets.find((t) => t.sec === activeSec);
          if (match) {
            links.forEach((l) => l.classList.toggle('is-active', l === match.link));
          }
        }, { rootMargin: '-28% 0px -48% 0px', threshold: [0.08, 0.25, 0.5] });
        targets.forEach((t) => io.observe(t.sec));
      }
    });
  }

  // ===========================================================================
  // DYNAMIC MULTI-PHOTO GRID GALLERY + OPERATOR GRID CONTROLS
  // ===========================================================================
  function discoverTemplateImagePool(initialGallerySrcs) {
    const pool = [];
    const pushUnique = (src) => {
      const clean = String(src || '').trim();
      if (!clean || clean.startsWith('data:') || clean.includes('ornament.svg')) return;
      if (!pool.includes(clean)) pool.push(clean);
    };

    initialGallerySrcs.forEach(pushUnique);

    // Inspect existing portrait/content images already on the template
    document.querySelectorAll('main img, section img').forEach((img) => {
      if (img.closest('#canva-studio-root, dialog, .frame')) return;
      const src = img.getAttribute('src') || '';
      if (/frame-|logo-|wayang|bunga-|gerbang-/i.test(src)) return;
      pushUnique(src);
    });

    // Extract hero background URL if it references a local template asset
    const heroEl = document.querySelector('#sampul, .hero, [class*="-hero"], [class*="-cover"]');
    if (heroEl) {
      const bg = getComputedStyle(heroEl).backgroundImage || '';
      const matches = [...bg.matchAll(/url\(["']?([^"')]+)["']?\)/gi)];
      matches.forEach((m) => {
        const raw = m[1];
        if (!raw) return;
        const assetMatch = raw.match(/(assets\/[^"'?#]+)$/i);
        if (assetMatch) pushUnique(assetMatch[1]);
      });
    }

    if (!pool.length) initialGallerySrcs.forEach((s) => s && pool.push(s));
    return pool;
  }

  function findGalleryContainer() {
    const galSection = document.querySelector('section#galeri, section#gallery, section[id*="galeri"], section[id*="gallery"]');
    if (galSection) {
      const grid = galSection.querySelector('[class*="gallery-grid"], [class*="galeri-grid"], #gallery, .gallery');
      if (grid && grid.querySelectorAll('img').length > 0) return grid;
    }
    // Satumomen template gallery grid fallback
    const satumomenGrids = [...document.querySelectorAll('li.satumomen_slide [style*="grid-template-columns"]')];
    for (const g of satumomenGrids) {
      if (g.querySelectorAll('img.lightbox').length >= 2) return g;
    }
    return null;
  }

  function initGalleryGrid() {
    const container = findGalleryContainer();
    if (!container) return;

    const existingImgs = [...container.querySelectorAll('img')];
    if (!existingImgs.length) return;

    // Detect original item wrapper class so border/background matches template theme
    const firstChild = container.firstElementChild;
    const itemClass = firstChild && firstChild.tagName !== 'IMG'
      ? [...firstChild.classList].filter((c) => !c.startsWith('cs-') && !c.startsWith('animate__')).join(' ')
      : '';

    const originalItems = existingImgs.map((img, i) => ({
      src: img.getAttribute('src') || '',
      alt: img.getAttribute('alt') || `Galeri ${i + 1}`,
      objectFit: img.style.objectFit || 'cover',
      objectPosition: img.style.objectPosition || 'center',
      filter: img.style.filter || ''
    }));

    const defaultPool = discoverTemplateImagePool(originalItems.map((it) => it.src));
    const isSatumomen = Boolean(container.closest('li.satumomen_slide'));

    // Upgrade 2-photo galleries to a balanced 6-photo responsive grid by default!
    const items = originalItems.map((it) => ({ ...it }));
    const targetInitialCount = items.length < 4 ? 6 : items.length;
    while (items.length < targetInitialCount && defaultPool.length > 0) {
      const idx = items.length;
      const src = defaultPool[idx % defaultPool.length];
      items.push({
        src,
        alt: `Galeri Momen ${idx + 1}`,
        objectFit: 'cover',
        objectPosition: idx >= defaultPool.length ? 'center 25%' : 'center',
        filter: ''
      });
    }

    state.gallery = {
      container,
      itemClass,
      isSatumomen,
      defaultPool,
      layout: items.length >= 6 ? 'grid-3' : 'grid-2',
      ratio: isSatumomen ? '1 / 1' : '4 / 5',
      gap: isSatumomen ? 6 : 10,
      radius: isSatumomen ? 8 : 12,
      items
    };

    container.dataset.csGalleryContainer = 'true';
    renderGalleryGrid();
    if (!editMode) setupGalleryLightbox();
  }

  function captureGalleryState() {
    if (!state.gallery) return undefined;
    return {
      layout: state.gallery.layout,
      ratio: state.gallery.ratio,
      gap: state.gallery.gap,
      radius: state.gallery.radius,
      items: state.gallery.items.map((it) => ({
        src: it.src,
        alt: it.alt,
        objectFit: it.objectFit || 'cover',
        objectPosition: it.objectPosition || 'center',
        filter: it.filter || ''
      }))
    };
  }

  function applyGalleryState(savedGallery) {
    if (!state.gallery || !savedGallery || typeof savedGallery !== 'object') return;
    if (typeof savedGallery.layout === 'string') state.gallery.layout = savedGallery.layout;
    if (typeof savedGallery.ratio === 'string') state.gallery.ratio = savedGallery.ratio;
    if (Number.isFinite(Number(savedGallery.gap))) state.gallery.gap = Math.max(0, Math.min(28, Number(savedGallery.gap)));
    if (Number.isFinite(Number(savedGallery.radius))) state.gallery.radius = Math.max(0, Math.min(32, Number(savedGallery.radius)));
    if (Array.isArray(savedGallery.items) && savedGallery.items.length > 0) {
      state.gallery.items = savedGallery.items.slice(0, 16).map((it, idx) => {
        const safeSrc = sanitizeSafeUrl(it?.src, { allowDataImage: true })
          || state.gallery.defaultPool[idx % Math.max(1, state.gallery.defaultPool.length)]
          || '';
        return {
          src: safeSrc,
          alt: String(it?.alt || `Galeri ${idx + 1}`).slice(0, 120),
          objectFit: ['cover', 'contain', 'fill'].includes(it?.objectFit) ? it.objectFit : 'cover',
          objectPosition: typeof it?.objectPosition === 'string' ? it.objectPosition : 'center',
          filter: typeof it?.filter === 'string' && !/(url\(|expression)/i.test(it.filter) ? it.filter : ''
        };
      });
    }
    renderGalleryGrid();
  }

  function renderGalleryToolbar() {
    if (!editMode || !state.gallery) return;
    const { container, items, layout } = state.gallery;
    let bar = container.previousElementSibling;
    if (!bar || !bar.classList.contains('cs-gallery-toolbar')) {
      bar = document.createElement('div');
      bar.className = 'cs-gallery-toolbar';
      container.parentElement?.insertBefore(bar, container);
    }

    const layoutLabels = {
      'grid-1': '1 Kolom',
      'grid-2': '2 Kolom',
      'grid-3': '3 Kolom',
      'grid-4': '4 Kolom',
      bento: 'Kolase Bento',
      masonry: 'Editorial'
    };
    const presets = [2, 4, 6, 8, 9, 12];

    bar.innerHTML = `
      <div class="cs-gal-tb-group">
        <span class="cs-gal-tb-label">🖼 Grid Galeri (${items.length} Foto · ${layoutLabels[layout] || 'Grid'})</span>
        ${presets.map((n) => `<button type="button" class="cs-gal-tb-btn ${items.length === n ? 'is-active' : ''}" data-cs-gal-count="${n}" title="Ubah menjadi ${n} foto">${n}</button>`).join('')}
      </div>
      <div class="cs-gal-tb-group">
        <button type="button" class="cs-gal-tb-btn" data-cs-gal-add title="Tambah 1 slot foto">＋ Foto</button>
        <label class="cs-gal-tb-btn is-lime" style="margin:0;cursor:pointer" title="Unggah beberapa foto sekaligus untuk mengisi grid">
          📤 Upload Banyak
          <input type="file" accept="image/*" multiple data-cs-gal-multi-upload style="display:none" />
        </label>
        <button type="button" class="cs-gal-tb-btn" data-cs-gal-config title="Buka pengaturan grid lengkap">⚙ Atur Grid</button>
      </div>
    `;
  }

  function renderGalleryGrid(preserveSelectionIndex = null) {
    if (!state.gallery) return;
    const { container, itemClass, layout, ratio, gap, radius, items } = state.gallery;

    container.classList.add('cs-gallery-grid-enhanced');
    container.dataset.csGalleryLayout = layout;
    container.style.setProperty('--cs-gal-gap', `${gap}px`);
    container.style.setProperty('--cs-gal-radius', `${radius}px`);
    container.style.setProperty('--cs-gal-ratio', ratio);
    if (state.gallery.isSatumomen) {
      container.style.height = 'auto';
    }

    container.innerHTML = '';
    items.forEach((item, idx) => {
      const tile = document.createElement('div');
      tile.className = `${itemClass ? `${itemClass} ` : ''}cs-gallery-tile`;
      tile.dataset.csGalleryTile = String(idx);

      const img = document.createElement('img');
      img.className = 'lightbox';
      img.src = item.src;
      img.alt = item.alt || `Galeri ${idx + 1}`;
      img.loading = 'lazy';
      img.decoding = 'async';
      img.dataset.csEditable = 'true';
      img.dataset.csKind = 'gallery';
      img.dataset.csGalleryIndex = String(idx);
      img.style.objectFit = item.objectFit || 'cover';
      if (item.objectPosition) img.style.objectPosition = item.objectPosition;
      if (item.filter) img.style.filter = item.filter;
      tile.appendChild(img);

      if (editMode) {
        const badge = document.createElement('span');
        badge.className = 'cs-tile-badge';
        badge.textContent = `#${idx + 1}`;
        tile.appendChild(badge);

        const acts = document.createElement('div');
        acts.className = 'cs-tile-actions';
        acts.innerHTML = `
          ${idx > 0 ? `<button type="button" class="cs-tile-act-btn" data-cs-gal-move="${idx}:-1" title="Geser ke kiri">◀</button>` : ''}
          ${idx < items.length - 1 ? `<button type="button" class="cs-tile-act-btn" data-cs-gal-move="${idx}:1" title="Geser ke kanan">▶</button>` : ''}
          ${items.length > 1 ? `<button type="button" class="cs-tile-act-btn is-danger" data-cs-gal-remove="${idx}" title="Hapus slot foto ini">×</button>` : ''}
        `;
        tile.appendChild(acts);
      }

      container.appendChild(tile);
    });

    renderGalleryToolbar();

    if (preserveSelectionIndex !== null && editMode) {
      const nextImg = container.querySelector(`img[data-cs-gallery-index="${preserveSelectionIndex}"]`);
      if (nextImg) selectElement(nextImg);
    }
  }

  function setGalleryCount(nextCount) {
    if (!state.gallery) return;
    const count = Math.max(1, Math.min(16, Number(nextCount) || 1));
    const { items, defaultPool } = state.gallery;
    if (count > items.length) {
      while (items.length < count) {
        const idx = items.length;
        const src = defaultPool.length ? defaultPool[idx % defaultPool.length] : (items[0]?.src || '');
        items.push({
          src,
          alt: `Galeri Momen ${idx + 1}`,
          objectFit: 'cover',
          objectPosition: 'center',
          filter: ''
        });
      }
    } else if (count < items.length) {
      items.length = count;
    }

    // Auto-select balanced columns if user switches to 2 photos from 3+ columns
    if (count === 2 && state.gallery.layout === 'grid-3') {
      state.gallery.layout = 'grid-2';
    } else if (count >= 6 && state.gallery.layout === 'grid-2') {
      // keep user choice unless untouched; let user toggle freely
    }

    const selIdx = state.selected?.dataset?.csGalleryIndex !== undefined
      ? Math.min(count - 1, Number(state.selected.dataset.csGalleryIndex))
      : null;
    renderGalleryGrid(selIdx);
    syncInspectorFromSelection();
    pushHistory();
    showToast(`Galeri diubah menjadi ${count} foto`);
  }

  function setGalleryLayout(layout) {
    if (!state.gallery) return;
    state.gallery.layout = layout;
    const selIdx = state.selected?.dataset?.csGalleryIndex !== undefined
      ? Number(state.selected.dataset.csGalleryIndex)
      : null;
    renderGalleryGrid(selIdx);
    syncInspectorFromSelection();
    pushHistory();
  }

  function moveGalleryItem(index, delta) {
    if (!state.gallery) return;
    const target = index + delta;
    if (index < 0 || target < 0 || target >= state.gallery.items.length) return;
    const [moved] = state.gallery.items.splice(index, 1);
    state.gallery.items.splice(target, 0, moved);
    renderGalleryGrid(target);
    syncInspectorFromSelection();
    pushHistory();
  }

  function removeGalleryItem(index) {
    if (!state.gallery || state.gallery.items.length <= 1) return;
    state.gallery.items.splice(index, 1);
    const nextIdx = Math.min(index, state.gallery.items.length - 1);
    renderGalleryGrid(nextIdx);
    syncInspectorFromSelection();
    pushHistory();
    showToast(`Foto #${index + 1} dihapus (${state.gallery.items.length} foto tersisa)`);
  }

  function appendGalleryImage(dataUrl, label = '') {
    if (!state.gallery) return;
    if (state.gallery.items.length >= 16) {
      showToast('Maksimal 16 foto per galeri');
      return;
    }
    const idx = state.gallery.items.length;
    state.gallery.items.push({
      src: dataUrl,
      alt: label || `Galeri Momen ${idx + 1}`,
      objectFit: 'cover',
      objectPosition: 'center',
      filter: ''
    });
    renderGalleryGrid(idx);
    syncInspectorFromSelection();
    pushHistory();
    showToast(`Foto ditambahkan ke galeri (${state.gallery.items.length} foto)`);
  }

  async function handleGalleryMultiUpload(fileList) {
    if (!state.gallery || !fileList?.length) return;
    const files = [...fileList].filter((f) => f.type?.startsWith('image/')).slice(0, 16);
    if (!files.length) return showToast('Pilih file gambar yang valid.');

    showToast(`Mengompresi ${files.length} foto galeri…`);
    const uploadedDataUrls = [];
    let totalOrig = 0;
    let totalComp = 0;
    for (const file of files) {
      try {
        const res = await uploadMediaFile('image', file, { preset: 'gallery' });
        if (res?.dataUrl) {
          totalOrig += res.originalBytes || file.size || 0;
          totalComp += res.compressedBytes || 0;
          uploadedDataUrls.push({ src: res.dataUrl, name: file.name.replace(/\.[^.]+$/, '') });
        }
      } catch { /* skip failed file */ }
    }
    if (!uploadedDataUrls.length) return showToast('Gagal memproses foto yang dipilih.');

    // Replace gallery items directly with uploaded set (adjusts grid count automatically!)
    state.gallery.items = uploadedDataUrls.map((u, idx) => ({
      src: u.src,
      alt: u.name || `Galeri ${idx + 1}`,
      objectFit: 'cover',
      objectPosition: 'center',
      filter: ''
    }));
    if (uploadedDataUrls.length === 2 || uploadedDataUrls.length === 4) {
      state.gallery.layout = 'grid-2';
    } else if (uploadedDataUrls.length >= 3) {
      state.gallery.layout = 'grid-3';
    }
    renderGalleryGrid(0);
    syncInspectorFromSelection();
    pushHistory();
    const savingsText = totalComp > 0 ? ` (${formatBytesShort(totalOrig)} → ${formatBytesShort(totalComp)})` : '';
    showToast(`${uploadedDataUrls.length} foto dikompresi${savingsText} & diterapkan ke grid galeri!`);
  }

  function setupGalleryLightbox() {
    if (!state.gallery || document.querySelector('#cs-gallery-lightbox')) return;
    const overlay = document.createElement('div');
    overlay.id = 'cs-gallery-lightbox';
    overlay.className = 'cs-lightbox-overlay';
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', 'Pratinjau Galeri Foto');
    overlay.innerHTML = `
      <button type="button" class="cs-lightbox-close-btn" id="cs-lb-close" aria-label="Tutup">×</button>
      <button type="button" class="cs-lightbox-nav cs-lightbox-prev" id="cs-lb-prev" aria-label="Foto sebelumnya">‹</button>
      <div class="cs-lightbox-stage">
        <img id="cs-lb-img" alt="Pratinjau galeri" />
        <div class="cs-lightbox-meta">
          <span id="cs-lb-counter">1 / 1</span>
          <span id="cs-lb-caption"></span>
        </div>
      </div>
      <button type="button" class="cs-lightbox-nav cs-lightbox-next" id="cs-lb-next" aria-label="Foto berikutnya">›</button>
    `;
    document.body.appendChild(overlay);

    let currentIdx = 0;
    const showIndex = (idx) => {
      const items = state.gallery?.items || [];
      if (!items.length) return;
      currentIdx = (idx + items.length) % items.length;
      const item = items[currentIdx];
      document.querySelector('#cs-lb-img').src = item.src;
      document.querySelector('#cs-lb-counter').textContent = `${currentIdx + 1} / ${items.length}`;
      document.querySelector('#cs-lb-caption').textContent = item.alt || '';
      document.querySelector('#cs-lb-prev').style.display = items.length > 1 ? '' : 'none';
      document.querySelector('#cs-lb-next').style.display = items.length > 1 ? '' : 'none';
      overlay.classList.add('is-open');
    };
    const closeLb = () => overlay.classList.remove('is-open');

    state.gallery.container.addEventListener('click', (e) => {
      const img = e.target.closest('img[data-cs-gallery-index]');
      if (!img) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      showIndex(Number(img.dataset.csGalleryIndex) || 0);
    }, true);

    document.querySelector('#cs-lb-close').addEventListener('click', closeLb);
    document.querySelector('#cs-lb-prev').addEventListener('click', () => showIndex(currentIdx - 1));
    document.querySelector('#cs-lb-next').addEventListener('click', () => showIndex(currentIdx + 1));
    overlay.addEventListener('click', (e) => { if (e.target === overlay) closeLb(); });
    document.addEventListener('keydown', (e) => {
      if (!overlay.classList.contains('is-open')) return;
      if (e.key === 'Escape') closeLb();
      if (e.key === 'ArrowLeft') showIndex(currentIdx - 1);
      if (e.key === 'ArrowRight') showIndex(currentIdx + 1);
    });
  }

  function getSectionTitle(sec, idx) {
    const heading = sec.querySelector('h1, h2, h3, .font-latin, .editable');
    const raw = (heading?.textContent || '').replace(/\s+/g, ' ').trim();
    if (raw) return raw.slice(0, 28) + (raw.length > 28 ? '…' : '');
    if (idx === 0) return 'Sampul Undangan';
    return `Halaman ${idx + 1}`;
  }

  // ===========================================================================
  // MODE SYAR'I (HIDE PHOTOS) & FLOATING DECORATIONS RUNTIME
  // ===========================================================================
  function applySyariPhotoMode(enabled) {
    const active = Boolean(enabled);
    state.hidePhotos = active;
    document.body.classList.toggle('cs-syari-hide-photos', active);

    // Annotate generic portrait frames with calligraphic initials when template has no dedicated monogram fallback
    const portraitSelectors = [
      '[class*="portrait-frame"]',
      '[class*="-frame"]',
      '.as-spotlight-media',
      '.as-host-thumb',
      '.profile'
    ];
    document.querySelectorAll(portraitSelectors.join(',')).forEach((frame) => {
      if (frame.classList.contains('cs-syari-photo-portrait') || frame.classList.contains('cs-syari-monogram-fallback')) return;
      const img = frame.querySelector(':scope > img');
      if (!img) return;
      if (frame.closest('#galeri, [class*="gallery"]')) return;
      frame.dataset.csSyariPortrait = 'true';
      if (!frame.dataset.csSyariMonogram) {
        const card = frame.closest('article, section, div');
        const headingText = (card?.querySelector('h3, h2')?.textContent || '').trim();
        const initials = headingText
          .split(/\s+/)
          .filter((w) => /^[A-Za-z]/.test(w))
          .slice(0, 2)
          .map((w) => w[0].toUpperCase())
          .join('') || '✦';
        frame.dataset.csSyariMonogram = initials;
      }
    });

    // Collapse #galeri if it contains ONLY photos (preserve if it has calligraphic doa or SVG illustration cards)
    const galSection = document.querySelector('#galeri');
    if (galSection) {
      const hasNonPhotoArt = Boolean(galSection.querySelector('.ss-art-card, .ism-illustration-card, [data-syari-keep]'));
      galSection.classList.toggle('cs-syari-empty-gallery', active && !hasNonPhotoArt);
      document.querySelectorAll('nav a[href="#galeri"]').forEach((link) => {
        link.style.display = (active && !hasNonPhotoArt) ? 'none' : '';
      });
    }

    const toggleEl = document.querySelector('#cs-hide-photos-toggle');
    if (toggleEl && toggleEl.checked !== active) toggleEl.checked = active;
  }

  function resolveFallbackDecoPack(templateSlug) {
    const s = String(templateSlug || '').toLowerCase();
    // Skip automatic fallback packs on interactive 2D/3D game canvas templates
    if (/^(game-2d-|game-3d-|modern-pixel-quest|modern-voxel-craft|modern-citampi-story)/.test(s)) {
      return null;
    }
    const metaDesc = document.querySelector('meta[name="description"]')?.getAttribute('content') || '';
    const hay = `${s} ${document.title || ''} ${metaDesc}`.toLowerCase();

    if (/chinese|tionghoa|sangjit|imperial|dragon|peony|hong|crimson|maroon|burgundy|ruby|scarlet/.test(hay)) {
      return 'chinese-imperial';
    }
    if (/ocean|beach|coastal|amalfi|santorini|wave|ombak|sea|marine|nautical|lake|danau|lotus-pond|bluebell|sapphire|azure|turquoise|aqua|riviera|capri|mediterranean/.test(hay)) {
      return 'ocean-waves';
    }
    if (/aqiqah|baby|bayi|birthday|ulang|sweet17|safari|sky|cloud|awan|celestial|starlight|dream|pastel|fairy|twilight|moonlight|lavender|lilac|wisteria|hydrangea/.test(hay)) {
      return 'clouds-pastel';
    }
    if (/islami|arabesque|alhambra|andalusia|cordoba|damascus|baitullah|ramadhan|ramadan|fez|istanbul|madinah|maroko|morocco|syari|khitan|sunat|masjid|kaligrafi|sahara|ottoman|persian/.test(hay)) {
      return 'islami-arabesque';
    }
    if (/sage|botanical|eucalyptus|olive|fern|forest|garden|emerald|greenery|mint|moss|leaf|daun|lily-valley|magnolia|terrarium|jade|tropical|palm|matcha/.test(hay)) {
      return 'floral-botanical';
    }
    if (/floral|rose|mawar|camellia|cherry|sakura|blossom|blush|dahlia|tulip|orchid|poppy|protea|pampas|terracotta|rustic|boho|sunset|autumn|pink|peach|coral|lamaran|spring|wildflower|iris/.test(hay)) {
      return 'floral-rose';
    }
    return 'nusantara-gold';
  }

  function createSeededRng(seedStr) {
    let h = 2166136261 >>> 0;
    const str = String(seedStr || 'asakisah');
    for (let i = 0; i < str.length; i += 1) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return () => {
      h += 0x6D2B79F5;
      let t = Math.imul(h ^ (h >>> 15), 1 | h);
      t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function mountFloatingDecorations() {
    if (document.body.dataset.csDecoMounted === 'true') return;
    document.body.dataset.csDecoMounted = 'true';

    // Page 1 (#sampul / .hero / cover) already has the Nano Banana hero-bg.jpg background,
    // so decorations + subtle ambient texture spread across ALL inner sections (Page 2 -> end).
    let innerSections = Array.isArray(state.sections) && state.sections.length > 1
      ? state.sections.slice(1)
      : [...document.querySelectorAll('main section:not(#sampul), li.satumomen_slide:not(:first-child)')];

    innerSections = innerSections.filter((sec) => sec && !sec.matches('footer, .footer'));
    if (!innerSections.length) return;

    const loadProbe = (url) => new Promise((resolve) => {
      if (!url) return resolve(null);
      const img = new Image();
      img.onload = () => {
        if (!img.naturalWidth || !img.naturalHeight) return resolve(null);
        resolve({
          src: url,
          width: img.naturalWidth,
          height: img.naturalHeight,
          isWide: (img.naturalWidth / img.naturalHeight) >= 1.32
        });
      };
      img.onerror = () => resolve(null);
      img.src = url;
    });

    const fallbackPack = resolveFallbackDecoPack(slug);
    const packBase = fallbackPack ? `../../assets/deco-packs/${fallbackPack}` : null;

    const resolveDeco = async (file) => {
      const custom = await loadProbe(`assets/${file}`);
      if (custom) return custom;
      if (packBase) return loadProbe(`${packBase}/${file}`);
      return null;
    };

    // Subtle ambient texture from existing hero-bg.jpg so inner sections feel lush & unified
    loadProbe('assets/hero-bg.jpg').then((heroAsset) => {
      if (!heroAsset) return;
      innerSections.forEach((sec, idx) => {
        if (sec.querySelector(':scope > .cs-ambient-bg')) return;
        sec.classList.add('cs-deco-host');
        const bg = document.createElement('div');
        bg.className = 'cs-ambient-bg';
        bg.setAttribute('aria-hidden', 'true');
        bg.style.backgroundImage = `url('${heroAsset.src}')`;
        bg.style.backgroundPosition = idx % 2 === 0 ? 'center 35%' : 'center 68%';
        sec.insertBefore(bg, sec.firstChild);
      });
    });

    Promise.all([resolveDeco('deco-1.webp'), resolveDeco('deco-2.webp')]).then(([d1, d2]) => {
      if (!d1 && !d2) return;
      const primary = d1 || d2;
      const secondary = d2 || d1;
      const rng = createSeededRng(`${slug}-deco-spread-v2`);

      // Build organic non-repeating pattern order per template (Page 2 always gets Grand Frame)
      const restPatterns = [1, 2, 3, 4, 5];
      for (let i = restPatterns.length - 1; i > 0; i -= 1) {
        const j = Math.floor(rng() * (i + 1));
        const tmp = restPatterns[i];
        restPatterns[i] = restPatterns[j];
        restPatterns[j] = tmp;
      }

      const spawn = (target, asset, posClass, opts = {}) => {
        if (!target || !asset) return;
        target.classList.add('cs-deco-host');
        if (posClass === 'is-tc') target.classList.add('cs-deco-has-tc');
        if (posClass === 'is-bc') target.classList.add('cs-deco-has-bc');
        const img = document.createElement('img');
        img.src = asset.src;
        img.alt = '';
        img.setAttribute('aria-hidden', 'true');
        img.loading = 'lazy';
        img.decoding = 'async';
        img.className = `cs-floating-deco ${posClass}${asset.isWide ? ' is-wide' : ''}`;

        const scaleJitter = (opts.scale ?? 1) * (0.92 + rng() * 0.16);
        const rotJitter = (opts.rot ?? 0) + ((rng() - 0.5) * (opts.rotSpread ?? 6));
        const dur = (5.8 + rng() * 3.4).toFixed(2);
        const delay = (-rng() * 5.5).toFixed(2);
        img.style.setProperty('--cs-scale', scaleJitter.toFixed(3));
        img.style.setProperty('--cs-rot', `${rotJitter.toFixed(1)}deg`);
        img.style.setProperty('--cs-dur', `${dur}s`);
        img.style.setProperty('--cs-delay', `${delay}s`);
        if (posClass === 'is-ml' || posClass === 'is-mr') {
          const topPct = Math.round(opts.topPct ?? (26 + rng() * 40));
          img.style.setProperty('--cs-top', `${topPct}%`);
        }
        target.appendChild(img);
      };

      innerSections.forEach((sec, idx) => {
        const pattern = idx === 0 ? 0 : restPatterns[(idx - 1) % restPatterns.length];

        if (pattern === 0) {
          // Grand Frame (Page 2): lush top corners + wide bottom centerpiece (or bottom corners if square)
          spawn(sec, primary, 'is-tl', { scale: 1.04, rotSpread: 3 });
          spawn(sec, primary, 'is-tr', { scale: 1.04, rotSpread: 3 });
          if (secondary.isWide) {
            spawn(sec, secondary, 'is-bc', { scale: 1.04, rotSpread: 2 });
          } else {
            spawn(sec, secondary, 'is-bl', { scale: 0.96, rotSpread: 4 });
            spawn(sec, secondary, 'is-br', { scale: 0.96, rotSpread: 4 });
          }
        } else if (pattern === 1) {
          // Diagonal Lush Sweep + Floating Side Drifters (clouds/flowers/waves peeking organically)
          spawn(sec, primary, 'is-tr', { scale: 1.02, rotSpread: 4 });
          spawn(sec, primary, 'is-bl-flip', { scale: 1.02, rotSpread: 4 });
          spawn(sec, secondary, 'is-ml', { topPct: 24 + Math.floor(rng() * 18), rotSpread: 10 });
          spawn(sec, secondary, 'is-mr', { topPct: 52 + Math.floor(rng() * 18), rotSpread: 10 });
        } else if (pattern === 2) {
          // Top Centerpiece Crown + Symmetrical Flipped Bottom Corners
          if (secondary.isWide) {
            spawn(sec, secondary, 'is-tc', { scale: 1.0, rotSpread: 2 });
          } else {
            spawn(sec, secondary, 'is-tl', { scale: 0.92, rotSpread: 5 });
            spawn(sec, secondary, 'is-tr', { scale: 0.92, rotSpread: 5 });
          }
          spawn(sec, primary, 'is-bl-flip', { scale: 1.0, rotSpread: 3 });
          spawn(sec, primary, 'is-br-flip', { scale: 1.0, rotSpread: 3 });
        } else if (pattern === 3) {
          // Opposite Diagonal + Organic Floating Accent
          spawn(sec, primary, 'is-tl', { scale: 1.02, rotSpread: 4 });
          spawn(sec, primary, 'is-br-flip', { scale: 1.02, rotSpread: 4 });
          spawn(sec, secondary, 'is-mr', { topPct: 26 + Math.floor(rng() * 20), rotSpread: 10 });
          spawn(sec, secondary, 'is-bl', { scale: 0.92, rotSpread: 6 });
        } else if (pattern === 4) {
          // Full 4-Corner Rich Frame
          spawn(sec, primary, 'is-tl', { scale: 0.96, rotSpread: 4 });
          spawn(sec, primary, 'is-tr', { scale: 0.96, rotSpread: 4 });
          spawn(sec, secondary, 'is-bl', { scale: 0.98, rotSpread: 4 });
          spawn(sec, secondary, 'is-br', { scale: 0.98, rotSpread: 4 });
        } else {
          // Organic Floating Drift Cluster (Bottom centerpiece + floating edge accents)
          if (secondary.isWide) {
            spawn(sec, secondary, 'is-bc', { scale: 1.0, rotSpread: 2 });
          } else {
            spawn(sec, secondary, 'is-br', { scale: 0.96, rotSpread: 6 });
          }
          spawn(sec, primary, 'is-ml', { topPct: 22 + Math.floor(rng() * 22), rotSpread: 12 });
          spawn(sec, primary, 'is-tr', { scale: 0.96, rotSpread: 5 });
          spawn(sec, secondary, 'is-mr', { topPct: 50 + Math.floor(rng() * 20), rotSpread: 10 });
        }
      });
    });
  }

  // ===========================================================================
  // SNAPSHOT & APPLY (Supports Legacy v1 AND Canva Studio v2 seamlessly!)
  // ===========================================================================
  function captureSnapshot() {
    return {
      version: 2,
      hidePhotos: Boolean(state.hidePhotos),
      theme: { ...state.theme },
      elements: state.elements.map((el) => {
        const kind = el.dataset.csKind;
        return {
          html: kind === 'text' ? el.innerHTML : undefined,
          src: (kind === 'image' || kind === 'gallery' || kind === 'map') ? el.getAttribute('src') : undefined,
          href: (kind === 'whatsapp' || kind === 'map-link') ? el.getAttribute('href') : undefined,
          text: (kind === 'whatsapp' || kind === 'map-link') ? el.textContent : undefined,
          background: kind === 'background' ? el.style.backgroundImage : undefined,
          mapQuery: (kind === 'map' || kind === 'map-link') ? el.dataset.mapQuery : undefined,
          mapOpenUrl: (kind === 'map' || kind === 'map-link') ? el.dataset.mapOpenUrl : undefined,
          hidden: el.dataset.csHidden === 'true' ? true : undefined,
          style: {
            fontSize: el.style.fontSize || '',
            color: el.style.color || '',
            backgroundColor: el.style.backgroundColor || '',
            textAlign: el.style.textAlign || '',
            fontFamily: el.style.fontFamily || '',
            fontWeight: el.style.fontWeight || '',
            fontStyle: el.style.fontStyle || '',
            textDecoration: el.style.textDecoration || '',
            lineHeight: el.style.lineHeight || '',
            letterSpacing: el.style.letterSpacing || '',
            opacity: el.style.opacity || '',
            borderRadius: el.style.borderRadius || '',
            padding: el.style.padding || '',
            objectFit: el.style.objectFit || '',
            objectPosition: el.style.objectPosition || '',
            filter: el.style.filter || ''
          }
        };
      }),
      sections: state.sections.map((sec, index) => ({
        index,
        hidden: sec.dataset.csHidden === 'true' ? true : undefined,
        background: sec.dataset.csCustomBg || undefined,
        backgroundColor: sec.dataset.csCustomBgColor || undefined
      })),
      gallery: captureGalleryState(),
      customElements: state.customElements.map((item) => ({ ...item, style: { ...(item.style || {}) } }))
    };
  }

  const ALLOWED_INLINE_TAGS = new Set(['B', 'I', 'U', 'EM', 'STRONG', 'BR', 'SPAN', 'P', 'SMALL', 'SUB', 'SUP']);

  function sanitizeSafeUrl(raw, { allowDataImage = false, allowGoogleMaps = false } = {}) {
    const val = String(raw || '').trim();
    if (!val) return '';
    if (/^(javascript|vbscript|file):/i.test(val)) return '';
    if (/^data:/i.test(val)) {
      if (allowDataImage && /^data:image\/(jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i.test(val)) return val;
      return '';
    }
    if (/^(#|\/|\.\.?\/|assets\/|templates\/)/i.test(val)) return val;
    try {
      const u = new URL(val);
      if (!['http:', 'https:'].includes(u.protocol)) return '';
      if (allowGoogleMaps && !/(^|\.)google\.(com|co\.id)$/i.test(u.hostname)) return '';
      return u.toString();
    } catch {
      return '';
    }
  }

  function sanitizeRichHtml(rawHtml) {
    const template = document.createElement('template');
    template.innerHTML = String(rawHtml ?? '');
    const cleanNode = (node) => {
      if (node.nodeType === Node.TEXT_NODE) return document.createTextNode(node.nodeValue || '');
      if (node.nodeType !== Node.ELEMENT_NODE) return document.createTextNode('');
      const tag = node.tagName.toUpperCase();
      if (!ALLOWED_INLINE_TAGS.has(tag)) {
        const frag = document.createDocumentFragment();
        if (!['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'SVG'].includes(tag)) {
          node.childNodes.forEach((child) => frag.appendChild(cleanNode(child)));
        }
        return frag;
      }
      const el = document.createElement(tag.toLowerCase());
      node.childNodes.forEach((child) => el.appendChild(cleanNode(child)));
      return el;
    };
    const out = document.createElement('div');
    template.content.childNodes.forEach((child) => out.appendChild(cleanNode(child)));
    return out.innerHTML;
  }

  function applySnapshot(design) {
    if (!design || typeof design !== 'object') return;
    if (Array.isArray(design.elements)) {
      design.elements.forEach((item, idx) => {
        const el = state.elements[idx];
        if (!el || !item) return;
        const kind = el.dataset.csKind;
        if (kind === 'text' && typeof item.html === 'string') el.innerHTML = sanitizeRichHtml(item.html);
        if ((kind === 'image' || kind === 'gallery' || kind === 'map') && typeof item.src === 'string' && item.src) {
          const safeSrc = sanitizeSafeUrl(item.src, { allowDataImage: kind !== 'map', allowGoogleMaps: kind === 'map' });
          if (safeSrc) el.setAttribute('src', safeSrc);
        }
        if (kind === 'whatsapp' || kind === 'map-link') {
          if (typeof item.href === 'string') {
            const safeHref = sanitizeSafeUrl(item.href);
            if (safeHref) el.setAttribute('href', safeHref);
          }
          if (typeof item.text === 'string' && item.text.trim()) {
            const hasIcon = el.querySelector('svg, img, i');
            if (!hasIcon) el.textContent = item.text;
          }
        }
        if (kind === 'background' && typeof item.background === 'string') {
          if (!/(javascript:|expression\(|@import)/i.test(item.background)) {
            el.style.backgroundImage = item.background;
          }
        }
        if (kind === 'map' || kind === 'map-link') {
          if (typeof item.mapQuery === 'string') el.dataset.mapQuery = item.mapQuery;
          if (typeof item.mapOpenUrl === 'string') el.dataset.mapOpenUrl = sanitizeSafeUrl(item.mapOpenUrl);
        }
        if (item.hidden) el.dataset.csHidden = 'true';
        else el.removeAttribute('data-cs-hidden');
        if (item.style && typeof item.style === 'object') {
          Object.entries(item.style).forEach(([k, v]) => {
            if (typeof v === 'string') el.style[k] = v;
          });
        }
      });
    }

    if (Array.isArray(design.sections)) {
      design.sections.forEach((secData) => {
        const sec = state.sections[secData.index];
        if (!sec) return;
        if (secData.hidden) sec.dataset.csHidden = 'true';
        else sec.removeAttribute('data-cs-hidden');
        if (secData.background) {
          sec.dataset.csCustomBg = secData.background;
          sec.style.backgroundImage = secData.background;
          sec.style.backgroundSize = 'cover';
          sec.style.backgroundPosition = 'center';
        }
        if (secData.backgroundColor) {
          sec.dataset.csCustomBgColor = secData.backgroundColor;
          sec.style.backgroundColor = secData.backgroundColor;
        }
      });
    }

    if (design.theme && typeof design.theme === 'object') {
      state.theme = { ...state.theme, ...design.theme };
    }
    if (typeof design.hidePhotos === 'boolean') {
      applySyariPhotoMode(design.hidePhotos);
    }

    if (design.gallery && typeof design.gallery === 'object') {
      applyGalleryState(design.gallery);
    } else if (state.gallery && Array.isArray(design.elements)) {
      // Backward compatibility: sync legacy saved gallery-1/gallery-2 image edits
      let changed = false;
      let gIdx = 0;
      design.elements.forEach((item, idx) => {
        const el = state.elements[idx];
        if (el?.dataset?.csKind === 'gallery' && item?.src && state.gallery.items[gIdx]) {
          const safeSrc = sanitizeSafeUrl(item.src, { allowDataImage: true });
          if (safeSrc && state.gallery.items[gIdx].src !== safeSrc) {
            state.gallery.items[gIdx].src = safeSrc;
            changed = true;
          }
          gIdx += 1;
        }
      });
      if (changed) renderGalleryGrid();
    }

    // Rebuild custom Canva elements
    document.querySelectorAll('.cs-custom-el').forEach((n) => n.remove());
    state.customElements = Array.isArray(design.customElements)
      ? design.customElements.map((c) => ({ ...c, style: { ...(c.style || {}) } }))
      : [];
    state.customElements.forEach((item) => mountCustomElement(item));
  }

  function pushHistory(markEdited = true) {
    const snap = captureSnapshot();
    const serialized = JSON.stringify(snap);
    if (state.historyIndex >= 0 && state.history[state.historyIndex] === serialized) return;
    state.history = state.history.slice(0, state.historyIndex + 1);
    state.history.push(serialized);
    if (state.history.length > 40) state.history.shift();
    state.historyIndex = state.history.length - 1;
    if (markEdited) {
      state.hasLocalEdits = true;
      try { localStorage.setItem(storageKey, serialized); } catch { /* quota */ }
      setSaveStatus('Belum disimpan');
    }
    updateUndoRedoButtons();
  }

  function undo() {
    if (state.historyIndex <= 0) return;
    state.historyIndex -= 1;
    applySnapshot(JSON.parse(state.history[state.historyIndex]));
    selectElement(null);
    updateUndoRedoButtons();
    renderPagesList();
    showToast('Undo diterapkan');
  }

  function redo() {
    if (state.historyIndex >= state.history.length - 1) return;
    state.historyIndex += 1;
    applySnapshot(JSON.parse(state.history[state.historyIndex]));
    selectElement(null);
    updateUndoRedoButtons();
    renderPagesList();
    showToast('Redo diterapkan');
  }

  function updateUndoRedoButtons() {
    const u = document.querySelector('#cs-undo');
    const r = document.querySelector('#cs-redo');
    if (u) u.disabled = state.historyIndex <= 0;
    if (r) r.disabled = state.historyIndex >= state.history.length - 1;
  }

  // ===========================================================================
  // CUSTOM FREEFORM DRAGGABLE CANVA ELEMENTS
  // ===========================================================================
  function mountCustomElement(item) {
    const parentSection = state.sections[item.sectionIndex] || state.sections[0] || document.body;
    const el = document.createElement('div');
    el.className = 'cs-custom-el';
    el.dataset.csCustomId = item.id;
    el.dataset.csEditable = 'true';
    el.dataset.csKind = 'custom';
    el.style.left = `${item.x}%`;
    el.style.top = `${item.y}%`;
    el.style.width = `${item.width}px`;
    el.style.zIndex = String(item.zIndex || 40);
    el.style.transform = `translate(-50%, -50%) rotate(${item.rotate || 0}deg)`;

    const inner = document.createElement('div');
    inner.className = 'cs-custom-el-inner';
    Object.assign(inner.style, item.style || {});

    if (item.type === 'image') {
      const img = document.createElement('img');
      img.src = sanitizeSafeUrl(item.src || '', { allowDataImage: true });
      img.alt = 'Elemen foto';
      inner.appendChild(img);
    } else if (item.type === 'button') {
      const a = document.createElement('a');
      a.className = 'cs-custom-btn';
      a.href = sanitizeSafeUrl(item.href || '#') || '#';
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.innerHTML = sanitizeRichHtml(item.html || 'Buka Tautan');
      Object.assign(a.style, item.style || {});
      inner.appendChild(a);
    } else if (item.type === 'divider') {
      inner.className += ' cs-custom-divider';
      inner.innerHTML = sanitizeRichHtml(item.html || '— • —');
    } else {
      inner.innerHTML = sanitizeRichHtml(item.html || 'Teks Baru');
    }

    el.appendChild(inner);

    if (editMode) {
      if (item.type !== 'image') {
        const editableTarget = item.type === 'button' ? inner.querySelector('a') : inner;
        editableTarget.contentEditable = 'true';
        editableTarget.spellcheck = false;
        editableTarget.addEventListener('input', () => {
          item.html = editableTarget.innerHTML;
          scheduleHistoryPush();
        });
      }
      const resizeHandle = document.createElement('div');
      resizeHandle.className = 'cs-resize-handle';
      resizeHandle.title = 'Tarik untuk ubah ukuran';
      el.appendChild(resizeHandle);

      // Drag to move
      el.addEventListener('pointerdown', (event) => {
        if (event.target === resizeHandle) return;
        event.stopPropagation();
        selectCustomElement(item.id);
        // Allow text caret click if double clicked or already editing inside text
        if (event.detail >= 2 && item.type !== 'image') return;
        const rect = parentSection.getBoundingClientRect();
        const startX = event.clientX;
        const startY = event.clientY;
        const origX = item.x;
        const origY = item.y;
        let moved = false;

        const onMove = (e) => {
          const dx = e.clientX - startX;
          const dy = e.clientY - startY;
          if (!moved && Math.hypot(dx, dy) < 4) return;
          moved = true;
          const nextX = Math.max(4, Math.min(96, origX + (dx / Math.max(1, rect.width)) * 100));
          const nextY = Math.max(4, Math.min(96, origY + (dy / Math.max(1, rect.height)) * 100));
          item.x = Math.round(nextX * 10) / 10;
          item.y = Math.round(nextY * 10) / 10;
          el.style.left = `${item.x}%`;
          el.style.top = `${item.y}%`;
          syncInspectorFromSelection();
          positionFloatingBar();
        };
        const onUp = () => {
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
          if (moved) pushHistory();
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
      });

      // Drag handle to resize width
      resizeHandle.addEventListener('pointerdown', (event) => {
        event.preventDefault();
        event.stopPropagation();
        const startX = event.clientX;
        const origW = item.width;
        const onMove = (e) => {
          item.width = Math.max(60, Math.min(600, Math.round(origW + (e.clientX - startX))));
          el.style.width = `${item.width}px`;
          syncInspectorFromSelection();
          positionFloatingBar();
        };
        const onUp = () => {
          window.removeEventListener('pointermove', onMove);
          window.removeEventListener('pointerup', onUp);
          pushHistory();
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
      });

      if (item.type === 'button') {
        el.querySelector('a')?.addEventListener('click', (e) => e.preventDefault());
      }
    }

    parentSection.appendChild(el);
    return el;
  }

  function addCustomElement(preset) {
    const id = `ce-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const defaults = {
      heading: {
        type: 'text',
        html: 'The Wedding Of',
        width: 260,
        style: { fontFamily: "'Cormorant Garamond', Georgia, serif", fontSize: '30px', fontWeight: '700', color: '#ffffff', textAlign: 'center', padding: '6px 10px' }
      },
      subheading: {
        type: 'text',
        html: 'Sabtu, 20 Desember 2026',
        width: 240,
        style: { fontFamily: "'Plus Jakarta Sans', sans-serif", fontSize: '15px', fontWeight: '600', color: '#e6ff66', textAlign: 'center', letterSpacing: '0.08em', padding: '4px 8px' }
      },
      body: {
        type: 'text',
        html: 'Dengan memohon rahmat dan ridho Allah SWT, kami mengundang Anda untuk menghadiri acara pernikahan kami.',
        width: 280,
        style: { fontFamily: "'Plus Jakarta Sans', sans-serif", fontSize: '13px', color: '#f3f5f9', textAlign: 'center', lineHeight: '1.6', backgroundColor: 'rgba(17,24,39,0.55)', padding: '10px 14px', borderRadius: '10px' }
      },
      badge: {
        type: 'text',
        html: 'SAVE THE DATE',
        width: 190,
        style: { fontFamily: "'Montserrat', sans-serif", fontSize: '11px', fontWeight: '700', letterSpacing: '0.14em', color: '#111827', backgroundColor: '#e6ff66', textAlign: 'center', padding: '7px 14px', borderRadius: '999px' }
      },
      button: {
        type: 'button',
        html: 'Buka Lokasi Acara',
        href: 'https://maps.google.com',
        width: 210,
        style: { fontFamily: "'Plus Jakarta Sans', sans-serif", fontSize: '13px', fontWeight: '700', color: '#111827', backgroundColor: '#e6ff66', textAlign: 'center', borderRadius: '999px' }
      },
      divider: {
        type: 'divider',
        html: '•',
        width: 220,
        style: { color: '#d4a84f', fontSize: '16px' }
      },
      image: {
        type: 'image',
        src: preset.src || 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="320" height="220" viewBox="0 0 320 220"><rect width="320" height="220" rx="16" fill="#232736"/><text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle" fill="#98a2b3" font-family="Arial" font-size="14">Klik untuk ganti foto</text></svg>'),
        width: 200,
        style: { borderRadius: '14px', overflow: 'hidden' }
      }
    };
    const base = defaults[preset.kind || preset] || defaults.heading;
    const item = {
      id,
      sectionIndex: state.activeSectionIndex,
      type: base.type,
      html: base.html,
      src: base.src,
      href: base.href,
      x: 50,
      y: 45,
      width: base.width,
      rotate: 0,
      zIndex: 45 + state.customElements.length,
      style: { ...base.style }
    };
    state.customElements.push(item);
    mountCustomElement(item);
    selectCustomElement(id);
    pushHistory();
    showToast('Elemen ditambahkan — seret di kanvas untuk memindah posisi.');
  }

  let historyTimer = null;
  function scheduleHistoryPush() {
    state.hasLocalEdits = true;
    setSaveStatus('Mengetik…');
    clearTimeout(historyTimer);
    historyTimer = setTimeout(() => pushHistory(), 450);
  }

  // ===========================================================================
  // SELECTION, FLOATING TOOLBAR & RIGHT INSPECTOR
  // ===========================================================================
  function selectElement(el) {
    state.selected?.removeAttribute('data-cs-selected');
    state.selected = el || null;
    state.selectedCustomId = el?.dataset?.csCustomId || null;
    if (state.selected) {
      state.selected.setAttribute('data-cs-selected', 'true');
      const sec = state.selected.closest('[data-cs-section-index]');
      if (sec) state.activeSectionIndex = Number(sec.dataset.csSectionIndex) || 0;
      document.body.classList.remove('cs-inspector-collapsed');
    }
    syncInspectorFromSelection();
    positionFloatingBar();
    renderPagesList();
  }

  function selectCustomElement(id) {
    const el = document.querySelector(`.cs-custom-el[data-cs-custom-id="${id}"]`);
    if (el) selectElement(el);
  }

  function getSelectedCustomData() {
    if (!state.selectedCustomId) return null;
    return state.customElements.find((c) => c.id === state.selectedCustomId) || null;
  }

  function getStyleTarget() {
    if (!state.selected) return null;
    if (state.selectedCustomId) {
      return state.selected.querySelector('.cs-custom-btn') || state.selected.querySelector('.cs-custom-el-inner');
    }
    return state.selected;
  }

  function positionFloatingBar() {
    const bar = document.querySelector('#cs-floating-bar');
    if (!bar) return;
    if (!state.selected || !editMode) {
      bar.classList.add('is-hidden');
      return;
    }
    const rect = state.selected.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) {
      bar.classList.add('is-hidden');
      return;
    }
    bar.classList.remove('is-hidden');
    const isCustom = Boolean(state.selectedCustomId);
    const kind = state.selected.dataset.csKind;
    const isText = kind === 'text' || (isCustom && getSelectedCustomData()?.type !== 'image');
    bar.querySelectorAll('[data-fb-text]').forEach((b) => b.classList.toggle('cs-hide-sm', !isText));
    bar.querySelectorAll('[data-fb-custom]').forEach((b) => { b.style.display = isCustom ? '' : 'none'; });

    const top = Math.max(66, rect.top - 46);
    const left = Math.max(80, Math.min(window.innerWidth - 360, rect.left + rect.width / 2 - 140));
    bar.style.top = `${top}px`;
    bar.style.left = `${left}px`;
  }

  function activateSection(index) {
    const sec = state.sections[index];
    if (!sec) return;
    state.activeSectionIndex = index;

    // Trigger native Satumomen menu tab if available
    const menuItems = [...document.querySelectorAll('.satumomen_menu_item')];
    if (menuItems[index]) {
      menuItems[index].click();
    } else if (sec.classList.contains('satumomen_slide')) {
      state.sections.forEach((s, i) => {
        s.classList.toggle('satumomen_slide_active', i === index);
      });
    }
    sec.scrollIntoView({ behavior: 'smooth', block: 'center' });
    renderPagesList();
  }

  // ===========================================================================
  // MAP & WHATSAPP HELPERS
  // ===========================================================================
  function normalizeWhatsApp(val) {
    const digits = String(val || '').replace(/\D/g, '');
    return digits.startsWith('0') ? `62${digits.slice(1)}` : digits;
  }

  function findPairedMapElements(el) {
    const scope = el.closest('[data-cs-section-index]') || el.closest('li, section') || document;
    const frame = el.dataset.csKind === 'map'
      ? el
      : scope.querySelector('iframe[data-cs-kind="map"]');
    const link = el.dataset.csKind === 'map-link'
      ? el
      : scope.querySelector('a[data-cs-kind="map-link"], .btn-maps-link, a#map-link, a[href*="google.com/maps"], a[href*="maps.app.goo.gl"], a[href*="goo.gl/maps"]');
    return { frame, link };
  }

  function extractMapQuery(el) {
    const { frame, link } = findPairedMapElements(el);
    if (el.dataset.mapQuery) return el.dataset.mapQuery;
    if (frame?.dataset.mapQuery) return frame.dataset.mapQuery;
    const href = link?.getAttribute('href') || '';
    const src = frame?.getAttribute('src') || '';
    const fromHref = decodeURIComponent((href.match(/[?&](?:q|query)=([^&]+)/)?.[1] || ''));
    const fromSrc = decodeURIComponent((src.match(/[?&]q=([^&]+)/)?.[1] || ''));
    return fromHref || fromSrc || (/^https?:\/\//i.test(href) ? href : '');
  }

  function extractMapOpenUrl(el) {
    const { link } = findPairedMapElements(el);
    return el.dataset.mapOpenUrl || link?.getAttribute('href') || '';
  }

  function parseMapInputLocal(rawInput) {
    let raw = String(rawInput || '').trim();
    if (!raw) return null;

    // 1. Full <iframe> embed HTML copied from Google Maps -> Share -> Embed a map
    const iframeMatch = raw.match(/<iframe[^>]+src=["']([^"']+)["']/i);
    if (iframeMatch) raw = iframeMatch[1].trim();

    // 2. Direct Google Maps embed URL
    if (/^https?:\/\/[^/]*google\.[^/]+\/maps\/embed/i.test(raw)) {
      let query = '';
      try { query = new URL(raw).searchParams.get('q') || ''; } catch { /* ignore */ }
      return {
        rawInput: raw,
        query: query || raw,
        embedSrc: raw,
        openUrl: query ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}` : raw,
        needsShortResolve: false
      };
    }

    // 3. Short Google Maps links (maps.app.goo.gl / goo.gl/maps)
    if (/^https?:\/\/(?:maps\.app\.goo\.gl|goo\.gl\/maps)\//i.test(raw)) {
      return {
        rawInput: raw,
        query: raw,
        embedSrc: '',
        openUrl: raw,
        needsShortResolve: true
      };
    }

    // 4. Full Google Maps URL (place, search, @lat,lng, !3d...!4d...)
    if (/^https?:\/\//i.test(raw)) {
      let query = '';
      try {
        const u = new URL(raw);
        const qParam = u.searchParams.get('q') || u.searchParams.get('query') || u.searchParams.get('destination');
        const bangCoords = raw.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/);
        const atCoords = raw.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
        const placeMatch = u.pathname.match(/\/maps\/place\/([^/]+)/);
        if (bangCoords) query = `${bangCoords[1]},${bangCoords[2]}`;
        else if (qParam) query = qParam.trim();
        else if (placeMatch) query = decodeURIComponent(placeMatch[1].replace(/\+/g, ' '));
        else if (atCoords) query = `${atCoords[1]},${atCoords[2]}`;
      } catch { /* ignore */ }
      return {
        rawInput: raw,
        query: query || raw,
        embedSrc: query ? `https://www.google.com/maps?q=${encodeURIComponent(query)}&output=embed` : '',
        openUrl: raw,
        needsShortResolve: false
      };
    }

    // 5. Coordinates or venue/address text
    return {
      rawInput: raw,
      query: raw,
      embedSrc: `https://www.google.com/maps?q=${encodeURIComponent(raw)}&output=embed`,
      openUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(raw)}`,
      needsShortResolve: false
    };
  }

  function setMapLinkLabel(linkEl, labelText) {
    if (!linkEl || !labelText) return;
    const textNodes = [...linkEl.childNodes].filter((n) => n.nodeType === Node.TEXT_NODE && n.textContent.trim());
    if (textNodes.length) {
      textNodes[textNodes.length - 1].textContent = ` ${labelText}`;
    } else if (!linkEl.querySelector('svg, img, i')) {
      linkEl.textContent = labelText;
    }
  }

  async function applyMapUpdate(targetEl, rawInput, explicitOpenUrl = '', customButtonLabel = '') {
    const parsed = parseMapInputLocal(rawInput);
    const cleanExplicitUrl = String(explicitOpenUrl || '').trim();
    if (!parsed && !cleanExplicitUrl) throw new Error('Masukkan link Google Maps, kode embed, koordinat, atau alamat lokasi.');

    let embedSrc = parsed?.embedSrc || '';
    let openUrl = cleanExplicitUrl || parsed?.openUrl || '';
    let query = parsed?.query || cleanExplicitUrl;

    if (parsed?.needsShortResolve && token()) {
      try {
        const resolved = await apiRequest('/utils/resolve-map-link', {
          method: 'POST',
          body: JSON.stringify({ url: parsed.rawInput })
        });
        if (resolved?.embedSrc) embedSrc = resolved.embedSrc;
        if (resolved?.query) query = resolved.query;
        if (!cleanExplicitUrl && resolved?.openUrl) openUrl = resolved.openUrl;
      } catch { /* keep short link for button */ }
    }

    const { frame, link } = findPairedMapElements(targetEl);
    if (frame) {
      frame.dataset.mapQuery = query;
      frame.dataset.mapOpenUrl = openUrl;
      if (embedSrc) frame.setAttribute('src', embedSrc);
    }
    if (link) {
      link.dataset.mapQuery = query;
      link.dataset.mapOpenUrl = openUrl;
      if (openUrl) link.setAttribute('href', openUrl);
      if (customButtonLabel.trim()) setMapLinkLabel(link, customButtonLabel.trim());
    }
    return { embedSrc, openUrl, query, hasFrame: Boolean(frame), hasLink: Boolean(link) };
  }

  async function reverseGeocode(query) {
    const match = query.trim().match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
    if (!match) return query.trim();
    const [lat, lon] = match.slice(1).map(Number);
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) throw new Error('Koordinat tidak valid.');
    const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=18&lat=${lat}&lon=${lon}`, {
      headers: { Accept: 'application/json' }
    });
    if (!res.ok) throw new Error('Alamat tidak ditemukan.');
    const data = await res.json();
    return data.display_name || `${lat}, ${lon}`;
  }

  // ===========================================================================
  // UPLOADS & AUDIO INTEGRATION WITH BACKEND
  // ===========================================================================
  async function loadWorkspaceUploads() {
    if (!clientId || !token()) return;
    try {
      const [upRes, assetRes, libRes] = await Promise.all([
        apiRequest(uploadsListPath),
        apiRequest(assetsPath).catch(() => ({ assets: {} })),
        apiRequest('/music-library', {}, false).catch(() => ({ tracks: [] }))
      ]);
      state.uploads = upRes.uploads || [];
      state.musicLibrary = libRes.tracks || [];
      state.backsoundUploadId = Number(assetRes?.assets?.backsound_upload_id) || null;
      state.backsoundPreset = assetRes?.assets?.backsound_preset || null;
      state.backsoundExternal = assetRes?.assets?.backsound_external || null;
      await hydrateImageThumbnails();
      renderUploadsTab();
      renderAudioTab();
      if (state.backsoundExternal) {
        prepareExternalBacksound(state.backsoundExternal, false);
      } else if (state.backsoundPreset) {
        preparePresetBacksound(state.backsoundPreset, false);
      } else if (state.backsoundUploadId) {
        await prepareStudioBacksound(state.backsoundUploadId, false).catch(() => {});
      }
    } catch { /* ignore */ }
  }

  async function hydrateImageThumbnails() {
    const images = state.uploads.filter((u) => u.file_type === 'image').slice(0, 24);
    await Promise.all(images.map(async (item) => {
      if (state.uploadUrls.has(item.id)) return;
      try {
        const res = await fetch(uploadDownloadUrl(item.id), {
          headers: { Authorization: `Bearer ${token()}` }
        });
        if (!res.ok) return;
        const blob = await res.blob();
        state.uploadUrls.set(item.id, URL.createObjectURL(blob));
      } catch { /* ignore */ }
    }));
  }

  async function uploadMediaFile(fileType, file, imageOptions = {}) {
    if (!file) return null;
    if (fileType === 'image') {
      const processed = await compressImageFile(file, imageOptions);
      if (processed.compressedBytes > 3 * 1024 * 1024) {
        throw new Error('Ukuran foto setelah kompresi masih melebihi 3 MB.');
      }
      if (clientId && token()) {
        const contentBase64 = await fileToBase64(processed.blob);
        const res = await apiRequest(uploadsPostPath, {
          method: 'POST',
          body: JSON.stringify({
            clientId,
            fileType: 'image',
            originalName: processed.originalName,
            mimeType: processed.mimeType,
            contentBase64
          })
        });
        await loadWorkspaceUploads();
        return {
          upload: res.upload,
          dataUrl: processed.dataUrl,
          originalBytes: processed.originalBytes,
          compressedBytes: processed.compressedBytes
        };
      }
      return {
        upload: null,
        dataUrl: processed.dataUrl,
        originalBytes: processed.originalBytes,
        compressedBytes: processed.compressedBytes
      };
    }

    // Music upload (requires clientId workspace)
    if (!clientId || !token()) throw new Error('Upload backsound hanya tersedia di Workspace Klien.');
    if (file.size > 3 * 1024 * 1024) throw new Error('Ukuran file musik maksimal 3 MB.');
    const contentBase64 = await fileToBase64(file);
    const res = await apiRequest(uploadsPostPath, {
      method: 'POST',
      body: JSON.stringify({
        clientId,
        fileType: 'music',
        originalName: file.name,
        mimeType: file.type || 'audio/mpeg',
        contentBase64
      })
    });
    await loadWorkspaceUploads();
    return { upload: res.upload };
  }

  async function applyUploadImageToSelection(uploadId) {
    const res = await fetch(uploadDownloadUrl(uploadId), {
      headers: { Authorization: `Bearer ${token()}` }
    });
    if (!res.ok) throw new Error('Gagal memuat gambar.');
    const dataUrl = await blobToDataUrl(await res.blob());
    applyImageDataUrl(dataUrl);
  }

  function applyImageDataUrl(dataUrl) {
    if (!state.selected) {
      addCustomElement({ kind: 'image', src: dataUrl });
      return;
    }
    const kind = state.selected.dataset.csKind;
    if (kind === 'image' || kind === 'gallery') {
      state.selected.setAttribute('src', dataUrl);
      if (kind === 'gallery' && state.gallery && state.selected.dataset.csGalleryIndex !== undefined) {
        const gIdx = Number(state.selected.dataset.csGalleryIndex);
        if (state.gallery.items[gIdx]) state.gallery.items[gIdx].src = dataUrl;
      }
      pushHistory();
      showToast('Foto berhasil diganti');
    } else if (kind === 'gallery-grid' && state.gallery) {
      appendGalleryImage(dataUrl);
    } else if (kind === 'background') {
      state.selected.style.backgroundImage = `url("${dataUrl}")`;
      state.selected.style.backgroundSize = 'cover';
      state.selected.style.backgroundPosition = 'center';
      pushHistory();
      showToast('Background berhasil diganti');
    } else if (state.selectedCustomId && getSelectedCustomData()?.type === 'image') {
      const data = getSelectedCustomData();
      data.src = dataUrl;
      const img = state.selected.querySelector('img');
      if (img) img.src = dataUrl;
      pushHistory();
      showToast('Foto elemen diperbarui');
    } else {
      addCustomElement({ kind: 'image', src: dataUrl });
    }
  }

  let ytApiPromise = null;
  function ensureYouTubeIframeApi() {
    if (window.YT && typeof window.YT.Player === 'function') return Promise.resolve(window.YT);
    if (ytApiPromise) return ytApiPromise;
    ytApiPromise = new Promise((resolve, reject) => {
      const prevReady = window.onYouTubeIframeAPIReady;
      const timer = setTimeout(() => reject(new Error('YouTube Player API timeout')), 12000);
      window.onYouTubeIframeAPIReady = () => {
        clearTimeout(timer);
        if (typeof prevReady === 'function') {
          try { prevReady(); } catch { /* ignore */ }
        }
        resolve(window.YT);
      };
      if (!document.querySelector('script[data-asakisah-yt-api]')) {
        const s = document.createElement('script');
        s.src = 'https://www.youtube.com/iframe_api';
        s.async = true;
        s.dataset.asakisahYtApi = '1';
        s.onerror = () => { clearTimeout(timer); reject(new Error('Gagal memuat YouTube API')); };
        document.head.appendChild(s);
      }
    }).catch((err) => {
      ytApiPromise = null;
      throw err;
    });
    return ytApiPromise;
  }

  let scApiPromise = null;
  function ensureSoundCloudWidgetApi() {
    if (window.SC && typeof window.SC.Widget === 'function') return Promise.resolve(window.SC);
    if (scApiPromise) return scApiPromise;
    scApiPromise = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('SoundCloud Widget API timeout')), 12000);
      const existing = document.querySelector('script[data-asakisah-sc-api]');
      if (existing) {
        const poll = setInterval(() => {
          if (window.SC && typeof window.SC.Widget === 'function') {
            clearInterval(poll);
            clearTimeout(timer);
            resolve(window.SC);
          }
        }, 120);
        return;
      }
      const s = document.createElement('script');
      s.src = 'https://w.soundcloud.com/player/api.js';
      s.async = true;
      s.dataset.asakisahScApi = '1';
      s.onload = () => {
        clearTimeout(timer);
        if (window.SC && typeof window.SC.Widget === 'function') resolve(window.SC);
        else reject(new Error('SoundCloud Widget tidak tersedia'));
      };
      s.onerror = () => { clearTimeout(timer); reject(new Error('Gagal memuat SoundCloud API')); };
      document.head.appendChild(s);
    }).catch((err) => {
      scApiPromise = null;
      throw err;
    });
    return scApiPromise;
  }

  function createExternalAudioController(ext, { onStateChange } = {}) {
    if (!ext || typeof ext !== 'object') return null;
    const provider = String(ext.provider || '').toLowerCase();
    const startSec = Math.max(0, Math.min(7200, Math.floor(Number(ext.start_seconds || 0) || 0)));
    const host = document.createElement('div');
    host.className = 'cs-ext-audio-host';
    host.setAttribute('aria-hidden', 'true');
    host.dataset.provider = provider;
    host.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0;pointer-events:none;overflow:hidden;';
    document.body.appendChild(host);

    let destroyed = false;
    let playing = false;
    let ready = false;
    let pendingPlay = false;
    let ytPlayer = null;
    let scWidget = null;

    const notify = () => {
      if (!destroyed && typeof onStateChange === 'function') {
        try { onStateChange(playing); } catch { /* ignore */ }
      }
    };

    if (provider === 'youtube' && ext.video_id) {
      const mountEl = document.createElement('div');
      host.appendChild(mountEl);
      ensureYouTubeIframeApi().then((YT) => {
        if (destroyed) return;
        ytPlayer = new YT.Player(mountEl, {
          width: '1',
          height: '1',
          videoId: String(ext.video_id),
          playerVars: {
            autoplay: 0,
            controls: 0,
            disablekb: 1,
            fs: 0,
            loop: 1,
            playlist: String(ext.video_id),
            start: startSec,
            playsinline: 1,
            modestbranding: 1,
            rel: 0
          },
          events: {
            onReady: (ev) => {
              if (destroyed) return;
              ready = true;
              try { ev.target.setVolume(85); } catch { /* ignore */ }
              if (pendingPlay) {
                pendingPlay = false;
                try {
                  if (startSec > 0) ev.target.seekTo(startSec, true);
                  ev.target.playVideo();
                } catch { /* ignore */ }
              }
            },
            onStateChange: (ev) => {
              if (destroyed) return;
              const PS = YT.PlayerState || {};
              if (ev.data === PS.PLAYING) {
                playing = true;
                notify();
              } else if (ev.data === PS.PAUSED || ev.data === PS.CUED) {
                playing = false;
                notify();
              } else if (ev.data === PS.ENDED) {
                try {
                  ev.target.seekTo(startSec, true);
                  ev.target.playVideo();
                } catch {
                  playing = false;
                  notify();
                }
              }
            }
          }
        });
      }).catch(() => { /* offline or blocked */ });
    } else if (provider === 'soundcloud' && ext.url) {
      const iframe = document.createElement('iframe');
      iframe.width = '1';
      iframe.height = '1';
      iframe.allow = 'autoplay';
      iframe.frameBorder = '0';
      iframe.src = `https://w.soundcloud.com/player/?url=${encodeURIComponent(ext.url)}&auto_play=false&hide_related=true&show_comments=false&show_user=false&show_reposts=false&show_teaser=false&visual=false`;
      host.appendChild(iframe);
      ensureSoundCloudWidgetApi().then((SC) => {
        if (destroyed) return;
        scWidget = SC.Widget(iframe);
        scWidget.bind(SC.Widget.Events.READY, () => {
          if (destroyed) return;
          ready = true;
          try { scWidget.setVolume(85); } catch { /* ignore */ }
          if (pendingPlay) {
            pendingPlay = false;
            try {
              if (startSec > 0) scWidget.seekTo(startSec * 1000);
              scWidget.play();
            } catch { /* ignore */ }
          }
        });
        scWidget.bind(SC.Widget.Events.PLAY, () => { playing = true; notify(); });
        scWidget.bind(SC.Widget.Events.PAUSE, () => { playing = false; notify(); });
        scWidget.bind(SC.Widget.Events.FINISH, () => {
          if (destroyed) return;
          try {
            scWidget.seekTo(startSec * 1000);
            scWidget.play();
          } catch {
            playing = false;
            notify();
          }
        });
      }).catch(() => { /* offline or blocked */ });
    }

    return {
      provider,
      play() {
        if (destroyed) return;
        if (!ready) {
          pendingPlay = true;
          playing = true;
          notify();
          return;
        }
        try {
          if (ytPlayer) {
            ytPlayer.playVideo();
            playing = true;
            notify();
          } else if (scWidget) {
            scWidget.play();
            playing = true;
            notify();
          }
        } catch { /* ignore */ }
      },
      pause() {
        if (destroyed) return;
        pendingPlay = false;
        playing = false;
        try {
          if (ytPlayer && typeof ytPlayer.pauseVideo === 'function') ytPlayer.pauseVideo();
          if (scWidget && typeof scWidget.pause === 'function') scWidget.pause();
        } catch { /* ignore */ }
        notify();
      },
      isPlaying() {
        return playing;
      },
      destroy() {
        destroyed = true;
        playing = false;
        pendingPlay = false;
        try {
          if (ytPlayer && typeof ytPlayer.destroy === 'function') ytPlayer.destroy();
          if (scWidget && typeof scWidget.pause === 'function') scWidget.pause();
        } catch { /* ignore */ }
        ytPlayer = null;
        scWidget = null;
        host.remove();
      }
    };
  }

  function destroyStudioExternalAudio() {
    if (state.externalAudioCtrl) {
      state.externalAudioCtrl.destroy();
      state.externalAudioCtrl = null;
    }
  }

  function prepareExternalBacksound(ext, shouldPlay = false) {
    destroyStudioExternalAudio();
    const audio = document.querySelector('#cs-backsound-audio');
    if (audio) { audio.pause(); audio.removeAttribute('src'); }
    state.backsoundExternal = ext || null;
    state.backsoundPreset = null;
    state.backsoundUploadId = null;
    if (ext) {
      state.externalAudioCtrl = createExternalAudioController(ext, {
        onStateChange: () => renderAudioTab()
      });
      if (shouldPlay && state.externalAudioCtrl) state.externalAudioCtrl.play();
    }
    renderAudioTab();
  }

  async function setActiveExternalBacksound({ url, startSeconds = 0, title = '' }) {
    const cleanUrl = String(url || '').trim();
    if (!cleanUrl) throw new Error('Masukkan tautan YouTube atau SoundCloud terlebih dahulu.');
    const res = await apiRequest(assetsPath, {
      method: 'PUT',
      body: JSON.stringify({
        externalBacksound: {
          url: cleanUrl,
          startSeconds: Math.max(0, Math.min(7200, Math.floor(Number(startSeconds || 0) || 0))),
          title: String(title || '').trim()
        }
      })
    });
    const savedExt = res?.assets?.backsound_external || null;
    prepareExternalBacksound(savedExt, true);
    showToast(`Backsound ${savedExt?.provider === 'soundcloud' ? 'SoundCloud' : 'YouTube'} disimpan (0 KB beban server)`);
  }

  async function prepareStudioBacksound(uploadId, shouldPlay = false) {
    destroyStudioExternalAudio();
    state.backsoundExternal = null;
    const res = await fetch(uploadDownloadUrl(uploadId), {
      headers: { Authorization: `Bearer ${token()}` }
    });
    if (!res.ok) throw new Error('Gagal memuat backsound.');
    const blob = await res.blob();
    if (state.backsoundUrl) URL.revokeObjectURL(state.backsoundUrl);
    state.backsoundUrl = URL.createObjectURL(blob);
    let audio = document.querySelector('#cs-backsound-audio');
    if (!audio) {
      audio = document.createElement('audio');
      audio.id = 'cs-backsound-audio';
      audio.loop = true;
      document.body.appendChild(audio);
    }
    audio.src = state.backsoundUrl;
    state.backsoundUploadId = Number(uploadId);
    renderAudioTab();
    if (shouldPlay) await audio.play().catch(() => {});
  }

  function preparePresetBacksound(presetId, shouldPlay = false) {
    const track = state.musicLibrary.find((t) => t.id === presetId);
    if (!track) return;
    destroyStudioExternalAudio();
    state.backsoundExternal = null;
    let audio = document.querySelector('#cs-backsound-audio');
    if (!audio) {
      audio = document.createElement('audio');
      audio.id = 'cs-backsound-audio';
      audio.loop = true;
      document.body.appendChild(audio);
    }
    audio.src = track.url || `../../${track.file}`;
    state.backsoundPreset = presetId;
    state.backsoundUploadId = null;
    renderAudioTab();
    if (shouldPlay) audio.play().catch(() => {});
  }

  async function setActivePresetBacksound(presetId) {
    await apiRequest(assetsPath, {
      method: 'PUT',
      body: JSON.stringify({ backsoundPreset: presetId, backsoundUploadId: null, externalBacksound: null })
    });
    preparePresetBacksound(presetId, true);
    showToast('Musik perpustakaan aktif sebagai backsound');
  }

  async function setActiveBacksound(uploadId) {
    await apiRequest(assetsPath, {
      method: 'PUT',
      body: JSON.stringify({ backsoundUploadId: uploadId, backsoundPreset: null, externalBacksound: null })
    });
    if (uploadId === null) {
      destroyStudioExternalAudio();
      state.backsoundExternal = null;
      state.backsoundUploadId = null;
      state.backsoundPreset = null;
      const audio = document.querySelector('#cs-backsound-audio');
      if (audio) { audio.pause(); audio.removeAttribute('src'); }
      renderAudioTab();
      showToast('Backsound dinonaktifkan');
      return;
    }
    state.backsoundPreset = null;
    state.backsoundExternal = null;
    await prepareStudioBacksound(uploadId, true);
    showToast('Backsound disimpan & diputar');
  }

  // ===========================================================================
  // SAVE, REVISIONS & PUBLISH
  // ===========================================================================
  async function autoRefreshMasterShowcaseThumb() {
    if (clientId || !slug || !token()) return;
    try {
      const loadImg = (src) => new Promise((resolve) => {
        if (!src) return resolve(null);
        const im = new Image();
        im.crossOrigin = 'anonymous';
        im.onload = () => resolve(im);
        im.onerror = () => resolve(null);
        im.src = src;
      });
      const heroImg = await loadImg(`assets/hero-bg.jpg?v=${Date.now()}`);
      const imgEls = [...document.querySelectorAll('img')].filter((i) => i.naturalWidth >= 180 && !i.classList.contains('cs-floating-deco'));
      const p1 = imgEls[0] ? await loadImg(imgEls[0].currentSrc || imgEls[0].src) : null;
      const p2 = imgEls[1] ? await loadImg(imgEls[1].currentSrc || imgEls[1].src) : null;
      const p3 = imgEls[2] ? await loadImg(imgEls[2].currentSrc || imgEls[2].src) : null;
      if (!heroImg && !p1) return;

      const W = 1200;
      const H = 900;
      const canvas = document.createElement('canvas');
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext('2d');
      const primary = state.theme?.primaryColor || getComputedStyle(document.body).backgroundColor || '#1f2937';
      const accent = state.theme?.accentColor || '#d4af37';

      const bg = ctx.createLinearGradient(0, 0, W, H);
      bg.addColorStop(0, '#f8f5ef');
      bg.addColorStop(1, '#eae3d6');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, W, H);

      const drawCover = (im, x, y, w, h) => {
        const sr = im.width / im.height;
        const dr = w / h;
        let sx = 0; let sy = 0; let sw = im.width; let sh = im.height;
        if (sr > dr) { sw = im.height * dr; sx = (im.width - sw) / 2; }
        else if (sr < dr) { sh = im.width / dr; sy = (im.height - sh) / 2; }
        ctx.drawImage(im, sx, sy, sw, sh, x, y, w, h);
      };

      const drawCard = (px, py, pw, ph, tilt, fn) => {
        ctx.save();
        ctx.translate(px + pw / 2, py + ph / 2);
        ctx.rotate((tilt * Math.PI) / 180);
        ctx.shadowColor = 'rgba(15,23,42,0.22)';
        ctx.shadowBlur = 32;
        ctx.shadowOffsetY = 16;
        ctx.beginPath();
        ctx.roundRect(-pw / 2, -ph / 2, pw, ph, 32);
        ctx.fillStyle = '#0f172a';
        ctx.fill();
        ctx.shadowColor = 'transparent';
        const sx = -pw / 2 + 10; const sy = -ph / 2 + 10;
        const sw = pw - 20; const sh = ph - 20;
        ctx.beginPath();
        ctx.roundRect(sx, sy, sw, sh, 24);
        ctx.clip();
        fn(sx, sy, sw, sh);
        ctx.restore();
      };

      drawCard(102, 130, 320, 650, -5, (sx, sy, sw, sh) => {
        ctx.fillStyle = primary;
        ctx.fillRect(sx, sy, sw, sh);
        if (p1) drawCover(p1, sx + 16, sy + 44, sw - 32, 260);
        if (p2) drawCover(p2, sx + 16, sy + 324, sw - 32, 260);
      });
      drawCard(778, 130, 320, 650, 5, (sx, sy, sw, sh) => {
        ctx.fillStyle = primary;
        ctx.fillRect(sx, sy, sw, sh);
        if (p3 || p2 || heroImg) drawCover(p3 || p2 || heroImg, sx + 16, sy + 54, sw - 32, 280);
        ctx.fillStyle = '#ffffff';
        ctx.font = '700 20px Georgia, serif';
        ctx.textAlign = 'center';
        ctx.fillText('Rangkaian Acara & RSVP', sx + sw / 2, sy + 410);
      });
      drawCard(410, 74, 380, 756, 0, (sx, sy, sw, sh) => {
        ctx.fillStyle = primary;
        ctx.fillRect(sx, sy, sw, sh);
        if (heroImg || p1) {
          drawCover(heroImg || p1, sx, sy, sw, sh);
          const ov = ctx.createLinearGradient(sx, sy, sx, sy + sh);
          ov.addColorStop(0, 'rgba(12,16,24,0.3)');
          ov.addColorStop(1, 'rgba(12,16,24,0.74)');
          ctx.fillStyle = ov;
          ctx.fillRect(sx, sy, sw, sh);
        }
        const h1Text = (document.querySelector('h1, .font-latin')?.textContent || cfg.name || slug).trim().slice(0, 26);
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.font = '700 32px Georgia, serif';
        ctx.fillText(h1Text, sx + sw / 2, sy + sh - 134);
        ctx.fillStyle = accent;
        ctx.beginPath();
        ctx.roundRect(sx + sw / 2 - 90, sy + sh - 92, 180, 42, 21);
        ctx.fill();
        ctx.fillStyle = '#111827';
        ctx.font = '700 15px sans-serif';
        ctx.fillText('Buka Undangan →', sx + sw / 2, sy + sh - 66);
      });

      const imageDataUrl = canvas.toDataURL('image/jpeg', 0.84);
      await apiRequest(`/master/template-assets/${encodeURIComponent(slug)}/upload`, {
        method: 'POST',
        body: JSON.stringify({ slotFile: 'showcase-thumb.jpg', imageDataUrl })
      });
    } catch {
      // non-fatal background placeholder refresh
    }
  }

  async function saveDesignToServer(label = '') {
    const snap = captureSnapshot();
    const serialized = JSON.stringify(snap);
    try { localStorage.setItem(storageKey, serialized); } catch { /* quota */ }
    setSaveStatus('Menyimpan…');
    try {
      await apiRequest(designPath, {
        method: 'PUT',
        body: JSON.stringify({ design: snap, label: label || `Simpan ${new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}` })
      });
      setSaveStatus('Tersimpan', 'saved');
      showToast('Desain berhasil disimpan ke server');
      loadRevisions();
      if (!clientId) autoRefreshMasterShowcaseThumb();
    } catch (error) {
      setSaveStatus('Draf lokal', 'error');
      showToast(`${error.message} (Draf tersimpan di browser)`);
    }
  }

  async function loadRevisions() {
    if (!token()) return;
    try {
      const data = await apiRequest(revisionsPath);
      state.revisions = data.revisions || [];
      renderHistoryTab();
    } catch { /* ignore */ }
  }

  async function restoreRevision(revId) {
    if (!confirm('Pulihkan versi desain ini? Perubahan yang belum disimpan akan terganti.')) return;
    try {
      const data = await apiRequest(`${revisionsPath}/${revId}/restore`, { method: 'POST' });
      applySnapshot(data.design);
      pushHistory();
      showToast('Versi desain dipulihkan');
    } catch (error) {
      showToast(error.message);
    }
  }

  function buildPublicInvitationUrl(pSlug) {
    return `${apiOrigin}/u/${encodeURIComponent(pSlug)}`;
  }

  async function openPublishModal() {
    if (!clientId) return;
    const modal = document.querySelector('#cs-publish-modal');
    const meta = state.workspaceMeta || {};
    document.querySelector('#cs-pub-title').value = meta.invitation_title || meta.company_name || '';
    document.querySelector('#cs-pub-slug').value = meta.public_slug || `${slug}-${clientId}`;
    document.querySelector('#cs-pub-enabled').checked = Boolean(meta.is_published);
    updatePublishPreviewLink();
    modal.classList.remove('is-hidden');
  }

  function updatePublishPreviewLink() {
    const s = document.querySelector('#cs-pub-slug').value.trim().toLowerCase() || `undangan-${clientId}`;
    const url = buildPublicInvitationUrl(s);
    document.querySelector('#cs-pub-url').value = url;
    document.querySelector('#cs-pub-open').href = url;
  }

  // ===========================================================================
  // CANVA STUDIO UI RENDERING
  // ===========================================================================
  function buildStudioUI() {
    document.body.classList.add('canva-studio-active', 'cs-vp-mobile');
    if (window.innerWidth < 1120) {
      document.body.classList.add('cs-drawer-collapsed', 'cs-inspector-collapsed');
    }

    const fontOptionsHtml = GOOGLE_FONTS.map((f) => `<option value="${escapeHtml(f.value)}">${escapeHtml(f.label)}</option>`).join('');
    const root = document.createElement('div');
    root.id = 'canva-studio-root';
    root.innerHTML = `
      <header class="cs-topbar">
        <div class="cs-topbar-group">
          <button id="cs-back" class="cs-btn" type="button" title="Kembali ke Dashboard">← Dashboard</button>
          <div class="cs-brand-badge">
            <span class="cs-brand-dot">S</span>
            <div style="min-width:0">
              <div id="cs-project-title" class="cs-brand-title">${escapeHtml(titleLabel)}</div>
              <span id="cs-project-sub" class="cs-brand-sub">${isClientPortal ? `Mode Edit Klien · #${clientId}` : clientId ? `Workspace Klien #${clientId}` : 'Master Template Studio'}</span>
            </div>
          </div>
          <div class="cs-divider-v cs-hide-sm"></div>
          <button id="cs-undo" class="cs-btn cs-btn-icon" type="button" title="Undo (Ctrl+Z)" disabled>↶</button>
          <button id="cs-redo" class="cs-btn cs-btn-icon" type="button" title="Redo (Ctrl+Y)" disabled>↷</button>
        </div>

        <div class="cs-topbar-group cs-hide-sm">
          <div class="cs-segmented" role="group" aria-label="Ukuran layar">
            <button type="button" data-cs-vp="mobile" class="is-active">HP</button>
            <button type="button" data-cs-vp="tablet">Tablet</button>
            <button type="button" data-cs-vp="desktop">Full</button>
          </div>
          <div class="cs-segmented" role="group" aria-label="Zoom">
            <button type="button" id="cs-zoom-out">−</button>
            <button type="button" id="cs-zoom-reset">100%</button>
            <button type="button" id="cs-zoom-in">+</button>
          </div>
          <button id="cs-guides-toggle" class="cs-btn" type="button" title="Tampilkan garis batas elemen">⊞ Panduan</button>
        </div>

        <div class="cs-topbar-group">
          <span id="cs-save-status" class="cs-save-pill cs-hide-sm">Siap diedit</span>
          <button id="cs-preview" class="cs-btn" type="button">👁 Preview</button>
          <button id="cs-save" class="cs-btn cs-btn-primary" type="button">💾 Simpan</button>
          ${clientId && !isClientPortal ? '<button id="cs-publish" class="cs-btn cs-btn-lime" type="button">🚀 Publikasikan</button>' : ''}
        </div>
      </header>

      <aside class="cs-rail" aria-label="Alat Studio">
        <button class="cs-rail-btn is-active" data-cs-tab="pages" type="button"><span class="cs-ico">📑</span>Halaman</button>
        <button class="cs-rail-btn" data-cs-tab="elements" type="button"><span class="cs-ico">＋</span>Elemen</button>
        <button class="cs-rail-btn" data-cs-tab="design" type="button"><span class="cs-ico">🎨</span>Desain</button>
        <button class="cs-rail-btn" data-cs-tab="uploads" type="button"><span class="cs-ico">🖼</span>Unggah</button>
        <button class="cs-rail-btn" data-cs-tab="audio" type="button"><span class="cs-ico">🎵</span>Musik</button>
        <button class="cs-rail-btn" data-cs-tab="history" type="button"><span class="cs-ico">🕘</span>Riwayat</button>
      </aside>

      <section class="cs-drawer" id="cs-drawer">
        <div class="cs-panel-head">
          <h3 id="cs-drawer-title">Halaman Undangan</h3>
          <button id="cs-close-drawer" class="cs-btn cs-btn-icon" type="button" title="Tutup panel">✕</button>
        </div>
        <div class="cs-panel-body" id="cs-drawer-body"></div>
      </section>

      <aside class="cs-inspector" id="cs-inspector">
        <div class="cs-panel-head">
          <h3 id="cs-inspector-title">Properti Elemen</h3>
          <button id="cs-close-inspector" class="cs-btn cs-btn-icon" type="button" title="Tutup properti">✕</button>
        </div>
        <div class="cs-panel-body" id="cs-inspector-body">
          <div id="cs-insp-empty" style="color:var(--cs-muted);text-align:center;padding:28px 8px;">
            <div style="font-size:28px;margin-bottom:8px;">👆</div>
            <strong style="color:#fff;display:block;margin-bottom:6px;">Klik elemen di kanvas</strong>
            Klik teks untuk langsung mengetik, atau klik foto, background, WhatsApp, dan peta untuk mengedit tampilannya secara langsung.
          </div>

          <div id="cs-insp-text" style="display:none">
            <div class="cs-section">
              <h4 class="cs-section-title">Tipografi</h4>
              <label class="cs-field">
                <span class="cs-field-label">Jenis Font</span>
                <select id="cs-p-font" class="cs-select">${fontOptionsHtml}</select>
              </label>
              <label class="cs-field">
                <span class="cs-field-label">Ukuran Teks <output id="cs-p-size-val">16px</output></span>
                <input id="cs-p-size" class="cs-range" type="range" min="10" max="84" value="16" />
              </label>
              <div class="cs-grid-4" style="margin-bottom:10px">
                <button type="button" class="cs-btn" id="cs-p-bold" title="Tebal"><b>B</b></button>
                <button type="button" class="cs-btn" id="cs-p-italic" title="Miring"><i>I</i></button>
                <button type="button" class="cs-btn" id="cs-p-underline" title="Garis bawah"><u>U</u></button>
                <button type="button" class="cs-btn" id="cs-p-align-cycle" title="Perataan">≡</button>
              </div>
              <label class="cs-field">
                <span class="cs-field-label">Perataan</span>
                <select id="cs-p-align" class="cs-select">
                  <option value="left">Rata Kiri</option>
                  <option value="center">Rata Tengah</option>
                  <option value="right">Rata Kanan</option>
                  <option value="justify">Rata Kanan-Kiri</option>
                </select>
              </label>
              <div class="cs-grid-2">
                <label class="cs-field">
                  <span class="cs-field-label">Warna Teks</span>
                  <div class="cs-color-row">
                    <input id="cs-p-color" type="color" value="#ffffff" />
                    <input id="cs-p-color-hex" class="cs-input" type="text" value="#ffffff" />
                  </div>
                </label>
                <label class="cs-field">
                  <span class="cs-field-label">Latar Teks</span>
                  <div class="cs-color-row">
                    <input id="cs-p-bg" type="color" value="#000000" />
                    <button type="button" id="cs-p-bg-clear" class="cs-btn" style="height:34px;padding:0 8px" title="Transparan">∅</button>
                  </div>
                </label>
              </div>
              <label class="cs-field">
                <span class="cs-field-label">Jarak Baris <output id="cs-p-lh-val">1.4</output></span>
                <input id="cs-p-lh" class="cs-range" type="range" min="0.9" max="2.4" step="0.05" value="1.4" />
              </label>
              <label class="cs-field">
                <span class="cs-field-label">Jarak Huruf <output id="cs-p-ls-val">0px</output></span>
                <input id="cs-p-ls" class="cs-range" type="range" min="-2" max="12" step="0.5" value="0" />
              </label>
            </div>
          </div>

          <div id="cs-insp-gallery-grid" style="display:none">
            <div class="cs-section">
              <h4 class="cs-section-title">Pengaturan Grid Galeri</h4>
              <div class="cs-field">
                <span class="cs-field-label">Jumlah Foto Galeri <output id="cs-p-gal-count-val">6 Foto</output></span>
                <div class="cs-preset-row">
                  <button type="button" class="cs-btn" data-cs-insp-gal-count="2">2</button>
                  <button type="button" class="cs-btn" data-cs-insp-gal-count="3">3</button>
                  <button type="button" class="cs-btn" data-cs-insp-gal-count="4">4</button>
                  <button type="button" class="cs-btn" data-cs-insp-gal-count="6">6</button>
                  <button type="button" class="cs-btn" data-cs-insp-gal-count="8">8</button>
                  <button type="button" class="cs-btn" data-cs-insp-gal-count="9">9</button>
                  <button type="button" class="cs-btn" data-cs-insp-gal-count="12">12</button>
                  <button type="button" class="cs-btn" data-cs-insp-gal-count="16">16</button>
                </div>
                <div class="cs-stepper">
                  <button type="button" id="cs-p-gal-dec" class="cs-btn">−</button>
                  <input id="cs-p-gal-count" class="cs-input" type="number" min="1" max="16" value="6" />
                  <button type="button" id="cs-p-gal-inc" class="cs-btn">＋</button>
                </div>
              </div>
              <label class="cs-field">
                <span class="cs-field-label">Tata Letak Grid</span>
                <select id="cs-p-gal-layout" class="cs-select">
                  <option value="grid-2">Grid 2 Kolom (2×N)</option>
                  <option value="grid-3">Grid 3 Kolom (3×N)</option>
                  <option value="grid-4">Grid 4 Kolom (4×N)</option>
                  <option value="bento">Kolase Bento (Featured)</option>
                  <option value="masonry">Editorial Dinamis</option>
                  <option value="grid-1">1 Kolom Penuh</option>
                </select>
              </label>
              <label class="cs-field">
                <span class="cs-field-label">Rasio Bingkai Foto</span>
                <select id="cs-p-gal-ratio" class="cs-select">
                  <option value="4 / 5">Potret (4:5)</option>
                  <option value="1 / 1">Persegi (1:1)</option>
                  <option value="4 / 3">Lanskap (4:3)</option>
                  <option value="3 / 4">Tinggi (3:4)</option>
                </select>
              </label>
              <label class="cs-field">
                <span class="cs-field-label">Jarak Antar Foto <output id="cs-p-gal-gap-val">10px</output></span>
                <input id="cs-p-gal-gap" class="cs-range" type="range" min="2" max="24" value="10" />
              </label>
              <label class="cs-field">
                <span class="cs-field-label">Sudut Bingkai Grid <output id="cs-p-gal-radius-val">12px</output></span>
                <input id="cs-p-gal-radius" class="cs-range" type="range" min="0" max="28" value="12" />
              </label>
              <label class="cs-upload-drop" style="padding:10px;margin-bottom:8px">
                <strong>📤 Unggah Banyak Foto Sekaligus</strong>
                <small style="color:var(--cs-muted);display:block;margin-top:3px">Pilih beberapa foto untuk langsung mengisi grid</small>
                <input id="cs-p-gal-multi-file" type="file" accept="image/*" multiple style="display:none" />
              </label>
              <div id="cs-p-gal-slot-actions" class="cs-grid-3" style="display:none">
                <button type="button" id="cs-p-gal-move-prev" class="cs-btn">◀ Kiri</button>
                <button type="button" id="cs-p-gal-move-next" class="cs-btn">Kanan ▶</button>
                <button type="button" id="cs-p-gal-del-slot" class="cs-btn cs-btn-danger">🗑 Hapus</button>
              </div>
            </div>
          </div>

          <div id="cs-insp-image" style="display:none">
            <div class="cs-section">
              <h4 class="cs-section-title">Gambar &amp; Foto</h4>
              <label class="cs-upload-drop" style="padding:12px">
                <strong>📤 Ganti Foto dari Komputer</strong>
                <small style="color:var(--cs-muted);display:block;margin-top:3px">Otomatis dikompresi agar cepat dibuka</small>
                <input id="cs-p-img-file" type="file" accept="image/*" style="display:none" />
              </label>
              <label class="cs-field">
                <span class="cs-field-label">Atau tempel URL Gambar</span>
                <div class="cs-copy-box" style="margin-top:0">
                  <input id="cs-p-img-url" class="cs-input" placeholder="https://..." />
                  <button type="button" id="cs-p-img-url-apply" class="cs-btn">Pakai</button>
                </div>
              </label>
              <label class="cs-field">
                <span class="cs-field-label">Mode Potong (Object Fit)</span>
                <select id="cs-p-fit" class="cs-select">
                  <option value="cover">Cover (Penuh)</option>
                  <option value="contain">Contain (Utuh)</option>
                  <option value="fill">Fill (Regangkan)</option>
                </select>
              </label>
              <label class="cs-field">
                <span class="cs-field-label">Sudut Lengkung <output id="cs-p-radius-val">0px</output></span>
                <input id="cs-p-radius" class="cs-range" type="range" min="0" max="150" value="0" />
              </label>
              <label class="cs-field">
                <span class="cs-field-label">Kecerahan <output id="cs-p-bright-val">100%</output></span>
                <input id="cs-p-bright" class="cs-range" type="range" min="40" max="160" value="100" />
              </label>
              <label class="cs-field">
                <span class="cs-field-label">Kontras <output id="cs-p-contrast-val">100%</output></span>
                <input id="cs-p-contrast" class="cs-range" type="range" min="50" max="160" value="100" />
              </label>
              <label class="cs-field">
                <span class="cs-field-label">Saturasi Warna <output id="cs-p-sat-val">100%</output></span>
                <input id="cs-p-sat" class="cs-range" type="range" min="0" max="180" value="100" />
              </label>
            </div>
          </div>

          <div id="cs-insp-whatsapp" style="display:none">
            <div class="cs-section">
              <h4 class="cs-section-title">Tautan WhatsApp</h4>
              <label class="cs-field">
                <span class="cs-field-label">Nomor WhatsApp (628...)</span>
                <input id="cs-p-wa-num" class="cs-input" type="tel" placeholder="6281234567890" />
              </label>
              <label class="cs-field">
                <span class="cs-field-label">Teks Tombol</span>
                <input id="cs-p-wa-label" class="cs-input" placeholder="Hubungi via WhatsApp" />
              </label>
              <label class="cs-field">
                <span class="cs-field-label">Pesan Otomatis (Opsional)</span>
                <textarea id="cs-p-wa-msg" class="cs-textarea" rows="2" placeholder="Halo, saya ingin konfirmasi kehadiran..."></textarea>
              </label>
            </div>
          </div>

          <div id="cs-insp-map" style="display:none">
            <div class="cs-section">
              <h4 class="cs-section-title">Lokasi &amp; Link Google Maps</h4>
              <label class="cs-field">
                <span class="cs-field-label">Tempel Link Google Maps / Embed / Koordinat / Alamat</span>
                <textarea id="cs-p-map-query" class="cs-textarea" rows="3" placeholder="Tempel link Google Maps (maps.app.goo.gl/... atau google.com/maps/...), kode <iframe...>, koordinat (-6.2,106.8), atau nama gedung"></textarea>
              </label>
              <label class="cs-field">
                <span class="cs-field-label">Link Tombol "Petunjuk Lokasi" (Opsional)</span>
                <input id="cs-p-map-url" class="cs-input" type="url" placeholder="Otomatis mengikuti link di atas jika dikosongkan" />
              </label>
              <label class="cs-field">
                <span class="cs-field-label">Teks Tombol Lokasi</span>
                <input id="cs-p-map-label" class="cs-input" placeholder="Petunjuk Ke Lokasi" />
              </label>
              <div style="display:grid;gap:7px">
                <button type="button" id="cs-p-map-apply" class="cs-btn cs-btn-primary" style="width:100%">Terapkan Peta &amp; Link</button>
                <a id="cs-p-map-test" class="cs-btn" href="#" target="_blank" rel="noopener" style="text-decoration:none;width:100%">Uji Buka di Google Maps ↗</a>
              </div>
              <small style="color:var(--cs-muted);display:block;margin-top:8px;line-height:1.5">Mendukung: link share Google Maps (<code>maps.app.goo.gl</code> / <code>google.com/maps</code>), kode <code>&lt;iframe&gt;</code> embed, koordinat, maupun nama lokasi. Peta &amp; tombol lokasi diperbarui otomatis.</small>
            </div>
          </div>

          <div id="cs-insp-custom" style="display:none">
            <div class="cs-section">
              <h4 class="cs-section-title">Posisi &amp; Transformasi Elemen</h4>
              <div class="cs-grid-2">
                <label class="cs-field">
                  <span class="cs-field-label">Posisi X (%)</span>
                  <input id="cs-p-cx" class="cs-input" type="number" min="0" max="100" step="1" />
                </label>
                <label class="cs-field">
                  <span class="cs-field-label">Posisi Y (%)</span>
                  <input id="cs-p-cy" class="cs-input" type="number" min="0" max="100" step="1" />
                </label>
              </div>
              <label class="cs-field">
                <span class="cs-field-label">Lebar <output id="cs-p-cw-val">220px</output></span>
                <input id="cs-p-cw" class="cs-range" type="range" min="60" max="500" value="220" />
              </label>
              <label class="cs-field">
                <span class="cs-field-label">Rotasi <output id="cs-p-crot-val">0°</output></span>
                <input id="cs-p-crot" class="cs-range" type="range" min="-45" max="45" value="0" />
              </label>
              <label class="cs-field" id="cs-p-chref-wrap" style="display:none">
                <span class="cs-field-label">URL Tautan Tombol</span>
                <input id="cs-p-chref" class="cs-input" placeholder="https://..." />
              </label>
              <div class="cs-grid-2">
                <button type="button" id="cs-p-duplicate" class="cs-btn">⧉ Duplikat</button>
                <button type="button" id="cs-p-delete" class="cs-btn cs-btn-danger">🗑 Hapus</button>
              </div>
            </div>
          </div>

          <div id="cs-insp-common" style="display:none">
            <div class="cs-section">
              <h4 class="cs-section-title">Transparansi &amp; Tampilan</h4>
              <label class="cs-field">
                <span class="cs-field-label">Opasitas <output id="cs-p-opacity-val">100%</output></span>
                <input id="cs-p-opacity" class="cs-range" type="range" min="10" max="100" value="100" />
              </label>
              <button type="button" id="cs-p-toggle-hide" class="cs-btn" style="width:100%">👁 Sembunyikan Elemen Ini</button>
            </div>
          </div>
        </div>
      </aside>

      <div id="cs-floating-bar" class="cs-floating-bar is-hidden">
        <button type="button" data-fb-text id="cs-fb-dec" title="Perkecil">A−</button>
        <button type="button" data-fb-text id="cs-fb-inc" title="Perbesar">A+</button>
        <button type="button" data-fb-text id="cs-fb-bold" title="Bold"><b>B</b></button>
        <button type="button" data-fb-text id="cs-fb-italic" title="Italic"><i>I</i></button>
        <button type="button" id="cs-fb-hide" title="Sembunyikan / Tampilkan">👁</button>
        <button type="button" data-fb-custom id="cs-fb-dup" title="Duplikat">⧉</button>
        <button type="button" data-fb-custom id="cs-fb-del" title="Hapus" style="color:#fca5a5">🗑</button>
      </div>

      <div id="cs-publish-modal" class="cs-modal-backdrop is-hidden">
        <div class="cs-modal">
          <div class="cs-modal-head">
            <h2>🚀 Publikasikan &amp; Bagikan Undangan</h2>
            <button type="button" id="cs-pub-close" class="cs-btn cs-btn-icon">✕</button>
          </div>
          <label class="cs-field">
            <span class="cs-field-label">Judul Undangan</span>
            <input id="cs-pub-title" class="cs-input" placeholder="Pernikahan Raka &amp; Dinda" />
          </label>
          <label class="cs-field">
            <span class="cs-field-label">Custom Slug Link Publik</span>
            <input id="cs-pub-slug" class="cs-input" placeholder="raka-dinda-2026" />
          </label>
          <label class="cs-field" style="display:flex;align-items:center;gap:10px;padding:10px;background:var(--cs-surface-2);border-radius:10px;cursor:pointer">
            <input id="cs-pub-enabled" type="checkbox" style="width:18px;height:18px;accent-color:var(--cs-accent)" />
            <span><strong>Aktifkan Link Publik</strong><br><small style="color:var(--cs-muted)">Tamu &amp; klien dapat membuka undangan tanpa login dan mengisi RSVP.</small></span>
          </label>
          <div class="cs-field">
            <span class="cs-field-label">Tautan Undangan Publik</span>
            <div class="cs-copy-box">
              <input id="cs-pub-url" class="cs-input" readonly />
              <button type="button" id="cs-pub-copy" class="cs-btn">Salin</button>
            </div>
            <small style="color:var(--cs-muted)">Tip: tambahkan <code>&amp;to=Nama+Tamu</code> di akhir link untuk menyebut nama tamu otomatis.</small>
          </div>
          <div class="cs-grid-2" style="margin-top:16px">
            <a id="cs-pub-open" class="cs-btn" href="#" target="_blank" rel="noopener" style="text-decoration:none">Buka Link Publik ↗</a>
            <button type="button" id="cs-pub-save" class="cs-btn cs-btn-lime">Simpan &amp; Publikasikan</button>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(root);

    // Enable direct typing on text elements
    state.elements.filter((el) => el.dataset.csKind === 'text').forEach((el) => {
      el.contentEditable = 'true';
      el.spellcheck = false;
      el.tabIndex = 0;
      el.addEventListener('input', scheduleHistoryPush);
    });

    // Add map helper buttons on map iframes
    state.elements.filter((el) => el.dataset.csKind === 'map').forEach((frame) => {
      const parent = frame.parentElement;
      if (!parent) return;
      parent.classList.add('cs-map-wrapper');
      if (!parent.querySelector('.cs-map-overlay-btn')) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'cs-map-overlay-btn';
        btn.textContent = '📍 Edit Peta';
        btn.addEventListener('click', (e) => {
          e.preventDefault();
          e.stopPropagation();
          selectElement(frame);
        });
        parent.appendChild(btn);
      }
    });

    bindStudioEvents();
    renderDrawerTab('pages');
    loadWorkspaceUploads();
    loadRevisions();
  }

  function renderDrawerTab(tab) {
    state.activeTab = tab;
    document.querySelectorAll('.cs-rail-btn').forEach((btn) => btn.classList.toggle('is-active', btn.dataset.csTab === tab));
    document.body.classList.remove('cs-drawer-collapsed');
    const titles = {
      pages: 'Halaman & Seksi',
      elements: 'Daftar Elemen Undangan',
      design: 'Palet Warna & Gaya',
      uploads: 'Galeri Unggahan',
      audio: 'Musik Backsound',
      history: 'Riwayat & Reset'
    };
    document.querySelector('#cs-drawer-title').textContent = titles[tab] || 'Studio';
    if (tab === 'pages') renderPagesList();
    if (tab === 'elements') renderElementsTab();
    if (tab === 'design') renderDesignTab();
    if (tab === 'uploads') renderUploadsTab();
    if (tab === 'audio') renderAudioTab();
    if (tab === 'history') renderHistoryTab();
  }

  function renderPagesList() {
    if (state.activeTab !== 'pages') return;
    const body = document.querySelector('#cs-drawer-body');
    if (!body) return;
    body.innerHTML = `
      <p style="margin:0 0 10px;color:var(--cs-muted);font-size:12px">Klik halaman untuk langsung melompat ke bagian tersebut dan mengeditnya.</p>
      ${state.sections.map((sec, idx) => {
        const hidden = sec.dataset.csHidden === 'true';
        return `
          <div class="cs-page-card ${idx === state.activeSectionIndex ? 'is-active' : ''}" data-cs-jump-sec="${idx}">
            <span class="cs-page-num">${idx + 1}</span>
            <div class="cs-page-info">
              <strong>${escapeHtml(getSectionTitle(sec, idx))}</strong>
              <small>${hidden ? 'Disembunyikan' : 'Tampil di undangan'}</small>
            </div>
            <button type="button" class="cs-btn cs-btn-icon" data-cs-toggle-sec="${idx}" title="${hidden ? 'Tampilkan' : 'Sembunyikan'}">${hidden ? '🙈' : '👁'}</button>
          </div>
        `;
      }).join('')}
      <div class="cs-section" style="margin-top:14px">
        <h4 class="cs-section-title">Latar Halaman Aktif (#${state.activeSectionIndex + 1})</h4>
        <label class="cs-upload-drop" style="padding:10px;margin-bottom:8px">
          <strong>🖼 Ganti Background Halaman</strong>
          <input id="cs-sec-bg-file" type="file" accept="image/*" style="display:none" />
        </label>
        <div class="cs-color-row">
          <input id="cs-sec-bg-color" type="color" value="#1f2937" />
          <button type="button" id="cs-sec-bg-apply" class="cs-btn" style="flex:1">Terapkan Warna Latar</button>
        </div>
      </div>
    `;
  }

  function navigateToElement(el) {
    if (!el) return;
    const sec = el.closest('[data-cs-section-index]');
    const secIdx = sec ? Number(sec.dataset.csSectionIndex) : 0;
    activateSection(secIdx);

    // Wait briefly if switching slides so target element layout is visible before scrolling
    setTimeout(() => {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      selectElement(el);
      el.classList.remove('cs-focus-pulse');
      void el.offsetWidth;
      el.classList.add('cs-focus-pulse');
      setTimeout(() => el.classList.remove('cs-focus-pulse'), 1800);
      if (el.dataset.csKind === 'text') {
        el.focus({ preventScroll: true });
      }
      renderElementsTab();
    }, 90);
  }

  function describeElement(el) {
    const kind = el.dataset.csKind;
    if (kind === 'text') {
      const txt = (el.textContent || '').replace(/\s+/g, ' ').trim();
      return { badge: 'Teks', icon: 'T', label: txt ? txt.slice(0, 42) + (txt.length > 42 ? '…' : '') : '(Teks kosong)', thumb: '' };
    }
    if (kind === 'image' || kind === 'gallery') {
      const alt = (el.getAttribute('alt') || '').replace(/\s*—\s*dapat diganti saat edit/i, '').trim();
      return { badge: kind === 'gallery' ? 'Galeri' : 'Foto', icon: '🖼', label: alt || (kind === 'gallery' ? 'Foto Galeri' : 'Foto Undangan'), thumb: el.getAttribute('src') || '' };
    }
    if (kind === 'background') {
      return { badge: 'Latar', icon: '▣', label: 'Gambar Background Halaman', thumb: '' };
    }
    if (kind === 'map') {
      return { badge: 'Peta', icon: '📍', label: el.dataset.mapQuery || 'Peta Embed Google Maps', thumb: '' };
    }
    if (kind === 'map-link') {
      return { badge: 'Link Peta', icon: '🗺', label: el.textContent.trim() || 'Tombol Petunjuk Lokasi', thumb: '' };
    }
    if (kind === 'whatsapp') {
      return { badge: 'WhatsApp', icon: '💬', label: el.textContent.trim() || 'Tautan WhatsApp', thumb: '' };
    }
    return { badge: 'Elemen', icon: '◻', label: 'Elemen Undangan', thumb: '' };
  }

  function renderElementsTab() {
    if (state.activeTab !== 'elements') return;
    const body = document.querySelector('#cs-drawer-body');
    if (!body) return;

    const filter = state.elementFilter || 'all';
    const query = (state.elementSearch || '').trim().toLowerCase();

    const groups = new Map();
    const liveElements = state.elements.filter((el) => document.body.contains(el));
    if (state.gallery?.container) {
      state.gallery.container.querySelectorAll('img[data-cs-kind="gallery"]').forEach((img) => {
        if (!liveElements.includes(img)) liveElements.push(img);
      });
    }

    liveElements.forEach((el, idx) => {
      const kind = el.dataset.csKind;
      if (filter === 'text' && kind !== 'text') return;
      if (filter === 'image' && kind !== 'image' && kind !== 'gallery') return;
      if (filter === 'background' && kind !== 'background') return;
      if (filter === 'map' && kind !== 'map' && kind !== 'map-link') return;
      if (filter === 'whatsapp' && kind !== 'whatsapp') return;

      const info = describeElement(el);
      if (query && !`${info.label} ${info.badge}`.toLowerCase().includes(query)) return;

      const sec = el.closest('[data-cs-section-index]');
      const secIdx = sec ? Number(sec.dataset.csSectionIndex) : 0;
      if (!groups.has(secIdx)) groups.set(secIdx, []);
      groups.get(secIdx).push({ el, idx, info });
    });
    state._liveNavElements = liveElements;

    const chips = [
      { id: 'all', label: 'Semua' },
      { id: 'text', label: 'Teks' },
      { id: 'image', label: 'Foto' },
      { id: 'background', label: 'Latar' },
      { id: 'map', label: 'Peta' },
      { id: 'whatsapp', label: 'WhatsApp' }
    ];

    let listHtml = '';
    [...groups.entries()].sort((a, b) => a[0] - b[0]).forEach(([secIdx, items]) => {
      const sec = state.sections[secIdx];
      const secTitle = sec ? getSectionTitle(sec, secIdx) : `Halaman ${secIdx + 1}`;
      listHtml += `<div class="cs-el-group-head">Halaman ${secIdx + 1} · ${escapeHtml(secTitle)}</div>`;
      listHtml += items.map(({ el, idx, info }) => {
        const isSel = state.selected === el;
        const thumbHtml = info.thumb
          ? `<img class="cs-el-nav-thumb" src="${escapeHtml(info.thumb)}" alt="" />`
          : `<span class="cs-el-nav-thumb">${info.icon}</span>`;
        return `
          <button type="button" class="cs-el-nav-item ${isSel ? 'is-selected' : ''}" data-cs-goto-el="${idx}">
            ${thumbHtml}
            <span class="cs-el-nav-text">
              <strong>${escapeHtml(info.label)}</strong>
              <small>${escapeHtml(info.badge)} · Klik untuk langsung menuju lokasi</small>
            </span>
          </button>
        `;
      }).join('');
    });

    if (!listHtml) {
      listHtml = '<p style="color:var(--cs-muted);font-size:12px;text-align:center;padding:18px 4px">Tidak ada elemen yang cocok dengan filter ini.</p>';
    }

    body.innerHTML = `
      <p style="margin:0 0 8px;color:var(--cs-muted);font-size:12px">Pilih elemen di bawah untuk langsung diarahkan ke halaman tempat elemen tersebut berada.</p>
      <input id="cs-el-search" class="cs-input" type="search" placeholder="Cari teks, foto, peta, atau kontak..." value="${escapeHtml(state.elementSearch)}" />
      <div class="cs-filter-chips">
        ${chips.map((c) => `<button type="button" class="cs-chip ${filter === c.id ? 'is-active' : ''}" data-cs-el-filter="${c.id}">${c.label}</button>`).join('')}
      </div>
      <div id="cs-el-nav-list">${listHtml}</div>
      <details class="cs-add-details">
        <summary>＋ Tambah Elemen Tambahan ke Halaman #${state.activeSectionIndex + 1}</summary>
        <div style="display:grid;gap:7px;margin-top:8px">
          <button type="button" class="cs-el-card" data-cs-add="heading">
            <strong style="font-family:'Cormorant Garamond',serif;font-size:17px">Judul Utama</strong>
            <small>Teks heading serif elegan</small>
          </button>
          <button type="button" class="cs-el-card" data-cs-add="subheading">
            <strong style="color:var(--cs-lime)">Subjudul / Tanggal</strong>
            <small>Label tanggal atau waktu acara</small>
          </button>
          <button type="button" class="cs-el-card" data-cs-add="body">
            <strong>Kotak Paragraf</strong>
            <small>Teks keterangan atau alamat</small>
          </button>
          <button type="button" class="cs-el-card" data-cs-add="badge">
            <strong>Badge / Label</strong>
            <small>Pil aksen SAVE THE DATE / RSVP</small>
          </button>
          <button type="button" class="cs-el-card" data-cs-add="button">
            <strong>🔗 Tombol Tautan</strong>
            <small>Tombol link lokasi atau live stream</small>
          </button>
          <button type="button" class="cs-el-card" data-cs-add="divider">
            <strong>─── • ─── Ornamen Pembatas</strong>
            <small>Garis dekoratif pemisah bagian</small>
          </button>
          <button type="button" class="cs-el-card" data-cs-add="image">
            <strong>🖼 Bingkai Foto Bebas</strong>
            <small>Foto tambahan di atas halaman</small>
          </button>
        </div>
      </details>
    `;

    const searchInput = document.querySelector('#cs-el-search');
    if (searchInput) {
      searchInput.addEventListener('input', (e) => {
        state.elementSearch = e.target.value;
        const caret = e.target.selectionStart;
        renderElementsTab();
        const nextInput = document.querySelector('#cs-el-search');
        if (nextInput) { nextInput.focus(); nextInput.setSelectionRange(caret, caret); }
      });
    }
  }

  function renderDesignTab() {
    const body = document.querySelector('#cs-drawer-body');
    if (!body) return;
    body.innerHTML = `
      <p style="margin:0 0 12px;color:var(--cs-muted);font-size:12px">Terapkan palet warna, tipografi, atau Mode Syar'i dalam 1 klik.</p>
      <div class="cs-section">
        <h4 class="cs-section-title">Privasi &amp; Mode Syar'i</h4>
        <label style="display:flex;align-items:flex-start;gap:10px;padding:10px 12px;border-radius:10px;border:1px solid rgba(16,185,129,0.35);background:rgba(16,185,129,0.08);cursor:pointer;font-size:12px;line-height:1.45">
          <input type="checkbox" id="cs-hide-photos-toggle" ${state.hidePhotos ? 'checked' : ''} style="margin-top:2px;width:16px;height:16px;accent-color:#10b981;flex-shrink:0" />
          <span><strong>Sembunyikan Foto (Mode Syar'i)</strong><br/><span style="color:var(--cs-muted);font-size:11px">Ganti potret mempelai dengan monogram kaligrafi &amp; sembunyikan foto galeri tanpa menghapus aset asli.</span></span>
        </label>
      </div>
      <div class="cs-section">
        <h4 class="cs-section-title">Preset Palet Pernikahan</h4>
        ${PALETTES.map((p, idx) => `
          <button type="button" class="cs-palette-card" data-cs-palette="${idx}">
            <span><strong>${escapeHtml(p.name)}</strong></span>
            <span class="cs-swatches">
              <i style="background:${p.primary}"></i>
              <i style="background:${p.accent}"></i>
              <i style="background:${p.text}"></i>
            </span>
          </button>
        `).join('')}
      </div>
      <div class="cs-section">
        <h4 class="cs-section-title">Ubah Font Global Semua Teks</h4>
        <select id="cs-global-font" class="cs-select">
          ${GOOGLE_FONTS.map((f) => `<option value="${escapeHtml(f.value)}">${escapeHtml(f.label)}</option>`).join('')}
        </select>
        <button type="button" id="cs-apply-global-font" class="cs-btn cs-btn-primary" style="width:100%;margin-top:8px">Terapkan Font ke Semua Teks</button>
      </div>
    `;
  }

  function renderUploadsTab() {
    if (state.activeTab !== 'uploads') return;
    const body = document.querySelector('#cs-drawer-body');
    if (!body) return;
    const images = state.uploads.filter((u) => u.file_type === 'image');
    body.innerHTML = `
      <label class="cs-upload-drop">
        <strong>📤 Unggah Foto Baru</strong>
        <small style="color:var(--cs-muted);margin-top:4px">${clientId ? 'Tersimpan di server Workspace Klien (maks 3 MB)' : 'Diterapkan langsung ke foto terpilih'}</small>
        <input id="cs-drawer-img-upload" type="file" accept="image/*" style="display:none" />
      </label>
      <p style="margin:0 0 10px;color:var(--cs-muted);font-size:11.5px">Tip: klik foto pada kanvas dulu lalu klik <strong>Pakai</strong>, atau klik <strong>+ Kanvas</strong> untuk menambah foto baru.</p>
      <div class="cs-upload-grid">
        ${images.length ? images.map((item) => `
          <div class="cs-media-item">
            <img class="cs-media-thumb" src="${state.uploadUrls.get(item.id) || ''}" alt="${escapeHtml(item.original_name)}" data-cs-use-img="${item.id}" />
            <div class="cs-media-actions">
              <button type="button" data-cs-use-img="${item.id}">Pakai</button>
              ${state.gallery ? `<button type="button" data-cs-add-gal-img="${item.id}">+ Galeri</button>` : ''}
              <button type="button" data-cs-drop-img="${item.id}">+ Kanvas</button>
            </div>
          </div>
        `).join('') : '<p style="grid-column:1/-1;color:var(--cs-muted);font-size:12px">Belum ada foto yang diunggah untuk klien ini.</p>'}
      </div>
    `;
  }

  function renderAudioTab() {
    if (state.activeTab !== 'audio') return;
    const body = document.querySelector('#cs-drawer-body');
    if (!body) return;
    const tracks = state.uploads.filter((u) => u.file_type === 'music');
    const audio = document.querySelector('#cs-backsound-audio');
    const ext = state.backsoundExternal;
    const playing = state.externalAudioCtrl ? state.externalAudioCtrl.isPlaying() : Boolean(audio && !audio.paused);
    const hasActive = Boolean(ext || state.backsoundUploadId || state.backsoundPreset);
    body.innerHTML = clientId ? `
      <div style="display:flex;gap:6px;margin-bottom:12px">
        <button type="button" id="cs-audio-play-toggle" class="cs-btn cs-btn-primary" style="flex:1">${playing ? '⏸ Jeda Backsound' : '▶ Putar Pratinjau'}</button>
        ${hasActive ? '<button type="button" id="cs-audio-clear" class="cs-btn cs-btn-danger">Matikan</button>' : ''}
      </div>

      <div class="cs-section">
        <h4 class="cs-section-title">🔗 Link YouTube / SoundCloud (0 KB Beban Server)</h4>
        <p style="margin:0 0 8px;color:var(--cs-muted);font-size:11.5px;line-height:1.5">Tempel tautan lagu dari YouTube atau SoundCloud. Audio diputar langsung dari server mereka tanpa memakan kuota penyimpanan atau bandwidth Asakisah.</p>
        ${ext ? `
          <div class="cs-audio-item is-active" style="margin-bottom:8px">
            <div style="min-width:0">
              <strong>${ext.provider === 'soundcloud' ? '☁️ SoundCloud' : '▶ YouTube'} Aktif${ext.title ? ` · ${escapeHtml(ext.title)}` : ''}</strong>
              <small style="color:var(--cs-muted);font-size:10.5px;word-break:break-all;display:block">${escapeHtml(ext.url)}${ext.start_seconds ? ` · Mulai ${ext.start_seconds} dtk` : ''}</small>
            </div>
            <span style="font-size:10px;font-weight:700;padding:2px 7px;border-radius:999px;background:#dcfce7;color:#15803d;white-space:nowrap">0 KB</span>
          </div>
        ` : ''}
        <div style="display:grid;gap:6px">
          <input id="cs-ext-audio-url" type="url" class="cs-input" placeholder="https://youtu.be/... atau https://soundcloud.com/..." value="${escapeHtml(ext?.url || '')}" />
          <div style="display:grid;grid-template-columns:1fr 96px;gap:6px">
            <input id="cs-ext-audio-title" type="text" class="cs-input" placeholder="Label lagu (opsional)" value="${escapeHtml(ext?.title || '')}" maxlength="120" />
            <input id="cs-ext-audio-start" type="number" class="cs-input" min="0" max="7200" placeholder="Detik" title="Mulai dari detik ke-" value="${Number(ext?.start_seconds || 0)}" />
          </div>
          <button type="button" id="cs-ext-audio-save" class="cs-btn cs-btn-primary" style="width:100%">Simpan &amp; Putar Link Eksternal</button>
        </div>
      </div>

      <div class="cs-section">
        <h4 class="cs-section-title">Perpustakaan Musik Bawaan (1 Klik)</h4>
        ${state.musicLibrary.length ? state.musicLibrary.map((m) => `
          <div class="cs-audio-item ${m.id === state.backsoundPreset ? 'is-active' : ''}">
            <div>
              <strong>${escapeHtml(m.title)} ${m.storage === 'r2' ? '<span style="font-size:9.5px;font-weight:700;padding:1px 5px;border-radius:999px;background:#dbeafe;color:#1d4ed8;vertical-align:middle">R2 CDN</span>' : ''}</strong>
              <small style="color:var(--cs-muted);font-size:10.5px">${escapeHtml(m.theme)} · ${escapeHtml(m.mood)}</small>
            </div>
            <button type="button" class="cs-btn" data-cs-set-preset="${escapeHtml(m.id)}">${m.id === state.backsoundPreset ? 'Aktif ✓' : 'Pilih'}</button>
          </div>
        `).join('') : '<p style="color:var(--cs-muted);font-size:12px">Memuat perpustakaan musik...</p>'}
      </div>

      <div class="cs-section">
        <h4 class="cs-section-title">Unggah Musik Sendiri</h4>
        <label class="cs-upload-drop">
          <strong>🎵 Unggah Backsound (MP3 / WAV / OGG)</strong>
          <small style="color:var(--cs-muted);margin-top:4px">Maksimum 3 MB · Otomatis diputar di undangan publik</small>
          <input id="cs-drawer-audio-upload" type="file" accept="audio/*" style="display:none" />
        </label>
        <div>
          ${tracks.length ? tracks.map((t) => `
            <div class="cs-audio-item ${Number(t.id) === state.backsoundUploadId ? 'is-active' : ''}">
              <div>
                <strong>${escapeHtml(t.original_name)} ${t.public_url ? '<span style="font-size:9.5px;font-weight:700;padding:1px 5px;border-radius:999px;background:#dbeafe;color:#1d4ed8;vertical-align:middle">R2</span>' : ''}</strong>
                <small style="color:var(--cs-muted);font-size:10.5px">${Math.ceil(t.byte_size / 1024)} KB</small>
              </div>
              <button type="button" class="cs-btn" data-cs-set-audio="${t.id}">${Number(t.id) === state.backsoundUploadId ? 'Aktif ✓' : 'Pilih'}</button>
            </div>
          `).join('') : '<p style="color:var(--cs-muted);font-size:12px">Belum ada file musik yang diunggah.</p>'}
        </div>
      </div>
    ` : `
      <p style="color:var(--cs-muted);font-size:12.5px;line-height:1.6">Pengaturan musik backsound khusus per klien tersedia saat membuka editor dari menu <strong>Workspace Klien</strong>.</p>
    `;
  }

  function renderHistoryTab() {
    if (state.activeTab !== 'history') return;
    const body = document.querySelector('#cs-drawer-body');
    if (!body) return;
    body.innerHTML = `
      <div class="cs-section">
        <h4 class="cs-section-title">Riwayat Simpan (Server)</h4>
        ${state.revisions.length ? state.revisions.map((r) => `
          <div class="cs-page-card" style="cursor:default">
            <div class="cs-page-info">
              <strong>${escapeHtml(r.label || 'Versi tersimpan')}</strong>
              <small>${new Date(r.created_at).toLocaleString('id-ID', { dateStyle: 'short', timeStyle: 'short' })}${r.saved_by_name ? ` · ${escapeHtml(r.saved_by_name)}` : ''}</small>
            </div>
            <button type="button" class="cs-btn" data-cs-restore-rev="${r.id}">Pulihkan</button>
          </div>
        `).join('') : '<p style="color:var(--cs-muted);font-size:12px">Belum ada riwayat tersimpan. Klik Simpan untuk membuat titik pemulihan.</p>'}
      </div>
      <div class="cs-section">
        <h4 class="cs-section-title">Reset Template</h4>
        <p style="margin:0 0 10px;color:var(--cs-muted);font-size:12px">Kembalikan seluruh teks, gambar, dan gaya ke tampilan awal bawaan template.</p>
        <button type="button" id="cs-reset-default" class="cs-btn cs-btn-danger" style="width:100%">↺ Pulihkan Desain Awal</button>
      </div>
    `;
  }

  function syncInspectorFromSelection() {
    const empty = document.querySelector('#cs-insp-empty');
    const textBox = document.querySelector('#cs-insp-text');
    const galGridBox = document.querySelector('#cs-insp-gallery-grid');
    const imgBox = document.querySelector('#cs-insp-image');
    const waBox = document.querySelector('#cs-insp-whatsapp');
    const mapBox = document.querySelector('#cs-insp-map');
    const customBox = document.querySelector('#cs-insp-custom');
    const commonBox = document.querySelector('#cs-insp-common');
    const titleEl = document.querySelector('#cs-inspector-title');
    if (!empty) return;

    [textBox, galGridBox, imgBox, waBox, mapBox, customBox, commonBox].forEach((b) => { if (b) b.style.display = 'none'; });
    if (!state.selected) {
      empty.style.display = 'block';
      titleEl.textContent = 'Properti Elemen';
      return;
    }

    empty.style.display = 'none';
    const kind = state.selected.dataset.csKind;
    if (kind !== 'gallery-grid') commonBox.style.display = 'block';
    const customData = getSelectedCustomData();
    const target = getStyleTarget();
    const cs = getComputedStyle(target);

    const isText = kind === 'text' || (customData && customData.type !== 'image');
    const isImage = kind === 'image' || kind === 'gallery' || kind === 'background' || (customData && customData.type === 'image');

    const titleMap = {
      text: 'Properti Teks',
      image: 'Properti Foto',
      gallery: 'Galeri Grid & Foto',
      'gallery-grid': 'Pengaturan Grid Galeri',
      background: 'Properti Background',
      whatsapp: 'Properti WhatsApp',
      map: 'Properti Peta & Lokasi',
      'map-link': 'Properti Link Peta Lokasi',
      custom: 'Properti Elemen Bebas'
    };
    titleEl.textContent = titleMap[kind] || 'Properti Elemen';

    if ((kind === 'gallery' || kind === 'gallery-grid') && state.gallery && galGridBox) {
      galGridBox.style.display = 'block';
      const cnt = state.gallery.items.length;
      document.querySelector('#cs-p-gal-count').value = cnt;
      document.querySelector('#cs-p-gal-count-val').textContent = `${cnt} Foto`;
      document.querySelector('#cs-p-gal-layout').value = state.gallery.layout;
      document.querySelector('#cs-p-gal-ratio').value = state.gallery.ratio;
      document.querySelector('#cs-p-gal-gap').value = state.gallery.gap;
      document.querySelector('#cs-p-gal-gap-val').textContent = `${state.gallery.gap}px`;
      document.querySelector('#cs-p-gal-radius').value = state.gallery.radius;
      document.querySelector('#cs-p-gal-radius-val').textContent = `${state.gallery.radius}px`;
      document.querySelectorAll('[data-cs-insp-gal-count]').forEach((btn) => {
        btn.classList.toggle('is-active', Number(btn.dataset.csInspGalCount) === cnt);
      });
      const slotActions = document.querySelector('#cs-p-gal-slot-actions');
      if (slotActions) {
        slotActions.style.display = kind === 'gallery' ? 'grid' : 'none';
      }
    }

    if (isText) {
      textBox.style.display = 'block';
      const fSize = parseInt(cs.fontSize, 10) || 16;
      document.querySelector('#cs-p-size').value = fSize;
      document.querySelector('#cs-p-size-val').textContent = `${fSize}px`;
      const hex = rgbToHex(cs.color, '#ffffff');
      document.querySelector('#cs-p-color').value = hex;
      document.querySelector('#cs-p-color-hex').value = hex;
      const align = cs.textAlign === 'start' ? 'left' : cs.textAlign === 'end' ? 'right' : cs.textAlign;
      document.querySelector('#cs-p-align').value = ['left', 'center', 'right', 'justify'].includes(align) ? align : 'center';
      document.querySelector('#cs-p-font').value = target.style.fontFamily || '';
      document.querySelector('#cs-p-bold').classList.toggle('is-active', Number(cs.fontWeight) >= 600 || cs.fontWeight === 'bold');
      document.querySelector('#cs-p-italic').classList.toggle('is-active', cs.fontStyle === 'italic');
      document.querySelector('#cs-p-underline').classList.toggle('is-active', cs.textDecorationLine?.includes('underline'));
    }

    if (isImage) {
      imgBox.style.display = 'block';
      document.querySelector('#cs-p-fit').value = target.style.objectFit || 'cover';
      const rad = parseInt(target.style.borderRadius || cs.borderRadius, 10) || 0;
      document.querySelector('#cs-p-radius').value = Math.min(150, rad);
      document.querySelector('#cs-p-radius-val').textContent = `${rad}px`;
    }

    if (kind === 'whatsapp') {
      waBox.style.display = 'block';
      const href = state.selected.getAttribute('href') || '';
      const numMatch = href.match(/wa\.me\/(\d+)/) || href.match(/phone=(\d+)/);
      const textMatch = href.match(/[?&]text=([^&]+)/);
      document.querySelector('#cs-p-wa-num').value = numMatch ? numMatch[1] : href.replace(/\D/g, '');
      document.querySelector('#cs-p-wa-label').value = state.selected.textContent.trim();
      document.querySelector('#cs-p-wa-msg').value = textMatch ? decodeURIComponent(textMatch[1]) : '';
    }

    if (kind === 'map' || kind === 'map-link') {
      mapBox.style.display = 'block';
      const { link } = findPairedMapElements(state.selected);
      const queryVal = extractMapQuery(state.selected);
      const openUrl = extractMapOpenUrl(state.selected);
      document.querySelector('#cs-p-map-query').value = queryVal;
      document.querySelector('#cs-p-map-url').value = openUrl;
      document.querySelector('#cs-p-map-label').value = link ? link.textContent.replace(/\s+/g, ' ').trim() : '';
      const testBtn = document.querySelector('#cs-p-map-test');
      if (testBtn) {
        testBtn.href = openUrl || (queryVal ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(queryVal)}` : 'https://maps.google.com');
      }
    }

    if (customData) {
      customBox.style.display = 'block';
      document.querySelector('#cs-p-cx').value = Math.round(customData.x);
      document.querySelector('#cs-p-cy').value = Math.round(customData.y);
      document.querySelector('#cs-p-cw').value = customData.width;
      document.querySelector('#cs-p-cw-val').textContent = `${customData.width}px`;
      document.querySelector('#cs-p-crot').value = customData.rotate || 0;
      document.querySelector('#cs-p-crot-val').textContent = `${customData.rotate || 0}°`;
      const hrefWrap = document.querySelector('#cs-p-chref-wrap');
      hrefWrap.style.display = customData.type === 'button' ? 'grid' : 'none';
      if (customData.type === 'button') document.querySelector('#cs-p-chref').value = customData.href || '';
    }

    const op = Math.round((parseFloat(target.style.opacity || '1') || 1) * 100);
    document.querySelector('#cs-p-opacity').value = op;
    document.querySelector('#cs-p-opacity-val').textContent = `${op}%`;
    const isHidden = state.selected.dataset.csHidden === 'true';
    document.querySelector('#cs-p-toggle-hide').textContent = isHidden ? '👁 Tampilkan Elemen Ini' : '👁 Sembunyikan Elemen Ini';
  }

  function applyStyleProp(prop, val) {
    const target = getStyleTarget();
    if (!target) return;
    target.style[prop] = val;
    const customData = getSelectedCustomData();
    if (customData) {
      customData.style = customData.style || {};
      customData.style[prop] = val;
    }
    if (state.selected?.dataset?.csKind === 'gallery' && state.gallery && state.selected.dataset.csGalleryIndex !== undefined) {
      const gItem = state.gallery.items[Number(state.selected.dataset.csGalleryIndex)];
      if (gItem && ['objectFit', 'objectPosition', 'filter'].includes(prop)) {
        gItem[prop] = val;
      }
    }
    scheduleHistoryPush();
  }

  function applyImageFilters() {
    const b = document.querySelector('#cs-p-bright').value;
    const c = document.querySelector('#cs-p-contrast').value;
    const s = document.querySelector('#cs-p-sat').value;
    document.querySelector('#cs-p-bright-val').textContent = `${b}%`;
    document.querySelector('#cs-p-contrast-val').textContent = `${c}%`;
    document.querySelector('#cs-p-sat-val').textContent = `${s}%`;
    applyStyleProp('filter', `brightness(${b}%) contrast(${c}%) saturate(${s}%)`);
  }

  // ===========================================================================
  // EVENT WIRING
  // ===========================================================================
  function bindStudioEvents() {
    // Top bar
    document.querySelector('#cs-back').addEventListener('click', () => {
      location.href = '../../index.html';
    });
    document.querySelector('#cs-undo').addEventListener('click', undo);
    document.querySelector('#cs-redo').addEventListener('click', redo);
    document.querySelector('#cs-save').addEventListener('click', () => saveDesignToServer());
    document.querySelector('#cs-preview').addEventListener('click', () => {
      const next = new URL(location.href);
      next.searchParams.delete('edit');
      location.href = next.toString();
    });
    document.querySelector('#cs-publish')?.addEventListener('click', openPublishModal);

    // Viewport switch
    document.querySelectorAll('[data-cs-vp]').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.viewport = btn.dataset.csVp;
        document.body.classList.remove('cs-vp-mobile', 'cs-vp-tablet', 'cs-vp-desktop');
        document.body.classList.add(`cs-vp-${state.viewport}`);
        document.querySelectorAll('[data-cs-vp]').forEach((b) => b.classList.toggle('is-active', b === btn));
        positionFloatingBar();
      });
    });

    // Zoom controls
    const updateZoom = (next) => {
      state.zoom = Math.max(60, Math.min(130, next));
      const stage = document.querySelector('[data-cs-stage="true"]');
      if (stage) stage.style.transform = state.zoom === 100 ? '' : `scale(${state.zoom / 100})`;
      document.querySelector('#cs-zoom-reset').textContent = `${state.zoom}%`;
      positionFloatingBar();
    };
    document.querySelector('#cs-zoom-out').addEventListener('click', () => updateZoom(state.zoom - 10));
    document.querySelector('#cs-zoom-in').addEventListener('click', () => updateZoom(state.zoom + 10));
    document.querySelector('#cs-zoom-reset').addEventListener('click', () => updateZoom(100));

    // Guides toggle
    document.querySelector('#cs-guides-toggle').addEventListener('click', (e) => {
      state.showGuides = !state.showGuides;
      document.body.classList.toggle('cs-show-guides', state.showGuides);
      e.currentTarget.classList.toggle('is-active', state.showGuides);
    });

    // Left rail tabs & drawer collapse
    document.querySelectorAll('.cs-rail-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const same = state.activeTab === btn.dataset.csTab && !document.body.classList.contains('cs-drawer-collapsed');
        if (same) document.body.classList.add('cs-drawer-collapsed');
        else renderDrawerTab(btn.dataset.csTab);
      });
    });
    document.querySelector('#cs-close-drawer').addEventListener('click', () => document.body.classList.add('cs-drawer-collapsed'));
    document.querySelector('#cs-close-inspector').addEventListener('click', () => document.body.classList.add('cs-inspector-collapsed'));

    // Drawer delegated actions
    document.querySelector('#cs-drawer-body').addEventListener('click', async (event) => {
      const jump = event.target.closest('[data-cs-jump-sec]');
      const toggleSec = event.target.closest('[data-cs-toggle-sec]');
      if (toggleSec) {
        event.stopPropagation();
        const idx = Number(toggleSec.dataset.csToggleSec);
        const sec = state.sections[idx];
        if (sec) {
          if (sec.dataset.csHidden === 'true') sec.removeAttribute('data-cs-hidden');
          else sec.dataset.csHidden = 'true';
          pushHistory();
          renderPagesList();
        }
        return;
      }
      if (jump) {
        activateSection(Number(jump.dataset.csJumpSec));
        return;
      }

      const gotoEl = event.target.closest('[data-cs-goto-el]');
      if (gotoEl) {
        const list = state._liveNavElements || state.elements;
        const el = list[Number(gotoEl.dataset.csGotoEl)];
        if (el) navigateToElement(el);
        return;
      }

      const elFilter = event.target.closest('[data-cs-el-filter]');
      if (elFilter) {
        state.elementFilter = elFilter.dataset.csElFilter;
        renderElementsTab();
        return;
      }

      const addBtn = event.target.closest('[data-cs-add]');
      if (addBtn) {
        addCustomElement(addBtn.dataset.csAdd);
        return;
      }

      const palBtn = event.target.closest('[data-cs-palette]');
      if (palBtn) {
        const p = PALETTES[Number(palBtn.dataset.csPalette)];
        if (p) {
          state.theme = { primaryColor: p.primary, accentColor: p.accent, fontFamily: p.font };
          const activeSec = state.sections[state.activeSectionIndex];
          if (activeSec) {
            activeSec.style.backgroundColor = p.primary;
            activeSec.dataset.csCustomBgColor = p.primary;
          }
          if (state.selected && (state.selected.dataset.csKind === 'text' || state.selectedCustomId)) {
            applyStyleProp('color', p.accent);
            applyStyleProp('fontFamily', p.font);
          }
          pushHistory();
          syncInspectorFromSelection();
          showToast(`Palet "${p.name}" diterapkan`);
        }
        return;
      }

      if (event.target.id === 'cs-hide-photos-toggle') {
        applySyariPhotoMode(Boolean(event.target.checked));
        pushHistory();
        showToast(event.target.checked ? "Mode Syar'i aktif — foto disembunyikan" : 'Galeri & foto undangan ditampilkan');
        return;
      }

      if (event.target.id === 'cs-apply-global-font') {
        const font = document.querySelector('#cs-global-font').value;
        state.elements.filter((el) => el.dataset.csKind === 'text').forEach((el) => { el.style.fontFamily = font; });
        pushHistory();
        showToast('Font global diterapkan ke seluruh teks');
        return;
      }

      if (event.target.id === 'cs-sec-bg-apply') {
        const sec = state.sections[state.activeSectionIndex];
        const col = document.querySelector('#cs-sec-bg-color').value;
        if (sec) {
          sec.style.backgroundColor = col;
          sec.dataset.csCustomBgColor = col;
          pushHistory();
          showToast('Warna latar halaman diperbarui');
        }
        return;
      }

      const useImg = event.target.closest('[data-cs-use-img]');
      if (useImg) {
        try { await applyUploadImageToSelection(Number(useImg.dataset.csUseImg)); } catch (e) { showToast(e.message); }
        return;
      }
      const addGalImg = event.target.closest('[data-cs-add-gal-img]');
      if (addGalImg) {
        try {
          const res = await fetch(uploadDownloadUrl(Number(addGalImg.dataset.csAddGalImg)), {
            headers: { Authorization: `Bearer ${token()}` }
          });
          if (!res.ok) throw new Error('Gagal memuat gambar.');
          appendGalleryImage(await blobToDataUrl(await res.blob()));
        } catch (e) { showToast(e.message); }
        return;
      }
      const dropImg = event.target.closest('[data-cs-drop-img]');
      if (dropImg) {
        try {
          const res = await fetch(uploadDownloadUrl(Number(dropImg.dataset.csDropImg)), {
            headers: { Authorization: `Bearer ${token()}` }
          });
          if (!res.ok) throw new Error('Gagal memuat gambar.');
          addCustomElement({ kind: 'image', src: await blobToDataUrl(await res.blob()) });
        } catch (e) { showToast(e.message); }
        return;
      }

      const setPreset = event.target.closest('[data-cs-set-preset]');
      if (setPreset) {
        try { await setActivePresetBacksound(setPreset.dataset.csSetPreset); } catch (e) { showToast(e.message); }
        return;
      }

      const setAudio = event.target.closest('[data-cs-set-audio]');
      if (setAudio) {
        try { await setActiveBacksound(Number(setAudio.dataset.csSetAudio)); } catch (e) { showToast(e.message); }
        return;
      }
      if (event.target.id === 'cs-ext-audio-save') {
        const urlInput = document.querySelector('#cs-ext-audio-url');
        const titleInput = document.querySelector('#cs-ext-audio-title');
        const startInput = document.querySelector('#cs-ext-audio-start');
        try {
          await setActiveExternalBacksound({
            url: urlInput?.value || '',
            title: titleInput?.value || '',
            startSeconds: Number(startInput?.value || 0)
          });
        } catch (e) { showToast(e.message); }
        return;
      }
      if (event.target.id === 'cs-audio-play-toggle') {
        if (state.externalAudioCtrl) {
          if (state.externalAudioCtrl.isPlaying()) state.externalAudioCtrl.pause();
          else state.externalAudioCtrl.play();
          renderAudioTab();
          return;
        }
        const audio = document.querySelector('#cs-backsound-audio');
        if (!audio || !audio.src) return showToast('Pilih file musik atau tautan YouTube/SoundCloud terlebih dahulu.');
        if (audio.paused) await audio.play().catch(() => {});
        else audio.pause();
        renderAudioTab();
        return;
      }
      if (event.target.id === 'cs-audio-clear') {
        try { await setActiveBacksound(null); } catch (e) { showToast(e.message); }
        return;
      }

      const restoreBtn = event.target.closest('[data-cs-restore-rev]');
      if (restoreBtn) {
        await restoreRevision(Number(restoreBtn.dataset.csRestoreRev));
        return;
      }

      if (event.target.id === 'cs-reset-default') {
        if (!confirm('Pulihkan seluruh desain ke bawaan awal template?')) return;
        applySnapshot(state.originalSnapshot);
        localStorage.removeItem(storageKey);
        localStorage.removeItem(legacyStorageKey);
        selectElement(null);
        pushHistory();
        showToast('Desain awal dipulihkan');
      }
    });

    document.querySelector('#cs-drawer-body').addEventListener('change', async (event) => {
      if (event.target.id === 'cs-drawer-img-upload') {
        const file = event.target.files?.[0];
        if (!file) return;
        showToast('Mengunggah & mengompresi foto…');
        try {
          const isGal = state.selected?.dataset?.csKind === 'gallery';
          const res = await uploadMediaFile('image', file, { preset: isGal ? 'gallery' : 'photo' });
          if (res?.dataUrl) {
            applyImageDataUrl(res.dataUrl);
            if (res.compressedBytes) {
              showToast(`Foto dikompresi: ${formatBytesShort(res.originalBytes)} → ${formatBytesShort(res.compressedBytes)}`);
            }
          }
        } catch (e) { showToast(e.message); }
        event.target.value = '';
      }
      if (event.target.id === 'cs-drawer-audio-upload') {
        const file = event.target.files?.[0];
        if (!file) return;
        showToast('Mengunggah file musik…');
        try {
          const res = await uploadMediaFile('music', file);
          if (res?.upload?.id) await setActiveBacksound(res.upload.id);
        } catch (e) { showToast(e.message); }
        event.target.value = '';
      }
      if (event.target.id === 'cs-sec-bg-file') {
        const file = event.target.files?.[0];
        const sec = state.sections[state.activeSectionIndex];
        if (!file || !sec) return;
        try {
          const processed = await compressImageFile(file, { preset: 'background' });
          sec.style.backgroundImage = `url("${processed.dataUrl}")`;
          sec.style.backgroundSize = 'cover';
          sec.style.backgroundPosition = 'center';
          sec.dataset.csCustomBg = `url("${processed.dataUrl}")`;
          pushHistory();
          showToast(`Background dikompresi (${formatBytesShort(processed.originalBytes)} → ${formatBytesShort(processed.compressedBytes)})`);
        } catch (e) { showToast(e.message); }
        event.target.value = '';
      }
    });

    // Right Inspector property bindings
    document.querySelector('#cs-p-font').addEventListener('change', (e) => applyStyleProp('fontFamily', e.target.value));
    document.querySelector('#cs-p-size').addEventListener('input', (e) => {
      document.querySelector('#cs-p-size-val').textContent = `${e.target.value}px`;
      applyStyleProp('fontSize', `${e.target.value}px`);
    });
    document.querySelector('#cs-p-align').addEventListener('change', (e) => applyStyleProp('textAlign', e.target.value));
    document.querySelector('#cs-p-color').addEventListener('input', (e) => {
      document.querySelector('#cs-p-color-hex').value = e.target.value;
      applyStyleProp('color', e.target.value);
    });
    document.querySelector('#cs-p-color-hex').addEventListener('change', (e) => {
      if (/^#[0-9a-f]{6}$/i.test(e.target.value.trim())) {
        document.querySelector('#cs-p-color').value = e.target.value.trim();
        applyStyleProp('color', e.target.value.trim());
      }
    });
    document.querySelector('#cs-p-bg').addEventListener('input', (e) => applyStyleProp('backgroundColor', e.target.value));
    document.querySelector('#cs-p-bg-clear').addEventListener('click', () => applyStyleProp('backgroundColor', 'transparent'));
    document.querySelector('#cs-p-bold').addEventListener('click', (e) => {
      const next = e.currentTarget.classList.toggle('is-active');
      applyStyleProp('fontWeight', next ? '700' : '400');
    });
    document.querySelector('#cs-p-italic').addEventListener('click', (e) => {
      const next = e.currentTarget.classList.toggle('is-active');
      applyStyleProp('fontStyle', next ? 'italic' : 'normal');
    });
    document.querySelector('#cs-p-underline').addEventListener('click', (e) => {
      const next = e.currentTarget.classList.toggle('is-active');
      applyStyleProp('textDecoration', next ? 'underline' : 'none');
    });
    document.querySelector('#cs-p-align-cycle').addEventListener('click', () => {
      const order = ['left', 'center', 'right'];
      const cur = document.querySelector('#cs-p-align').value;
      const next = order[(order.indexOf(cur) + 1) % order.length];
      document.querySelector('#cs-p-align').value = next;
      applyStyleProp('textAlign', next);
    });
    document.querySelector('#cs-p-lh').addEventListener('input', (e) => {
      document.querySelector('#cs-p-lh-val').textContent = e.target.value;
      applyStyleProp('lineHeight', e.target.value);
    });
    document.querySelector('#cs-p-ls').addEventListener('input', (e) => {
      document.querySelector('#cs-p-ls-val').textContent = `${e.target.value}px`;
      applyStyleProp('letterSpacing', `${e.target.value}px`);
    });
    document.querySelector('#cs-p-opacity').addEventListener('input', (e) => {
      document.querySelector('#cs-p-opacity-val').textContent = `${e.target.value}%`;
      applyStyleProp('opacity', String(Number(e.target.value) / 100));
    });

    // Image properties
    document.querySelector('#cs-p-img-file').addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      showToast('Mengompresi & memproses foto…');
      try {
        const isGal = state.selected?.dataset?.csKind === 'gallery';
        const res = await uploadMediaFile('image', file, { preset: isGal ? 'gallery' : 'photo' });
        if (res?.dataUrl) {
          applyImageDataUrl(res.dataUrl);
          if (res.compressedBytes) {
            showToast(`Foto dikompresi: ${formatBytesShort(res.originalBytes)} → ${formatBytesShort(res.compressedBytes)}`);
          }
        }
      } catch (err) { showToast(err.message); }
      e.target.value = '';
    });
    document.querySelector('#cs-p-img-url-apply').addEventListener('click', () => {
      const url = document.querySelector('#cs-p-img-url').value.trim();
      if (/^https?:\/\//i.test(url)) applyImageDataUrl(url);
      else showToast('Masukkan URL gambar yang valid (https://...)');
    });
    document.querySelector('#cs-p-fit').addEventListener('change', (e) => applyStyleProp('objectFit', e.target.value));
    document.querySelector('#cs-p-radius').addEventListener('input', (e) => {
      document.querySelector('#cs-p-radius-val').textContent = `${e.target.value}px`;
      applyStyleProp('borderRadius', `${e.target.value}px`);
    });
    ['#cs-p-bright', '#cs-p-contrast', '#cs-p-sat'].forEach((id) => {
      document.querySelector(id).addEventListener('input', applyImageFilters);
    });

    // WhatsApp properties
    const syncWhatsApp = () => {
      if (state.selected?.dataset.csKind !== 'whatsapp') return;
      const num = normalizeWhatsApp(document.querySelector('#cs-p-wa-num').value);
      const label = document.querySelector('#cs-p-wa-label').value;
      const msg = document.querySelector('#cs-p-wa-msg').value.trim();
      state.selected.setAttribute('href', `https://wa.me/${num}${msg ? `?text=${encodeURIComponent(msg)}` : ''}`);
      if (label) state.selected.textContent = label;
      scheduleHistoryPush();
    };
    ['#cs-p-wa-num', '#cs-p-wa-label', '#cs-p-wa-msg'].forEach((id) => document.querySelector(id).addEventListener('input', syncWhatsApp));

    // Map properties (supports Google Maps URLs, short links, iframe embed HTML, coordinates, or address)
    document.querySelector('#cs-p-map-apply').addEventListener('click', async () => {
      const kind = state.selected?.dataset.csKind;
      if (kind !== 'map' && kind !== 'map-link') return;
      const rawInput = document.querySelector('#cs-p-map-query').value.trim();
      const explicitUrl = document.querySelector('#cs-p-map-url').value.trim();
      const label = document.querySelector('#cs-p-map-label').value.trim();
      if (!rawInput && !explicitUrl) return showToast('Masukkan link Google Maps, kode embed, koordinat, atau alamat.');

      const btn = document.querySelector('#cs-p-map-apply');
      btn.disabled = true;
      btn.textContent = 'Memproses lokasi…';
      try {
        const res = await applyMapUpdate(state.selected, rawInput || explicitUrl, explicitUrl, label);
        document.querySelector('#cs-p-map-url').value = res.openUrl || '';
        const testBtn = document.querySelector('#cs-p-map-test');
        if (testBtn && res.openUrl) testBtn.href = res.openUrl;
        if (/^-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?$/.test(res.query)) {
          try {
            const addr = await reverseGeocode(res.query);
            showToast(`Peta & link diperbarui: ${addr.slice(0, 58)}`);
          } catch {
            showToast('Peta & link Google Maps berhasil diperbarui');
          }
        } else {
          showToast(res.embedSrc || !res.hasFrame
            ? 'Peta & link Google Maps berhasil diperbarui'
            : 'Link tombol peta diperbarui. Untuk pratinjau peta langsung, tempel koordinat / link penuh / kode embed.');
        }
        pushHistory();
      } catch (err) {
        showToast(err.message || 'Gagal memperbarui peta.');
      } finally {
        btn.disabled = false;
        btn.textContent = 'Terapkan Peta & Link';
      }
    });

    // Custom element properties
    const updateCustomTransform = () => {
      const data = getSelectedCustomData();
      if (!data || !state.selected) return;
      data.x = Number(document.querySelector('#cs-p-cx').value) || 50;
      data.y = Number(document.querySelector('#cs-p-cy').value) || 50;
      data.width = Number(document.querySelector('#cs-p-cw').value) || 220;
      data.rotate = Number(document.querySelector('#cs-p-crot').value) || 0;
      document.querySelector('#cs-p-cw-val').textContent = `${data.width}px`;
      document.querySelector('#cs-p-crot-val').textContent = `${data.rotate}°`;
      state.selected.style.left = `${data.x}%`;
      state.selected.style.top = `${data.y}%`;
      state.selected.style.width = `${data.width}px`;
      state.selected.style.transform = `translate(-50%, -50%) rotate(${data.rotate}deg)`;
      scheduleHistoryPush();
      positionFloatingBar();
    };
    ['#cs-p-cx', '#cs-p-cy', '#cs-p-cw', '#cs-p-crot'].forEach((id) => document.querySelector(id).addEventListener('input', updateCustomTransform));
    document.querySelector('#cs-p-chref').addEventListener('input', (e) => {
      const data = getSelectedCustomData();
      if (data && data.type === 'button') {
        data.href = e.target.value.trim() || '#';
        const a = state.selected?.querySelector('a');
        if (a) a.href = data.href;
        scheduleHistoryPush();
      }
    });

    const duplicateSelectedCustom = () => {
      const data = getSelectedCustomData();
      if (!data) return;
      const copy = {
        ...data,
        id: `ce-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        x: Math.min(92, data.x + 4),
        y: Math.min(92, data.y + 4),
        style: { ...(data.style || {}) }
      };
      state.customElements.push(copy);
      mountCustomElement(copy);
      selectCustomElement(copy.id);
      pushHistory();
      showToast('Elemen diduplikasi');
    };
    const deleteSelectedCustom = () => {
      const data = getSelectedCustomData();
      if (!data || !state.selected) return;
      state.customElements = state.customElements.filter((c) => c.id !== data.id);
      state.selected.remove();
      selectElement(null);
      pushHistory();
      showToast('Elemen dihapus');
    };
    const toggleHideSelected = () => {
      if (!state.selected) return;
      if (state.selected.dataset.csHidden === 'true') state.selected.removeAttribute('data-cs-hidden');
      else state.selected.dataset.csHidden = 'true';
      syncInspectorFromSelection();
      pushHistory();
    };

    document.querySelector('#cs-p-duplicate').addEventListener('click', duplicateSelectedCustom);
    document.querySelector('#cs-p-delete').addEventListener('click', deleteSelectedCustom);
    document.querySelector('#cs-p-toggle-hide').addEventListener('click', toggleHideSelected);

    // Floating bar actions
    document.querySelector('#cs-fb-dec').addEventListener('click', () => {
      const cur = parseInt(document.querySelector('#cs-p-size').value, 10) || 16;
      const next = Math.max(10, cur - 2);
      document.querySelector('#cs-p-size').value = next;
      document.querySelector('#cs-p-size-val').textContent = `${next}px`;
      applyStyleProp('fontSize', `${next}px`);
    });
    document.querySelector('#cs-fb-inc').addEventListener('click', () => {
      const cur = parseInt(document.querySelector('#cs-p-size').value, 10) || 16;
      const next = Math.min(84, cur + 2);
      document.querySelector('#cs-p-size').value = next;
      document.querySelector('#cs-p-size-val').textContent = `${next}px`;
      applyStyleProp('fontSize', `${next}px`);
    });
    document.querySelector('#cs-fb-bold').addEventListener('click', () => document.querySelector('#cs-p-bold').click());
    document.querySelector('#cs-fb-italic').addEventListener('click', () => document.querySelector('#cs-p-italic').click());
    document.querySelector('#cs-fb-hide').addEventListener('click', toggleHideSelected);
    document.querySelector('#cs-fb-dup').addEventListener('click', duplicateSelectedCustom);
    document.querySelector('#cs-fb-del').addEventListener('click', deleteSelectedCustom);

    // Publish modal
    document.querySelector('#cs-pub-close').addEventListener('click', () => document.querySelector('#cs-publish-modal').classList.add('is-hidden'));
    document.querySelector('#cs-pub-slug').addEventListener('input', updatePublishPreviewLink);
    document.querySelector('#cs-pub-copy').addEventListener('click', async () => {
      const url = document.querySelector('#cs-pub-url').value;
      try { await navigator.clipboard.writeText(url); } catch { /* fallback */ }
      showToast('Link undangan publik disalin!');
    });
    document.querySelector('#cs-pub-save').addEventListener('click', async () => {
      try {
        await saveDesignToServer('Publikasi undangan');
        const res = await apiRequest(`/client-workspace/${clientId}/publish`, {
          method: 'PUT',
          body: JSON.stringify({
            invitationTitle: document.querySelector('#cs-pub-title').value,
            publicSlug: document.querySelector('#cs-pub-slug').value,
            isPublished: document.querySelector('#cs-pub-enabled').checked
          })
        });
        state.workspaceMeta = { ...(state.workspaceMeta || {}), ...res.workspace };
        document.querySelector('#cs-pub-slug').value = res.workspace.public_slug;
        updatePublishPreviewLink();
        showToast(res.workspace.is_published ? 'Undangan berhasil dipublikasikan!' : 'Status publikasi diperbarui (Draft).');
      } catch (e) { showToast(e.message); }
    });

    // Gallery Grid properties (Right Inspector)
    document.querySelectorAll('[data-cs-insp-gal-count]').forEach((btn) => {
      btn.addEventListener('click', () => setGalleryCount(Number(btn.dataset.csInspGalCount)));
    });
    document.querySelector('#cs-p-gal-dec')?.addEventListener('click', () => {
      if (state.gallery) setGalleryCount(state.gallery.items.length - 1);
    });
    document.querySelector('#cs-p-gal-inc')?.addEventListener('click', () => {
      if (state.gallery) setGalleryCount(state.gallery.items.length + 1);
    });
    document.querySelector('#cs-p-gal-count')?.addEventListener('change', (e) => {
      setGalleryCount(Number(e.target.value));
    });
    document.querySelector('#cs-p-gal-layout')?.addEventListener('change', (e) => {
      setGalleryLayout(e.target.value);
    });
    document.querySelector('#cs-p-gal-ratio')?.addEventListener('change', (e) => {
      if (!state.gallery) return;
      state.gallery.ratio = e.target.value;
      const selIdx = state.selected?.dataset?.csGalleryIndex !== undefined ? Number(state.selected.dataset.csGalleryIndex) : null;
      renderGalleryGrid(selIdx);
      pushHistory();
    });
    document.querySelector('#cs-p-gal-gap')?.addEventListener('input', (e) => {
      if (!state.gallery) return;
      state.gallery.gap = Number(e.target.value);
      document.querySelector('#cs-p-gal-gap-val').textContent = `${state.gallery.gap}px`;
      state.gallery.container.style.setProperty('--cs-gal-gap', `${state.gallery.gap}px`);
      scheduleHistoryPush();
    });
    document.querySelector('#cs-p-gal-radius')?.addEventListener('input', (e) => {
      if (!state.gallery) return;
      state.gallery.radius = Number(e.target.value);
      document.querySelector('#cs-p-gal-radius-val').textContent = `${state.gallery.radius}px`;
      state.gallery.container.style.setProperty('--cs-gal-radius', `${state.gallery.radius}px`);
      scheduleHistoryPush();
    });
    document.querySelector('#cs-p-gal-multi-file')?.addEventListener('change', async (e) => {
      await handleGalleryMultiUpload(e.target.files);
      e.target.value = '';
    });
    document.querySelector('#cs-p-gal-move-prev')?.addEventListener('click', () => {
      if (state.selected?.dataset?.csGalleryIndex !== undefined) {
        moveGalleryItem(Number(state.selected.dataset.csGalleryIndex), -1);
      }
    });
    document.querySelector('#cs-p-gal-move-next')?.addEventListener('click', () => {
      if (state.selected?.dataset?.csGalleryIndex !== undefined) {
        moveGalleryItem(Number(state.selected.dataset.csGalleryIndex), 1);
      }
    });
    document.querySelector('#cs-p-gal-del-slot')?.addEventListener('click', () => {
      if (state.selected?.dataset?.csGalleryIndex !== undefined) {
        removeGalleryItem(Number(state.selected.dataset.csGalleryIndex));
      }
    });

    // On-canvas gallery toolbar & per-tile quick actions (delegated)
    document.addEventListener('click', (event) => {
      const cntBtn = event.target.closest('[data-cs-gal-count]');
      if (cntBtn) {
        event.preventDefault();
        event.stopImmediatePropagation();
        setGalleryCount(Number(cntBtn.dataset.csGalCount));
        return;
      }
      if (event.target.closest('[data-cs-gal-add]')) {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (state.gallery) setGalleryCount(state.gallery.items.length + 1);
        return;
      }
      if (event.target.closest('[data-cs-gal-config]')) {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (state.gallery?.container) {
          state.gallery.container.dataset.csKind = 'gallery-grid';
          selectElement(state.gallery.container);
        }
        return;
      }
      const moveBtn = event.target.closest('[data-cs-gal-move]');
      if (moveBtn) {
        event.preventDefault();
        event.stopImmediatePropagation();
        const [idxStr, deltaStr] = moveBtn.dataset.csGalMove.split(':');
        moveGalleryItem(Number(idxStr), Number(deltaStr));
        return;
      }
      const remBtn = event.target.closest('[data-cs-gal-remove]');
      if (remBtn) {
        event.preventDefault();
        event.stopImmediatePropagation();
        removeGalleryItem(Number(remBtn.dataset.csGalRemove));
      }
    }, true);

    document.addEventListener('change', async (event) => {
      if (event.target.matches('[data-cs-gal-multi-upload]')) {
        await handleGalleryMultiUpload(event.target.files);
        event.target.value = '';
      }
    });

    // Canvas click / focus selection
    document.addEventListener('click', (event) => {
      if (event.target.closest('#canva-studio-root, .cs-gallery-toolbar, .cs-tile-actions, .cs-sticker-nav')) return;
      const customEl = event.target.closest('.cs-custom-el');
      if (customEl) {
        selectElement(customEl);
        return;
      }
      const editable = event.target.closest('[data-cs-editable="true"]');
      if (!editable) return;
      const kind = editable.dataset.csKind;
      if (kind !== 'text') {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
      selectElement(editable);
      if (kind === 'text') editable.focus({ preventScroll: true });
    }, true);

    document.addEventListener('focusin', (event) => {
      if (event.target.closest('#canva-studio-root')) return;
      const text = event.target.closest('[data-cs-kind="text"]');
      if (text) selectElement(text);
    });

    // Keyboard shortcuts (Ctrl+Z, Ctrl+Y, Ctrl+S, Escape)
    document.addEventListener('keydown', (event) => {
      const mod = event.ctrlKey || event.metaKey;
      if (mod && event.key.toLowerCase() === 's') {
        event.preventDefault();
        saveDesignToServer();
      } else if (mod && event.key.toLowerCase() === 'z' && !event.shiftKey) {
        if (document.activeElement?.isContentEditable) return;
        event.preventDefault();
        undo();
      } else if (mod && (event.key.toLowerCase() === 'y' || (event.shiftKey && event.key.toLowerCase() === 'z'))) {
        if (document.activeElement?.isContentEditable) return;
        event.preventDefault();
        redo();
      } else if (event.key === 'Escape') {
        selectElement(null);
      }
    });

    window.addEventListener('scroll', positionFloatingBar, { passive: true });
    window.addEventListener('resize', positionFloatingBar, { passive: true });
  }

  // ===========================================================================
  // PUBLIC GUEST EXPERIENCE (?invitation=<slug>&to=Nama+Tamu)
  // ===========================================================================
  async function bootPublicGuestMode() {
    try {
      const guestQuery = guestParam ? `?to=${encodeURIComponent(guestParam)}` : '';
      const { invitation } = await apiRequest(`/public/invitations/${encodeURIComponent(publicSlug)}${guestQuery}`, {}, false);
      if (invitation.title) document.title = invitation.title;
      applySnapshot(invitation.design);
      const pubSc = invitation.share_config || {};
      if (pubSc.hide_photos || invitation.design?.hidePhotos || params.get('syari') === '1' || params.get('hidePhotos') === '1') {
        applySyariPhotoMode(true);
      }

      // Personalize guest name if ?to=... is supplied using client's configured typography
      if (guestParam) {
        const sc = invitation.share_config || {};
        const guestFont = sc.guest_font_family || "'Cormorant Garamond', Georgia, serif";
        const guestStyle = sc.guest_font_style || 'classic_serif';
        const extraCss = guestStyle === 'royal_caps'
          ? 'text-transform:uppercase;letter-spacing:0.12em;font-weight:700;'
          : guestStyle === 'romantic_script'
            ? 'font-size:24px;font-weight:500;'
            : guestStyle === 'modern_clean'
              ? 'font-weight:700;letter-spacing:0.01em;'
              : 'font-style:italic;font-weight:600;font-size:20px;';

        const guestSlots = document.querySelectorAll('#guestNameSlot, .guest-name, [data-guest-name]');
        if (guestSlots.length) {
          guestSlots.forEach((slot) => {
            slot.textContent = guestParam;
            if (sc.guest_font_family) slot.style.fontFamily = guestFont;
          });
        }
        const banner = document.createElement('div');
        banner.className = 'cs-guest-banner';
        banner.innerHTML = `<span class="cs-guest-label">Kepada Yth.</span><span class="cs-guest-name-display" style="font-family:${escapeHtml(guestFont)};${extraCss}">${escapeHtml(guestParam)}</span>`;
        document.body.appendChild(banner);
      }

      // Mount public Music + QR Pass + RSVP floating controls
      const backsoundExternal = invitation.assets?.backsound_external || null;
      const backsoundId = Number(invitation.assets?.backsound_upload_id) || null;
      const backsoundPresetUrl = invitation.assets?.backsound_preset_url || null;
      const backsoundPresetFile = invitation.assets?.backsound_preset_file || null;
      const backsoundSrc = backsoundExternal
        ? null
        : (backsoundPresetUrl
          || (backsoundPresetFile
            ? `../../${backsoundPresetFile}`
            : (backsoundId ? `${apiUrl}/public/invitations/${encodeURIComponent(publicSlug)}/assets/${backsoundId}` : null)));
      const hasMusic = Boolean(backsoundExternal || backsoundSrc);
      const guestPass = invitation.guest_pass || null;

      const controls = document.createElement('div');
      controls.className = 'cs-public-controls';
      controls.innerHTML = `
        ${hasMusic ? '<button type="button" id="cs-pub-music-btn" class="cs-public-fab">🎵 Putar Musik</button>' : ''}
        ${guestPass?.checkin_code ? '<button type="button" id="cs-pub-qr-btn" class="cs-public-fab">🎟 Tiket QR</button>' : ''}
        <button type="button" id="cs-pub-rsvp-btn" class="cs-public-fab cs-fab-accent">✉ RSVP &amp; Ucapan</button>
      `;
      document.body.appendChild(controls);

      if (guestPass?.checkin_code) {
        const qrDrawer = document.createElement('div');
        qrDrawer.className = 'cs-rsvp-drawer is-hidden';
        const qrImgUrl = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&margin=8&data=${encodeURIComponent(guestPass.checkin_code)}`;
        qrDrawer.innerHTML = `
          <div class="cs-rsvp-card" style="text-align:center">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
              <h3 style="margin:0">Tiket QR Buku Tamu</h3>
              <button type="button" id="cs-qr-close" style="border:0;background:transparent;font-size:20px;cursor:pointer">×</button>
            </div>
            <p class="cs-rsvp-sub" style="margin:0 0 12px">Tunjukkan kode QR ini di meja penerima tamu saat tiba di lokasi acara.</p>
            <div style="display:inline-block;padding:12px;border-radius:14px;background:#fff;border:1px solid #e2e8f0;margin-bottom:10px">
              <img src="${escapeHtml(qrImgUrl)}" alt="QR Check-in ${escapeHtml(guestPass.checkin_code)}" width="200" height="200" style="display:block;border-radius:6px" onerror="this.style.display='none'" />
            </div>
            <div style="font:700 1.05rem 'DM Mono',monospace;letter-spacing:0.12em;color:#111827;background:#f1f5f9;padding:8px 14px;border-radius:10px;display:inline-block">${escapeHtml(guestPass.checkin_code)}</div>
            <p style="margin:10px 0 4px;font-weight:700;color:#111827">${escapeHtml(`${guestPass.salutation || ''} ${guestPass.guest_name}`.trim())}</p>
            <p style="margin:0;font-size:12px;color:#64748b">Grup: ${escapeHtml(guestPass.guest_group || 'Umum')} · Kuota ${guestPass.max_pax || 2} orang${guestPass.checked_in_at ? ' · Sudah Check-in ✓' : ''}</p>
          </div>
        `;
        document.body.appendChild(qrDrawer);
        document.querySelector('#cs-pub-qr-btn').addEventListener('click', () => qrDrawer.classList.remove('is-hidden'));
        document.querySelector('#cs-qr-close').addEventListener('click', () => qrDrawer.classList.add('is-hidden'));
      }

      if (hasMusic) {
        mountPublicBacksoundPlayer({
          backsoundSrc,
          backsoundExternal,
          musicBtn: document.querySelector('#cs-pub-music-btn')
        });
      }

      // RSVP Modal Drawer
      const drawer = document.createElement('div');
      drawer.className = 'cs-rsvp-drawer is-hidden';
      drawer.innerHTML = `
        <div class="cs-rsvp-card">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
            <h3>Konfirmasi Kehadiran &amp; Ucapan</h3>
            <button type="button" id="cs-rsvp-close" style="border:0;background:transparent;font-size:20px;cursor:pointer">×</button>
          </div>
          <p class="cs-rsvp-sub" id="cs-pub-rsvp-summary">Kirimkan doa terbaik dan konfirmasi kehadiran Anda.</p>
          <form id="cs-pub-rsvp-form">
            <label>Nama Anda <input id="cs-pub-rsvp-name" required maxlength="160" value="${escapeHtml(guestParam)}" placeholder="Nama lengkap" /></label>
            <div style="display:grid;grid-template-columns:1fr 110px;gap:8px">
              <label>Kehadiran
                <select id="cs-pub-rsvp-att">
                  <option value="hadir">Hadir</option>
                  <option value="ragu">Masih Ragu</option>
                  <option value="tidak_hadir">Tidak Hadir</option>
                </select>
              </label>
              <label>Jumlah Tamu <input id="cs-pub-rsvp-pax" type="number" min="1" max="20" value="1" /></label>
            </div>
            <label>Ucapan &amp; Doa <textarea id="cs-pub-rsvp-msg" rows="3" maxlength="1000" placeholder="Tuliskan doa dan ucapan hangat untuk mempelai..."></textarea></label>
            <button type="submit" style="width:100%;padding:11px;border:0;border-radius:10px;background:#111827;color:#e6ff66;font-weight:700;cursor:pointer">Kirim Konfirmasi</button>
          </form>
          <div id="cs-pub-rsvp-list" class="cs-rsvp-list"></div>
        </div>
      `;
      document.body.appendChild(drawer);

      const loadRsvps = async () => {
        try {
          const data = await apiRequest(`/public/invitations/${encodeURIComponent(publicSlug)}/rsvps`, {}, false);
          const s = data.summary || {};
          document.querySelector('#cs-pub-rsvp-summary').textContent = `${s.attending || 0} tamu hadir (${s.total_pax || 0} orang) · ${s.total || 0} ucapan`;
          const labels = { hadir: 'Hadir', tidak_hadir: 'Tidak Hadir', ragu: 'Ragu' };
          document.querySelector('#cs-pub-rsvp-list').innerHTML = (data.rsvps || []).length
            ? data.rsvps.map((r) => `
              <div class="cs-rsvp-item">
                <strong>${escapeHtml(r.guest_name)} <span class="cs-rsvp-badge ${r.attendance === 'tidak_hadir' ? 'is-no' : r.attendance === 'ragu' ? 'is-maybe' : ''}">${labels[r.attendance] || r.attendance}</span></strong>
                <p style="margin:5px 0 0;color:#475467">${escapeHtml(r.message || 'Mengonfirmasi kehadiran.')}</p>
              </div>
            `).join('')
            : '<p style="color:#667085;font-size:12px;margin:0">Jadilah yang pertama memberikan ucapan!</p>';
        } catch { /* ignore */ }
      };

      document.querySelector('#cs-pub-rsvp-btn').addEventListener('click', () => {
        drawer.classList.remove('is-hidden');
        loadRsvps();
      });
      document.querySelector('#cs-rsvp-close').addEventListener('click', () => drawer.classList.add('is-hidden'));
      document.querySelector('#cs-pub-rsvp-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          await apiRequest(`/public/invitations/${encodeURIComponent(publicSlug)}/rsvps`, {
            method: 'POST',
            body: JSON.stringify({
              guestName: document.querySelector('#cs-pub-rsvp-name').value,
              attendance: document.querySelector('#cs-pub-rsvp-att').value,
              guestCount: Number(document.querySelector('#cs-pub-rsvp-pax').value || 1),
              message: document.querySelector('#cs-pub-rsvp-msg').value
            })
          }, false);
          document.querySelector('#cs-pub-rsvp-msg').value = '';
          showToast('Terima kasih! Konfirmasi & ucapan Anda terkirim.');
          await loadRsvps();
        } catch (err) {
          showToast(err.message);
        }
      });
    } catch (error) {
      if (error?.status === 410 || error?.code === 'INVITATION_EXPIRED') {
        renderExpiredInvitationScreen(error.message);
        return;
      }
      showToast(error.message || 'Undangan tidak ditemukan.');
    }
  }

  function renderExpiredInvitationScreen(message) {
    document.querySelector('#cs-expired-overlay')?.remove();
    const overlay = document.createElement('div');
    overlay.id = 'cs-expired-overlay';
    overlay.style.cssText = 'position:fixed;inset:0;z-index:2147483000;display:grid;place-items:center;padding:1.5rem;background:linear-gradient(155deg,#16100c,#2c2016);color:#fef8ea;font-family:"Plus Jakarta Sans",system-ui,sans-serif;text-align:center;';
    overlay.innerHTML = `
      <div style="max-width:460px;padding:2rem 1.6rem;border-radius:20px;background:rgba(255,255,255,.06);border:1px solid rgba(212,162,76,.35);box-shadow:0 24px 60px rgba(0,0,0,.45)">
        <div style="font-size:2rem;margin-bottom:.65rem">⏳</div>
        <p style="margin:0 0 .35rem;font-size:.75rem;letter-spacing:.14em;text-transform:uppercase;color:#f4d898;font-weight:700">Masa Aktif 30 Hari Selesai</p>
        <h1 style="margin:0 0 .75rem;font-size:1.4rem;line-height:1.3;color:#fef8ea">Undangan Digital Telah Berakhir</h1>
        <p style="margin:0;color:#dfd4c2;font-size:.9rem;line-height:1.65">${escapeHtml(message || 'Masa tayang undangan digital ini (30 hari) di server telah berakhir. Hubungi penyedia undangan Anda untuk perpanjangan atau gunakan file arsip HTML/ZIP yang telah diunduh.')}</p>
      </div>
    `;
    document.body.appendChild(overlay);
    document.body.style.overflow = 'hidden';
  }

  function mountPublicBacksoundPlayer({ backsoundSrc, backsoundExternal, musicBtn }) {
    if (!musicBtn) return;
    const silenceTemplateDefaultAudio = () => {
      document.querySelectorAll('audio:not(#cs-public-audio):not(#cs-backsound-audio)').forEach((el) => {
        try {
          el.pause();
          el.muted = true;
        } catch { /* ignore */ }
      });
    };

    if (backsoundExternal && (backsoundExternal.provider === 'youtube' || backsoundExternal.provider === 'soundcloud')) {
      const updateBtn = (isPlaying) => {
        musicBtn.textContent = isPlaying ? '⏸ Jeda Musik' : '🎵 Putar Musik';
      };
      const ctrl = createExternalAudioController(backsoundExternal, {
        onStateChange: updateBtn
      });
      if (!ctrl) return;
      musicBtn.addEventListener('click', () => {
        if (ctrl.isPlaying()) {
          ctrl.pause();
        } else {
          silenceTemplateDefaultAudio();
          ctrl.play();
        }
      });
      document.addEventListener('click', (e) => {
        if (e.target.closest('.btn-open-invitation, #open-invitation, [data-open-invitation]')) {
          if (!ctrl.isPlaying()) {
            silenceTemplateDefaultAudio();
            ctrl.play();
          }
        }
      }, { once: true });
      return;
    }

    if (backsoundSrc) {
      const audio = document.createElement('audio');
      audio.id = 'cs-public-audio';
      audio.loop = true;
      audio.src = backsoundSrc;
      document.body.appendChild(audio);
      const toggleAudio = () => {
        if (audio.paused) {
          silenceTemplateDefaultAudio();
          audio.play().then(() => { musicBtn.textContent = '⏸ Jeda Musik'; }).catch(() => {});
        } else {
          audio.pause();
          musicBtn.textContent = '🎵 Putar Musik';
        }
      };
      musicBtn.addEventListener('click', toggleAudio);
      document.addEventListener('click', (e) => {
        if (e.target.closest('.btn-open-invitation, #open-invitation, [data-open-invitation]')) {
          if (audio.paused) {
            silenceTemplateDefaultAudio();
            audio.play().then(() => { musicBtn.textContent = '⏸ Jeda Musik'; }).catch(() => {});
          }
        }
      }, { once: true });
    }
  }

  function bootStaticExportMode(snap) {
    if (!snap || typeof snap !== 'object') return;
    if (snap.title) document.title = snap.title;
    applySnapshot(snap.design || {});
    if (snap.share_config?.hide_photos || snap.design?.hidePhotos || params.get('syari') === '1' || params.get('hidePhotos') === '1') {
      applySyariPhotoMode(true);
    }

    if (guestParam) {
      const sc = snap.share_config || {};
      const guestFont = sc.guest_font_family || "'Cormorant Garamond', Georgia, serif";
      const guestStyle = sc.guest_font_style || 'classic_serif';
      const extraCss = guestStyle === 'royal_caps'
        ? 'text-transform:uppercase;letter-spacing:0.12em;font-weight:700;'
        : guestStyle === 'romantic_script'
          ? 'font-size:24px;font-weight:500;'
          : guestStyle === 'modern_clean'
            ? 'font-weight:700;letter-spacing:0.01em;'
            : 'font-style:italic;font-weight:600;font-size:20px;';

      const guestSlots = document.querySelectorAll('#guestNameSlot, .guest-name, [data-guest-name]');
      if (guestSlots.length) {
        guestSlots.forEach((slot) => {
          slot.textContent = guestParam;
          if (sc.guest_font_family) slot.style.fontFamily = guestFont;
        });
      }
      const banner = document.createElement('div');
      banner.className = 'cs-guest-banner';
      banner.innerHTML = `<span class="cs-guest-label">Kepada Yth.</span><span class="cs-guest-name-display" style="font-family:${escapeHtml(guestFont)};${extraCss}">${escapeHtml(guestParam)}</span>`;
      document.body.appendChild(banner);
    }

    const backsoundExternal = snap.assets?.backsound_external || null;
    const backsoundSrc = backsoundExternal ? null : (snap.assets?.backsound_src || null);
    const hasMusic = Boolean(backsoundExternal || backsoundSrc);
    const controls = document.createElement('div');
    controls.className = 'cs-public-controls';
    controls.innerHTML = `
      ${hasMusic ? '<button type="button" id="cs-pub-music-btn" class="cs-public-fab">🎵 Putar Musik</button>' : ''}
      <button type="button" id="cs-pub-rsvp-btn" class="cs-public-fab cs-fab-accent">✉ Ucapan &amp; RSVP</button>
    `;
    document.body.appendChild(controls);

    if (hasMusic) {
      mountPublicBacksoundPlayer({
        backsoundSrc,
        backsoundExternal,
        musicBtn: document.querySelector('#cs-pub-music-btn')
      });
    }

    const localKey = `asakisah_offline_rsvp_${slug}_${(snap.title || '').slice(0, 24)}`;
    const readLocalRsvps = () => {
      try {
        const stored = JSON.parse(localStorage.getItem(localKey) || '[]');
        return Array.isArray(stored) ? stored : [];
      } catch {
        return [];
      }
    };
    const baseRsvps = Array.isArray(snap.rsvps) ? snap.rsvps : [];

    const drawer = document.createElement('div');
    drawer.className = 'cs-rsvp-drawer is-hidden';
    drawer.innerHTML = `
      <div class="cs-rsvp-card">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
          <h3>Ucapan &amp; Doa Tamu</h3>
          <button type="button" id="cs-rsvp-close" style="border:0;background:transparent;font-size:20px;cursor:pointer">×</button>
        </div>
        <p class="cs-rsvp-sub" id="cs-pub-rsvp-summary">Arsip ucapan tamu &amp; catatan kehadiran lokal.</p>
        <form id="cs-pub-rsvp-form">
          <label>Nama Anda <input id="cs-pub-rsvp-name" required maxlength="160" value="${escapeHtml(guestParam)}" placeholder="Nama lengkap" /></label>
          <div style="display:grid;grid-template-columns:1fr 110px;gap:8px">
            <label>Kehadiran
              <select id="cs-pub-rsvp-att">
                <option value="hadir">Hadir</option>
                <option value="ragu">Masih Ragu</option>
                <option value="tidak_hadir">Tidak Hadir</option>
              </select>
            </label>
            <label>Jumlah Tamu <input id="cs-pub-rsvp-pax" type="number" min="1" max="20" value="1" /></label>
          </div>
          <label>Ucapan &amp; Doa <textarea id="cs-pub-rsvp-msg" rows="3" maxlength="1000" placeholder="Tuliskan doa dan ucapan hangat untuk mempelai..."></textarea></label>
          <button type="submit" style="width:100%;padding:11px;border:0;border-radius:10px;background:#111827;color:#e6ff66;font-weight:700;cursor:pointer">Simpan Ucapan</button>
        </form>
        <div id="cs-pub-rsvp-list" class="cs-rsvp-list"></div>
      </div>
    `;
    document.body.appendChild(drawer);

    const renderOfflineRsvps = () => {
      const merged = [...readLocalRsvps(), ...baseRsvps];
      const attending = merged.filter((r) => r.attendance === 'hadir').length;
      const totalPax = merged.reduce((sum, r) => sum + (r.attendance === 'hadir' ? Number(r.guest_count || 1) : 0), 0);
      document.querySelector('#cs-pub-rsvp-summary').textContent = `${attending} tamu hadir (${totalPax} orang) · ${merged.length} ucapan`;
      const labels = { hadir: 'Hadir', tidak_hadir: 'Tidak Hadir', ragu: 'Ragu' };
      document.querySelector('#cs-pub-rsvp-list').innerHTML = merged.length
        ? merged.map((r) => `
          <div class="cs-rsvp-item">
            <strong>${escapeHtml(r.guest_name)} <span class="cs-rsvp-badge ${r.attendance === 'tidak_hadir' ? 'is-no' : r.attendance === 'ragu' ? 'is-maybe' : ''}">${labels[r.attendance] || r.attendance}</span></strong>
            <p style="margin:5px 0 0;color:#475467">${escapeHtml(r.message || 'Mengonfirmasi kehadiran.')}</p>
          </div>
        `).join('')
        : '<p style="color:#667085;font-size:12px;margin:0">Belum ada ucapan tersimpan.</p>';
    };

    document.querySelector('#cs-pub-rsvp-btn').addEventListener('click', () => {
      drawer.classList.remove('is-hidden');
      renderOfflineRsvps();
    });
    document.querySelector('#cs-rsvp-close').addEventListener('click', () => drawer.classList.add('is-hidden'));
    document.querySelector('#cs-pub-rsvp-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const entry = {
        guest_name: document.querySelector('#cs-pub-rsvp-name').value.trim(),
        attendance: document.querySelector('#cs-pub-rsvp-att').value,
        guest_count: Number(document.querySelector('#cs-pub-rsvp-pax').value || 1),
        message: document.querySelector('#cs-pub-rsvp-msg').value.trim(),
        created_at: new Date().toISOString()
      };
      if (!entry.guest_name) return;
      const list = readLocalRsvps();
      list.unshift(entry);
      try { localStorage.setItem(localKey, JSON.stringify(list.slice(0, 60))); } catch { /* ignore */ }
      document.querySelector('#cs-pub-rsvp-msg').value = '';
      showToast('Ucapan tersimpan di perangkat ini.');
      renderOfflineRsvps();
    });
  }

  // ===========================================================================
  // PREVIEW MODE BAR (Preserves ?clientId=X so user can jump right back!)
  // ===========================================================================
  function mountPreviewBar() {
    if (!token()) return;
    const editUrl = new URL(location.href);
    editUrl.searchParams.set('edit', '1');
    const bar = document.createElement('div');
    bar.className = 'cs-preview-pill';
    bar.innerHTML = `
      <a class="cs-secondary" href="../../index.html">← Dashboard</a>
      <a href="${escapeHtml(editUrl.toString())}">✏ Buka Editor Desain</a>
    `;
    document.body.appendChild(bar);
  }

  // ===========================================================================
  // INITIALIZATION
  // ===========================================================================
  async function loadSavedDesign() {
    try {
      if (!token()) throw new Error('no-session');
      const result = await apiRequest(designPath);
      if (result.meta) {
        state.workspaceMeta = result.meta;
        const titleNode = document.querySelector('#cs-project-title');
        if (titleNode && result.meta.company_name) titleNode.textContent = result.meta.company_name;
        const subNode = document.querySelector('#cs-project-sub');
        if (subNode && result.meta.template_name) subNode.textContent = `${result.meta.template_name} · ${result.meta.is_published ? 'Published' : 'Draft'}`;
      }
      if (!state.hasLocalEdits && result.design && (Array.isArray(result.design.elements) || result.design.version)) {
        applySnapshot(result.design);
      }
    } catch {
      try {
        const draft = JSON.parse(localStorage.getItem(storageKey) || localStorage.getItem(legacyStorageKey) || 'null');
        if (!state.hasLocalEdits && draft) applySnapshot(draft);
      } catch { /* no local draft */ }
    }
  }

  async function boot() {
    injectAssets();
    enhanceBottomNavbars();
    discoverStageAndElements();
    initGalleryGrid();
    mountFloatingDecorations();
    if (params.get('syari') === '1' || params.get('hidePhotos') === '1') {
      applySyariPhotoMode(true);
    }
    state.originalSnapshot = captureSnapshot();

    if (window.__ASAKISAH_STATIC_SNAPSHOT__) {
      bootStaticExportMode(window.__ASAKISAH_STATIC_SNAPSHOT__);
      return;
    }

    if (publicSlug) {
      await bootPublicGuestMode();
      return;
    }

    if (editMode) {
      buildStudioUI();
      await loadSavedDesign();
      pushHistory(false);
      setSaveStatus('Siap diedit');
    } else {
      await loadSavedDesign();
      mountPreviewBar();
    }
  }

  function startWhenReady() {
    if (slug === 'adat-jawa' && !window.invitationReady) {
      let fired = false;
      const run = () => { if (!fired) { fired = true; boot(); } };
      document.addEventListener('invitation:ready', run, { once: true });
      setTimeout(run, 1200);
      return;
    }
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', boot, { once: true });
    } else {
      boot();
    }
  }

  startWhenReady();
})();
