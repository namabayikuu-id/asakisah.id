(() => {
  const TEMPLATE_SLUG = 'game-3d-kampung-betawi';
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
  const SLENDRO_SARON = [587.33,659.25,783.99,880,783.99,659.25,587.33,0,783.99,880,987.77,880,783.99,659.25,587.33,0,880,987.77,1174.66,987.77,880,783.99,659.25,0,783.99,659.25,587.33,493.88,587.33,0,783.99,0];
  const SLENDRO_KENONG = [293.66,0,0,0,220,0,0,0,329.63,0,0,0,246.94,0,0,0,392,0,0,0,293.66,0,0,0,220,0,0,0,146.83,0,0,0];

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
    showToast(soundEnabled ? 'Alunan Gambang Kromong Betawi Aktif!' : 'Audio Dijeda');
  });

  // Countdown
  const countdownEl = document.querySelector('[data-countdown-date]');
  const targetTime = new Date(countdownEl?.getAttribute('data-countdown-date') || '2030-09-22T09:00:00+07:00').getTime();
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
    "guest_name": "Bang Jali & Mpok Nuri",
    "attendance": "hadir",
    "guest_count": 2,
    "message": "Selamat ye Abang Raka & None Alya! Moga langgeng terus kayak Roti Buaya!"
  },
  {
    "guest_name": "Rina & Fadli (Kemang)",
    "attendance": "hadir",
    "guest_count": 2,
    "message": "Cakep bener undangan Game 3D Kampung Betawi-nya, lengkap ada Ondel-Ondel & Setu Babakan!"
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
  {
    "id": 0,
    "type": "gapura",
    "name": "Gapura Ondel-Ondel",
    "short": "GAPURA",
    "x": 900,
    "y": 1290,
    "padX": 900,
    "padY": 1356,
    "solid": null
  },
  {
    "id": 1,
    "type": "tamansari",
    "name": "Setu Babakan",
    "short": "SETU BABAKAN",
    "x": 450,
    "y": 1120,
    "padX": 540,
    "padY": 1175,
    "solid": {
      "x": 350,
      "y": 1055,
      "w": 170,
      "h": 95
    }
  },
  {
    "id": 2,
    "type": "joglo",
    "name": "Rumah Kebaya Mempelai",
    "short": "RUMAH KEBAYA",
    "x": 1340,
    "y": 1120,
    "padX": 1340,
    "padY": 1215,
    "solid": {
      "x": 1246,
      "y": 1040,
      "w": 188,
      "h": 120
    }
  },
  {
    "id": 3,
    "type": "gamelan",
    "name": "Panggung Gambang Kromong",
    "short": "GAMBANG",
    "x": 420,
    "y": 845,
    "padX": 420,
    "padY": 940,
    "solid": {
      "x": 325,
      "y": 775,
      "w": 190,
      "h": 115
    }
  },
  {
    "id": 4,
    "type": "beringin",
    "name": "Lapangan Kembang Kelapa",
    "short": "KEMBANG KELAPA",
    "x": 900,
    "y": 845,
    "padX": 900,
    "padY": 942,
    "solid": {
      "x": 808,
      "y": 810,
      "w": 184,
      "h": 64
    }
  },
  {
    "id": 5,
    "type": "wayang",
    "name": "Sanggar Palang Pintu",
    "short": "PALANG PINTU",
    "x": 1380,
    "y": 845,
    "padX": 1380,
    "padY": 940,
    "solid": {
      "x": 1290,
      "y": 775,
      "w": 180,
      "h": 115
    }
  },
  {
    "id": 6,
    "type": "galeri",
    "name": "Galeri Batavia",
    "short": "GALERI",
    "x": 450,
    "y": 540,
    "padX": 450,
    "padY": 635,
    "solid": {
      "x": 356,
      "y": 465,
      "w": 188,
      "h": 115
    }
  },
  {
    "id": 7,
    "type": "angkringan",
    "name": "Warung Kerak Telor & Kado",
    "short": "KERAK TELOR",
    "x": 1350,
    "y": 540,
    "padX": 1350,
    "padY": 635,
    "solid": {
      "x": 1260,
      "y": 472,
      "w": 180,
      "h": 108
    }
  },
  {
    "id": 8,
    "type": "tamu",
    "name": "Bale Tamu & RSVP",
    "short": "BALE TAMU",
    "x": 900,
    "y": 545,
    "padX": 900,
    "padY": 635,
    "solid": {
      "x": 816,
      "y": 478,
      "w": 168,
      "h": 104
    }
  },
  {
    "id": 9,
    "type": "pelaminan",
    "name": "Pelaminan Puade Betawi",
    "short": "PUADE",
    "x": 900,
    "y": 245,
    "padX": 900,
    "padY": 368,
    "solid": {
      "x": 750,
      "y": 155,
      "w": 300,
      "h": 155
    }
  }
];

  // Friendly Javanese Cultural NPCs across the Keraton
  const NPCS = [
  {
    "name": "BABEH BETAWI",
    "x": 822,
    "y": 1320,
    "style": "lurik",
    "prop": "golok",
    "dialogue": "BABEH BETAWI: \"Assalamu’alaikum! Nyok jalan ke dalam, ada 10 pos budaya Betawi nungguin!\""
  },
  {
    "name": "PANJAK GAMBANG",
    "x": 538,
    "y": 892,
    "style": "beskap",
    "prop": "mallet",
    "dialogue": "PANJAK GAMBANG: \"Irama Gambang Kromong siap ngiringin Abang Raka & None Alya!\""
  },
  {
    "name": "JAWARA SILAT",
    "x": 1265,
    "y": 892,
    "style": "lurik",
    "prop": "golok",
    "dialogue": "JAWARA SILAT: \"Sebelum ketemu mempelai, mampir dulu ke Sanggar Palang Pintu!\""
  },
  {
    "name": "MPOK KERAK TELOR",
    "x": 1245,
    "y": 605,
    "style": "kebaya",
    "prop": "pot",
    "dialogue": "MPOK KERAK TELOR: \"Kerak telor anget sama Bir Pletok seger siap, monggo mampir!\""
  },
  {
    "name": "KUCING KAMPUNG",
    "x": 970,
    "y": 905,
    "style": "cat",
    "prop": "none",
    "dialogue": "KUCING KAMPUNG: \"Meong~ ✿ (Selamat menempuh hidup baru Abang Raka & None Alya!)\""
  },
  {
    "name": "PENGANTIN",
    "x": 900,
    "y": 318,
    "style": "partner",
    "prop": "none",
    "dialogue": "PASANGAN: \"Makasih banyak udah dateng ke Pelaminan Puade kami! ♥\""
  }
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
  // PRE-RENDERED LUSH 64x64 PIXEL TERRAIN & 16-BIT SPRITE ATLAS
  // =========================================================
  const TEX = 64;
  function createTileCanvas(drawFn, size = TEX) {
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const g = c.getContext('2d');
    g.imageSmoothingEnabled = false;
    drawFn(g, size);
    return c;
  }

  // Lush seamless 128x128 sunlit Javanese tropical meadow grass (zero grid repetition!)
  const grassTile = createTileCanvas((g, s) => {
    g.fillStyle = '#4e8a41';
    g.fillRect(0, 0, s, s);
    // Organic scattered subtle grass tone blades (pseudo-random deterministic scatter)
    for (let i = 0; i < 64; i += 1) {
      const gx = (i * 37 + 11) % (s - 6);
      const gy = (i * 53 + 7) % (s - 6);
      g.fillStyle = i % 3 === 0 ? '#5b994a' : (i % 3 === 1 ? '#457e39' : '#68a852');
      g.fillRect(gx, gy, 4, 2);
      g.fillRect(gx + 2, gy + 2, 3, 2);
    }
    // Delicate small grass tufts
    g.fillStyle = '#74b85a';
    [[12, 18], [58, 12], [104, 26], [34, 62], [86, 54], [20, 102], [74, 96], [114, 110]].forEach(([tx, ty]) => {
      g.fillRect(tx, ty, 2, 4);
      g.fillRect(tx + 3, ty + 1, 2, 3);
      g.fillRect(tx - 2, ty + 2, 2, 2);
    });
    // Subtle dark-moss specks
    g.fillStyle = '#3b6e32';
    [[26, 36], [78, 22], [116, 48], [46, 86], [96, 82], [10, 116]].forEach(([tx, ty]) => {
      g.fillRect(tx, ty, 3, 2);
    });
    // Tiny scattered Javanese meadow melati & marigold wildflower dots
    g.fillStyle = '#f8f2d8';
    [[18, 44], [92, 16], [64, 108]].forEach(([fx, fy]) => {
      g.fillRect(fx, fy, 2, 2);
      g.fillStyle = '#f2cf66';
      g.fillRect(fx + 1, fy + 1, 1, 1);
      g.fillStyle = '#f8f2d8';
    });
  }, 128);

  // Weathered carved Javanese andesite flagstones with warm sandstone bevels & mossy seams
  const stoneTile = createTileCanvas((g, s) => {
    g.fillStyle = '#7c7366';
    g.fillRect(0, 0, s, s);
    const slabs = [
      [1, 1, 30, 14, '#c7beae'], [33, 1, 30, 14, '#b8afa0'],
      [1, 17, 14, 14, '#b5ac9d'], [17, 17, 30, 14, '#cfc6b6'], [49, 17, 14, 14, '#bfb6a6'],
      [1, 33, 30, 14, '#c4bba9'], [33, 33, 30, 14, '#cbc2b2'],
      [1, 49, 20, 14, '#b8afa0'], [23, 49, 24, 14, '#c9c0b0'], [49, 49, 14, 14, '#b4ab9c']
    ];
    slabs.forEach(([x, y, w, h, col]) => {
      g.fillStyle = col;
      g.fillRect(x, y, w, h);
      // Warm sunlit top-left stone bevel
      g.fillStyle = 'rgba(255, 248, 232, 0.32)';
      g.fillRect(x, y, w, 2);
      g.fillRect(x, y, 2, h);
      // Soft recessed bottom-right bevel
      g.fillStyle = 'rgba(64, 54, 42, 0.24)';
      g.fillRect(x, y + h - 2, w, 2);
      g.fillRect(x + w - 2, y, 2, h);
    });
    // Subtle moss flecks in flagstone joints
    g.fillStyle = '#5a8745';
    g.fillRect(31, 14, 3, 3);
    g.fillRect(15, 31, 2, 3);
    g.fillRect(47, 47, 3, 2);
  });

  // Ornate Royal Keraton Sogan Batik Kawung inlaid courtyard tiles
  const batikPlazaTile = createTileCanvas((g, s) => {
    g.fillStyle = '#d8c39e';
    g.fillRect(0, 0, s, s);
    // Warm sandstone tile grid bevels
    for (let oy = 0; oy < s; oy += 32) {
      for (let ox = 0; ox < s; ox += 32) {
        g.fillStyle = ((ox + oy) / 32) % 2 === 0 ? '#dec9a4' : '#d2bc96';
        g.fillRect(ox + 1, oy + 1, 30, 30);
        g.fillStyle = '#a37b46';
        g.fillRect(ox, oy, 32, 1); g.fillRect(ox, oy, 1, 32);
        g.fillStyle = 'rgba(255, 246, 224, 0.45)';
        g.fillRect(ox + 1, oy + 1, 30, 1); g.fillRect(ox + 1, oy + 1, 1, 30);
        // Authentic 4-petal Javanese Batik Kawung medallion
        g.fillStyle = '#1c6b54';
        g.fillRect(ox + 13, oy + 5, 6, 7);
        g.fillRect(ox + 13, oy + 20, 6, 7);
        g.fillRect(ox + 5, oy + 13, 7, 6);
        g.fillRect(ox + 20, oy + 13, 7, 6);
        g.fillStyle = '#b82a20';
        g.fillRect(ox + 14, oy + 6, 4, 5);
        g.fillRect(ox + 14, oy + 21, 4, 5);
        g.fillRect(ox + 6, oy + 14, 5, 4);
        g.fillRect(ox + 21, oy + 14, 5, 4);
        // Gleaming gold center diamond
        g.fillStyle = '#f2c54c';
        g.fillRect(ox + 14, oy + 14, 4, 4);
        g.fillStyle = '#fff3b8';
        g.fillRect(ox + 15, oy + 15, 2, 2);
      }
    }
  });

  // Preload 9 Studio-Grade 16-Bit Transparent Javanese Keraton Architecture & Tree Sprites
  const SPRITE_VER = '20261229-01';
  const SPRITES = {};
  [
    ['pendopo', 'assets/sp-pelaminan.webp'],
    ['gapura', 'assets/sp-gapura.webp'],
    ['joglo', 'assets/sp-rumah.webp'],
    ['gamelan', 'assets/sp-musik.webp'],
    ['wayang', 'assets/sp-sanggar.webp'],
    ['angkringan', 'assets/sp-warung.webp'],
    ['tamansari', 'assets/sp-taman.webp'],
    ['beringin', 'assets/sp-pohon1.webp'],
    ['kamboja', 'assets/sp-pohon2.webp']
  ].forEach(([key, src]) => {
    const img = new Image();
    img.decoding = 'async';
    img.src = `${src}?v=${SPRITE_VER}`;
    SPRITES[key] = img;
  });

  function drawSpriteAnchored(ctx, key, cx, bottomY, drawW, offsetX = 0) {
    const img = SPRITES[key];
    if (!img || !img.complete || !img.naturalWidth) return false;
    const drawH = Math.round(drawW * (img.naturalHeight / img.naturalWidth));
    const prevSmooth = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = true;
    if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, Math.round(cx - drawW / 2 + offsetX), Math.round(bottomY - drawH), drawW, drawH);
    ctx.imageSmoothingEnabled = prevSmooth;
    return true;
  }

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

  function closeStory({ manualInterrupt = false } = {}) {
    const wasOpen = game.storyOpen;
    game.storyOpen = false;
    storyOverlay?.classList.remove('is-open');
    // When Auto Tour reached a landmark, wait until the user closes the card, then walk to the next pos!
    if (wasOpen && !manualInterrupt && game.autoTour && game.autoWaitingClose) {
      game.autoWaitingClose = false;
      const nextUnvisited = LANDMARKS.findIndex((lm) => !game.visited.has(lm.id));
      const nextIdx = nextUnvisited >= 0 ? nextUnvisited : (game.activeChapter + 1);
      if (nextIdx >= 0 && nextIdx < LANDMARKS.length) {
        game.autoNextIdx = nextIdx;
        navigateTo(LANDMARKS[nextIdx].padX, LANDMARKS[nextIdx].padY, nextIdx);
        showToast(`Tur Otomatis menuju ${LANDMARKS[nextIdx].name}...`, 2600);
      } else {
        setAutoTour(false);
        showToast('Seluruh 10 Pendopo Keraton telah dikunjungi! ♥', 3600);
      }
    }
  }

  function toggleMap(force) {
    if (!mapDrawer) return;
    const next = typeof force === 'boolean' ? force : !mapDrawer.classList.contains('is-open');
    mapDrawer.classList.toggle('is-open', next);
    ctrlMap?.setAttribute('aria-expanded', String(next));
  }

  function setAutoTour(on) {
    game.autoTour = Boolean(on);
    game.autoWaitingClose = false;
    if (game.autoTour) {
      closeStory({ manualInterrupt: true });
      const nextUnvisited = LANDMARKS.findIndex((lm) => !game.visited.has(lm.id));
      game.autoNextIdx = nextUnvisited >= 0 ? nextUnvisited : ((game.activeChapter + 1) % LANDMARKS.length);
      navigateTo(LANDMARKS[game.autoNextIdx].padX, LANDMARKS[game.autoNextIdx].padY, game.autoNextIdx);
      showToast(`Tur Otomatis menuju ${LANDMARKS[game.autoNextIdx].name}!`, 2600);
    } else {
      game.player.target = null;
      game.player.path = [];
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
    closeStory({ manualInterrupt: true });
    navigateTo(lm.padX, lm.padY, lm.id);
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
    // Prefer nearest UNVISITED landmark (or nearest landmark overall) using obstacle-avoiding A* pathfinding!
    const unvisited = LANDMARKS.filter((lm) => !game.visited.has(lm.id));
    const pool = unvisited.length ? unvisited : LANDMARKS;
    let best = pool[0];
    let bestDist = Infinity;
    for (const lm of pool) {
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
    showToast(game.player.character === 'groom' ? 'Karakter: Abang Raka (Sadariah & Peci)' : 'Karakter: None Alya (Siangko & Kebaya Encim)');
  });

  replayBtn?.addEventListener('click', () => {
    setAutoTour(false);
    closeStory();
    game.player.x = 900;
    game.player.y = 1365;
    game.player.facing = 'up';
    game.lastSteppedLandmark = 0;
    showToast('Kembali ke Gapura Ondel-Ondel! Nyok jalan lagi!');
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
    showToast('Makasih banyak! Doa restu & RSVP Anda telah tercatat.');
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
      setAutoTour(false);
      if (game.storyOpen) closeStory({ manualInterrupt: true });
      game.player.target = null;
      game.player.path = [];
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

  // Tap/Click directly on the 3D Keraton world to walk there via A* pathfinding!
  canvas?.addEventListener('pointerdown', (e) => {
    if (!game.started || game.storyOpen) return;
    const rect = canvas.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const clickY = e.clientY - rect.top;
    const wx = Math.max(108, Math.min(WORLD_W - 108, clickX + game.camera.x - rect.width / 2));
    const wy = Math.max(126, Math.min(WORLD_H - 102, clickY + game.camera.y - rect.height / 2));
    setAutoTour(false);
    toggleMap(false);
    // Check if tapped directly on a landmark
    const tappedLm = LANDMARKS.find((lm) => Math.hypot(wx - lm.x, wy - lm.y) < 95 || Math.hypot(wx - lm.padX, wy - lm.padY) < 55);
    if (tappedLm) {
      navigateTo(tappedLm.padX, tappedLm.padY, tappedLm.id);
    } else {
      navigateTo(wx, wy, null);
    }
    spawnParticles(wx, wy, '#f0c24b', 6);
  });

  // Keyboard 4-Way Movement (WASD / Arrows + Space/E/Escape)
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Shift') game.shiftHeld = true;
    if (!game.started) return;
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
    if (e.key === 'Escape') { closeStory(); toggleMap(false); return; }
    if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') { e.preventDefault(); setAutoTour(false); if (game.storyOpen) closeStory({ manualInterrupt: true }); game.player.target = null; game.player.path = []; game.input.up = true; }
    if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') { e.preventDefault(); setAutoTour(false); if (game.storyOpen) closeStory({ manualInterrupt: true }); game.player.target = null; game.player.path = []; game.input.down = true; }
    if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') { e.preventDefault(); setAutoTour(false); if (game.storyOpen) closeStory({ manualInterrupt: true }); game.player.target = null; game.player.path = []; game.input.left = true; }
    if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') { e.preventDefault(); setAutoTour(false); if (game.storyOpen) closeStory({ manualInterrupt: true }); game.player.target = null; game.player.path = []; game.input.right = true; }
    if (e.key === ' ' || e.key === 'e' || e.key === 'E' || e.key === 'Enter') {
      if (!game.storyOpen) { e.preventDefault(); triggerInteract(); }
    }
  });
  window.addEventListener('keyup', (e) => {
    if (e.key === 'Shift') game.shiftHeld = false;
    if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') game.input.up = false;
    if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') game.input.down = false;
    if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') game.input.left = false;
    if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') game.input.right = false;
  });

  // Sprint Toggle, Web Share / Copy Link & Native .ics Calendar Download
  const sprintToggleBtn = document.getElementById('sprint-toggle');
  const sprintToggleLabel = document.getElementById('sprint-toggle-label');
  const shareToggleBtn = document.getElementById('share-toggle');

  sprintToggleBtn?.addEventListener('click', () => {
    game.sprint = !game.sprint;
    sprintToggleBtn.classList.toggle('is-active', game.sprint);
    sprintToggleBtn.setAttribute('aria-pressed', String(game.sprint));
    if (sprintToggleLabel) sprintToggleLabel.textContent = game.sprint ? '2×' : '1×';
    sfx.open();
    showToast(game.sprint ? 'Mode Lari Cepat (2×) Aktif!' : 'Mode Jalan Santai (1×) Aktif.', 2000);
  });

  shareToggleBtn?.addEventListener('click', async () => {
    const shareTitle = document.title || 'Undangan Pernikahan Digital';
    const coupleText = document.querySelector('#sampul h1')?.textContent?.trim() || shareTitle;
    const shareData = {
      title: shareTitle,
      text: `Yuk jelajahi undangan pernikahan 3D interaktif ${coupleText}!`,
      url: window.location.href
    };
    try {
      if (navigator.share) {
        await navigator.share(shareData);
        return;
      }
    } catch (err) {
      if (err && err.name === 'AbortError') return;
    }
    try {
      await navigator.clipboard.writeText(window.location.href);
      sfx.melati();
      showToast('Link undangan berhasil disalin! Siap dibagikan ke WhatsApp.', 2800);
    } catch {
      showToast('Salin link dari address bar browser untuk dibagikan.', 2800);
    }
  });

  document.querySelectorAll('#acara .kj-event-box').forEach((box, idx) => {
    const gcalLink = box.querySelector('a[href*="calendar.google.com"]');
    if (!gcalLink || box.querySelector('[data-download-ics]')) return;
    const icsBtn = document.createElement('button');
    icsBtn.type = 'button';
    icsBtn.className = 'kj-btn-secondary';
    icsBtn.dataset.downloadIcs = String(idx);
    icsBtn.textContent = 'Unduh .ics';
    icsBtn.style.marginLeft = '6px';
    icsBtn.addEventListener('click', () => {
      let start = '20300922T013000Z';
      let end = '20300922T033000Z';
      let summary = box.querySelector('h3')?.textContent?.trim() || document.title;
      let locationText = box.querySelector('.kj-event-place')?.textContent?.trim() || '';
      try {
        const u = new URL(gcalLink.href);
        const dates = (u.searchParams.get('dates') || '').split('/');
        if (dates.length === 2 && dates[0] && dates[1]) {
          start = dates[0];
          end = dates[1];
        }
        if (u.searchParams.get('text')) summary = u.searchParams.get('text');
        if (u.searchParams.get('location') && !locationText) locationText = u.searchParams.get('location');
      } catch {}
      const escIcs = (s) => String(s || '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n');
      const icsContent = [
        'BEGIN:VCALENDAR',
        'VERSION:2.0',
        'PRODID:-//Asakisah.id//Game 3D Invitation//ID',
        'BEGIN:VEVENT',
        `UID:asakisah-g3d-${idx}-${Date.now()}@asakisah.id`,
        `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`,
        `DTSTART:${start}`,
        `DTEND:${end}`,
        `SUMMARY:${escIcs(summary)}`,
        `LOCATION:${escIcs(locationText)}`,
        `URL:${escIcs(window.location.href)}`,
        'END:VEVENT',
        'END:VCALENDAR'
      ].join('\r\n');
      const blob = new Blob([icsContent], { type: 'text/calendar;charset=utf-8' });
      const dlUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = dlUrl;
      a.download = `${summary.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'undangan'}.ics`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(dlUrl), 1500);
      sfx.melati();
      showToast('File kalender (.ics) berhasil diunduh!', 2600);
    });
    gcalLink.insertAdjacentElement('afterend', icsBtn);
  });

  // =========================================================
  // PARTICLES, COLLISION & A* BUILDING-AVOIDANCE PATHFINDER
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

  // Solid collision boxes (buildings + Taman Sari pond + Candi Bentar left/right towers)
  const COLLIDERS = [
    ...LANDMARKS.filter((lm) => lm.solid).map((lm) => lm.solid),
    // Taman Sari Pond water barrier (leaving wooden bridge open at x=470..535)
    { x: 260, y: 1095, w: 195, h: 125 },
    // Candi Bentar Left & Right brick gate towers (leaving wide center stone stairway x=854..946 open!)
    { x: 760, y: 1205, w: 94, h: 98 },
    { x: 946, y: 1205, w: 94, h: 98 }
  ];

  function isBlocked(px, py, radius = 14) {
    if (px < 104 || px > WORLD_W - 104 || py < 120 || py > WORLD_H - 96) return true;
    for (const b of COLLIDERS) {
      if (px + radius > b.x && px - radius < b.x + b.w && py + radius > b.y && py - radius < b.y + b.h) return true;
    }
    return false;
  }

  // Precomputed 20px A* Navigation Grid (90 x 76 cells, <1.2ms per query!)
  const NAV_CELL = 20;
  const NAV_COLS = Math.ceil(WORLD_W / NAV_CELL);
  const NAV_ROWS = Math.ceil(WORLD_H / NAV_CELL);
  const ROAD_RECTS = [
    [846, 310, 108, 1110],
    [450, 1140, 920, 76],
    [380, 902, 1040, 76],
    [410, 598, 980, 76],
    [420, 598, 70, 590],
    [1310, 598, 70, 590],
    [776, 792, 248, 180],
    [786, 316, 228, 126],
    [818, 1272, 164, 134]
  ];
  const NAV_BLOCKED = new Uint8Array(NAV_COLS * NAV_ROWS);
  const NAV_COST = new Float32Array(NAV_COLS * NAV_ROWS);

  for (let row = 0; row < NAV_ROWS; row += 1) {
    for (let col = 0; col < NAV_COLS; col += 1) {
      const wx = col * NAV_CELL + NAV_CELL * 0.5;
      const wy = row * NAV_CELL + NAV_CELL * 0.5;
      const idx = row * NAV_COLS + col;
      // Use generous 20px clearance so A* paths never graze building corners
      NAV_BLOCKED[idx] = isBlocked(wx, wy, 20) ? 1 : 0;
      let onRoad = false;
      for (const [rx, ry, rw, rh] of ROAD_RECTS) {
        if (wx >= rx && wx <= rx + rw && wy >= ry && wy <= ry + rh) { onRoad = true; break; }
      }
      NAV_COST[idx] = onRoad ? 1.0 : 1.42;
    }
  }

  function findNearestWalkableCell(col, row) {
    const c0 = Math.max(0, Math.min(NAV_COLS - 1, col));
    const r0 = Math.max(0, Math.min(NAV_ROWS - 1, row));
    if (!NAV_BLOCKED[r0 * NAV_COLS + c0]) return [c0, r0];
    for (let rad = 1; rad <= 8; rad += 1) {
      let best = null;
      let bestD = Infinity;
      for (let dr = -rad; dr <= rad; dr += 1) {
        for (let dc = -rad; dc <= rad; dc += 1) {
          const nc = c0 + dc;
          const nr = r0 + dr;
          if (nc < 0 || nc >= NAV_COLS || nr < 0 || nr >= NAV_ROWS) continue;
          if (!NAV_BLOCKED[nr * NAV_COLS + nc]) {
            const d = dc * dc + dr * dr;
            if (d < bestD) { bestD = d; best = [nc, nr]; }
          }
        }
      }
      if (best) return best;
    }
    return [c0, r0];
  }

  function hasClearLine(x1, y1, x2, y2) {
    const dist = Math.hypot(x2 - x1, y2 - y1);
    const steps = Math.max(2, Math.ceil(dist / 10));
    for (let i = 1; i < steps; i += 1) {
      const t = i / steps;
      if (isBlocked(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, 18)) return false;
    }
    return true;
  }

  function findPath(sx, sy, gx, gy) {
    const [sc, sr] = findNearestWalkableCell(Math.floor(sx / NAV_CELL), Math.floor(sy / NAV_CELL));
    const [gc, gr] = findNearestWalkableCell(Math.floor(gx / NAV_CELL), Math.floor(gy / NAV_CELL));
    const startIdx = sr * NAV_COLS + sc;
    const goalIdx = gr * NAV_COLS + gc;

    if (startIdx === goalIdx) return [{ x: gx, y: gy }];

    const total = NAV_COLS * NAV_ROWS;
    const gScore = new Float32Array(total).fill(1e9);
    const fScore = new Float32Array(total).fill(1e9);
    const cameFrom = new Int32Array(total).fill(-1);
    const closed = new Uint8Array(total);
    const inOpen = new Uint8Array(total);

    // Lightweight binary min-heap for ultra-fast A*
    const heap = [];
    const pushHeap = (idx, f) => {
      heap.push(idx);
      let i = heap.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (fScore[heap[p]] <= f) break;
        const tmp = heap[p]; heap[p] = heap[i]; heap[i] = tmp;
        i = p;
      }
    };
    const popHeap = () => {
      const top = heap[0];
      const last = heap.pop();
      if (heap.length > 0) {
        heap[0] = last;
        let i = 0;
        const n = heap.length;
        while (true) {
          let smallest = i;
          const l = (i << 1) + 1;
          const r = l + 1;
          if (l < n && fScore[heap[l]] < fScore[heap[smallest]]) smallest = l;
          if (r < n && fScore[heap[r]] < fScore[heap[smallest]]) smallest = r;
          if (smallest === i) break;
          const tmp = heap[i]; heap[i] = heap[smallest]; heap[smallest] = tmp;
          i = smallest;
        }
      }
      return top;
    };

    gScore[startIdx] = 0;
    fScore[startIdx] = Math.hypot(gc - sc, gr - sr);
    pushHeap(startIdx, fScore[startIdx]);
    inOpen[startIdx] = 1;

    const dirs = [
      [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
      [1, 1, 1.414], [-1, 1, 1.414], [1, -1, 1.414], [-1, -1, 1.414]
    ];

    let found = false;
    while (heap.length > 0) {
      const cur = popHeap();
      if (cur === goalIdx) { found = true; break; }
      if (closed[cur]) continue;
      closed[cur] = 1;

      const cc = cur % NAV_COLS;
      const cr = Math.floor(cur / NAV_COLS);

      for (const [dc, dr, baseStep] of dirs) {
        const nc = cc + dc;
        const nr = cr + dr;
        if (nc < 0 || nc >= NAV_COLS || nr < 0 || nr >= NAV_ROWS) continue;
        const nIdx = nr * NAV_COLS + nc;
        if (closed[nIdx] || NAV_BLOCKED[nIdx]) continue;
        // Prevent diagonal corner cutting through solid walls!
        if (dc !== 0 && dr !== 0) {
          if (NAV_BLOCKED[cr * NAV_COLS + nc] || NAV_BLOCKED[nr * NAV_COLS + cc]) continue;
        }
        const tentativeG = gScore[cur] + baseStep * NAV_COST[nIdx];
        if (tentativeG < gScore[nIdx]) {
          cameFrom[nIdx] = cur;
          gScore[nIdx] = tentativeG;
          fScore[nIdx] = tentativeG + Math.hypot(gc - nc, gr - nr);
          pushHeap(nIdx, fScore[nIdx]);
          inOpen[nIdx] = 1;
        }
      }
    }

    if (!found) {
      return [{ x: gc * NAV_CELL + NAV_CELL * 0.5, y: gr * NAV_CELL + NAV_CELL * 0.5 }];
    }

    // Reconstruct raw grid path
    const raw = [];
    let cur = goalIdx;
    while (cur !== -1 && cur !== startIdx) {
      const c = cur % NAV_COLS;
      const r = Math.floor(cur / NAV_COLS);
      raw.push({ x: c * NAV_CELL + NAV_CELL * 0.5, y: r * NAV_CELL + NAV_CELL * 0.5 });
      cur = cameFrom[cur];
    }
    raw.reverse();
    // Snap final destination to exact landmark pad / clicked point if walkable
    if (!isBlocked(gx, gy, 14)) {
      if (raw.length) raw[raw.length - 1] = { x: gx, y: gy };
      else raw.push({ x: gx, y: gy });
    }

    // Smooth path via line-of-sight string-pulling so movement curves naturally!
    if (raw.length <= 2) return raw;
    const smooth = [];
    let anchorX = sx;
    let anchorY = sy;
    let i = 0;
    while (i < raw.length) {
      let farthest = i;
      for (let j = raw.length - 1; j > i; j -= 1) {
        if (hasClearLine(anchorX, anchorY, raw[j].x, raw[j].y)) {
          farthest = j;
          break;
        }
      }
      smooth.push(raw[farthest]);
      anchorX = raw[farthest].x;
      anchorY = raw[farthest].y;
      i = farthest + 1;
    }
    return smooth;
  }

  function navigateTo(goalX, goalY, chapter = null) {
    const waypoints = findPath(game.player.x, game.player.y, goalX, goalY);
    game.player.path = waypoints;
    const finalPt = waypoints[waypoints.length - 1] || { x: goalX, y: goalY };
    game.player.target = { x: finalPt.x, y: finalPt.y, chapter };
  }

  // =========================================================
  // 2.5D / 3D TOP-DOWN JAVANESE CULTURAL BUILDING RENDERERS
  // =========================================================
  function drawSoftShadow(ctx, cx, cy, rx, ry, alpha = 0.34) {
    ctx.save();
    ctx.translate(Math.round(cx), Math.round(cy));
    ctx.scale(1, ry / Math.max(1, rx));
    const grad = ctx.createRadialGradient(0, 0, rx * 0.15, 0, 0, rx);
    grad.addColorStop(0, `rgba(18, 24, 10, ${alpha})`);
    grad.addColorStop(0.7, `rgba(18, 24, 10, ${(alpha * 0.55).toFixed(2)})`);
    grad.addColorStop(1, 'rgba(18, 24, 10, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, rx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawWarmGlow(ctx, x, y, radius = 26, intensity = 0.36) {
    const flicker = intensity + Math.sin(game.time * 5.2 + x * 0.03 + y * 0.02) * 0.06;
    const grad = ctx.createRadialGradient(x, y, 2, x, y, radius);
    grad.addColorStop(0, `rgba(255, 236, 155, ${Math.min(0.85, flicker * 1.45).toFixed(2)})`);
    grad.addColorStop(0.45, `rgba(255, 196, 78, ${(flicker * 0.72).toFixed(2)})`);
    grad.addColorStop(1, 'rgba(255, 170, 48, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawBuildingPlaque(ctx, cx, y, label) {
    if (!label) return;
    ctx.font = 'bold 7px "Press Start 2P", monospace';
    const tw = Math.max(66, Math.ceil(ctx.measureText(label).width) + 18);
    const rx = Math.round(cx - tw / 2);
    const ry = Math.round(y);
    ctx.fillStyle = '#241108';
    ctx.fillRect(rx - 2, ry - 2, tw + 4, 18);
    ctx.fillStyle = '#5c2c14';
    ctx.fillRect(rx, ry, tw, 14);
    ctx.strokeStyle = '#e8b642';
    ctx.lineWidth = 1;
    ctx.strokeRect(rx + 0.5, ry + 0.5, tw - 1, 13);
    ctx.fillStyle = '#ffdf85';
    ctx.textAlign = 'center';
    ctx.fillText(label, Math.round(cx), ry + 10);
  }

  // Layer 1 (Ground Plane): Center stone stairs of the entrance gate — ALWAYS beneath the character!
  function drawGateFloor(ctx, lm) {
    const img = SPRITES.gapura;
    if (!img || !img.complete || !img.naturalWidth) return;
    const drawW = 296;
    const drawH = Math.round(drawW * (img.naturalHeight / img.naturalWidth));
    const dx = Math.round(lm.x - drawW / 2);
    const dy = Math.round(lm.y + 20 - drawH);
    const sx = Math.floor(img.naturalWidth * 0.37);
    const sw = Math.ceil(img.naturalWidth * 0.26);
    const sy = Math.floor(img.naturalHeight * 0.67);
    const sh = img.naturalHeight - sy;
    const prevSmooth = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = true;
    if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(
      img,
      sx, sy, sw, sh,
      dx + Math.round(drawW * 0.37), dy + Math.round(drawH * 0.67),
      Math.round(drawW * 0.26), drawH - Math.round(drawH * 0.67)
    );
    ctx.imageSmoothingEnabled = prevSmooth;
  }

  // Layer 2 (3D Y-Sorted): Left & Right Gate Towers + any overhead center arch (never covers center stairs!)
  function drawCandiBentar(ctx, lm) {
    const { x, y } = lm;
    drawSoftShadow(ctx, x - 78, y + 6, 56, 22, 0.36);
    drawSoftShadow(ctx, x + 78, y + 6, 56, 22, 0.36);
    const img = SPRITES.gapura;
    if (img && img.complete && img.naturalWidth) {
      const drawW = 296;
      const drawH = Math.round(drawW * (img.naturalHeight / img.naturalWidth));
      const dx = Math.round(x - drawW / 2);
      const dy = Math.round(y + 20 - drawH);
      const nw = img.naturalWidth;
      const nh = img.naturalHeight;
      const leftFrac = 0.38;
      const rightFrac = 0.62;
      const stairTopFrac = 0.68;
      const prevSmooth = ctx.imageSmoothingEnabled;
      ctx.imageSmoothingEnabled = true;
      if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality = 'high';
      // Left brick tower + left Janur Kuning
      ctx.drawImage(img, 0, 0, Math.ceil(nw * leftFrac), nh, dx, dy, Math.ceil(drawW * leftFrac), drawH);
      // Right brick tower + right Janur Kuning
      const rSrcX = Math.floor(nw * rightFrac);
      const rDstX = dx + Math.floor(drawW * rightFrac);
      ctx.drawImage(img, rSrcX, 0, nw - rSrcX, nh, rDstX, dy, drawW - Math.floor(drawW * rightFrac), drawH);
      // Upper center archway region only (above stairs — transparent sky on Candi Bentar, roof on arched gates!)
      const cSrcX = Math.floor(nw * leftFrac);
      const cSrcW = Math.ceil(nw * (rightFrac - leftFrac));
      const cSrcH = Math.floor(nh * stairTopFrac);
      ctx.drawImage(
        img,
        cSrcX, 0, cSrcW, cSrcH,
        dx + Math.floor(drawW * leftFrac), dy,
        Math.ceil(drawW * (rightFrac - leftFrac)), Math.floor(drawH * stairTopFrac)
      );
      ctx.imageSmoothingEnabled = prevSmooth;
    } else {
      ctx.fillStyle = '#b84228';
      ctx.fillRect(x - 104, y - 92, 46, 92);
      ctx.fillRect(x + 58, y - 92, 46, 92);
    }
    // Warm glowing brass lanterns inside Candi Bentar gateway
    drawWarmGlow(ctx, x - 52, y - 48, 28, 0.4);
    drawWarmGlow(ctx, x + 52, y - 48, 28, 0.4);
  }

  function drawTamanSari(ctx, lm) {
    const { x, y } = lm;
    drawSoftShadow(ctx, x, y + 10, 108, 32, 0.38);
    if (!drawSpriteAnchored(ctx, 'tamansari', x, y + 14, 186)) {
      ctx.fillStyle = '#e8dbc2';
      ctx.fillRect(x - 82, y - 82, 164, 84);
    }
    drawWarmGlow(ctx, x - 58, y - 48, 22, 0.34);
    drawWarmGlow(ctx, x, y - 48, 22, 0.34);
    drawWarmGlow(ctx, x + 58, y - 48, 22, 0.34);
  }

  function drawJogloHouse(ctx, lm, subtitle = '') {
    const { x, y } = lm;
    drawSoftShadow(ctx, x, y + 12, 114, 34, 0.4);
    if (!drawSpriteAnchored(ctx, 'joglo', x, y + 14, 204)) {
      ctx.fillStyle = '#7d3e1e';
      ctx.fillRect(x - 86, y - 76, 172, 80);
    }
    drawWarmGlow(ctx, x - 54, y - 42, 24, 0.36);
    drawWarmGlow(ctx, x + 54, y - 42, 24, 0.36);
    if (subtitle) drawBuildingPlaque(ctx, x, y - 68, subtitle);
  }

  function drawBaleGamelan(ctx, lm) {
    const { x, y } = lm;
    drawSoftShadow(ctx, x, y + 12, 136, 38, 0.38);
    if (!drawSpriteAnchored(ctx, 'gamelan', x, y + 18, 256)) {
      ctx.fillStyle = '#cfc1a7';
      ctx.fillRect(x - 92, y - 64, 184, 70);
    }
    // Warm hanging lantern glows
    drawWarmGlow(ctx, x - 92, y - 74, 24, 0.36);
    drawWarmGlow(ctx, x + 92, y - 74, 24, 0.36);
    // Subtle shimmering acoustic sound rings over Bronze Gong Ageng when audio is active
    if (soundEnabled) {
      const wave = (game.time * 1.4) % 1;
      ctx.strokeStyle = `rgba(255, 224, 118, ${((1 - wave) * 0.55).toFixed(2)})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x - 56, y - 48, 8 + wave * 24, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  function drawBeringinKembar(ctx, lm) {
    const { x, y } = lm;
    // Iconic Twin Festive Betawi Kembang Kelapa (Manggar) in Carved Planters!
    [-58, 58].forEach((ox, idx) => {
      const bx = x + ox;
      const sway = Math.sin(game.time * 1.45 + idx * 1.9) * 1.4;
      drawSoftShadow(ctx, bx, y + 12, 48, 22, 0.38);
      if (!drawSpriteAnchored(ctx, 'beringin', bx, y + 16, 94, sway)) {
        ctx.fillStyle = '#2f7a3c';
        ctx.fillRect(bx - 36, y - 92, 72, 72);
      }
    });
  }

  function drawSanggarWayang(ctx, lm) {
    const { x, y } = lm;
    drawSoftShadow(ctx, x, y + 12, 136, 38, 0.4);
    if (!drawSpriteAnchored(ctx, 'wayang', x, y + 18, 252)) {
      ctx.fillStyle = '#7d3e1e';
      ctx.fillRect(x - 92, y - 82, 184, 86);
    }
    drawWarmGlow(ctx, x - 86, y - 68, 24, 0.36);
    drawWarmGlow(ctx, x + 86, y - 68, 24, 0.36);
    drawWarmGlow(ctx, x - 34, y - 66, 22, 0.32);
    drawWarmGlow(ctx, x + 34, y - 66, 22, 0.32);
  }

  function drawAngkringanKado(ctx, lm) {
    const { x, y } = lm;
    drawSoftShadow(ctx, x, y + 12, 136, 36, 0.38);
    if (!drawSpriteAnchored(ctx, 'angkringan', x, y + 18, 254)) {
      ctx.fillStyle = '#c4a982';
      ctx.fillRect(x - 90, y - 60, 180, 68);
    }
    // Warm cozy lampu teplok glow & gentle rising steam from Kerak Telor & Bir Pletok!
    drawWarmGlow(ctx, x - 72, y - 54, 28, 0.45);
    drawWarmGlow(ctx, x + 44, y - 34, 30, 0.3);
    for (let i = 0; i < 3; i += 1) {
      const phase = (game.time * 0.9 + i * 0.33) % 1;
      const sx = x - 54 + i * 13 + Math.sin(game.time * 3 + i) * 3;
      const sy = y - 48 - phase * 18;
      ctx.fillStyle = `rgba(255, 250, 236, ${((1 - phase) * 0.45).toFixed(2)})`;
      ctx.fillRect(Math.round(sx), Math.round(sy), 3, 3);
    }
  }

  function drawPendopoAgung(ctx, lm) {
    const { x, y } = lm;
    drawSoftShadow(ctx, x, y + 26, 206, 56, 0.42);
    if (!drawSpriteAnchored(ctx, 'pendopo', x, y + 48, 376)) {
      ctx.fillStyle = '#e8dec8';
      ctx.fillRect(x - 150, y - 80, 300, 120);
    }
    // 4 Warm Royal Puade Hanging Lantern Halos + Golden Pelaminan Glow
    drawWarmGlow(ctx, x - 122, y - 104, 34, 0.42);
    drawWarmGlow(ctx, x + 122, y - 104, 34, 0.42);
    drawWarmGlow(ctx, x - 72, y - 100, 28, 0.35);
    drawWarmGlow(ctx, x + 72, y - 100, 28, 0.35);
    drawWarmGlow(ctx, x, y - 108, 44, 0.36);
  }

  function drawTreeProp(ctx, tr) {
    const { x, y, kind } = tr;
    const sway = Math.sin(game.time * 1.55 + x * 0.02 + y * 0.01) * 1.3;
    if (kind === 'banyan_small') {
      drawSoftShadow(ctx, x, y + 6, 40, 18, 0.36);
      if (!drawSpriteAnchored(ctx, 'beringin', x, y + 10, 78, sway)) {
        ctx.fillStyle = '#235e2e';
        ctx.fillRect(x - 28, y - 78, 56, 44);
      }
    } else if (kind === 'palm') {
      drawSoftShadow(ctx, x, y + 5, 48, 18, 0.35);
      if (!drawSpriteAnchored(ctx, 'kamboja', x, y + 8, 118, sway)) {
        ctx.fillStyle = '#2d7a3c';
        ctx.fillRect(x - 24, y - 70, 48, 36);
      }
    } else {
      drawSoftShadow(ctx, x, y + 5, 44, 17, 0.34);
      if (!drawSpriteAnchored(ctx, 'kamboja', x, y + 8, 102, sway)) {
        ctx.fillStyle = '#2c7038';
        ctx.fillRect(x - 22, y - 62, 44, 32);
      }
    }
  }

  // Carved Javanese Stone Garden Lantern Post (Lampu Taman Keraton)
  function drawGardenLantern(ctx, x, y) {
    drawSoftShadow(ctx, x, y + 2, 16, 7, 0.32);
    // Stepped andesite stone plinth & column
    ctx.fillStyle = '#3d3730';
    ctx.fillRect(x - 8, y - 6, 16, 7);
    ctx.fillStyle = '#9e9588';
    ctx.fillRect(x - 7, y - 5, 14, 5);
    ctx.fillStyle = '#5c544b';
    ctx.fillRect(x - 4, y - 24, 8, 19);
    ctx.fillStyle = '#b5aca0';
    ctx.fillRect(x - 3, y - 23, 4, 17);
    // Warm glowing lantern housing + miniature Joglo stone cap
    ctx.fillStyle = '#3d2112';
    ctx.fillRect(x - 7, y - 35, 14, 12);
    ctx.fillStyle = '#ffdf78';
    ctx.fillRect(x - 5, y - 33, 10, 8);
    ctx.fillStyle = '#fff9d6';
    ctx.fillRect(x - 3, y - 31, 6, 4);
    // Carved stone pagoda cap
    ctx.fillStyle = '#4f463e';
    ctx.fillRect(x - 9, y - 39, 18, 4);
    ctx.fillStyle = '#a89f92';
    ctx.fillRect(x - 7, y - 42, 14, 3);
    ctx.fillStyle = '#e8b642';
    ctx.fillRect(x - 2, y - 45, 4, 3);
    drawWarmGlow(ctx, x, y - 29, 32, 0.42);
  }

  // =========================================================
  // 4-DIRECTION 16-BIT JAVANESE ROYAL CHIBI CHARACTER & NPC SPRITES
  // =========================================================
  function drawChibiHead(ctx, skin, skinShade, topCol, trimCol, facing, isBride, isBlinking, isMoving, walkCycle) {
    // Rounded chibi pixel silhouette (no harsh square corners!)
    ctx.fillStyle = '#241108';
    ctx.fillRect(-10, -47, 20, 17);
    ctx.fillRect(-11, -45, 22, 13);
    ctx.fillRect(-8, -49, 16, 20);

    // Base face fill with warm chin/cheek shading
    ctx.fillStyle = skin;
    ctx.fillRect(-9, -44, 18, 13);
    ctx.fillRect(-7, -45, 14, 15);
    ctx.fillStyle = skinShade;
    ctx.fillRect(-8, -32, 16, 2);
    ctx.fillRect(-6, -30, 12, 1);

if (!isBride) {
      // Betawi Black Velvet Peci + Gold Brooch!
      ctx.fillStyle = '#181414';
      ctx.fillRect(-10, -49, 20, 8);
      ctx.fillRect(-8, -51, 16, 3);
      ctx.fillStyle = '#f2c54c';
      ctx.fillRect(-9, -43, 18, 2);
      ctx.fillRect(-2, -48, 4, 3);
      if (facing === 'up') {
        ctx.fillStyle = '#1c1614';
        ctx.fillRect(-9, -42, 18, 12);
        return;
      }
    } else {
      // Betawi Golden Siangko Beaded Royal Crown + Crimson Silk!
      ctx.fillStyle = '#1f1210';
      ctx.fillRect(-11, -46, 22, 14);
      ctx.fillStyle = '#b82a20';
      ctx.fillRect(-10, -50, 20, 6);
      ctx.fillStyle = '#f2c54c';
      ctx.fillRect(-11, -46, 22, 3);
      [-8, -4, 0, 4, 8].forEach((ox, i) => {
        const py = -56 + Math.abs(i - 2);
        ctx.fillStyle = '#f5ca4c';
        ctx.fillRect(ox - 1, py, 3, 6);
        ctx.fillStyle = '#ff4d4d';
        ctx.fillRect(ox, py + 1, 1, 2);
      });
      if (facing === 'up') {
        ctx.fillStyle = '#1f1210';
        ctx.fillRect(-9, -43, 18, 13);
        ctx.fillStyle = '#f2c54c';
        ctx.fillRect(-8, -44, 16, 3);
        return;
      }
      ctx.fillStyle = skin;
      ctx.fillRect(-8, -42, 16, 12);
      ctx.fillRect(-6, -43, 12, 14);
      ctx.fillStyle = '#f2c54c';
      ctx.fillRect(-8, -44, 16, 3);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-11, -41, 3, 16);
      ctx.fillRect(8, -41, 3, 16);
    }

    // Expressive 16-bit Guardian Tales / Stardew eyes + periodic blink + rosy cheeks
    if (facing === 'down') {
      if (isBlinking) {
        ctx.fillStyle = '#24140e';
        ctx.fillRect(-6, -36, 4, 1); ctx.fillRect(2, -36, 4, 1);
      } else {
        ctx.fillStyle = '#1d100b';
        ctx.fillRect(-6, -38, 3, 5); ctx.fillRect(3, -38, 3, 5);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(-6, -38, 1, 2); ctx.fillRect(3, -38, 1, 2);
        ctx.fillStyle = '#6e4532';
        ctx.fillRect(-5, -34, 2, 1); ctx.fillRect(3, -34, 2, 1);
      }
      ctx.fillStyle = 'rgba(245, 138, 154, 0.78)';
      ctx.fillRect(-8, -33, 3, 2); ctx.fillRect(5, -33, 3, 2);
    } else {
      if (isBlinking) {
        ctx.fillStyle = '#24140e';
        ctx.fillRect(2, -36, 4, 1);
      } else {
        ctx.fillStyle = '#1d100b';
        ctx.fillRect(3, -38, 3, 5);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(3, -38, 1, 2);
      }
      ctx.fillStyle = 'rgba(245, 138, 154, 0.78)';
      ctx.fillRect(0, -33, 3, 2);
    }
  }

  function drawJavaneseCharacter(ctx, x, y, isBride, facing, walkCycle, isMoving = false, waveHand = false) {
    ctx.save();
    ctx.translate(Math.round(x), Math.round(y));
    ctx.scale(1.12, 1.12);

    const swing = isMoving ? Math.sin(walkCycle) : 0;
    const stride = swing * 5.4;
    const stepLiftL = isMoving ? Math.max(0, -swing) * 3.5 : 0;
    const stepLiftR = isMoving ? Math.max(0, swing) * 3.5 : 0;
    const bob = isMoving ? Math.abs(swing) * 2.8 : Math.sin(game.time * 3.2) * 0.7;
    const skin = isBride ? '#f7cca6' : '#f2be91';
    const skinShade = isBride ? '#dfa67d' : '#d69b6c';
    const sleeveDark = '#181010';
    const sleeveFill = '#2d232b';
    const sleeveHi = '#453742';
    const isSide = facing === 'left' || facing === 'right';
    const isBlinking = ((game.time + (isBride ? 1.7 : 0)) % 4.6) > 4.46;

    // Soft elliptical ground contact shadow
    const shScale = isMoving ? 1 - Math.abs(swing) * 0.12 : 1;
    drawSoftShadow(ctx, 0, 1, 14 * shScale, 6 * shScale, 0.38);

    ctx.translate(0, -Math.round(bob));
    if (facing === 'left') ctx.scale(-1, 1);

    // Helper for crisp shaded pixel arm (sleeve + shoulder highlight + gold cuff + rounded hand)
    const drawArm = (ax, ay, w, h, raised = false) => {
      const rx = Math.round(ax);
      const ry = Math.round(ay);
      ctx.fillStyle = '#241108';
      ctx.fillRect(rx - 1, ry - 1, w + 2, h + 4);
      ctx.fillStyle = sleeveFill;
      ctx.fillRect(rx, ry, w, h - 2);
      ctx.fillStyle = sleeveHi;
      ctx.fillRect(rx, ry, Math.max(1, w - 2), 3);
      ctx.fillStyle = '#f2c54c';
      ctx.fillRect(rx, ry + (raised ? 2 : h - 4), w, 2);
      ctx.fillStyle = skin;
      ctx.fillRect(rx, ry + (raised ? -3 : h - 2), w, 4);
      ctx.fillStyle = skinShade;
      ctx.fillRect(rx, ry + (raised ? 0 : h + 1), w, 1);
    };

    if (isSide) {
      // Back arm swinging opposite to front leg
      drawArm(-4 - stride * 0.95, -25 + Math.abs(swing) * 1.2, 5, 11, false);

      // Alternating striding legs & Javanese selop shoes
      const backLegX = Math.round(-3 - stride * 1.08);
      const frontLegX = Math.round(-3 + stride * 1.08);
      ctx.fillStyle = '#241108';
      ctx.fillRect(backLegX - 1, Math.round(-9 - stepLiftL * 0.6), 7, 9);
      ctx.fillStyle = '#6b3818';
      ctx.fillRect(backLegX, Math.round(-8 - stepLiftL * 0.6), 5, 5);
      ctx.fillStyle = '#140c0a';
      ctx.fillRect(backLegX, Math.round(-4 - stepLiftL), 6, 4);

      ctx.fillStyle = '#241108';
      ctx.fillRect(frontLegX - 1, Math.round(-9 - stepLiftR * 0.6), 7, 9);
      ctx.fillStyle = '#915024';
      ctx.fillRect(frontLegX, Math.round(-8 - stepLiftR * 0.6), 5, 5);
      ctx.fillStyle = '#1f1412';
      ctx.fillRect(frontLegX, Math.round(-4 - stepLiftR), 6, 4);
      ctx.fillStyle = '#f2c54c';
      ctx.fillRect(frontLegX + 4, Math.round(-3 - stepLiftR), 2, 2);

      // Sogan Batik Jarik wrap with warm fold highlight
      const hemSway = Math.round(swing * 1.3);
      ctx.fillStyle = '#241108';
      ctx.fillRect(-8 + hemSway, -15, 16, 11);
      ctx.fillStyle = '#8c4c22';
      ctx.fillRect(-7 + hemSway, -14, 14, 9);
      ctx.fillStyle = '#b06932';
      ctx.fillRect(-4 + hemSway, -14, 4, 9);
      ctx.fillStyle = '#f0c24b';
      ctx.fillRect(-4 + hemSway, -11, 3, 2);
      ctx.fillRect(2 + hemSway, -8, 3, 2);

      // Shaded Beskap / Kebaya torso
      ctx.fillStyle = sleeveDark;
      ctx.fillRect(-8, -28, 16, 15);
      ctx.fillStyle = sleeveFill;
      ctx.fillRect(-7, -27, 14, 13);
      ctx.fillStyle = sleeveHi;
      ctx.fillRect(-5, -27, 8, 3);
      ctx.fillStyle = '#f2c54c';
      ctx.fillRect(-7, -16, 14, 2);
      if (!isBride) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(3, -26, 3, 9);
        ctx.fillStyle = '#c47b27';
        ctx.fillRect(-11, -22, 4, 4);
        ctx.fillStyle = '#f2c54c';
        ctx.fillRect(-12, -25, 4, 4);
      } else {
        ctx.fillStyle = '#f2c54c';
        ctx.fillRect(3, -25, 3, 9);
      }

      // Front arm swinging forward with visible hand
      drawArm(-2 + stride * 1.08, -25 - Math.abs(swing) * 1.2, 5, 11, false);
    } else {
      // Alternating Left & Right Striding Selop Feet
      const leftFootY = Math.round(-4 - stepLiftL + (isMoving ? Math.max(0, swing) * 1.5 : 0));
      const rightFootY = Math.round(-4 - stepLiftR + (isMoving ? Math.max(0, -swing) * 1.5 : 0));
      ctx.fillStyle = '#241108';
      ctx.fillRect(-8, leftFootY - 1, 7, 6);
      ctx.fillRect(1, rightFootY - 1, 7, 6);
      ctx.fillStyle = '#1f1412';
      ctx.fillRect(-7, leftFootY, 5, 4);
      ctx.fillRect(2, rightFootY, 5, 4);
      ctx.fillStyle = '#f2c54c';
      ctx.fillRect(-5, leftFootY + 1, 2, 1);
      ctx.fillRect(3, rightFootY + 1, 2, 1);

      // Sogan Batik Jarik with sunlit center pleat
      ctx.fillStyle = '#241108';
      ctx.fillRect(isBride ? -9 : -8, -15, isBride ? 18 : 16, 12);
      ctx.fillStyle = '#8c4c22';
      ctx.fillRect(isBride ? -8 : -7, -14, isBride ? 16 : 14, 10);
      ctx.fillStyle = '#b06932';
      ctx.fillRect(-2, -14, 4, 10);
      ctx.fillStyle = '#f0c24b';
      ctx.fillRect(-5, -11, 3, 2);
      ctx.fillRect(2, -8, 3, 2);

      // Left & Right Articulated Arms + Visible Hands swinging opposite to feet
      drawArm(-13, -26 + swing * 3.5, 4, 11, false);
      if (waveHand) {
        drawArm(9, -33 + Math.sin(game.time * 9) * 2.6, 4, 11, true);
      } else {
        drawArm(9, -26 - swing * 3.5, 4, 11, false);
      }

      // Shaded Royal Beskap / Kebaya torso
      ctx.fillStyle = sleeveDark;
      ctx.fillRect(-9, -28, 18, 15);
      ctx.fillStyle = sleeveFill;
      ctx.fillRect(-8, -27, 16, 13);
      ctx.fillStyle = sleeveHi;
      ctx.fillRect(-7, -27, 14, 3);
      ctx.fillStyle = '#f2c54c';
      ctx.fillRect(-8, -16, 16, 2);

      if (!isBride) {
        if (facing === 'up') {
          // Authentic Javanese Keris tucked diagonally across his back!
          ctx.fillStyle = '#c47b27';
          ctx.fillRect(-9, -24, 18, 4);
          ctx.fillStyle = '#f2c54c';
          ctx.fillRect(5, -27, 6, 6);
        } else {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(-4, -26, 2, 9);
          ctx.fillRect(2, -26, 2, 9);
          ctx.fillRect(-2, -18, 4, 3);
          ctx.fillStyle = '#f2c54c';
          ctx.fillRect(0, -24, 1, 6);
        }
      } else {
        ctx.fillStyle = '#f2c54c';
        ctx.fillRect(-2, -25, 4, 9);
        ctx.fillStyle = '#fff3b5';
        ctx.fillRect(-1, -24, 2, 3);
      }
    }

    // Rounded Shaded Chibi Head
    ctx.translate(isMoving ? Math.round(swing * 0.6) : 0, 0);
    drawChibiHead(ctx, skin, skinShade, '#753d1c', '#f0c24b', facing, isBride, isBlinking, isMoving, walkCycle);
    ctx.restore();
  }

  function drawNpc(ctx, npc) {
    const distToPlayer = Math.hypot(game.player.x - npc.x, game.player.y - npc.y);
    const isNear = distToPlayer < 120;

    if (npc.style === 'partner') {
      const hop = game.celebrating ? Math.abs(Math.sin(game.time * 6)) * 7 : Math.abs(Math.sin(game.time * 2.4)) * 2;
      drawJavaneseCharacter(ctx, npc.x, npc.y - hop, game.player.character === 'groom', 'down', game.celebrating ? game.time * 10 : 0, game.celebrating, isNear || game.celebrating);
      return;
    }

    ctx.save();
    if (npc.style === 'cat') {
      const x = Math.round(npc.x);
      const y = Math.round(npc.y);
      const tail = Math.round(Math.sin(game.time * 4.8) * 2.8);
      const breathe = Math.round(Math.sin(game.time * 3.5) * 0.8);
      const blink = ((game.time + 0.9) % 4.2) > 4.05;
      drawSoftShadow(ctx, x, y, 13, 5, 0.34);
      // Wagging striped tail
      ctx.fillStyle = '#472514';
      ctx.fillRect(x + 7, y - 16 + tail, 6, 11);
      ctx.fillStyle = '#f28c28';
      ctx.fillRect(x + 8, y - 15 + tail, 4, 9);
      ctx.fillStyle = '#c45b14';
      ctx.fillRect(x + 8, y - 12 + tail, 4, 2);
      // Shaded tabby cat body + white chest + cute paws
      ctx.fillStyle = '#3b1e10';
      ctx.fillRect(x - 10, y - 15 + breathe, 20, 14);
      ctx.fillStyle = '#f59836';
      ctx.fillRect(x - 8, y - 14 + breathe, 16, 11);
      ctx.fillStyle = '#ffbe6b';
      ctx.fillRect(x - 4, y - 11 + breathe, 8, 6);
      ctx.fillStyle = '#fff6e3';
      ctx.fillRect(x - 7, y - 4, 5, 3);
      ctx.fillRect(x + 2, y - 4, 5, 3);
      // Rounded cat head + pointed ears with pink inner ears
      ctx.fillStyle = '#3b1e10';
      ctx.fillRect(x - 9, y - 26 + breathe, 18, 12);
      ctx.fillRect(x - 9, y - 30 + breathe, 5, 5);
      ctx.fillRect(x + 4, y - 30 + breathe, 5, 5);
      ctx.fillStyle = '#f59836';
      ctx.fillRect(x - 8, y - 25 + breathe, 16, 10);
      ctx.fillRect(x - 8, y - 29 + breathe, 3, 4);
      ctx.fillRect(x + 5, y - 29 + breathe, 3, 4);
      ctx.fillStyle = '#ffa8b8';
      ctx.fillRect(x - 7, y - 27 + breathe, 2, 2);
      ctx.fillRect(x + 5, y - 27 + breathe, 2, 2);
      // Tabby forehead stripes
      ctx.fillStyle = '#c45b14';
      ctx.fillRect(x - 2, y - 25 + breathe, 4, 2);
      // Eyes + pink nose
      ctx.fillStyle = '#24140e';
      if (blink) {
        ctx.fillRect(x - 5, y - 20 + breathe, 3, 1);
        ctx.fillRect(x + 2, y - 20 + breathe, 3, 1);
      } else {
        ctx.fillRect(x - 5, y - 21 + breathe, 3, 3);
        ctx.fillRect(x + 2, y - 21 + breathe, 3, 3);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(x - 5, y - 21 + breathe, 1, 1);
        ctx.fillRect(x + 2, y - 21 + breathe, 1, 1);
      }
      ctx.fillStyle = '#ff8aa3';
      ctx.fillRect(x - 1, y - 18 + breathe, 2, 2);
    } else {
      ctx.translate(Math.round(npc.x), Math.round(npc.y));
      ctx.scale(1.08, 1.08);
      const idleBreath = Math.round(Math.sin(game.time * 2.8 + npc.x * 0.05) * 0.9);
      const topColor = npc.style === 'lurik' ? '#6e503a' : (npc.style === 'kebaya' ? '#a8365b' : '#2d232b');
      const hiColor = npc.style === 'lurik' ? '#8c694e' : (npc.style === 'kebaya' ? '#cc4d76' : '#453742');
      const cuffColor = npc.style === 'lurik' ? '#d4b48c' : '#f2c54c';
      const isBlinking = ((game.time + npc.x * 0.013) % 4.9) > 4.75;

      drawSoftShadow(ctx, 0, 1, 13, 5.5, 0.36);

      // Visible selop feet
      ctx.fillStyle = '#1f1412';
      ctx.fillRect(-6, -4, 5, 4);
      ctx.fillRect(1, -4, 5, 4);

      ctx.translate(0, idleBreath);

      // Left Arm (sleeve + cuff + skin hand + unique Javanese cultural prop!)
      ctx.fillStyle = '#241108';
      ctx.fillRect(-13, -26, 6, 15);
      ctx.fillStyle = topColor;
      ctx.fillRect(-12, -25, 4, 9);
      ctx.fillStyle = cuffColor;
      ctx.fillRect(-12, -17, 4, 2);
      ctx.fillStyle = '#f2be91';
      ctx.fillRect(-12, -15, 4, 4);

      // Cultural Prop in left hand!
      if (npc.prop === 'wayang' || npc.prop === 'staff') {
        ctx.fillStyle = '#5c2c14';
        ctx.fillRect(-15, -26, 2, 18);
        ctx.fillStyle = '#f2c54c';
        ctx.fillRect(-17, -29, 6, 6);
      } else if (npc.prop === 'mallet' || npc.prop === 'rapai') {
        ctx.fillStyle = '#753d1c';
        ctx.fillRect(-15, -23, 2, 12);
        ctx.fillStyle = '#f2c54c';
        ctx.fillRect(-17, -26, 6, 6);
      } else if (npc.prop === 'golok') {
        ctx.fillStyle = '#5c2c14';
        ctx.fillRect(-15, -18, 3, 6);
        ctx.fillStyle = '#d9e2ec';
        ctx.fillRect(-16, -28, 3, 10);
      } else if (npc.prop === 'fan' || npc.prop === 'plate') {
        ctx.fillStyle = '#fff5d6';
        ctx.fillRect(-18, -24, 7, 7);
        ctx.fillStyle = '#f2c54c';
        ctx.fillRect(-17, -23, 5, 5);
      } else if (npc.prop === 'pot') {
        ctx.fillStyle = '#e8b642';
        ctx.fillRect(-16, -18, 5, 7);
        ctx.fillStyle = '#fff2b2';
        ctx.fillRect(-15, -17, 2, 3);
      }

      // Right Arm — waves warmly when player approaches!
      if (isNear) {
        const waveShift = Math.round(Math.sin(game.time * 9 + npc.x) * 2.5);
        ctx.fillStyle = '#241108';
        ctx.fillRect(7, -34 + waveShift, 6, 15);
        ctx.fillStyle = topColor;
        ctx.fillRect(8, -29 + waveShift, 4, 9);
        ctx.fillStyle = cuffColor;
        ctx.fillRect(8, -30 + waveShift, 4, 2);
        ctx.fillStyle = '#f2be91';
        ctx.fillRect(8, -34 + waveShift, 4, 4);
      } else {
        ctx.fillStyle = '#241108';
        ctx.fillRect(7, -26, 6, 15);
        ctx.fillStyle = topColor;
        ctx.fillRect(8, -25, 4, 9);
        ctx.fillStyle = cuffColor;
        ctx.fillRect(8, -17, 4, 2);
        ctx.fillStyle = '#f2be91';
        ctx.fillRect(8, -15, 4, 4);
      }

      // Torso + Batik Jarik
      ctx.fillStyle = '#241108';
      ctx.fillRect(-8, -28, 16, 25);
      ctx.fillStyle = topColor;
      ctx.fillRect(-7, -26, 14, 14);
      ctx.fillStyle = hiColor;
      ctx.fillRect(-6, -26, 12, 3);
      if (npc.style === 'lurik') {
        ctx.fillStyle = '#d4b48c';
        ctx.fillRect(-5, -26, 2, 14);
        ctx.fillRect(1, -26, 2, 14);
      } else {
        ctx.fillStyle = '#f2c54c';
        ctx.fillRect(-1, -25, 2, 10);
      }
      ctx.fillStyle = '#8c4c22';
      ctx.fillRect(-7, -12, 14, 9);
      ctx.fillStyle = '#e8b642';
      ctx.fillRect(-4, -10, 3, 2);
      ctx.fillRect(2, -7, 3, 2);

      // Rounded Chibi Head
      ctx.fillStyle = '#241108';
      ctx.fillRect(-9, -45, 18, 17);
      ctx.fillRect(-10, -43, 20, 13);
      ctx.fillStyle = '#f2be91';
      ctx.fillRect(-8, -42, 16, 13);
      ctx.fillStyle = '#d69b6c';
      ctx.fillRect(-7, -30, 14, 1);
      ctx.fillStyle = npc.style === 'kebaya' ? '#1f1210' : '#753d1c';
      ctx.fillRect(-9, -46, 18, 6);
      if (npc.style === 'kebaya') {
        ctx.fillStyle = '#f2c54c';
        ctx.fillRect(5, -47, 4, 3);
      } else {
        ctx.fillStyle = '#e8b642';
        ctx.fillRect(-8, -43, 16, 2);
      }
      // Expressive blinking eyes & rosy cheeks
      if (isBlinking) {
        ctx.fillStyle = '#24140e';
        ctx.fillRect(-5, -36, 3, 1);
        ctx.fillRect(2, -36, 3, 1);
      } else {
        ctx.fillStyle = '#1d100b';
        ctx.fillRect(-5, -38, 3, 4);
        ctx.fillRect(2, -38, 3, 4);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(-5, -38, 1, 2);
        ctx.fillRect(2, -38, 1, 2);
      }
      ctx.fillStyle = 'rgba(245, 138, 154, 0.78)';
      ctx.fillRect(-7, -33, 3, 2);
      ctx.fillRect(4, -33, 3, 2);
    }
    ctx.restore();

    // Bouncing golden RPG speech "!" marker
    const bob = Math.sin(game.time * 4.5 + npc.x) * 3;
    const by = Math.round(npc.y - (npc.style === 'cat' ? 46 : 68) + bob);
    ctx.fillStyle = '#2c150a';
    ctx.fillRect(npc.x - 9, by, 18, 15);
    ctx.fillStyle = '#fff2be';
    ctx.fillRect(npc.x - 7, by + 2, 14, 11);
    ctx.fillStyle = '#a82820';
    ctx.font = 'bold 8px "Press Start 2P", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('!', npc.x, by + 11);
  }

  // Carved Stone Keraton Garden Lanterns lining royal avenues & courtyards
  const GARDEN_LANTERNS = [
    [832, 1252], [968, 1252],
    [832, 1020], [968, 1020],
    [762, 818], [1038, 818],
    [762, 962], [1038, 962],
    [832, 720], [968, 720],
    [774, 442], [1026, 442],
    [526, 902], [1274, 902],
    [526, 598], [1274, 598]
  ];

  // =========================================================
  // GROUND, ROADS, TAMAN SARI POND & MINI-MAP RENDERER
  // =========================================================
  function drawWorldGround(ctx) {
    ensurePatterns(ctx);

    // 1. Lush Sunlit Javanese Tropical Grass across entire compound
    ctx.fillStyle = grassPattern || '#4e8740';
    ctx.fillRect(0, 0, WORLD_W, WORLD_H);

    // 2. Detailed Majapahit Red-Brick Perimeter Compound Walls with stone coping & shadow
    ctx.fillStyle = 'rgba(18, 28, 10, 0.28)';
    ctx.fillRect(54, 82, WORLD_W - 100, 10);
    ctx.fillRect(74, 62, 10, WORLD_H - 110);
    ctx.fillStyle = '#471a10';
    ctx.fillRect(48, 56, WORLD_W - 96, 26);
    ctx.fillRect(48, WORLD_H - 72, WORLD_W - 96, 26);
    ctx.fillRect(48, 56, 26, WORLD_H - 102);
    ctx.fillRect(WORLD_W - 74, 56, 26, WORLD_H - 102);
    ctx.fillStyle = '#b5492c';
    ctx.fillRect(52, 60, WORLD_W - 104, 18);
    ctx.fillRect(52, WORLD_H - 68, WORLD_W - 104, 18);
    ctx.fillRect(52, 60, 18, WORLD_H - 110);
    ctx.fillRect(WORLD_W - 70, 60, 18, WORLD_H - 110);
    // Warm sunlit terracotta wall cap & brick joints
    ctx.fillStyle = '#d9764e';
    ctx.fillRect(52, 60, WORLD_W - 104, 4);
    ctx.fillRect(52, WORLD_H - 68, WORLD_W - 104, 4);
    ctx.fillRect(52, 60, 4, WORLD_H - 110);
    ctx.fillRect(WORLD_W - 70, 60, 4, WORLD_H - 110);
    ctx.fillStyle = '#7d2b18';
    for (let bx = 76; bx < WORLD_W - 80; bx += 28) {
      ctx.fillRect(bx, 64, 2, 14);
      ctx.fillRect(bx, WORLD_H - 64, 2, 14);
    }

    // 3. Carved Andesite Stone Keraton Avenues with Raised Stone Curbs & Contact Shadows
    const roads = [
      [846, 310, 108, 1110],
      [450, 1140, 920, 76],
      [380, 902, 1040, 76],
      [410, 598, 980, 76],
      [420, 598, 70, 590],
      [1310, 598, 70, 590]
    ];
    // Outer soft grass shadow + dark stone curb border
    ctx.fillStyle = 'rgba(20, 34, 14, 0.30)';
    roads.forEach(([rx, ry, rw, rh]) => ctx.fillRect(rx - 7, ry - 4, rw + 14, rh + 12));
    ctx.fillStyle = '#6b6257';
    roads.forEach(([rx, ry, rw, rh]) => ctx.fillRect(rx - 5, ry - 5, rw + 10, rh + 10));
    ctx.fillStyle = '#dcd4c4';
    roads.forEach(([rx, ry, rw, rh]) => ctx.fillRect(rx - 3, ry - 3, rw + 6, rh + 6));
    // Inner flagstone paving
    ctx.fillStyle = stonePattern || '#bfb6a6';
    roads.forEach(([rx, ry, rw, rh]) => ctx.fillRect(rx, ry, rw, rh));

    // 4. Ornate Carved-Border Batik Kawung Inlay Plazas at Key Courtyards!
    const plazas = [
      [776, 792, 248, 180], // Alun-Alun Beringin Plaza
      [786, 316, 228, 126], // Pendopo Agung Forecourt
      [818, 1272, 164, 134] // Gapura Entry Plaza
    ];
    plazas.forEach(([qx, qy, qw, qh]) => {
      ctx.fillStyle = 'rgba(22, 32, 14, 0.32)';
      ctx.fillRect(qx - 6, qy - 3, qw + 12, qh + 10);
      ctx.fillStyle = '#5c3b1e';
      ctx.fillRect(qx - 4, qy - 4, qw + 8, qh + 8);
      ctx.fillStyle = '#e8b642';
      ctx.fillRect(qx - 2, qy - 2, qw + 4, qh + 4);
      ctx.fillStyle = batikPattern || '#d8c39e';
      ctx.fillRect(qx, qy, qw, qh);
      // Golden corner medallions
      ctx.fillStyle = '#f2c54c';
      [[qx + 4, qy + 4], [qx + qw - 10, qy + 4], [qx + 4, qy + qh - 10], [qx + qw - 10, qy + qh - 10]].forEach(([mx, my]) => {
        ctx.fillRect(mx, my, 6, 6);
      });
    });

    // 5. Sparkling Animated TAMAN SARI Water Pond + 2 Koi Fish + Lotus Pads + Teak Bridge!
    const px = 254, py = 1086, pw = 242, ph = 144;
    // Carved sandstone pond rim & drop shadow
    ctx.fillStyle = 'rgba(18, 28, 12, 0.34)';
    ctx.fillRect(px - 10, py - 6, pw + 20, ph + 18);
    ctx.fillStyle = '#5c5246';
    ctx.fillRect(px - 8, py - 8, pw + 16, ph + 16);
    ctx.fillStyle = '#cfc4b0';
    ctx.fillRect(px - 6, py - 6, pw + 12, ph + 12);
    ctx.fillStyle = '#998c78';
    ctx.fillRect(px - 2, py - 2, pw + 4, ph + 4);
    // Deep-to-shallow shimmering radial turquoise water gradient
    const wGrad = ctx.createRadialGradient(px + pw * 0.45, py + ph * 0.45, 14, px + pw * 0.5, py + ph * 0.5, pw * 0.65);
    wGrad.addColorStop(0, '#4ec1d4');
    wGrad.addColorStop(0.65, '#2b93ab');
    wGrad.addColorStop(1, '#1d697d');
    ctx.fillStyle = wGrad;
    ctx.fillRect(px, py, pw, ph);
    // Inner stone bank water shadow
    ctx.fillStyle = 'rgba(10, 42, 56, 0.35)';
    ctx.fillRect(px, py, pw, 8);
    ctx.fillRect(px, py, 8, ph);
    // Animated shimmering sunlight water caustics
    const wave = Math.sin(game.time * 2.4) * 5;
    ctx.fillStyle = 'rgba(218, 252, 255, 0.32)';
    ctx.fillRect(Math.round(px + 26 + wave), py + 24, 34, 3);
    ctx.fillRect(Math.round(px + 122 - wave), py + 58, 40, 3);
    ctx.fillRect(Math.round(px + 48 + wave * 0.8), py + 104, 30, 3);
    ctx.fillRect(Math.round(px + 150 + wave * 0.6), py + 116, 26, 2);
    // 2 Animated Swimming Koi Fish (Kohaku orange-white & Yamabuki gold) + water ripples!
    const kois = [
      { cx: px + 102, cy: py + 68, rx: 54, ry: 24, spd: 0.85, ph: 0, body: '#ff6f24', spot: '#ffffff' },
      { cx: px + 118, cy: py + 76, rx: 46, ry: 26, spd: -0.7, ph: 2.4, body: '#ffd24c', spot: '#fff7cc' }
    ];
    kois.forEach((k) => {
      const kx = k.cx + Math.cos(game.time * k.spd + k.ph) * k.rx;
      const ky = k.cy + Math.sin(game.time * k.spd * 1.45 + k.ph) * k.ry;
      const ripple = ((game.time * 0.9 + k.ph) % 1);
      ctx.strokeStyle = `rgba(220, 252, 255, ${((1 - ripple) * 0.42).toFixed(2)})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.ellipse(kx, ky, 5 + ripple * 12, 3 + ripple * 7, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = 'rgba(10, 40, 50, 0.25)';
      ctx.fillRect(Math.round(kx - 5), Math.round(ky + 1), 12, 5);
      ctx.fillStyle = k.body;
      ctx.fillRect(Math.round(kx - 6), Math.round(ky - 3), 13, 6);
      ctx.fillStyle = k.spot;
      ctx.fillRect(Math.round(kx - 2), Math.round(ky - 2), 4, 4);
    });
    // Floating lush green lotus pads & layered pink lotus blossoms
    [[px + 44, py + 46], [px + 162, py + 96], [px + 86, py + 94], [px + 148, py + 34]].forEach(([lx, ly], i) => {
      const lb = Math.sin(game.time * 2 + i) * 1.2;
      ctx.fillStyle = 'rgba(12, 52, 46, 0.35)';
      ctx.beginPath();
      ctx.ellipse(lx, ly + 3 + lb, 12, 9, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#2d8a4b';
      ctx.beginPath();
      ctx.ellipse(lx, ly + lb, 12, 9, 0, 0.25, Math.PI * 2 - 0.15);
      ctx.lineTo(lx, ly + lb);
      ctx.fill();
      ctx.fillStyle = '#4cb565';
      ctx.fillRect(lx - 6, Math.round(ly - 4 + lb), 6, 3);
      if (i < 3) {
        ctx.fillStyle = '#ff85b3';
        ctx.fillRect(lx - 5, Math.round(ly - 6 + lb), 10, 6);
        ctx.fillStyle = '#ffc7dd';
        ctx.fillRect(lx - 3, Math.round(ly - 7 + lb), 6, 4);
        ctx.fillStyle = '#ffe26a';
        ctx.fillRect(lx - 1, Math.round(ly - 5 + lb), 2, 2);
      }
    });

    // Carved Arched Wooden Teak Bridge over eastern edge of Taman Sari Pond
    ctx.fillStyle = 'rgba(14, 34, 40, 0.38)';
    ctx.fillRect(464, 1142, 74, 80);
    ctx.fillStyle = '#47200d';
    ctx.fillRect(466, 1136, 70, 84);
    ctx.fillStyle = '#8c4e24';
    ctx.fillRect(470, 1140, 62, 76);
    for (let by = 1142; by < 1214; by += 10) {
      ctx.fillStyle = '#b5723c';
      ctx.fillRect(472, by, 58, 7);
      ctx.fillStyle = '#cf8c53';
      ctx.fillRect(472, by, 58, 2);
    }
    // Carved teak bridge corner posts with gold finials
    [[466, 1134], [526, 1134], [466, 1210], [526, 1210]].forEach(([bx, by]) => {
      ctx.fillStyle = '#361709';
      ctx.fillRect(bx, by, 10, 12);
      ctx.fillStyle = '#f2c54c';
      ctx.fillRect(bx + 2, by + 2, 6, 4);
    });

    // 5b. Ground-plane stone steps inside Entrance Gate (ALWAYS rendered beneath character feet!)
    if (LANDMARKS[0]) drawGateFloor(ctx, LANDMARKS[0]);

    // 6. Glowing Interactive Batik Quest Circles at all 10 Landmark Entrances!
    LANDMARKS.forEach((lm) => {
      const visited = game.visited.has(lm.id);
      const pulse = 22 + Math.sin(game.time * 4 + lm.id) * 3;
      const qGrad = ctx.createRadialGradient(lm.padX, lm.padY, 4, lm.padX, lm.padY, pulse + 8);
      qGrad.addColorStop(0, visited ? 'rgba(92, 224, 140, 0.34)' : 'rgba(255, 214, 92, 0.40)');
      qGrad.addColorStop(1, 'rgba(255, 214, 92, 0)');
      ctx.fillStyle = qGrad;
      ctx.beginPath();
      ctx.ellipse(lm.padX, lm.padY, pulse + 8, (pulse + 8) * 0.62, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = visited ? 'rgba(110, 236, 152, 0.92)' : 'rgba(245, 202, 76, 0.96)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(lm.padX, lm.padY, pulse, pulse * 0.62, 0, 0, Math.PI * 2);
      ctx.stroke();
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

    // 8. Collectible Glowing Melati Jasmine Blossoms
    MELATI_SPOTS.forEach((m, idx) => {
      if (m.collected) return;
      const bob = Math.sin(game.time * 4 + idx) * 2.5;
      drawWarmGlow(ctx, m.x, m.y + bob, 14, 0.34);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(m.x - 5, Math.round(m.y - 3 + bob), 10, 6);
      ctx.fillRect(m.x - 3, Math.round(m.y - 5 + bob), 6, 10);
      ctx.fillStyle = '#f2c54c';
      ctx.fillRect(m.x - 2, Math.round(m.y - 2 + bob), 4, 4);
    });
  }

  function drawLandmarkBadges(ctx) {
    ctx.font = 'bold 6.5px "Press Start 2P", monospace';
    ctx.textAlign = 'center';
    LANDMARKS.forEach((lm) => {
      const visited = game.visited.has(lm.id);
      const label = `${String(lm.id + 1).padStart(2, '0')} ${lm.short}`;
      const bw = Math.max(96, Math.ceil(ctx.measureText(label).width) + 16);
      const bx = Math.round(lm.padX - bw / 2);
      ctx.fillStyle = 'rgba(32, 15, 7, 0.9)';
      ctx.fillRect(bx, lm.padY + 14, bw, 16);
      ctx.strokeStyle = visited ? 'rgba(110, 236, 152, 0.7)' : 'rgba(242, 197, 76, 0.78)';
      ctx.lineWidth = 1;
      ctx.strokeRect(bx + 0.5, lm.padY + 14.5, bw - 1, 15);
      ctx.fillStyle = visited ? '#94f5b4' : '#ffe182';
      ctx.fillText(label, lm.padX, lm.padY + 25);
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
    ctx.fillStyle = '#3a6632';
    ctx.fillRect(0, 0, w, h);

    // Camera transform centered smoothly on player
    const camLeft = Math.round(game.camera.x - w / 2);
    const camTop = Math.round(game.camera.y - h / 2);
    ctx.translate(-camLeft, -camTop);

    // 1. Ground, Keraton Roads, Batik Plazas, Taman Sari Pond & Quest Circles
    drawWorldGround(ctx);

    // 2. TRUE 2.5D/3D Y-SORTED DEPTH RENDERING (Buildings, Trees, Lanterns, NPCs, Player!)
    const renderables = [];
    LANDMARKS.forEach((lm) => {
      renderables.push({
        sortY: lm.type === 'gapura' ? lm.y + 8 : (lm.type === 'pelaminan' ? lm.y + 28 : lm.y + 12),
        draw: () => {
          switch (lm.type) {
            case 'gapura': drawCandiBentar(ctx, lm); break;
            case 'tamansari': drawTamanSari(ctx, lm); break;
            case 'joglo': drawJogloHouse(ctx, lm, 'RUMAH KEBAYA'); break;
            case 'gamelan': drawBaleGamelan(ctx, lm); break;
            case 'beringin': drawBeringinKembar(ctx, lm); break;
            case 'wayang': drawSanggarWayang(ctx, lm); break;
            case 'galeri': drawJogloHouse(ctx, lm, 'GALERI'); break;
            case 'angkringan': drawAngkringanKado(ctx, lm); break;
            case 'tamu': drawJogloHouse(ctx, lm, 'BALE TAMU'); break;
            case 'pelaminan': drawPendopoAgung(ctx, lm); break;
          }
        }
      });
    });

    TREES.forEach((tr) => renderables.push({ sortY: tr.y, draw: () => drawTreeProp(ctx, tr) }));
    GARDEN_LANTERNS.forEach(([lx, ly]) => renderables.push({ sortY: ly, draw: () => drawGardenLantern(ctx, lx, ly) }));
    NPCS.forEach((npc) => renderables.push({ sortY: npc.y, draw: () => drawNpc(ctx, npc) }));
    renderables.push({
      sortY: game.player.y,
      draw: () => drawJavaneseCharacter(ctx, game.player.x, game.player.y, game.player.character === 'bride', game.player.facing, game.player.walkCycle, Boolean(game.player.isMoving))
    });

    renderables.sort((a, b) => a.sortY - b.sortY);
    for (const r of renderables) r.draw();

    // 2b. Always-legible floating landmark badges cleanly above roof tips
    drawLandmarkBadges(ctx);

    // 3. Drifting White Melati Petals, Golden Fireflies, Particles, Popups & Royal Fireworks
    ambientPetals.forEach((p, idx) => {
      const px = (p.x + Math.sin(game.time * 1.4 + p.phase) * 24 + game.time * 9) % WORLD_W;
      const py = (p.y + game.time * 11) % WORLD_H;
      if (idx % 3 === 0) {
        // Warm glowing Keraton firefly sparkle
        drawWarmGlow(ctx, px, py, 10, 0.35 + Math.sin(game.time * 4 + idx) * 0.15);
        ctx.fillStyle = '#fff5bd';
        ctx.fillRect(Math.round(px - 1), Math.round(py - 1), 3, 3);
      } else {
        ctx.fillStyle = 'rgba(255, 250, 232, 0.85)';
        ctx.fillRect(Math.round(px), Math.round(py), 4, 3);
      }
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

    // 4. Subtle Golden-Hour Javanese Tropical Sunbeams & Warm Atmospheric Vignette (Screen-Space)
    ctx.save();
    ctx.scale(dpr, dpr);
    const sunGrad = ctx.createLinearGradient(0, 0, w * 0.72, h * 0.78);
    sunGrad.addColorStop(0, 'rgba(255, 224, 140, 0.10)');
    sunGrad.addColorStop(0.55, 'rgba(255, 200, 100, 0.03)');
    sunGrad.addColorStop(1, 'rgba(38, 18, 8, 0.14)');
    ctx.fillStyle = sunGrad;
    ctx.fillRect(0, 0, w, h);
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
      const speed = (game.sprint || game.shiftHeld) ? 355 : 215;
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
        const path = Array.isArray(game.player.path) ? game.player.path : [];
        let wp = path.length ? path[0] : game.player.target;
        // Advance through reached intermediate waypoints cleanly
        while (path.length > 1 && Math.hypot(wp.x - game.player.x, wp.y - game.player.y) < 14) {
          path.shift();
          wp = path[0];
        }
        const tx = wp.x - game.player.x;
        const ty = wp.y - game.player.y;
        const dist = Math.hypot(tx, ty);
        if (path.length <= 1 && dist < 11) {
          const arrivedChap = game.player.target.chapter;
          game.player.target = null;
          game.player.path = [];
          game.player.vx = 0;
          game.player.vy = 0;
          if (arrivedChap !== null && arrivedChap !== undefined) {
            game.lastSteppedLandmark = arrivedChap;
            openChapter(arrivedChap);
            if (game.autoTour) {
              if (game.visited.size >= LANDMARKS.length || arrivedChap >= LANDMARKS.length - 1) {
                setAutoTour(false);
              } else {
                // Pause here until user clicks Close (× JALAN / backdrop / Esc), then resume to next pos!
                game.autoWaitingClose = true;
              }
            }
          }
        } else {
          game.player.vx = (tx / Math.max(1, dist)) * speed;
          game.player.vy = (ty / Math.max(1, dist)) * speed;
        }
      } else {
        game.player.vx = 0;
        game.player.vy = 0;
      }

      // Apply movement with clean X/Y axis-separated solid sliding collision!
      const prevX = game.player.x;
      const prevY = game.player.y;
      const nextX = game.player.x + game.player.vx * dt;
      const blockedX = isBlocked(nextX, game.player.y);
      if (!blockedX) game.player.x = nextX;
      const nextY = game.player.y + game.player.vy * dt;
      const blockedY = isBlocked(game.player.x, nextY);
      if (!blockedY) game.player.y = nextY;

      // Safety fallback: if an active A* waypoint ever snags on a corner, cleanly recompute A* path!
      if (game.player.target && Math.hypot(game.player.x - prevX, game.player.y - prevY) < 0.6) {
        if (!game.repathCooldown || game.time > game.repathCooldown) {
          game.repathCooldown = game.time + 0.35;
          navigateTo(game.player.target.x, game.player.target.y, game.player.target.chapter);
        }
      }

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
          addPopup(m.x, m.y - 16, '+1 MANGGAR ✿');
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
        // Auto-open chapter cleanly when walking manually onto an unvisited pad (don't hijack targeted A* transit!)
        const isTargetedTransit = Boolean(game.player.target && game.player.target.chapter !== null && game.player.target.chapter !== nearLm.id);
        if (!isTargetedTransit && game.lastSteppedLandmark !== nearLm.id) {
          game.lastSteppedLandmark = nearLm.id;
          if (!game.visited.has(nearLm.id)) {
            openChapter(nearLm.id);
            if (game.autoTour) {
              game.player.target = null;
              game.player.path = [];
              if (game.visited.size >= LANDMARKS.length || nearLm.id >= LANDMARKS.length - 1) setAutoTour(false);
              else game.autoWaitingClose = true;
            }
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
