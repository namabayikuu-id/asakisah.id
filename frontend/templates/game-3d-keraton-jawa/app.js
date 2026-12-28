(() => {
  const TEMPLATE_SLUG = 'game-3d-keraton-jawa';
  const STORAGE_KEY = `orvia_rsvp_${TEMPLATE_SLUG}`;
  const params = new URLSearchParams(window.location.search);
  const isEditMode = params.get('edit') === '1';

  const cover = document.getElementById('kj-cover');
  const openBtn = document.getElementById('open-invitation');
  const viewportEl = document.getElementById('kj-world-viewport');
  const canvas = document.getElementById('kj-world-canvas');
  const minimapCanvas = document.getElementById('kj-minimap');
  const minimapWrap = document.getElementById('kj-minimap-wrap');

  const storyOverlay = document.getElementById('kj-story-overlay');
  const storyStepEl = document.getElementById('kj-story-step');
  const prevChapterBtn = document.getElementById('kj-prev-chapter');
  const nextChapterBtn = document.getElementById('kj-next-chapter');
  const closeStoryBtn = document.getElementById('kj-close-story');
  const sections = Array.from(document.querySelectorAll('.kj-section'));
  const interactPill = document.getElementById('kj-interact-pill');
  const interactText = document.getElementById('kj-interact-text');

  const hudZone = document.getElementById('hud-zone');
  const hudMelati = document.getElementById('hud-melati');
  const hudVisited = document.getElementById('hud-visited');
  const hudPercent = document.getElementById('hud-percent');
  const hudProgressFill = document.getElementById('hud-progress-fill');
  const finalVisitedEl = document.getElementById('final-visited');
  const finalMelatiEl = document.getElementById('final-melati');

  const charToggleBtn = document.getElementById('char-toggle');
  const charToggleLabel = document.getElementById('char-toggle-label');
  const musicBtn = document.getElementById('music-toggle');

  const ctrlUp = document.getElementById('ctrl-up');
  const ctrlDown = document.getElementById('ctrl-down');
  const ctrlLeft = document.getElementById('ctrl-left');
  const ctrlRight = document.getElementById('ctrl-right');
  const ctrlAction = document.getElementById('ctrl-action');
  const ctrlAuto = document.getElementById('ctrl-auto');
  const ctrlMap = document.getElementById('ctrl-map');
  const mapDrawer = document.getElementById('kj-nav');
  const mapItems = Array.from(document.querySelectorAll('.kj-map-item'));
  const replayBtn = document.getElementById('replay-quest');

  const toastEl = document.getElementById('kj-toast');
  const toastTextEl = document.getElementById('kj-toast-text');
  const toastCloseBtn = document.getElementById('kj-toast-close');
  const lightbox = document.getElementById('kj-lightbox');
  const lightboxImg = document.getElementById('kj-lightbox-img');
  const lightboxClose = document.getElementById('kj-lightbox-close');

  const rsvpForm = document.getElementById('rsvp-form');
  const rsvpList = document.getElementById('rsvp-list');
  const rsvpSummary = document.getElementById('rsvp-summary');

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  let toastTimer = null;
  function hideToast() {
    clearTimeout(toastTimer);
    toastEl?.classList.remove('is-visible');
  }
  function showToast(msg, duration = 3400) {
    if (!toastEl) return;
    if (toastTextEl) toastTextEl.textContent = msg;
    else toastEl.textContent = msg;
    toastEl.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.remove('is-visible'), duration);
  }
  toastCloseBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    hideToast();
  });

  // Guest name from URL
  const guestName = (params.get('to') || params.get('guest') || params.get('nama') || '').trim();
  if (guestName) {
    document.querySelectorAll('[data-guest-name]').forEach((el) => { el.textContent = guestName; });
    const rsvpNameInput = document.getElementById('rsvp-name');
    if (rsvpNameInput && !rsvpNameInput.value) rsvpNameInput.value = guestName;
  }

  // Copy buttons
  document.querySelectorAll('[data-copy]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const value = btn.getAttribute('data-copy') || '';
      if (!value) return;
      try {
        await navigator.clipboard.writeText(value);
        showToast('Berhasil disalin ke clipboard!');
      } catch {
        const tmp = document.createElement('textarea');
        tmp.value = value;
        document.body.appendChild(tmp);
        tmp.select();
        document.execCommand('copy');
        tmp.remove();
        showToast('Berhasil disalin!');
      }
    });
  });

  // Lightbox
  document.querySelectorAll('[data-lightbox]').forEach((img) => {
    img.addEventListener('click', () => {
      if (!lightbox || !lightboxImg) return;
      lightboxImg.src = img.currentSrc || img.src;
      lightboxImg.alt = img.alt || 'Pratinjau foto';
      if (typeof lightbox.showModal === 'function') lightbox.showModal();
    });
  });
  lightboxClose?.addEventListener('click', () => lightbox?.close());
  lightbox?.addEventListener('click', (e) => { if (e.target === lightbox) lightbox.close(); });

  // =========================================================
  // AUTHENTIC JAVANESE GAMELAN SLENDRO WEB AUDIO ENGINE
  // =========================================================
  let audioCtx = null;
  let soundEnabled = false;
  let bgmTimer = null;
  let bgmStep = 0;

  function ensureAudio() {
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) audioCtx = new Ctx();
    }
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    return audioCtx;
  }

  // Metallic shimmering bronze saron/bonang tone (fundamental + soft harmonic overtone)
  function playGamelanTone(freq, duration = 0.28, gainVal = 0.055, delay = 0, isGong = false) {
    if (!soundEnabled || isEditMode) return;
    const ctx = ensureAudio();
    if (!ctx) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = isGong ? 'sine' : 'triangle';
    osc2.type = 'sine';
    osc.frequency.setValueAtTime(freq, t0);
    osc2.frequency.setValueAtTime(isGong ? freq * 1.5 : freq * 2.02, t0);

    gain.gain.setValueAtTime(0.001, t0);
    gain.gain.linearRampToValueAtTime(gainVal, t0 + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0008, t0 + duration);

    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(gainVal * 0.28, t0);
    g2.gain.exponentialRampToValueAtTime(0.0005, t0 + duration * 0.7);

    osc.connect(gain);
    osc2.connect(g2);
    g2.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc2.start(t0);
    osc.stop(t0 + duration + 0.03);
    osc2.stop(t0 + duration + 0.03);
  }

  const sfx = {
    melati() {
      playGamelanTone(523.25, 0.18, 0.065, 0);
      playGamelanTone(783.99, 0.24, 0.06, 0.07);
    },
    open() {
      playGamelanTone(392.0, 0.22, 0.06, 0);
      playGamelanTone(523.25, 0.26, 0.06, 0.08);
      playGamelanTone(659.25, 0.34, 0.06, 0.16);
    },
    talk() {
      playGamelanTone(587.33, 0.16, 0.055, 0);
      playGamelanTone(659.25, 0.22, 0.055, 0.08);
    },
    gong() {
      playGamelanTone(130.81, 1.1, 0.09, 0, true);
      [523.25, 587.33, 659.25, 783.99, 1046.5].forEach((f, i) => playGamelanTone(f, 0.28, 0.06, i * 0.09));
    }
  };

  // Authentic Javanese Slendro Ladrang Cycle (Ji-Ro-Lu-Ma-Nem: C5, D5, E5, G5, A5)
  const SLENDRO_SARON = [
    523.25, 587.33, 659.25, 587.33, 523.25, 440.0, 392.0, 0,
    587.33, 659.25, 783.99, 659.25, 587.33, 523.25, 440.0, 0,
    659.25, 783.99, 880.0, 783.99, 659.25, 587.33, 523.25, 0,
    587.33, 523.25, 440.0, 523.25, 392.0, 0, 523.25, 0
  ];
  const SLENDRO_KENONG = [
    261.63, 0, 0, 0, 196.0, 0, 0, 0,
    293.66, 0, 0, 0, 220.0, 0, 0, 0,
    329.63, 0, 0, 0, 261.63, 0, 0, 0,
    196.0, 0, 0, 0, 130.81, 0, 0, 0
  ];

  function startBgm() {
    if (bgmTimer || isEditMode) return;
    bgmTimer = setInterval(() => {
      if (!soundEnabled || document.hidden) return;
      const idx = bgmStep % SLENDRO_SARON.length;
      if (SLENDRO_SARON[idx] > 0) playGamelanTone(SLENDRO_SARON[idx], 0.3, 0.032, 0);
      if (SLENDRO_KENONG[idx] > 0) playGamelanTone(SLENDRO_KENONG[idx], 0.65, 0.04, 0, idx === 28);
      bgmStep += 1;
    }, 290);
  }

  function stopBgm() {
    clearInterval(bgmTimer);
    bgmTimer = null;
  }

  function setMusicState(on) {
    soundEnabled = Boolean(on);
    if (musicBtn) {
      musicBtn.classList.toggle('is-playing', soundEnabled);
      musicBtn.setAttribute('aria-pressed', String(soundEnabled));
    }
    if (soundEnabled) {
      ensureAudio();
      startBgm();
    } else {
      stopBgm();
    }
  }

  musicBtn?.addEventListener('click', () => {
    setMusicState(!soundEnabled);
    showToast(soundEnabled ? 'Alunan Gamelan Slendro Keraton Aktif!' : 'Audio Dijeda');
  });

  // Countdown
  const countdownEl = document.querySelector('[data-countdown-date]');
  const targetTime = new Date(countdownEl?.getAttribute('data-countdown-date') || '2030-09-14T09:00:00+07:00').getTime();
  function updateCountdown() {
    const diff = Math.max(0, targetTime - Date.now());
    const pad = (n) => String(n).padStart(2, '0');
    const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = pad(v); };
    set('cd-days', Math.floor(diff / 86400000));
    set('cd-hours', Math.floor((diff / 3600000) % 24));
    set('cd-mins', Math.floor((diff / 60000) % 60));
    set('cd-secs', Math.floor((diff / 1000) % 60));
  }
  updateCountdown();
  setInterval(updateCountdown, 1000);

  // =========================================================
  // RSVP & GUESTBOOK
  // =========================================================
  const seedWishes = [
    {
      guest_name: 'Kanjeng Rama & Ibu',
      attendance: 'hadir',
      guest_count: 2,
      message: 'Sugeng pangantenan Dimas & Sekar! Mugi tansah rukun, rahayu, lan pinaringan berkah salawasipun.'
    },
    {
      guest_name: 'Bagus & Raras (Solo)',
      attendance: 'hadir',
      guest_count: 2,
      message: 'Keren banget undangan game 3D Keraton Jawa-nya, berasa jalan-jalan di Stardew Valley versi Jogja!'
    }
  ];

  const publicSlug = (params.get('publicSlug') || params.get('slug') || window.__ORVIA_PUBLIC_SLUG__ || '').trim().toLowerCase();
  const apiBase = publicSlug
    ? `${location.protocol}//${location.hostname === 'localhost' || location.hostname === '127.0.0.1' ? `${location.hostname}:4000` : location.host}/api/public/invitations/${encodeURIComponent(publicSlug)}/rsvps`
    : '';
  const attendanceLabel = { hadir: 'Hadir', ragu: 'Masih Ragu', tidak_hadir: 'Berhalangan' };

  function loadLocalWishes() {
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      if (Array.isArray(parsed) && parsed.length) return parsed;
    } catch {}
    return [...seedWishes];
  }
  function saveLocalWishes(list) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(list.slice(0, 60))); } catch {}
  }

  function renderWishes(list) {
    if (rsvpSummary) {
      const setCount = (key, val) => {
        const el = rsvpSummary.querySelector(`[data-summary="${key}"]`);
        if (el) el.textContent = String(val);
      };
      setCount('attending', list.filter((w) => w.attendance === 'hadir').length);
      setCount('maybe', list.filter((w) => w.attendance === 'ragu').length);
      setCount('declined', list.filter((w) => w.attendance === 'tidak_hadir').length);
    }
    if (!rsvpList) return;
    if (!list.length) {
      rsvpList.innerHTML = '<p class="kj-muted">Belum ada ucapan. Jadilah tamu pertama yang menulis pangestu!</p>';
      return;
    }
    rsvpList.innerHTML = list.map((item) => {
      const att = ['hadir', 'ragu', 'tidak_hadir'].includes(item.attendance) ? item.attendance : 'hadir';
      const pax = att === 'hadir' && item.guest_count ? ` (${Number(item.guest_count)} org)` : '';
      return `<article class="kj-wish-item">
        <div class="kj-wish-head">
          <strong>${escapeHtml(item.guest_name)}</strong>
          <span class="kj-wish-badge is-${att}">${attendanceLabel[att]}${escapeHtml(pax)}</span>
        </div>
        <p>${escapeHtml(item.message)}</p>
      </article>`;
    }).join('');
  }

  let wishes = loadLocalWishes();
  renderWishes(wishes);
  if (apiBase && !isEditMode) {
    fetch(apiBase).then((r) => (r.ok ? r.json() : null)).then((d) => {
      if (d && Array.isArray(d.rsvps)) { wishes = d.rsvps; renderWishes(wishes); }
    }).catch(() => {});
  }

  if (isEditMode) {
    document.body.classList.add('kj-edit-mode');
    document.body.classList.remove('kj-locked');
    cover?.classList.add('is-opened');
    rsvpForm?.addEventListener('submit', (e) => e.preventDefault());
    return;
  }

  // =========================================================
  // KERATON JAWA 3D TOP-DOWN PIXEL RPG WORLD ENGINE
  // =========================================================
  const WORLD_W = 1800;
  const WORLD_H = 1520;
  const TILE = 32;

  // 10 Authentic Javanese Cultural Landmarks (= 10 Invitation Chapters)
  const LANDMARKS = [
    { id: 0, type: 'gapura', name: 'Gapura Candi Bentar', short: 'GAPURA', x: 900, y: 1290, padX: 900, padY: 1356, solid: null },
    { id: 1, type: 'tamansari', name: 'Taman Sari & Koi', short: 'TAMAN SARI', x: 450, y: 1120, padX: 540, padY: 1175, solid: { x: 350, y: 1055, w: 170, h: 95 } },
    { id: 2, type: 'joglo', name: 'Ndalam Pengantin', short: 'NDALAM', x: 1340, y: 1120, padX: 1340, padY: 1215, solid: { x: 1246, y: 1040, w: 188, h: 120 } },
    { id: 3, type: 'gamelan', name: 'Bale Gamelan', short: 'GAMELAN', x: 420, y: 845, padX: 420, padY: 940, solid: { x: 325, y: 775, w: 190, h: 115 } },
    { id: 4, type: 'beringin', name: 'Alun-Alun Beringin', short: 'ALUN-ALUN', x: 900, y: 845, padX: 900, padY: 942, solid: { x: 808, y: 810, w: 184, h: 64 } },
    { id: 5, type: 'wayang', name: 'Sanggar Wayang', short: 'WAYANG', x: 1380, y: 845, padX: 1380, padY: 940, solid: { x: 1290, y: 775, w: 180, h: 115 } },
    { id: 6, type: 'galeri', name: 'Galeri Keraton', short: 'GALERI', x: 450, y: 540, padX: 450, padY: 635, solid: { x: 356, y: 465, w: 188, h: 115 } },
    { id: 7, type: 'angkringan', name: 'Angkringan & Kado', short: 'ANGKRINGAN', x: 1350, y: 540, padX: 1350, padY: 635, solid: { x: 1260, y: 472, w: 180, h: 108 } },
    { id: 8, type: 'tamu', name: 'Pendopo Tamu RSVP', short: 'PENDOPO TAMU', x: 900, y: 545, padX: 900, padY: 635, solid: { x: 816, y: 478, w: 168, h: 104 } },
    { id: 9, type: 'pelaminan', name: 'Pendopo Agung Pelaminan', short: 'PELAMINAN', x: 900, y: 245, padX: 900, padY: 368, solid: { x: 750, y: 155, w: 300, h: 155 } }
  ];

  // Friendly Javanese Cultural NPCs across the Keraton
  const NPCS = [
    { name: 'ABDI DALEM', x: 822, y: 1320, style: 'lurik', facing: 'right', dialogue: 'ABDI DALEM: "Sugeng rawuh! Silakan susuri batu andesit menuju 10 pendopo Keraton!"' },
    { name: 'PENABUH GAMELAN', x: 538, y: 892, style: 'beskap', facing: 'left', dialogue: 'PENABUH GAMELAN: "Gending Ladrang Slendro sedang ditabuh menyambut Dimas & Sekar!"' },
    { name: 'KI DALANG', x: 1265, y: 892, style: 'lurik', facing: 'right', dialogue: 'KI DALANG: "Lakon tresna mereka tertulis di Sanggar Wayang! Jangan lupa mampir!"' },
    { name: 'MBOK JAMU', x: 1245, y: 605, style: 'kebaya', facing: 'left', dialogue: 'MBOK JAMU: "Monggo mampir Angkringan & Bale Kado! Wedang jahe angetnya siap!"' },
    { name: 'KUCING KERATON', x: 970, y: 905, style: 'cat', facing: 'down', dialogue: 'KUCING KERATON: "Meong~ ✿ (Mugi Dimas & Sekar tansah bagya mulya lan rahayu!)"' },
    { name: 'PENGANTIN', x: 900, y: 318, style: 'partner', facing: 'down', dialogue: 'PASANGAN: "Matur nuwun sampun rawuh di Pendopo Agung Pelaminan kami! ♥"' }
  ];

  // Decorative Trees & Lamps for rich Stardew-like Javanese greenery
  const TREES = [
    { x: 210, y: 1320, kind: 'palm' }, { x: 240, y: 980, kind: 'frangipani' }, { x: 210, y: 690, kind: 'palm' },
    { x: 220, y: 340, kind: 'banyan_small' }, { x: 320, y: 240, kind: 'palm' }, { x: 610, y: 240, kind: 'frangipani' },
    { x: 1190, y: 240, kind: 'frangipani' }, { x: 1480, y: 240, kind: 'palm' }, { x: 1580, y: 350, kind: 'banyan_small' },
    { x: 1590, y: 690, kind: 'palm' }, { x: 1560, y: 990, kind: 'frangipani' }, { x: 1590, y: 1320, kind: 'palm' },
    { x: 660, y: 1320, kind: 'frangipani' }, { x: 1140, y: 1320, kind: 'frangipani' },
    { x: 665, y: 690, kind: 'frangipani' }, { x: 1135, y: 690, kind: 'frangipani' }
  ];

  // Collectible Jasmine Blossoms (Melati) scattered along the Keraton stone walkways
  const MELATI_SPOTS = [
    [900, 1210], [900, 1085], [760, 1175], [640, 1175], [1040, 1175], [1180, 1175],
    [710, 940], [565, 940], [1090, 940], [1235, 940], [900, 725], [720, 635],
    [585, 635], [1080, 635], [1215, 635], [900, 450], [820, 390], [980, 390]
  ].map(([x, y]) => ({ x, y, collected: false }));

  // Ambient drifting white melati petals
  const ambientPetals = Array.from({ length: 24 }, (_, i) => ({
    x: (i * 97) % WORLD_W,
    y: (i * 73) % WORLD_H,
    phase: i * 0.8
  }));

  const game = {
    started: false,
    time: 0,
    melati: 0,
    visited: new Set([0]),
    activeChapter: 0,
    storyOpen: false,
    autoTour: false,
    autoNextIdx: 1,
    autoPauseTimer: 0,
    celebrating: false,
    player: {
      x: 900,
      y: 1365,
      vx: 0,
      vy: 0,
      facing: 'up',
      walkCycle: 0,
      character: 'groom',
      target: null
    },
    input: { up: false, down: false, left: false, right: false },
    camera: { x: 900, y: 1300 },
    nearbyLandmark: null,
    nearbyNpc: null,
    lastSteppedLandmark: 0,
    particles: [],
    popups: [],
    fireworks: []
  };

  // =========================================================
  // PRE-RENDERED CRISP 32x32 PIXEL TERRAIN TEXTURE CACHE
  // =========================================================
  function createTileCanvas(drawFn) {
    const c = document.createElement('canvas');
    c.width = TILE;
    c.height = TILE;
    const g = c.getContext('2d');
    g.imageSmoothingEnabled = false;
    drawFn(g);
    return c;
  }

  const grassTile = createTileCanvas((g) => {
    g.fillStyle = '#5c8f43';
    g.fillRect(0, 0, TILE, TILE);
    g.fillStyle = '#689e4d';
    g.fillRect(2, 4, 4, 2); g.fillRect(18, 12, 4, 2); g.fillRect(10, 24, 5, 2); g.fillRect(25, 26, 3, 2);
    g.fillStyle = '#4e7d38';
    g.fillRect(6, 16, 3, 3); g.fillRect(22, 4, 3, 3); g.fillRect(14, 28, 3, 2);
  });

  const stoneTile = createTileCanvas((g) => {
    g.fillStyle = '#b8afa0';
    g.fillRect(0, 0, TILE, TILE);
    g.fillStyle = '#c9c1b2';
    g.fillRect(1, 1, 14, 14); g.fillRect(17, 17, 14, 14);
    g.fillStyle = '#afa696';
    g.fillRect(17, 1, 14, 14); g.fillRect(1, 17, 14, 14);
    g.fillStyle = '#8a8173';
    g.fillRect(0, 15, TILE, 2); g.fillRect(15, 0, 2, TILE);
    g.fillRect(0, 31, TILE, 1); g.fillRect(31, 0, 1, TILE);
  });

  const batikPlazaTile = createTileCanvas((g) => {
    g.fillStyle = '#d9c5a0';
    g.fillRect(0, 0, TILE, TILE);
    g.fillStyle = '#a87d43';
    g.fillRect(0, 0, TILE, 1); g.fillRect(0, 0, 1, TILE);
    // Authentic Batik Kawung 4-petal geometric stone inlay!
    g.fillStyle = '#8c5d2c';
    g.fillRect(13, 6, 6, 6); g.fillRect(13, 20, 6, 6);
    g.fillRect(6, 13, 6, 6); g.fillRect(20, 13, 6, 6);
    g.fillStyle = '#f0c24b';
    g.fillRect(14, 14, 4, 4);
  });

  let grassPattern = null;
  let stonePattern = null;
  let batikPattern = null;

  function ensurePatterns(ctx) {
    if (!grassPattern) grassPattern = ctx.createPattern(grassTile, 'repeat');
    if (!stonePattern) stonePattern = ctx.createPattern(stoneTile, 'repeat');
    if (!batikPattern) batikPattern = ctx.createPattern(batikPlazaTile, 'repeat');
  }

  // =========================================================
  // STORY OVERLAY, HUD & MAP NAVIGATION
  // =========================================================
  function updateHud() {
    const count = game.visited.size;
    const pct = Math.round((count / LANDMARKS.length) * 100);
    if (hudVisited) hudVisited.textContent = String(count);
    if (hudPercent) hudPercent.textContent = `${pct}%`;
    if (hudProgressFill) hudProgressFill.style.width = `${pct}%`;
    if (hudMelati) hudMelati.textContent = `✿×${String(game.melati).padStart(2, '0')}`;
    if (finalVisitedEl) finalVisitedEl.textContent = `${count}/10`;
    if (finalMelatiEl) finalMelatiEl.textContent = String(game.melati).padStart(2, '0');
    mapItems.forEach((btn, idx) => {
      btn.classList.toggle('is-visited', game.visited.has(idx));
      btn.classList.toggle('is-current', idx === game.activeChapter);
    });
  }

  function openChapter(idx, { silent = false } = {}) {
    const clamped = Math.max(0, Math.min(sections.length - 1, idx));
    game.activeChapter = clamped;
    game.visited.add(clamped);
    game.storyOpen = true;
    sections.forEach((s, i) => s.classList.toggle('is-active', i === clamped));
    if (storyStepEl) {
      const lm = LANDMARKS[clamped];
      storyStepEl.textContent = `BAB ${String(clamped + 1).padStart(2, '0')} / 10 · ${lm ? lm.short : ''}`;
    }
    if (hudZone && LANDMARKS[clamped]) hudZone.textContent = LANDMARKS[clamped].short;
    storyOverlay?.classList.add('is-open');
    const container = document.getElementById('app');
    if (container) container.scrollTop = 0;
    if (!silent) {
      if (clamped === 9) {
        game.celebrating = true;
        sfx.gong();
      } else {
        sfx.open();
      }
    }
    updateHud();
  }

  function closeStory() {
    game.storyOpen = false;
    storyOverlay?.classList.remove('is-open');
  }

  function toggleMap(force) {
    if (!mapDrawer) return;
    const next = typeof force === 'boolean' ? force : !mapDrawer.classList.contains('is-open');
    mapDrawer.classList.toggle('is-open', next);
    ctrlMap?.setAttribute('aria-expanded', String(next));
  }

  function setAutoTour(on) {
    game.autoTour = Boolean(on);
    if (game.autoTour) {
      closeStory();
      const nextUnvisited = LANDMARKS.findIndex((lm) => !game.visited.has(lm.id));
      game.autoNextIdx = nextUnvisited >= 0 ? nextUnvisited : ((game.activeChapter + 1) % LANDMARKS.length);
      game.player.target = { x: LANDMARKS[game.autoNextIdx].padX, y: LANDMARKS[game.autoNextIdx].padY, chapter: game.autoNextIdx };
      showToast(`Tur Otomatis menuju ${LANDMARKS[game.autoNextIdx].name}!`, 2600);
    } else {
      game.player.target = null;
    }
    ctrlAuto?.classList.toggle('is-active', game.autoTour);
    ctrlAuto?.setAttribute('aria-pressed', String(game.autoTour));
    if (ctrlAuto) ctrlAuto.textContent = game.autoTour ? 'STOP ■' : 'AUTO ▶';
  }

  function walkToChapter(idx) {
    const lm = LANDMARKS[Math.max(0, Math.min(LANDMARKS.length - 1, idx))];
    if (!lm) return;
    setAutoTour(false);
    toggleMap(false);
    closeStory();
    game.player.target = { x: lm.padX, y: lm.padY, chapter: lm.id };
    showToast(`Berjalan menuju ${lm.name}...`, 2200);
  }

  function triggerInteract() {
    if (!game.started) return;
    if (game.storyOpen) {
      closeStory();
      return;
    }
    if (game.nearbyLandmark) {
      openChapter(game.nearbyLandmark.id);
      return;
    }
    if (game.nearbyNpc) {
      sfx.talk();
      spawnParticles(game.nearbyNpc.x, game.nearbyNpc.y - 24, '#f0c24b', 8);
      showToast(game.nearbyNpc.dialogue, 4400);
      return;
    }
    // If nowhere specific, open current/nearest chapter
    let best = LANDMARKS[0];
    let bestDist = Infinity;
    for (const lm of LANDMARKS) {
      const d = Math.hypot(game.player.x - lm.padX, game.player.y - lm.padY);
      if (d < bestDist) { bestDist = d; best = lm; }
    }
    walkToChapter(best.id);
  }

  // Wire story overlay buttons
  closeStoryBtn?.addEventListener('click', closeStory);
  document.querySelectorAll('[data-resume-walk]').forEach((btn) => btn.addEventListener('click', closeStory));
  storyOverlay?.addEventListener('click', (e) => { if (e.target === storyOverlay) closeStory(); });
  prevChapterBtn?.addEventListener('click', () => {
    const nextIdx = (game.activeChapter - 1 + LANDMARKS.length) % LANDMARKS.length;
    game.player.x = LANDMARKS[nextIdx].padX;
    game.player.y = LANDMARKS[nextIdx].padY;
    game.lastSteppedLandmark = nextIdx;
    openChapter(nextIdx);
  });
  nextChapterBtn?.addEventListener('click', () => {
    const nextIdx = (game.activeChapter + 1) % LANDMARKS.length;
    game.player.x = LANDMARKS[nextIdx].padX;
    game.player.y = LANDMARKS[nextIdx].padY;
    game.lastSteppedLandmark = nextIdx;
    openChapter(nextIdx);
  });

  interactPill?.addEventListener('click', triggerInteract);
  minimapWrap?.addEventListener('click', () => toggleMap());
  ctrlMap?.addEventListener('click', () => toggleMap());
  ctrlAuto?.addEventListener('click', () => { if (game.started) setAutoTour(!game.autoTour); });
  mapItems.forEach((btn) => {
    btn.addEventListener('click', () => walkToChapter(Number(btn.getAttribute('data-chapter') || 0)));
  });

  charToggleBtn?.addEventListener('click', () => {
    game.player.character = game.player.character === 'groom' ? 'bride' : 'groom';
    if (charToggleLabel) charToggleLabel.textContent = game.player.character === 'groom' ? 'P1' : 'P2';
    showToast(game.player.character === 'groom' ? 'Karakter: Dimas (Beskap & Blangkon)' : 'Karakter: Sekar (Kebaya & Paes Ageng)');
  });

  replayBtn?.addEventListener('click', () => {
    setAutoTour(false);
    closeStory();
    game.player.x = 900;
    game.player.y = 1365;
    game.player.facing = 'up';
    game.lastSteppedLandmark = 0;
    showToast('Kembali ke Gapura Candi Bentar! Silakan jelajahi Keraton!');
  });

  // RSVP form
  rsvpForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const formData = new FormData(rsvpForm);
    const entry = {
      guest_name: String(formData.get('guest_name') || '').trim(),
      attendance: String(formData.get('attendance') || 'hadir'),
      guest_count: Math.max(1, Math.min(10, Number(formData.get('guest_count') || 1))),
      message: String(formData.get('message') || '').trim()
    };
    if (!entry.guest_name || !entry.message) {
      showToast('Mohon lengkapi nama dan doa pangestu terlebih dahulu.');
      return;
    }
    wishes = [entry, ...wishes];
    saveLocalWishes(wishes);
    renderWishes(wishes);
    rsvpForm.reset();
    sfx.melati();
    showToast('Matur nuwun! Doa pangestu & RSVP Anda telah tercatat.');
    if (apiBase) {
      fetch(apiBase, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(entry) }).catch(() => {});
    }
  });

  // =========================================================
  // BULLETPROOF 4-WAY CONTROLS (D-PAD, KEYBOARD, TAP-TO-WALK)
  // =========================================================
  function bindHoldButton(btn, key) {
    if (!btn) return;
    const start = (e) => {
      e.preventDefault();
      if (!game.started) return;
      if (game.storyOpen) closeStory();
      setAutoTour(false);
      game.player.target = null;
      game.input[key] = true;
      btn.classList.add('is-active');
      if (e.pointerId !== undefined && typeof btn.setPointerCapture === 'function') {
        try { btn.setPointerCapture(e.pointerId); } catch {}
      }
    };
    const end = (e) => {
      game.input[key] = false;
      btn.classList.remove('is-active');
      if (e?.pointerId !== undefined && typeof btn.releasePointerCapture === 'function') {
        try { btn.releasePointerCapture(e.pointerId); } catch {}
      }
    };
    btn.addEventListener('pointerdown', start);
    btn.addEventListener('pointerup', end);
    btn.addEventListener('pointercancel', end);
    btn.addEventListener('lostpointercapture', end);
    btn.addEventListener('contextmenu', (e) => e.preventDefault());
    btn.addEventListener('selectstart', (e) => e.preventDefault());
    btn.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
  }
  bindHoldButton(ctrlUp, 'up');
  bindHoldButton(ctrlDown, 'down');
  bindHoldButton(ctrlLeft, 'left');
  bindHoldButton(ctrlRight, 'right');

  ctrlAction?.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    triggerInteract();
  });
  ctrlAction?.addEventListener('contextmenu', (e) => e.preventDefault());
  ctrlAction?.addEventListener('selectstart', (e) => e.preventDefault());
  ctrlAction?.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });

  // Tap/Click directly on the 3D Keraton world to walk there!
  canvas?.addEventListener('pointerdown', (e) => {
    if (!game.started || game.storyOpen) return;
    const rect = canvas.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const clickY = e.clientY - rect.top;
    const wx = Math.max(96, Math.min(WORLD_W - 96, clickX + game.camera.x - rect.width / 2));
    const wy = Math.max(120, Math.min(WORLD_H - 96, clickY + game.camera.y - rect.height / 2));
    setAutoTour(false);
    toggleMap(false);
    // Check if tapped directly on a landmark
    const tappedLm = LANDMARKS.find((lm) => Math.hypot(wx - lm.x, wy - lm.y) < 95 || Math.hypot(wx - lm.padX, wy - lm.padY) < 55);
    if (tappedLm) {
      game.player.target = { x: tappedLm.padX, y: tappedLm.padY, chapter: tappedLm.id };
    } else {
      game.player.target = { x: wx, y: wy, chapter: null };
    }
    spawnParticles(wx, wy, '#f0c24b', 6);
  });

  // Keyboard 4-Way Movement (WASD / Arrows + Space/E/Escape)
  window.addEventListener('keydown', (e) => {
    if (!game.started) return;
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
    if (e.key === 'Escape') { closeStory(); toggleMap(false); return; }
    if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') { e.preventDefault(); if (game.storyOpen) closeStory(); setAutoTour(false); game.player.target = null; game.input.up = true; }
    if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') { e.preventDefault(); if (game.storyOpen) closeStory(); setAutoTour(false); game.player.target = null; game.input.down = true; }
    if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') { e.preventDefault(); if (game.storyOpen) closeStory(); setAutoTour(false); game.player.target = null; game.input.left = true; }
    if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') { e.preventDefault(); if (game.storyOpen) closeStory(); setAutoTour(false); game.player.target = null; game.input.right = true; }
    if (e.key === ' ' || e.key === 'e' || e.key === 'E' || e.key === 'Enter') {
      if (!game.storyOpen) { e.preventDefault(); triggerInteract(); }
    }
  });
  window.addEventListener('keyup', (e) => {
    if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') game.input.up = false;
    if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') game.input.down = false;
    if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') game.input.left = false;
    if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') game.input.right = false;
  });

  // =========================================================
  // PARTICLES & COLLISION HELPERS
  // =========================================================
  function spawnParticles(x, y, color, count = 8) {
    for (let i = 0; i < count; i += 1) {
      const ang = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      const spd = 28 + Math.random() * 58;
      game.particles.push({ x, y, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd - 16, color, size: 4, life: 1 });
    }
  }
  function addPopup(x, y, text) {
    game.popups.push({ x, y, text, life: 1 });
  }
  function spawnFirework(wx, wy) {
    const colors = ['#f0c24b', '#ff6b7a', '#ffffff', '#72e39a', '#ffaa44'];
    const c = colors[Math.floor(Math.random() * colors.length)];
    for (let i = 0; i < 16; i += 1) {
      const a = (Math.PI * 2 * i) / 16;
      const s = 45 + Math.random() * 55;
      game.fireworks.push({ x: wx, y: wy, vx: Math.cos(a) * s, vy: Math.sin(a) * s, color: c, life: 1 });
    }
  }

  // Solid collision boxes (buildings + Taman Sari pond excluding bridge)
  const COLLIDERS = [
    ...LANDMARKS.filter((lm) => lm.solid).map((lm) => lm.solid),
    // Taman Sari Pond water barrier (leaving wooden bridge open at x=470..535)
    { x: 260, y: 1095, w: 195, h: 125 }
  ];

  function isBlocked(px, py) {
    if (px < 104 || px > WORLD_W - 104 || py < 120 || py > WORLD_H - 96) return true;
    const r = 14;
    for (const b of COLLIDERS) {
      if (px + r > b.x && px - r < b.x + b.w && py + r > b.y && py - r < b.y + b.h) return true;
    }
    return false;
  }

  // =========================================================
  // 2.5D / 3D TOP-DOWN JAVANESE CULTURAL BUILDING RENDERERS
  // =========================================================
  function drawShadow(ctx, x, y, w, h) {
    ctx.fillStyle = 'rgba(28, 14, 6, 0.24)';
    ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  }

  function drawJogloRoof(ctx, cx, baseY, w, h, tiers = 2) {
    // Authentic Javanese Joglo / Limasan stepped terracotta tiled pyramid roof!
    const half = w / 2;
    ctx.fillStyle = '#4a1e10';
    ctx.fillRect(cx - half - 4, baseY - h, w + 8, h + 4);
    for (let row = 0; row < h; row += 3) {
      const t = row / h;
      const rw = Math.round(half * (0.36 + 0.64 * t));
      ctx.fillStyle = (row / 3) % 2 === 0 ? '#b84b26' : '#9c3b1c';
      ctx.fillRect(cx - rw, baseY - h + row, rw * 2, 3);
      // Crisp terracotta tile rib dots
      ctx.fillStyle = '#d4663b';
      for (let tx = -rw + 4; tx < rw - 4; tx += 10) {
        ctx.fillRect(cx + tx, baseY - h + row, 4, 2);
      }
    }
    if (tiers >= 2) {
      // Iconic steep upper Joglo Brunjung crown!
      const cw = Math.round(w * 0.44);
      const ch = Math.round(h * 0.65);
      const topY = baseY - h - ch + 8;
      for (let row = 0; row < ch; row += 3) {
        const t = row / ch;
        const rw = Math.round((cw / 2) * (0.22 + 0.78 * t));
        ctx.fillStyle = (row / 3) % 2 === 0 ? '#c9572e' : '#a6411f';
        ctx.fillRect(cx - rw, topY + row, rw * 2, 3);
      }
      // Golden Javanese Makuta roof ridge crown
      ctx.fillStyle = '#f0c24b';
      ctx.fillRect(cx - 16, topY - 4, 32, 5);
      ctx.fillRect(cx - 5, topY - 10, 10, 7);
      ctx.fillStyle = '#fff3b5';
      ctx.fillRect(cx - 2, topY - 8, 4, 4);
    }
  }

  function drawJanurArch(ctx, x, y, flip = 1) {
    const sway = Math.round(Math.sin(game.time * 2.2 + x * 0.01) * 1.5);
    ctx.fillStyle = '#2d6e36';
    ctx.fillRect(x - 3, y - 56, 6, 56);
    ctx.fillStyle = '#f5dc56';
    ctx.fillRect(x - 2, y - 62, 4, 58);
    // Graceful curving woven Janur Kuning crest
    ctx.fillRect(x + (flip > 0 ? 0 : -22) + sway, y - 64, 22, 5);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x + (flip > 0 ? 14 : -18) + sway, y - 59, 4, 16);
    // Kembar Mayang coconut leaf pot at base
    ctx.fillStyle = '#c49622';
    ctx.fillRect(x - 8, y - 14, 16, 14);
    ctx.fillStyle = '#f5dc56';
    ctx.fillRect(x - 10, y - 22, 20, 8);
  }

  function drawHangingLamp(ctx, x, y) {
    const pulse = 0.22 + 0.08 * Math.sin(game.time * 4 + x);
    ctx.fillStyle = `rgba(255, 214, 92, ${pulse.toFixed(2)})`;
    ctx.fillRect(x - 12, y - 4, 24, 24);
    ctx.fillStyle = '#472514';
    ctx.fillRect(x - 4, y, 8, 12);
    ctx.fillStyle = '#ffe27a';
    ctx.fillRect(x - 3, y + 2, 6, 8);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x - 1, y + 4, 2, 4);
  }

  function drawCandiBentar(ctx, lm) {
    const { x, y } = lm;
    // Left & Right Stepped Red-Brick Majapahit Split Gate Towers (leaving wide center path open!)
    [-82, 82].forEach((ox, idx) => {
      const gx = x + ox;
      drawShadow(ctx, gx - 26, y - 6, 54, 16);
      // Stone base
      ctx.fillStyle = '#7d756b';
      ctx.fillRect(gx - 26, y - 16, 52, 18);
      // Tiered Terracotta Red Brick Stepped Tower
      const tiers = [
        [44, 26], [38, 22], [30, 18], [22, 14], [14, 10]
      ];
      let curY = y - 16;
      tiers.forEach(([tw, th]) => {
        ctx.fillStyle = '#4a1a12';
        ctx.fillRect(gx - tw / 2 - 2, curY - th, tw + 4, th);
        ctx.fillStyle = '#b84228';
        ctx.fillRect(gx - tw / 2, curY - th + 2, tw, th - 2);
        ctx.fillStyle = '#d96341';
        ctx.fillRect(gx - tw / 2 + 2, curY - th + 2, tw - 4, 4);
        ctx.fillStyle = '#852b18';
        ctx.fillRect(gx - tw / 2, curY - 4, tw, 3);
        curY -= th;
      });
      drawJanurArch(ctx, gx + (idx === 0 ? -36 : 36), y + 4, idx === 0 ? 1 : -1);
    });
    // Overhead white jasmine & green leaf wedding festoon spanning the Candi Bentar!
    ctx.fillStyle = '#2e7d43';
    ctx.fillRect(x - 58, y - 76, 116, 5);
    for (let dx = -44; dx <= 44; dx += 18) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x + dx, y - 72, 4, 16 + (Math.abs(dx) < 20 ? 6 : 0));
      ctx.fillStyle = '#f5dc56';
      ctx.fillRect(x + dx, y - 74, 4, 3);
    }
  }

  function drawTamanSari(ctx, lm) {
    const { x, y } = lm;
    drawShadow(ctx, x - 86, y - 10, 174, 48);
    // Warm cream Javanese stucco Taman Sari water gazebo
    ctx.fillStyle = '#e8dbc2';
    ctx.fillRect(x - 76, y - 56, 152, 62);
    ctx.fillStyle = '#b59d79';
    ctx.fillRect(x - 76, y - 8, 152, 14);
    // Carved arched water pavilion openings
    [-44, 0, 44].forEach((ox) => {
      ctx.fillStyle = '#4a2b1a';
      ctx.fillRect(x + ox - 14, y - 44, 28, 36);
      ctx.fillStyle = '#73a89c';
      ctx.fillRect(x + ox - 10, y - 38, 20, 26);
    });
    drawJogloRoof(ctx, x, y - 52, 176, 36, 1);
    drawHangingLamp(ctx, x - 56, y - 46);
    drawHangingLamp(ctx, x + 56, y - 46);
  }

  function drawJogloHouse(ctx, lm, subtitle = '') {
    const { x, y } = lm;
    drawShadow(ctx, x - 96, y - 8, 198, 52);
    // Stone terrace steps
    ctx.fillStyle = '#9e9588';
    ctx.fillRect(x - 94, y - 14, 188, 26);
    ctx.fillStyle = '#c4bbb0';
    ctx.fillRect(x - 90, y - 12, 180, 20);
    // Carved Teak Gebyok Wall + Soko Guru Pillars
    ctx.fillStyle = '#5e2c14';
    ctx.fillRect(x - 84, y - 66, 168, 56);
    ctx.fillStyle = '#7d3e1e';
    ctx.fillRect(x - 80, y - 62, 160, 48);
    // Golden carved center doorway
    ctx.fillStyle = '#361709';
    ctx.fillRect(x - 22, y - 54, 44, 44);
    ctx.fillStyle = '#f0c24b';
    ctx.fillRect(x - 24, y - 56, 48, 3);
    ctx.fillRect(x - 16, y - 46, 12, 12);
    ctx.fillRect(x + 4, y - 46, 12, 12);
    // Warm lit lattice windows
    [-56, 56].forEach((ox) => {
      ctx.fillStyle = '#361709';
      ctx.fillRect(x + ox - 14, y - 52, 28, 26);
      ctx.fillStyle = '#ffda78';
      ctx.fillRect(x + ox - 11, y - 49, 22, 20);
      ctx.fillStyle = '#6e3518';
      ctx.fillRect(x + ox - 1, y - 49, 2, 20);
      ctx.fillRect(x + ox - 11, y - 40, 22, 2);
    });
    drawJogloRoof(ctx, x, y - 62, 204, 44, 2);
    drawHangingLamp(ctx, x - 68, y - 56);
    drawHangingLamp(ctx, x + 68, y - 56);
    if (subtitle) {
      ctx.fillStyle = '#2c150a';
      ctx.fillRect(x - 42, y - 70, 84, 14);
      ctx.fillStyle = '#f0c24b';
      ctx.font = 'bold 7px "Press Start 2P", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(subtitle, x, y - 60);
    }
  }

  function drawBaleGamelan(ctx, lm) {
    const { x, y } = lm;
    drawShadow(ctx, x - 98, y - 8, 200, 48);
    // Open stone floor pavilion so guests see the full Bronze Gamelan Orchestra inside!
    ctx.fillStyle = '#cfc1a7';
    ctx.fillRect(x - 92, y - 54, 184, 66);
    ctx.fillStyle = '#a89678';
    ctx.fillRect(x - 92, y + 6, 184, 6);
    // Carved teak corner pillars
    [-86, 80].forEach((ox) => {
      ctx.fillStyle = '#5e2c14';
      ctx.fillRect(x + ox, y - 72, 8, 76);
    });
    // Gleaming Bronze GONG AGENG hanging on carved Gayor rack!
    const gongGlow = Math.sin(game.time * 4) > 0.3 && soundEnabled;
    ctx.fillStyle = '#6e2318';
    ctx.fillRect(x - 66, y - 46, 52, 6);
    ctx.fillRect(x - 64, y - 46, 6, 44);
    ctx.fillRect(x - 22, y - 46, 6, 44);
    ctx.fillStyle = gongGlow ? '#ffe878' : '#d99e26';
    ctx.beginPath();
    ctx.arc(x - 40, y - 22, 15, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#fff0a8';
    ctx.beginPath();
    ctx.arc(x - 40, y - 22, 5, 0, Math.PI * 2);
    ctx.fill();
    // Bronze BONANG kettle rack + SARON + KENDANG drums!
    ctx.fillStyle = '#7d261a';
    ctx.fillRect(x + 2, y - 34, 66, 20);
    ctx.fillRect(x + 8, y - 8, 54, 14);
    for (let i = 0; i < 5; i += 1) {
      ctx.fillStyle = '#f0c24b';
      ctx.fillRect(x + 6 + i * 12, y - 30, 8, 6);
      ctx.fillRect(x + 6 + i * 12, y - 22, 8, 6);
      ctx.fillStyle = '#ffe58f';
      ctx.fillRect(x + 12 + i * 9, y - 5, 6, 8);
    }
    drawJogloRoof(ctx, x, y - 64, 206, 40, 1);
    drawHangingLamp(ctx, x, y - 58);
  }

  function drawBeringinKembar(ctx, lm) {
    const { x, y } = lm;
    // Iconic Alun-Alun Twin Sacred Javanese Banyan Trees with carved square planter curbs!
    [-50, 50].forEach((ox, idx) => {
      const bx = x + ox;
      const sway = Math.round(Math.sin(game.time * 1.6 + idx) * 2);
      drawShadow(ctx, bx - 44, y - 6, 88, 28);
      // Square white-stone Javanese Keraton tree planter (pagar beringin)
      ctx.fillStyle = '#d9d0c1';
      ctx.fillRect(bx - 36, y - 14, 72, 24);
      ctx.fillStyle = '#9e9588';
      ctx.fillRect(bx - 36, y + 6, 72, 6);
      ctx.fillStyle = '#527d3b';
      ctx.fillRect(bx - 30, y - 10, 60, 14);
      // Thick gnarled Banyan trunk & aerial hanging roots
      ctx.fillStyle = '#4a2b18';
      ctx.fillRect(bx - 12, y - 58, 24, 54);
      ctx.fillStyle = '#6e4326';
      ctx.fillRect(bx - 8, y - 56, 10, 50);
      // Layered lush tropical Banyan pixel canopy
      const puffs = [
        [bx - 42 + sway, y - 92, 42, 34],
        [bx + 2 + sway, y - 90, 42, 34],
        [bx - 24 + sway, y - 114, 50, 36]
      ];
      puffs.forEach(([px, py, pw, ph]) => {
        ctx.fillStyle = '#1e5229';
        ctx.fillRect(px, py + 5, pw, ph);
        ctx.fillStyle = '#2f7a3c';
        ctx.fillRect(px + 3, py + 2, pw - 6, ph - 5);
        ctx.fillStyle = '#56a854';
        ctx.fillRect(px + 6, py, pw - 12, Math.max(8, ph - 14));
      });
      // Swaying aerial banyan roots!
      ctx.fillStyle = '#6e4c2e';
      ctx.fillRect(bx - 28 + sway, y - 62, 3, 28);
      ctx.fillRect(bx + 24 + sway, y - 60, 3, 26);
    });
  }

  function drawSanggarWayang(ctx, lm) {
    drawJogloHouse(ctx, lm, 'WAYANG');
    const { x, y } = lm;
    // Golden Wayang Kulit Gunungan banner & Sogan Batik Parang drying rack beside workshop!
    ctx.fillStyle = '#472514';
    ctx.fillRect(x - 108, y - 34, 24, 38);
    ctx.fillStyle = '#f0c24b';
    ctx.beginPath();
    ctx.moveTo(x - 96, y - 32);
    ctx.lineTo(x - 86, y - 4);
    ctx.lineTo(x - 106, y - 4);
    ctx.closePath();
    ctx.fill();
    // Drying Batik rack on right
    ctx.fillStyle = '#5e2c14';
    ctx.fillRect(x + 88, y - 30, 32, 4);
    ctx.fillRect(x + 90, y - 30, 3, 34);
    ctx.fillRect(x + 115, y - 30, 3, 34);
    ctx.fillStyle = '#8c491f';
    ctx.fillRect(x + 94, y - 26, 20, 22);
    ctx.fillStyle = '#f0c24b';
    ctx.fillRect(x + 97, y - 22, 4, 4);
    ctx.fillRect(x + 106, y - 15, 4, 4);
  }

  function drawAngkringanKado(ctx, lm) {
    const { x, y } = lm;
    drawShadow(ctx, x - 92, y - 6, 186, 44);
    // Warm wooden Javanese Angkringan & Bale Kado Pavilion
    ctx.fillStyle = '#c4a982';
    ctx.fillRect(x - 86, y - 46, 172, 54);
    // Traditional wooden Angkringan pushcart with hanging oil lamp & tea kettles (ceret)
    ctx.fillStyle = '#6e3819';
    ctx.fillRect(x - 74, y - 38, 72, 36);
    ctx.fillStyle = '#a35b2a';
    ctx.fillRect(x - 70, y - 34, 64, 12);
    // Glowing brass ceret kettles & warm lampu teplok
    ctx.fillStyle = '#e8b642';
    ctx.fillRect(x - 62, y - 44, 10, 10);
    ctx.fillRect(x - 46, y - 44, 10, 10);
    drawHangingLamp(ctx, x - 20, y - 48);
    // Golden Wedding Gift Treasure Chest on right side!
    ctx.fillStyle = '#47200d';
    ctx.fillRect(x + 22, y - 30, 42, 28);
    ctx.fillStyle = '#b82a20';
    ctx.fillRect(x + 25, y - 27, 36, 22);
    ctx.fillStyle = '#f0c24b';
    ctx.fillRect(x + 25, y - 19, 36, 4);
    ctx.fillRect(x + 40, y - 21, 6, 8);
    // Bamboo striped awning roof
    drawJogloRoof(ctx, x, y - 54, 192, 34, 1);
  }

  function drawPendopoAgung(ctx, lm) {
    const { x, y } = lm;
    drawShadow(ctx, x - 160, y - 8, 326, 70);
    // Grand Elevated Marble & Batik Stone Dais (316px wide!)
    ctx.fillStyle = '#9c9284';
    ctx.fillRect(x - 156, y - 20, 312, 72);
    ctx.fillStyle = '#e8dec8';
    ctx.fillRect(x - 150, y - 16, 300, 62);
    // Crimson Royal Batik Aisle Carpet leading to Pelaminan throne
    ctx.fillStyle = '#a8221b';
    ctx.fillRect(x - 36, y - 14, 72, 66);
    ctx.fillStyle = '#f0c24b';
    ctx.fillRect(x - 38, y - 14, 3, 66);
    ctx.fillRect(x + 35, y - 14, 3, 66);
    // Carved Teak Gebyok Pelaminan Backdrop + Golden Wayang Gunungan Centerpiece!
    ctx.fillStyle = '#4a210d';
    ctx.fillRect(x - 122, y - 84, 244, 72);
    ctx.fillStyle = '#6e3418';
    ctx.fillRect(x - 116, y - 78, 232, 62);
    // Monumental Golden Wayang Gunungan!
    ctx.fillStyle = '#f0c24b';
    ctx.beginPath();
    ctx.moveTo(x, y - 76);
    ctx.lineTo(x + 30, y - 20);
    ctx.lineTo(x - 30, y - 20);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#a86919';
    ctx.beginPath();
    ctx.moveTo(x, y - 66);
    ctx.lineTo(x + 18, y - 24);
    ctx.lineTo(x - 18, y - 24);
    ctx.closePath();
    ctx.fill();
    // Carved Teak Soko Guru Royal Pillars + Kembar Mayang + Janur Kuning!
    [-142, -84, 84, 142].forEach((ox) => {
      ctx.fillStyle = '#4a210d';
      ctx.fillRect(x + ox - 5, y - 94, 10, 128);
      ctx.fillStyle = '#f0c24b';
      ctx.fillRect(x + ox - 6, y + 28, 12, 6);
    });
    drawJanurArch(ctx, x - 114, y + 40, 1);
    drawJanurArch(ctx, x + 114, y + 40, -1);
    // Towering 2-Tier Royal Joglo Terracotta Roof!
    drawJogloRoof(ctx, x, y - 88, 336, 60, 2);
    drawHangingLamp(ctx, x - 108, y - 80);
    drawHangingLamp(ctx, x, y - 80);
    drawHangingLamp(ctx, x + 108, y - 80);
  }

  function drawTreeProp(ctx, tr) {
    const { x, y, kind } = tr;
    const sway = Math.round(Math.sin(game.time * 1.7 + x * 0.02) * 1.5);
    drawShadow(ctx, x - 24, y - 4, 48, 16);
    if (kind === 'palm') {
      ctx.fillStyle = '#5e3b24';
      ctx.fillRect(x - 4, y - 58, 8, 58);
      ctx.fillStyle = '#2d7a3c';
      ctx.fillRect(x - 28 + sway, y - 68, 56, 10);
      ctx.fillRect(x - 20 + sway, y - 76, 40, 10);
      ctx.fillStyle = '#56ab54';
      ctx.fillRect(x - 22 + sway, y - 72, 44, 6);
    } else if (kind === 'frangipani') {
      // Kamboja Jawa with white-yellow blossoms
      ctx.fillStyle = '#5c3c28';
      ctx.fillRect(x - 5, y - 38, 10, 38);
      ctx.fillStyle = '#2c7038';
      ctx.fillRect(x - 24 + sway, y - 62, 48, 30);
      ctx.fillStyle = '#4e9c4e';
      ctx.fillRect(x - 18 + sway, y - 66, 36, 22);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(x - 14 + sway, y - 58, 5, 5);
      ctx.fillRect(x + 8 + sway, y - 54, 5, 5);
      ctx.fillRect(x - 2 + sway, y - 48, 5, 5);
      ctx.fillStyle = '#ffe052';
      ctx.fillRect(x - 13 + sway, y - 57, 2, 2);
      ctx.fillRect(x + 9 + sway, y - 53, 2, 2);
    } else {
      ctx.fillStyle = '#4a2b18';
      ctx.fillRect(x - 8, y - 48, 16, 48);
      ctx.fillStyle = '#235e2e';
      ctx.fillRect(x - 32 + sway, y - 82, 64, 40);
      ctx.fillStyle = '#459449';
      ctx.fillRect(x - 24 + sway, y - 86, 48, 28);
    }
  }

  // =========================================================
  // 4-DIRECTION 16-BIT JAVANESE ROYAL CHARACTER & NPC SPRITES
  // =========================================================
  function drawJavaneseCharacter(ctx, x, y, isBride, facing, walkCycle, isMoving = false, waveHand = false) {
    ctx.save();
    ctx.translate(Math.round(x), Math.round(y));

    const swing = isMoving ? Math.sin(walkCycle) : 0;
    const stride = swing * 5.2;
    const stepLiftL = isMoving ? Math.max(0, -swing) * 3.4 : 0;
    const stepLiftR = isMoving ? Math.max(0, swing) * 3.4 : 0;
    const bob = isMoving ? Math.abs(swing) * 2.8 : Math.sin(game.time * 3.2) * 0.7;
    const skin = isBride ? '#f5c79e' : '#f2be91';
    const sleeveDark = '#1a1110';
    const sleeveFill = '#2c2328';
    const isSide = facing === 'left' || facing === 'right';

    // Dynamic ground drop shadow (slightly shrinks on bounce peak)
    const shScale = isMoving ? 1 - Math.abs(swing) * 0.12 : 1;
    ctx.fillStyle = 'rgba(28, 14, 6, 0.34)';
    ctx.fillRect(Math.round(-12 * shScale), -3, Math.round(24 * shScale), 6);

    ctx.translate(0, -Math.round(bob));
    if (facing === 'left') ctx.scale(-1, 1);

    // Helper for drawing a crisp pixel arm (sleeve + gold cuff + visible skin hand)
    const drawArm = (ax, ay, w, h, raised = false) => {
      ctx.fillStyle = '#261209';
      ctx.fillRect(Math.round(ax - 1), Math.round(ay - 1), w + 2, h + 4);
      ctx.fillStyle = sleeveFill;
      ctx.fillRect(Math.round(ax), Math.round(ay), w, h - 2);
      ctx.fillStyle = '#f0c24b';
      ctx.fillRect(Math.round(ax), Math.round(ay + (raised ? 2 : h - 4)), w, 2);
      // Visible skin-tone hand!
      ctx.fillStyle = skin;
      if (raised) {
        ctx.fillRect(Math.round(ax), Math.round(ay - 3), w, 4);
      } else {
        ctx.fillRect(Math.round(ax), Math.round(ay + h - 2), w, 4);
      }
    };

    if (isSide) {
      // --- SIDEWAYS 4-WAY WALK (Stardew / Guardian Tales style!) ---
      // 1. Back arm swinging opposite to front leg
      const backArmX = Math.round(-4 - stride * 0.95);
      const backArmY = Math.round(-25 + Math.abs(swing) * 1.2);
      drawArm(backArmX, backArmY, 5, 11, false);

      // 2. Alternating Striding Legs & Selop Shoes (clearly visible!)
      const backLegX = Math.round(-3 - stride * 1.05);
      const frontLegX = Math.round(-3 + stride * 1.05);
      // Back leg
      ctx.fillStyle = '#261209';
      ctx.fillRect(backLegX - 1, Math.round(-9 - stepLiftL * 0.6), 7, 9);
      ctx.fillStyle = '#6e3a18';
      ctx.fillRect(backLegX, Math.round(-8 - stepLiftL * 0.6), 5, 5);
      ctx.fillStyle = '#140c0a';
      ctx.fillRect(backLegX, Math.round(-4 - stepLiftL), 6, 4);
      // Front leg
      ctx.fillStyle = '#261209';
      ctx.fillRect(frontLegX - 1, Math.round(-9 - stepLiftR * 0.6), 7, 9);
      ctx.fillStyle = '#8c4c22';
      ctx.fillRect(frontLegX, Math.round(-8 - stepLiftR * 0.6), 5, 5);
      ctx.fillStyle = '#1f1412';
      ctx.fillRect(frontLegX, Math.round(-4 - stepLiftR), 6, 4);
      ctx.fillStyle = '#f0c24b';
      ctx.fillRect(frontLegX + 4, Math.round(-3 - stepLiftR), 2, 2);

      // 3. Sogan Batik Jarik Skirt/Wrap swaying slightly with stride
      const hemSway = Math.round(swing * 1.2);
      ctx.fillStyle = '#261209';
      ctx.fillRect(-8 + hemSway, -15, 16, 11);
      ctx.fillStyle = '#8c4c22';
      ctx.fillRect(-7 + hemSway, -14, 14, 9);
      ctx.fillStyle = '#e8b642';
      ctx.fillRect(-4 + hemSway, -11, 3, 2);
      ctx.fillRect(2 + hemSway, -8, 3, 2);

      // 4. Torso (Beskap / Kebaya)
      ctx.fillStyle = sleeveDark;
      ctx.fillRect(-8, -28, 16, 15);
      ctx.fillStyle = sleeveFill;
      ctx.fillRect(-7, -27, 14, 13);
      ctx.fillStyle = '#f0c24b';
      ctx.fillRect(-7, -16, 14, 2);
      if (!isBride) {
        // White Ronce Melati chest accent + Keris hilt peeking on back!
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(3, -26, 3, 9);
        ctx.fillStyle = '#c47b27';
        ctx.fillRect(-11, -22, 4, 4);
        ctx.fillStyle = '#f0c24b';
        ctx.fillRect(-12, -25, 4, 4);
      } else {
        ctx.fillStyle = '#f0c24b';
        ctx.fillRect(3, -25, 3, 9);
      }

      // 5. Front arm swinging forward with visible hand!
      const frontArmX = Math.round(-2 + stride * 1.05);
      const frontArmY = Math.round(-25 - Math.abs(swing) * 1.2);
      drawArm(frontArmX, frontArmY, 5, 11, false);
    } else {
      // --- FRONT ('down') & BACK ('up') 4-WAY WALK ---
      // 1. Alternating Left & Right Striding Feet (visible below jarik!)
      const leftFootY = Math.round(-4 - stepLiftL + (isMoving ? Math.max(0, swing) * 1.5 : 0));
      const rightFootY = Math.round(-4 - stepLiftR + (isMoving ? Math.max(0, -swing) * 1.5 : 0));
      ctx.fillStyle = '#261209';
      ctx.fillRect(-8, leftFootY - 1, 7, 6);
      ctx.fillRect(1, rightFootY - 1, 7, 6);
      ctx.fillStyle = '#1f1412';
      ctx.fillRect(-7, leftFootY, 5, 4);
      ctx.fillRect(2, rightFootY, 5, 4);
      ctx.fillStyle = '#f0c24b';
      ctx.fillRect(-5, leftFootY + 1, 2, 1);
      ctx.fillRect(3, rightFootY + 1, 2, 1);

      // 2. Sogan Batik Jarik
      ctx.fillStyle = '#261209';
      ctx.fillRect(isBride ? -9 : -8, -15, isBride ? 18 : 16, 12);
      ctx.fillStyle = '#8c4c22';
      ctx.fillRect(isBride ? -8 : -7, -14, isBride ? 16 : 14, 10);
      ctx.fillStyle = '#e8b642';
      ctx.fillRect(-5, -11, 3, 2);
      ctx.fillRect(2, -8, 3, 2);

      // 3. Left & Right Articulated Arms + Visible Hands swinging opposite to feet!
      const leftArmY = Math.round(-26 + swing * 3.4);
      const rightArmY = Math.round(-26 - swing * 3.4);
      drawArm(-13, leftArmY, 4, 11, false);
      if (waveHand) {
        const waveY = Math.round(-33 + Math.sin(game.time * 9) * 2.5);
        drawArm(9, waveY, 4, 11, true);
      } else {
        drawArm(9, rightArmY, 4, 11, false);
      }

      // 4. Black Velvet & Gold Torso (Beskap / Kebaya)
      ctx.fillStyle = sleeveDark;
      ctx.fillRect(-9, -28, 18, 15);
      ctx.fillStyle = sleeveFill;
      ctx.fillRect(-8, -27, 16, 13);
      ctx.fillStyle = '#f0c24b';
      ctx.fillRect(-8, -16, 16, 2);

      if (!isBride) {
        if (facing === 'up') {
          // Authentic Javanese KERIS tucked diagonally on his back!
          ctx.fillStyle = '#c47b27';
          ctx.fillRect(-9, -24, 18, 4);
          ctx.fillStyle = '#f0c24b';
          ctx.fillRect(5, -27, 6, 6);
        } else {
          // White Jasmine Ronce Melati Garland + Gold Buttons!
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(-4, -26, 2, 9);
          ctx.fillRect(2, -26, 2, 9);
          ctx.fillRect(-2, -18, 4, 3);
          ctx.fillStyle = '#f0c24b';
          ctx.fillRect(0, -24, 1, 6);
        }
      } else {
        ctx.fillStyle = '#f0c24b';
        ctx.fillRect(-2, -25, 4, 9);
      }
    }

    // --- CHIBI HEAD (Groom Blangkon / Bride Paes Ageng + Cunduk Mentul) ---
    const headSway = isMoving ? Math.round(swing * 0.6) : 0;
    ctx.translate(headSway, 0);

    if (!isBride) {
      ctx.fillStyle = '#261209';
      ctx.fillRect(-10, -46, 20, 19);
      ctx.fillStyle = skin;
      ctx.fillRect(-8, -43, 16, 15);
      // Blangkon dome + batik pattern + Mondolan knot on back
      ctx.fillStyle = '#753d1c';
      ctx.fillRect(-10, -48, 20, 8);
      ctx.fillStyle = '#e8b642';
      ctx.fillRect(-8, -46, 16, 2);
      ctx.fillRect(-6, -43, 12, 1);
      if (facing === 'up') {
        ctx.fillStyle = '#261814';
        ctx.fillRect(-8, -41, 16, 12);
        ctx.fillStyle = '#753d1c';
        ctx.fillRect(-5, -43, 10, 7);
      } else if (facing === 'down') {
        ctx.fillStyle = '#24140e';
        ctx.fillRect(-5, -37, 3, 4); ctx.fillRect(2, -37, 3, 4);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(-5, -37, 1, 2); ctx.fillRect(2, -37, 1, 2);
        ctx.fillStyle = '#f595a3';
        ctx.fillRect(-7, -33, 3, 2); ctx.fillRect(4, -33, 3, 2);
      } else {
        ctx.fillStyle = '#24140e';
        ctx.fillRect(2, -37, 3, 4);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(2, -37, 1, 2);
        ctx.fillStyle = '#f595a3';
        ctx.fillRect(-1, -33, 3, 2);
      }
    } else {
      ctx.fillStyle = '#261209';
      ctx.fillRect(-11, -47, 22, 20);
      ctx.fillStyle = '#241614';
      ctx.fillRect(-10, -46, 20, 16);
      // 5 Golden Cunduk Mentul crown pins (gently shimmering when walking!)
      ctx.fillStyle = '#f0c24b';
      [-8, -4, 0, 4, 8].forEach((ox, i) => {
        const pinJiggle = isMoving ? Math.round(Math.sin(walkCycle + i) * 0.8) : 0;
        ctx.fillRect(ox - 1, -53 + Math.abs(i - 2) + pinJiggle, 3, 5);
      });
      if (facing === 'up') {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(-8, -44, 16, 4);
        ctx.fillRect(5, -41, 4, 14);
      } else {
        ctx.fillStyle = skin;
        ctx.fillRect(-8, -43, 16, 15);
        ctx.fillStyle = '#241614';
        ctx.fillRect(-8, -44, 16, 4);
        // Cascading white Ronce Melati garland!
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(-10, -42, 4, 18);
        if (facing === 'down') {
          ctx.fillStyle = '#24140e';
          ctx.fillRect(-5, -37, 3, 4); ctx.fillRect(2, -37, 3, 4);
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(-5, -37, 1, 2); ctx.fillRect(2, -37, 1, 2);
          ctx.fillStyle = '#f595a3';
          ctx.fillRect(-7, -33, 3, 2); ctx.fillRect(4, -33, 3, 2);
        } else {
          ctx.fillStyle = '#24140e';
          ctx.fillRect(2, -37, 3, 4);
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(2, -37, 1, 2);
          ctx.fillStyle = '#f595a3';
          ctx.fillRect(-1, -33, 3, 2);
        }
      }
    }
    ctx.restore();
  }

  function drawNpc(ctx, npc) {
    const distToPlayer = Math.hypot(game.player.x - npc.x, game.player.y - npc.y);
    const isNear = distToPlayer < 115;

    if (npc.style === 'partner') {
      const hop = game.celebrating ? Math.abs(Math.sin(game.time * 6)) * 7 : Math.abs(Math.sin(game.time * 2.4)) * 2;
      drawJavaneseCharacter(ctx, npc.x, npc.y - hop, game.player.character === 'groom', 'down', game.celebrating ? game.time * 10 : 0, game.celebrating, isNear || game.celebrating);
      return;
    }

    if (npc.style === 'cat') {
      const y = Math.round(npc.y);
      const x = Math.round(npc.x);
      const tail = Math.round(Math.sin(game.time * 4.8) * 2.5);
      const breathe = Math.round(Math.sin(game.time * 3.5) * 0.8);
      // Ground shadow
      ctx.fillStyle = 'rgba(28, 14, 6, 0.28)';
      ctx.fillRect(x - 11, y - 2, 22, 5);
      // Wagging tail
      ctx.fillStyle = '#472514';
      ctx.fillRect(x + 6, y - 14 + tail, 6, 10);
      ctx.fillStyle = '#f28c28';
      ctx.fillRect(x + 7, y - 13 + tail, 4, 8);
      // Body + Cute Paws
      ctx.fillStyle = '#472514';
      ctx.fillRect(x - 9, y - 15 + breathe, 18, 14);
      ctx.fillStyle = '#f59836';
      ctx.fillRect(x - 7, y - 14 + breathe, 14, 11);
      // White paws
      ctx.fillStyle = '#fff5e0';
      ctx.fillRect(x - 6, y - 4, 4, 3);
      ctx.fillRect(x + 2, y - 4, 4, 3);
      // Cat Head + Pointed Pixel Ears!
      ctx.fillStyle = '#472514';
      ctx.fillRect(x - 8, y - 25 + breathe, 16, 11);
      ctx.fillRect(x - 8, y - 28 + breathe, 5, 4);
      ctx.fillRect(x + 3, y - 28 + breathe, 5, 4);
      ctx.fillStyle = '#f59836';
      ctx.fillRect(x - 7, y - 24 + breathe, 14, 9);
      ctx.fillRect(x - 7, y - 27 + breathe, 3, 3);
      ctx.fillRect(x + 4, y - 27 + breathe, 3, 3);
      // Eyes + pink nose
      ctx.fillStyle = '#24140e';
      ctx.fillRect(x - 4, y - 20 + breathe, 2, 3);
      ctx.fillRect(x + 2, y - 20 + breathe, 2, 3);
      ctx.fillStyle = '#f595a3';
      ctx.fillRect(x - 1, y - 17 + breathe, 2, 2);
    } else {
      const x = Math.round(npc.x);
      const idleBreath = Math.round(Math.sin(game.time * 2.8 + npc.x * 0.05) * 1);
      const y = Math.round(npc.y) + idleBreath;
      const topColor = npc.style === 'lurik' ? '#6b4f3a' : (npc.style === 'kebaya' ? '#a8365b' : '#292226');
      const cuffColor = npc.style === 'lurik' ? '#c4a47c' : '#f0c24b';

      // Ground drop shadow (anchored at npc.y)
      ctx.fillStyle = 'rgba(28, 14, 6, 0.3)';
      ctx.fillRect(x - 11, Math.round(npc.y) - 3, 22, 6);

      // Visible feet / selop shoes
      ctx.fillStyle = '#1f1412';
      ctx.fillRect(x - 6, Math.round(npc.y) - 4, 5, 4);
      ctx.fillRect(x + 1, Math.round(npc.y) - 4, 5, 4);

      // Left Arm (sleeve + cuff + visible skin hand!)
      ctx.fillStyle = '#261209';
      ctx.fillRect(x - 13, y - 26, 6, 15);
      ctx.fillStyle = topColor;
      ctx.fillRect(x - 12, y - 25, 4, 9);
      ctx.fillStyle = cuffColor;
      ctx.fillRect(x - 12, y - 17, 4, 2);
      ctx.fillStyle = '#f2be91';
      ctx.fillRect(x - 12, y - 15, 4, 4);

      // Right Arm — waves warmly when player approaches!
      if (isNear) {
        const waveShift = Math.round(Math.sin(game.time * 9 + npc.x) * 2.5);
        ctx.fillStyle = '#261209';
        ctx.fillRect(x + 7, y - 34 + waveShift, 6, 15);
        ctx.fillStyle = topColor;
        ctx.fillRect(x + 8, y - 29 + waveShift, 4, 9);
        ctx.fillStyle = cuffColor;
        ctx.fillRect(x + 8, y - 30 + waveShift, 4, 2);
        // Raised waving hand!
        ctx.fillStyle = '#f2be91';
        ctx.fillRect(x + 8, y - 34 + waveShift, 4, 4);
      } else {
        ctx.fillStyle = '#261209';
        ctx.fillRect(x + 7, y - 26, 6, 15);
        ctx.fillStyle = topColor;
        ctx.fillRect(x + 8, y - 25, 4, 9);
        ctx.fillStyle = cuffColor;
        ctx.fillRect(x + 8, y - 17, 4, 2);
        ctx.fillStyle = '#f2be91';
        ctx.fillRect(x + 8, y - 15, 4, 4);
      }

      // Torso + Batik Jarik
      ctx.fillStyle = '#261209';
      ctx.fillRect(x - 8, y - 28, 16, 25);
      ctx.fillStyle = topColor;
      ctx.fillRect(x - 7, y - 26, 14, 14);
      if (npc.style === 'lurik') {
        ctx.fillStyle = '#c4a47c';
        ctx.fillRect(x - 5, y - 26, 2, 14);
        ctx.fillRect(x + 1, y - 26, 2, 14);
      } else {
        ctx.fillStyle = '#f0c24b';
        ctx.fillRect(x - 1, y - 25, 2, 10);
      }
      ctx.fillStyle = '#8c4c22';
      ctx.fillRect(x - 7, y - 12, 14, 9);
      ctx.fillStyle = '#e8b642';
      ctx.fillRect(x - 4, y - 10, 3, 2);
      ctx.fillRect(x + 2, y - 7, 3, 2);

      // Head + Blangkon / Konde
      ctx.fillStyle = '#261209';
      ctx.fillRect(x - 9, y - 44, 18, 18);
      ctx.fillStyle = '#f2be91';
      ctx.fillRect(x - 7, y - 42, 14, 14);
      ctx.fillStyle = npc.style === 'kebaya' ? '#241614' : '#753d1c';
      ctx.fillRect(x - 8, y - 45, 16, 6);
      if (npc.style === 'kebaya') {
        // Golden hairpin on Ibu Konde
        ctx.fillStyle = '#f0c24b';
        ctx.fillRect(x + 5, y - 46, 4, 3);
      } else {
        ctx.fillStyle = '#e8b642';
        ctx.fillRect(x - 7, y - 43, 14, 2);
      }
      // Expressive eyes & rosy cheeks
      ctx.fillStyle = '#24140e';
      ctx.fillRect(x - 4, y - 36, 2, 3);
      ctx.fillRect(x + 2, y - 36, 2, 3);
      ctx.fillStyle = '#f595a3';
      ctx.fillRect(x - 6, y - 32, 2, 2);
      ctx.fillRect(x + 4, y - 32, 2, 2);
    }

    // Bouncing RPG speech "!" marker
    const bob = Math.sin(game.time * 4.5 + npc.x) * 3;
    const by = Math.round(npc.y - (npc.style === 'cat' ? 44 : 64) + bob);
    ctx.fillStyle = '#2c150a';
    ctx.fillRect(npc.x - 9, by, 18, 15);
    ctx.fillStyle = '#fff2be';
    ctx.fillRect(npc.x - 7, by + 2, 14, 11);
    ctx.fillStyle = '#a82820';
    ctx.font = 'bold 8px "Press Start 2P", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('!', npc.x, by + 11);
  }

  // =========================================================
  // GROUND, ROADS, TAMAN SARI POND & MINI-MAP RENDERER
  // =========================================================
  function drawWorldGround(ctx) {
    ensurePatterns(ctx);

    // 1. Lush Sunlit Javanese Tropical Grass across entire compound
    ctx.fillStyle = grassPattern || '#5c8f43';
    ctx.fillRect(0, 0, WORLD_W, WORLD_H);

    // 2. Perimeter Red-Brick Majapahit/Keraton Compound Walls
    ctx.fillStyle = '#4a1c12';
    ctx.fillRect(48, 56, WORLD_W - 96, 26);
    ctx.fillRect(48, WORLD_H - 72, WORLD_W - 96, 26);
    ctx.fillRect(48, 56, 26, WORLD_H - 102);
    ctx.fillRect(WORLD_W - 74, 56, 26, WORLD_H - 102);
    ctx.fillStyle = '#b5462b';
    ctx.fillRect(52, 60, WORLD_W - 104, 18);
    ctx.fillRect(52, WORLD_H - 68, WORLD_W - 104, 18);
    ctx.fillRect(52, 60, 18, WORLD_H - 110);
    ctx.fillRect(WORLD_W - 70, 60, 18, WORLD_H - 110);

    // 3. Carved Andesite Stone Keraton Avenues (Clean interconnected grid!)
    ctx.fillStyle = stonePattern || '#b8afa0';
    // Grand Central North-South Royal Axis (Gapura -> Alun-Alun -> Pendopo Tamu -> Pendopo Agung!)
    ctx.fillRect(846, 310, 108, 1110);
    // Horizontal Avenue 1 (South: Taman Sari <-> Gapura <-> Ndalam)
    ctx.fillRect(450, 1140, 920, 76);
    // Horizontal Avenue 2 (Mid: Bale Gamelan <-> Beringin Kembar <-> Sanggar Wayang)
    ctx.fillRect(380, 902, 1040, 76);
    // Horizontal Avenue 3 (North: Galeri Keraton <-> Pendopo Tamu <-> Angkringan)
    ctx.fillRect(410, 598, 980, 76);
    // Side Vertical Connector Paths
    ctx.fillRect(420, 598, 70, 590);
    ctx.fillRect(1310, 598, 70, 590);

    // 4. Ornate Batik Kawung Inlay Plazas at Key Intersections!
    ctx.fillStyle = batikPattern || '#d9c5a0';
    ctx.fillRect(780, 795, 240, 175); // Alun-Alun Beringin Plaza
    ctx.fillRect(790, 320, 220, 120); // Pendopo Agung Forecourt
    ctx.fillRect(820, 1275, 160, 130); // Gapura Entry Plaza

    // 5. Shimmering Animated TAMAN SARI Water Pond + Koi Fish + Wooden Teak Bridge!
    const px = 258, py = 1090, pw = 235, ph = 138;
    ctx.fillStyle = '#8c7e6c';
    ctx.fillRect(px - 6, py - 6, pw + 12, ph + 12);
    ctx.fillStyle = '#2e8ca3';
    ctx.fillRect(px, py, pw, ph);
    ctx.fillStyle = '#3da5bd';
    ctx.fillRect(px + 8, py + 8, pw - 16, ph - 16);
    // Animated shimmering water ripples
    const wave = Math.round(Math.sin(game.time * 2.5) * 4);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.fillRect(px + 28 + wave, py + 28, 28, 3);
    ctx.fillRect(px + 120 - wave, py + 62, 34, 3);
    ctx.fillRect(px + 54 + wave, py + 102, 26, 3);
    // Floating green lotus pads & pink blossoms
    [[px + 42, py + 48], [px + 158, py + 94], [px + 86, py + 88]].forEach(([lx, ly]) => {
      ctx.fillStyle = '#2d8a4b';
      ctx.fillRect(lx - 10, ly - 8, 20, 16);
      ctx.fillStyle = '#ff99ba';
      ctx.fillRect(lx - 4, ly - 5, 8, 6);
    });
    // Animated Swimming Orange Koi Fish!
    const koiX = px + 96 + Math.cos(game.time * 0.9) * 52;
    const koiY = py + 68 + Math.sin(game.time * 1.4) * 24;
    ctx.fillStyle = '#ff7b29';
    ctx.fillRect(Math.round(koiX - 6), Math.round(koiY - 3), 12, 6);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(Math.round(koiX - 2), Math.round(koiY - 2), 4, 4);

    // Arched Wooden Teak Bridge over eastern edge of Taman Sari Pond
    ctx.fillStyle = '#5e2c14';
    ctx.fillRect(468, 1138, 66, 80);
    ctx.fillStyle = '#9e5d2e';
    for (let by = 1142; by < 1214; by += 10) {
      ctx.fillRect(472, by, 58, 7);
    }

    // 6. Glowing Interactive Batik Quest Circles at all 10 Landmark Entrances!
    LANDMARKS.forEach((lm) => {
      const visited = game.visited.has(lm.id);
      const pulse = 22 + Math.sin(game.time * 4 + lm.id) * 3;
      ctx.strokeStyle = visited ? 'rgba(92, 212, 135, 0.85)' : 'rgba(240, 194, 75, 0.95)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(lm.padX, lm.padY, pulse, pulse * 0.62, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = visited ? 'rgba(42, 125, 79, 0.22)' : 'rgba(240, 194, 75, 0.26)';
      ctx.fill();
      // Floating crisp chapter badge pill right below quest pad
      ctx.fillStyle = 'rgba(44, 21, 10, 0.86)';
      ctx.fillRect(lm.padX - 48, lm.padY + 14, 96, 15);
      ctx.fillStyle = visited ? '#88f0ac' : '#f0c24b';
      ctx.font = 'bold 6.5px "Press Start 2P", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`${String(lm.id + 1).padStart(2, '0')} ${lm.short}`, lm.padX, lm.padY + 24);
    });

    // 7. Tap-to-Walk Glowing Waypoint Ring
    if (game.player.target) {
      const tr = 12 + Math.sin(game.time * 8) * 4;
      ctx.strokeStyle = '#fff0a8';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(game.player.target.x, game.player.target.y, tr, tr * 0.6, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 8. Collectible Melati Jasmine Blossoms
    MELATI_SPOTS.forEach((m, idx) => {
      if (m.collected) return;
      const bob = Math.sin(game.time * 4 + idx) * 2.5;
      ctx.fillStyle = 'rgba(255, 245, 190, 0.35)';
      ctx.fillRect(m.x - 8, m.y - 8 + bob, 16, 16);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(m.x - 5, m.y - 3 + bob, 10, 6);
      ctx.fillRect(m.x - 3, m.y - 5 + bob, 6, 10);
      ctx.fillStyle = '#f0c24b';
      ctx.fillRect(m.x - 2, m.y - 2 + bob, 4, 4);
    });
  }

  function drawMinimap() {
    if (!minimapCanvas) return;
    const mctx = minimapCanvas.getContext('2d');
    if (!mctx) return;
    const mw = minimapCanvas.width;
    const mh = minimapCanvas.height;
    const sx = mw / WORLD_W;
    const sy = mh / WORLD_H;

    mctx.fillStyle = '#476e35';
    mctx.fillRect(0, 0, mw, mh);
    // Roads
    mctx.fillStyle = '#b8afa0';
    mctx.fillRect(846 * sx, 310 * sy, 108 * sx, 1110 * sy);
    mctx.fillRect(450 * sx, 1140 * sy, 920 * sx, 76 * sy);
    mctx.fillRect(380 * sx, 902 * sy, 1040 * sx, 76 * sy);
    mctx.fillRect(410 * sx, 598 * sy, 980 * sx, 76 * sy);
    // Pond
    mctx.fillStyle = '#3da5bd';
    mctx.fillRect(258 * sx, 1090 * sy, 235 * sx, 138 * sy);
    // 10 Landmarks
    LANDMARKS.forEach((lm) => {
      mctx.fillStyle = game.visited.has(lm.id) ? '#5cd487' : '#f0c24b';
      mctx.fillRect(Math.round(lm.x * sx - 3), Math.round(lm.y * sy - 3), 6, 6);
    });
    // Live Pulsing Player Dot
    mctx.fillStyle = '#ffffff';
    mctx.fillRect(Math.round(game.player.x * sx - 3), Math.round(game.player.y * sy - 3), 6, 6);
    mctx.fillStyle = '#ff4757';
    mctx.fillRect(Math.round(game.player.x * sx - 2), Math.round(game.player.y * sy - 2), 4, 4);
  }

  function renderFrame() {
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.width / dpr;
    const h = canvas.height / dpr;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#3d5e30';
    ctx.fillRect(0, 0, w, h);

    // Camera transform centered smoothly on player
    const camLeft = Math.round(game.camera.x - w / 2);
    const camTop = Math.round(game.camera.y - h / 2);
    ctx.translate(-camLeft, -camTop);

    // 1. Ground, Keraton Roads, Batik Plazas, Taman Sari Pond & Quest Circles
    drawWorldGround(ctx);

    // 2. TRUE 2.5D/3D Y-SORTED DEPTH RENDERING (Buildings, Trees, NPCs, Player!)
    const renderables = [];
    LANDMARKS.forEach((lm) => {
      renderables.push({
        sortY: lm.type === 'gapura' ? lm.y + 8 : lm.y + 12,
        draw: () => {
          switch (lm.type) {
            case 'gapura': drawCandiBentar(ctx, lm); break;
            case 'tamansari': drawTamanSari(ctx, lm); break;
            case 'joglo': drawJogloHouse(ctx, lm, 'NDALAM'); break;
            case 'gamelan': drawBaleGamelan(ctx, lm); break;
            case 'beringin': drawBeringinKembar(ctx, lm); break;
            case 'wayang': drawSanggarWayang(ctx, lm); break;
            case 'galeri': drawJogloHouse(ctx, lm, 'GALERI'); break;
            case 'angkringan': drawAngkringanKado(ctx, lm); break;
            case 'tamu': drawJogloHouse(ctx, lm, 'RSVP'); break;
            case 'pelaminan': drawPendopoAgung(ctx, lm); break;
          }
        }
      });
    });

    TREES.forEach((tr) => renderables.push({ sortY: tr.y, draw: () => drawTreeProp(ctx, tr) }));
    NPCS.forEach((npc) => renderables.push({ sortY: npc.y, draw: () => drawNpc(ctx, npc) }));
    renderables.push({
      sortY: game.player.y,
      draw: () => drawJavaneseCharacter(ctx, game.player.x, game.player.y, game.player.character === 'bride', game.player.facing, game.player.walkCycle, Boolean(game.player.isMoving))
    });

    renderables.sort((a, b) => a.sortY - b.sortY);
    for (const r of renderables) r.draw();

    // 3. Drifting White Melati Petals, Particles, Popups & Royal Fireworks
    ambientPetals.forEach((p) => {
      const px = (p.x + Math.sin(game.time * 1.4 + p.phase) * 20 + game.time * 8) % WORLD_W;
      const py = (p.y + game.time * 12) % WORLD_H;
      ctx.fillStyle = 'rgba(255, 250, 232, 0.8)';
      ctx.fillRect(Math.round(px), Math.round(py), 4, 3);
    });

    for (const pt of game.particles) {
      ctx.globalAlpha = Math.max(0, pt.life);
      ctx.fillStyle = pt.color;
      ctx.fillRect(Math.round(pt.x), Math.round(pt.y), pt.size, pt.size);
    }
    for (const fw of game.fireworks) {
      ctx.globalAlpha = Math.max(0, fw.life);
      ctx.fillStyle = fw.color;
      ctx.fillRect(Math.round(fw.x), Math.round(fw.y), 5, 5);
    }
    ctx.globalAlpha = 1;

    ctx.font = 'bold 9px "Press Start 2P", monospace';
    ctx.textAlign = 'center';
    for (const pop of game.popups) {
      ctx.globalAlpha = Math.max(0, pop.life);
      ctx.fillStyle = '#2c150a';
      ctx.fillText(pop.text, Math.round(pop.x + 1), Math.round(pop.y + 1));
      ctx.fillStyle = '#f0c24b';
      ctx.fillText(pop.text, Math.round(pop.x), Math.round(pop.y));
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    drawMinimap();
  }

  // =========================================================
  // 60 FPS MAIN LOOP
  // =========================================================
  function resizeCanvas() {
    if (!canvas || !viewportEl) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = viewportEl.getBoundingClientRect();
    canvas.width = Math.max(1, Math.floor(rect.width * dpr));
    canvas.height = Math.max(1, Math.floor(rect.height * dpr));
  }

  let lastTs = performance.now();
  let fireworkCd = 0;

  function tick(ts) {
    const dt = Math.min(0.05, (ts - lastTs) / 1000);
    lastTs = ts;
    game.time += dt;

    if (game.started && !game.storyOpen) {
      const speed = 215;
      let dx = 0;
      let dy = 0;

      if (game.input.left) dx -= 1;
      if (game.input.right) dx += 1;
      if (game.input.up) dy -= 1;
      if (game.input.down) dy += 1;

      if (dx !== 0 || dy !== 0) {
        const len = Math.hypot(dx, dy);
        dx /= len; dy /= len;
        game.player.vx = dx * speed;
        game.player.vy = dy * speed;
      } else if (game.player.target) {
        const tx = game.player.target.x - game.player.x;
        const ty = game.player.target.y - game.player.y;
        const dist = Math.hypot(tx, ty);
        if (dist < 10) {
          const arrivedChap = game.player.target.chapter;
          game.player.target = null;
          game.player.vx = 0;
          game.player.vy = 0;
          if (arrivedChap !== null && arrivedChap !== undefined) {
            game.lastSteppedLandmark = arrivedChap;
            openChapter(arrivedChap);
            if (game.autoTour) {
              if (arrivedChap >= LANDMARKS.length - 1) setAutoTour(false);
              else game.autoPauseTimer = 2.6;
            }
          }
        } else {
          game.player.vx = (tx / dist) * speed;
          game.player.vy = (ty / dist) * speed;
        }
      } else {
        game.player.vx = 0;
        game.player.vy = 0;
      }

      // Apply movement with clean X/Y axis-separated solid sliding collision!
      const nextX = game.player.x + game.player.vx * dt;
      if (!isBlocked(nextX, game.player.y)) game.player.x = nextX;
      const nextY = game.player.y + game.player.vy * dt;
      if (!isBlocked(game.player.x, nextY)) game.player.y = nextY;

      if (Math.hypot(game.player.vx, game.player.vy) > 15) {
        game.player.isMoving = true;
        const prevCycle = game.player.walkCycle;
        game.player.walkCycle += dt * 13.5;
        if (Math.floor(prevCycle / Math.PI) !== Math.floor(game.player.walkCycle / Math.PI)) {
          game.particles.push({
            x: game.player.x + (Math.random() - 0.5) * 10,
            y: game.player.y + 1,
            vx: -game.player.vx * 0.08 + (Math.random() - 0.5) * 18,
            vy: -10 - Math.random() * 14,
            color: '#efe5ce',
            size: 4,
            life: 0.55
          });
        }
        if (Math.abs(game.player.vx) > Math.abs(game.player.vy)) {
          game.player.facing = game.player.vx > 0 ? 'right' : 'left';
        } else {
          game.player.facing = game.player.vy > 0 ? 'down' : 'up';
        }
      } else {
        game.player.isMoving = false;
      }

      // Collect Melati blossoms
      for (const m of MELATI_SPOTS) {
        if (!m.collected && Math.hypot(game.player.x - m.x, game.player.y - m.y) < 28) {
          m.collected = true;
          game.melati += 1;
          sfx.melati();
          spawnParticles(m.x, m.y, '#ffffff', 7);
          addPopup(m.x, m.y - 16, '+1 MELATI ✿');
          updateHud();
        }
      }

      // Detect nearby Landmark Quest Pad or NPC
      const nearLm = LANDMARKS.find((lm) => Math.hypot(game.player.x - lm.padX, game.player.y - lm.padY) < 42) || null;
      const nearNpc = NPCS.find((npc) => Math.hypot(game.player.x - npc.x, game.player.y - npc.y) < 52) || null;
      game.nearbyLandmark = nearLm;
      game.nearbyNpc = nearNpc;

      if (nearLm) {
        if (hudZone) hudZone.textContent = nearLm.short;
        // Auto-open chapter cleanly the first time stepping onto its glowing Batik quest pad!
        if (game.lastSteppedLandmark !== nearLm.id) {
          game.lastSteppedLandmark = nearLm.id;
          if (!game.visited.has(nearLm.id)) {
            openChapter(nearLm.id);
          }
        }
      } else {
        game.lastSteppedLandmark = -1;
      }

      // Context prompt pill
      if (interactPill && interactText) {
        if (nearLm) {
          interactText.textContent = `Ketuk BUKA · ${nearLm.name}`;
          interactPill.classList.add('is-visible');
        } else if (nearNpc) {
          interactText.textContent = `Ketuk SAPA · ${nearNpc.name}`;
          interactPill.classList.add('is-visible');
        } else {
          interactPill.classList.remove('is-visible');
        }
      }
    } else {
      game.player.isMoving = false;
      if (game.started && game.autoTour && game.storyOpen) {
        game.autoPauseTimer -= dt;
        if (game.autoPauseTimer <= 0) {
          closeStory();
          const nextIdx = game.activeChapter + 1;
          if (nextIdx < LANDMARKS.length) {
            game.autoNextIdx = nextIdx;
            game.player.target = { x: LANDMARKS[nextIdx].padX, y: LANDMARKS[nextIdx].padY, chapter: nextIdx };
          } else {
            setAutoTour(false);
          }
        }
      }
    }

    // Smooth RPG Camera follow clamped to world bounds
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const viewW = canvas ? canvas.width / dpr : window.innerWidth;
    const viewH = canvas ? canvas.height / dpr : window.innerHeight;
    const minCamX = Math.min(WORLD_W / 2, viewW / 2);
    const maxCamX = Math.max(WORLD_W / 2, WORLD_W - viewW / 2);
    const minCamY = Math.min(WORLD_H / 2, viewH / 2);
    const maxCamY = Math.max(WORLD_H / 2, WORLD_H - viewH / 2);
    const targetCamX = Math.max(minCamX, Math.min(maxCamX, game.player.x));
    const targetCamY = Math.max(minCamY, Math.min(maxCamY, game.player.y - 24));
    game.camera.x += (targetCamX - game.camera.x) * Math.min(1, dt * 7);
    game.camera.y += (targetCamY - game.camera.y) * Math.min(1, dt * 7);

    // Update particles, popups & Pelaminan fireworks
    for (let i = game.particles.length - 1; i >= 0; i -= 1) {
      const pt = game.particles[i];
      pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.life -= dt * 1.6;
      if (pt.life <= 0) game.particles.splice(i, 1);
    }
    for (let i = game.popups.length - 1; i >= 0; i -= 1) {
      const pop = game.popups[i];
      pop.y -= 28 * dt; pop.life -= dt * 1.1;
      if (pop.life <= 0) game.popups.splice(i, 1);
    }
    for (let i = game.fireworks.length - 1; i >= 0; i -= 1) {
      const fw = game.fireworks[i];
      fw.x += fw.vx * dt; fw.y += fw.vy * dt; fw.vy += 38 * dt; fw.life -= dt * 0.9;
      if (fw.life <= 0) game.fireworks.splice(i, 1);
    }
    if (game.celebrating) {
      fireworkCd -= dt;
      if (fireworkCd <= 0) {
        spawnFirework(740 + Math.random() * 320, 120 + Math.random() * 140);
        fireworkCd = 0.9 + Math.random() * 0.6;
      }
    }

    renderFrame();
    requestAnimationFrame(tick);
  }

  function openInvitation() {
    cover?.classList.add('is-opened');
    document.body.classList.remove('kj-locked');
    game.started = true;
    setMusicState(true);
    sfx.open();
    resizeCanvas();
    openChapter(0, { silent: true });
    showToast('Ketuk × JALAN lalu jelajahi 10 Pendopo Keraton Jawa dengan D-Pad atau ketuk peta!', 4200);
  }

  openBtn?.addEventListener('click', openInvitation);
  window.addEventListener('resize', resizeCanvas);
  resizeCanvas();
  updateHud();
  requestAnimationFrame(tick);
})();
