(() => {
  const TEMPLATE_SLUG = 'modern-pixel-quest';
  const STORAGE_KEY = `orvia_rsvp_${TEMPLATE_SLUG}`;
  const params = new URLSearchParams(location.search);
  const isEditMode = params.get('edit') === '1';

  const cover = document.querySelector('#pq-cover');
  const openBtn = document.querySelector('#open-invitation');
  const toastEl = document.querySelector('#pq-toast');
  const toastTextEl = document.querySelector('#pq-toast-text');
  const toastCloseBtn = document.querySelector('#pq-toast-close');
  const audioEl = document.querySelector('#bg-music');
  const musicBtn = document.querySelector('#music-toggle');
  const charToggleBtn = document.querySelector('#char-toggle');
  const charToggleLabel = document.querySelector('#char-toggle-label');

  const viewportEl = document.querySelector('#pq-world-viewport');
  const stageTrack = document.querySelector('#app');
  const sections = [...document.querySelectorAll('#app > section.pq-section')];
  const skyCanvas = document.querySelector('#pq-sky-canvas');
  const gameCanvas = document.querySelector('#pq-game-canvas');

  const hudScore = document.querySelector('#hud-score');
  const hudCoins = document.querySelector('#hud-coins');
  const hudWorld = document.querySelector('#hud-world');
  const hudPercent = document.querySelector('#hud-percent');
  const hudProgressFill = document.querySelector('#hud-progress-fill');
  const finaleCoinsEl = document.querySelector('#finale-coins');
  const finaleScoreEl = document.querySelector('#finale-score');

  const ctrlLeft = document.querySelector('#ctrl-left');
  const ctrlRight = document.querySelector('#ctrl-right');
  const ctrlJump = document.querySelector('#ctrl-jump');
  const ctrlAuto = document.querySelector('#ctrl-auto');
  const ctrlAutoLabel = document.querySelector('#ctrl-auto-label');
  const ctrlMap = document.querySelector('#ctrl-map');
  const navDrawer = document.querySelector('#pq-nav');
  const navLinks = [...document.querySelectorAll('#pq-nav .pq-map-item')];
  const replayBtn = document.querySelector('#pq-replay-btn');

  function escapeHtml(value) {
    return String(value || '').replace(/[&<>'"]/g, (ch) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      "'": '&#39;',
      '"': '&quot;'
    })[ch]);
  }

  function hideToast() {
    if (!toastEl) return;
    clearTimeout(toastEl._timer);
    toastEl.classList.remove('is-show');
  }

  function showToast(msg, duration = 2600) {
    if (!toastEl) return;
    if (toastTextEl) {
      toastTextEl.textContent = msg;
    } else {
      toastEl.textContent = msg;
    }
    toastEl.classList.add('is-show');
    clearTimeout(toastEl._timer);
    toastEl._timer = setTimeout(hideToast, duration);
  }

  toastCloseBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    hideToast();
  });

  // Personalize guest name from ?to= / ?guest= / ?nama=
  const rawGuest = (params.get('to') || params.get('guest') || params.get('nama') || '').trim();
  if (rawGuest) {
    document.querySelectorAll('[data-guest-name]').forEach((el) => {
      el.textContent = rawGuest;
    });
    const guestInput = document.querySelector('#pq-guest-input');
    if (guestInput && !guestInput.value) guestInput.value = rawGuest;
  }

  // =========================================================
  // 8-BIT RETRO WEB AUDIO SYNTHESIZER (SFX + CHIPTUNE BGM)
  // =========================================================
  let audioCtx = null;
  let soundEnabled = false;
  let bgmTimer = null;
  let bgmStep = 0;

  function ensureAudioCtx() {
    if (!audioCtx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (Ctx) audioCtx = new Ctx();
    }
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playTone(freq, duration, type = 'square', gainVal = 0.06, delay = 0, slideTo = null) {
    if (!soundEnabled) return;
    const ctx = ensureAudioCtx();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo) {
      osc.frequency.exponentialRampToValueAtTime(slideTo, now + duration);
    }
    gain.gain.setValueAtTime(gainVal, now);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  const sfx = {
    start() {
      playTone(523.25, 0.1, 'square', 0.06, 0.0);
      playTone(659.25, 0.1, 'square', 0.06, 0.09);
      playTone(783.99, 0.1, 'square', 0.06, 0.18);
      playTone(1046.5, 0.22, 'square', 0.07, 0.27);
    },
    jump() {
      playTone(280, 0.14, 'square', 0.055, 0, 620);
    },
    coin() {
      playTone(987.77, 0.07, 'square', 0.06, 0);
      playTone(1318.51, 0.18, 'square', 0.06, 0.065);
    },
    bump() {
      playTone(220, 0.09, 'triangle', 0.08, 0, 140);
      playTone(659.25, 0.08, 'square', 0.05, 0.06);
      playTone(880.0, 0.14, 'square', 0.05, 0.13);
    },
    checkpoint() {
      playTone(587.33, 0.08, 'square', 0.05, 0);
      playTone(783.99, 0.08, 'square', 0.05, 0.08);
      playTone(1174.66, 0.18, 'square', 0.06, 0.16);
    },
    clear() {
      const notes = [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5];
      const times = [0, 0.11, 0.22, 0.34, 0.5, 0.62];
      const durs = [0.1, 0.1, 0.1, 0.14, 0.1, 0.35];
      notes.forEach((n, i) => playTone(n, durs[i], 'square', 0.065, times[i]));
    }
  };

  // Gentle cheerful 8-bit adventure wedding melody loop
  const BGM_MELODY = [
    523.25, 0, 659.25, 783.99, 659.25, 0, 587.33, 523.25,
    440.0, 0, 523.25, 659.25, 587.33, 0, 0, 0,
    523.25, 0, 659.25, 783.99, 880.0, 0, 783.99, 659.25,
    587.33, 659.25, 523.25, 0, 523.25, 0, 0, 0
  ];
  const BGM_BASS = [
    261.63, 0, 196.0, 0, 261.63, 0, 196.0, 0,
    220.0, 0, 164.81, 0, 196.0, 0, 146.83, 0,
    261.63, 0, 196.0, 0, 220.0, 0, 196.0, 0,
    174.61, 0, 196.0, 0, 261.63, 0, 0, 0
  ];

  function startBgmLoop() {
    if (bgmTimer) return;
    bgmTimer = setInterval(() => {
      if (!soundEnabled || document.hidden) return;
      const lead = BGM_MELODY[bgmStep % BGM_MELODY.length];
      const bass = BGM_BASS[bgmStep % BGM_BASS.length];
      if (lead > 0) playTone(lead, 0.16, 'square', 0.022);
      if (bass > 0) playTone(bass, 0.22, 'triangle', 0.032);
      bgmStep += 1;
    }, 240);
  }

  function stopBgmLoop() {
    if (bgmTimer) {
      clearInterval(bgmTimer);
      bgmTimer = null;
    }
  }

  function setMusicState(isPlaying) {
    soundEnabled = isPlaying;
    if (musicBtn) {
      musicBtn.classList.toggle('is-playing', isPlaying);
      musicBtn.setAttribute('aria-pressed', String(isPlaying));
    }
    if (isPlaying) {
      ensureAudioCtx();
      startBgmLoop();
    } else {
      stopBgmLoop();
      if (audioEl && !audioEl.paused) audioEl.pause();
    }
  }

  musicBtn?.addEventListener('click', () => {
    setMusicState(!soundEnabled);
    showToast(soundEnabled ? 'Musik & SFX 8-Bit Aktif!' : 'Audio Dijeda');
  });

  // =========================================================
  // LIVE COUNTDOWN TIMER
  // =========================================================
  const cdWrap = document.querySelector('[data-countdown-date]');
  if (cdWrap) {
    const targetTime = new Date(cdWrap.dataset.countdownDate).getTime();
    const updateCountdown = () => {
      const diff = Math.max(0, targetTime - Date.now());
      const days = Math.floor(diff / 86400000);
      const hours = Math.floor((diff % 86400000) / 3600000);
      const mins = Math.floor((diff % 3600000) / 60000);
      const secs = Math.floor((diff % 60000) / 1000);
      const setVal = (id, val) => {
        const el = document.querySelector(id);
        if (el) el.textContent = String(val).padStart(2, '0');
      };
      setVal('#cd-days', days);
      setVal('#cd-hours', hours);
      setVal('#cd-mins', mins);
      setVal('#cd-secs', secs);
    };
    updateCountdown();
    setInterval(updateCountdown, 1000);
  }

  // =========================================================
  // COPY BANK ACCOUNT NUMBER
  // =========================================================
  document.querySelectorAll('[data-copy-account]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const code = btn.closest('.pq-gift-card')?.querySelector('[data-copy-target]')?.textContent?.replace(/\s+/g, '') || '';
      if (!code) return;
      try {
        await navigator.clipboard.writeText(code);
      } catch {
        const ta = document.createElement('textarea');
        ta.value = code;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      sfx.coin();
      showToast(`Nomor rekening ${code} disalin!`);
    });
  });

  // =========================================================
  // GALLERY LIGHTBOX
  // =========================================================
  const lightbox = document.querySelector('#pq-lightbox');
  const lightboxImg = document.querySelector('#pq-lightbox-img');
  const lightboxClose = document.querySelector('#pq-lightbox-close');
  if (!isEditMode && lightbox && lightboxImg) {
    document.querySelectorAll('img.lightbox').forEach((img) => {
      img.addEventListener('click', () => {
        lightboxImg.src = img.src;
        lightboxImg.alt = img.alt || 'Pratinjau foto';
        lightbox.showModal();
      });
    });
    lightboxClose?.addEventListener('click', () => lightbox.close());
    lightbox.addEventListener('click', (e) => {
      if (e.target === lightbox) lightbox.close();
    });
  }

  // =========================================================
  // RSVP & GUESTBOOK (ORVIA PUBLIC API + LOCALSTORAGE FALLBACK)
  // =========================================================
  const rsvpForm = document.querySelector('#pq-rsvp-form');
  const rsvpList = document.querySelector('#pq-rsvp-list');
  const rsvpSummary = document.querySelector('#pq-rsvp-summary');
  const seedWishes = [
    {
      guest_name: 'Dimas & Ayu',
      attendance: 'hadir',
      guest_count: 2,
      message: 'Seru banget undangannya bisa dimainin! Selamat menempuh level baru Raka & Nadya!'
    },
    {
      guest_name: 'Bagas Pratama',
      attendance: 'hadir',
      guest_count: 1,
      message: 'Course clear sampai kastil! Semoga sakinah mawaddah warahmah selalu.'
    }
  ];

  const publicSlug = (params.get('publicSlug') || params.get('slug') || window.__ORVIA_PUBLIC_SLUG__ || '').trim().toLowerCase();
  const apiBase = publicSlug
    ? `${location.protocol}//${location.hostname === 'localhost' || location.hostname === '127.0.0.1' ? `${location.hostname}:4000` : location.host}/api/public/invitations/${encodeURIComponent(publicSlug)}/rsvps`
    : '';

  const attendanceLabel = {
    hadir: 'Hadir',
    ragu: 'Masih Ragu',
    tidak_hadir: 'Berhalangan'
  };

  function loadLocalWishes() {
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      if (Array.isArray(parsed) && parsed.length) return parsed;
    } catch {
      // ignore storage errors
    }
    return [...seedWishes];
  }

  function saveLocalWishes(list) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(list.slice(0, 60)));
    } catch {
      // ignore storage errors
    }
  }

  function renderWishes(list) {
    if (rsvpSummary) {
      const attending = list.filter((w) => w.attendance === 'hadir').length;
      const maybe = list.filter((w) => w.attendance === 'ragu').length;
      const declined = list.filter((w) => w.attendance === 'tidak_hadir').length;
      const setCount = (key, val) => {
        const el = rsvpSummary.querySelector(`[data-summary="${key}"]`);
        if (el) el.textContent = String(val);
      };
      setCount('attending', attending);
      setCount('maybe', maybe);
      setCount('declined', declined);
    }
    if (!rsvpList) return;
    if (!list.length) {
      rsvpList.innerHTML = '<p class="pq-muted">Belum ada ucapan. Jadilah player pertama yang menulis doa restu!</p>';
      return;
    }
    rsvpList.innerHTML = list.map((item) => {
      const att = ['hadir', 'ragu', 'tidak_hadir'].includes(item.attendance) ? item.attendance : 'hadir';
      const pax = att === 'hadir' && item.guest_count ? ` (${Number(item.guest_count)} org)` : '';
      return `<article class="pq-wish-item">
        <div class="pq-wish-head">
          <strong>${escapeHtml(item.guest_name)}</strong>
          <span class="pq-wish-badge is-${att}">${attendanceLabel[att]}${escapeHtml(pax)}</span>
        </div>
        <p>${escapeHtml(item.message)}</p>
      </article>`;
    }).join('');
  }

  let wishes = loadLocalWishes();
  renderWishes(wishes);

  if (apiBase && !isEditMode) {
    fetch(apiBase)
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && Array.isArray(data.rsvps)) {
          wishes = data.rsvps;
          renderWishes(wishes);
        }
      })
      .catch(() => {});
  }

  // =========================================================
  // EDIT MODE SHORT-CIRCUIT (DESIGN STUDIO COMPATIBILITY)
  // =========================================================
  if (isEditMode) {
    document.body.classList.add('pq-edit-mode');
    document.body.classList.remove('pq-locked');
    cover?.classList.add('is-opened');
    rsvpForm?.addEventListener('submit', (e) => e.preventDefault());
    return;
  }

  // =========================================================
  // PIXEL SPRITE MATRICES (GROOM & BRIDE — IDLE, WALK, JUMP)
  // =========================================================
  const GROOM_PAL = {
    k: '#161726',
    h: '#2b1d18',
    H: '#573c32',
    s: '#f7c89c',
    p: '#f295a0',
    n: '#1d325e',
    N: '#345594',
    w: '#ffffff',
    g: '#ffd447',
    r: '#e94560',
    b: '#3b2419'
  };

  const BRIDE_PAL = {
    k: '#1d1626',
    h: '#2d1d19',
    H: '#5c3f35',
    s: '#f9cfa6',
    p: '#f79ab0',
    g: '#ffd447',
    w: '#fffcff',
    W: '#e2dff2',
    v: '#dbe8ff',
    r: '#ff4d7d',
    f: '#42c76a'
  };

  const GROOM_FRAMES = {
    idle: [
      '   rrrrrr   ',
      '  rrrrrrrrr ',
      '  khhhhhhk  ',
      '  kssssssk  ',
      '  kskssskk  ',
      '  kspssspk  ',
      '   kssssk   ',
      '  knkwwknk  ',
      ' knnkggknnk ',
      ' knNkwkwnnk ',
      ' ksnkwwknsk ',
      '  kknnnnkk  ',
      '   knnnnk   ',
      '   knkknk   ',
      '  kbbkkbbk  '
    ],
    walk1: [
      '   rrrrrr   ',
      '  rrrrrrrrr ',
      '  khhhhhhk  ',
      '  kssssssk  ',
      '  kskssskk  ',
      '  kspssspk  ',
      '   kssssk   ',
      '  knkwwknk  ',
      ' knnkggknnk ',
      'ksnnkwkwnnk ',
      ' kknkwwknnsk',
      '   knnnnkk  ',
      '  knnkknnk  ',
      ' kbbk  kbbk ',
      '            '
    ],
    walk2: [
      '   rrrrrr   ',
      '  rrrrrrrrr ',
      '  khhhhhhk  ',
      '  kssssssk  ',
      '  kskssskk  ',
      '  kspssspk  ',
      '   kssssk   ',
      '  knkwwknk  ',
      ' knnkggknnk ',
      ' knNkwkwnnsk',
      ' ksnkwwknkk ',
      '   knnnnk   ',
      '   knkknk   ',
      '  kbbk kbbk ',
      '            '
    ],
    jump: [
      '   rrrrrr  k',
      '  rrrrrrrrks',
      '  khhhhhhkn ',
      '  ksssssskn ',
      '  kskssskk  ',
      '  kspssspk  ',
      '   kssssk   ',
      ' kknkwwknk  ',
      'ksnnkggknnk ',
      '  knkwkwnnk ',
      '   knnnnkk  ',
      '  knnk knnk ',
      ' kbbk   kbbk',
      '            ',
      '            '
    ]
  };

  const BRIDE_FRAMES = {
    idle: [
      '    kggk    ',
      '  kkhhhhkk  ',
      ' khhHHHHhhk ',
      ' khsssssshk ',
      ' khskssskhk ',
      ' khspsssphk ',
      ' kvksssskvk ',
      ' kvkwwwwkvk ',
      ' kkswrrwskk ',
      '  kwwrfwwk  ',
      '  kwwwwwwk  ',
      ' kwwwWWwwwk ',
      ' kwwwwwwwwk ',
      'kwwwWWWWwwwk',
      'kggggggggggk'
    ],
    walk1: [
      '    kggk    ',
      '  kkhhhhkk  ',
      ' khhHHHHhhk ',
      ' khsssssshk ',
      ' khskssskhk ',
      ' khspsssphk ',
      ' kvksssskvk ',
      ' kvkwwwwkvk ',
      ' kkswrrwskk ',
      '  kwwrfwwk  ',
      '  kwwwwwwk  ',
      ' kwwwWWwwwk ',
      'kwwwwwwwwwwk',
      'kggggggggggk',
      '  kggk kggk '
    ],
    walk2: [
      '    kggk    ',
      '  kkhhhhkk  ',
      ' khhHHHHhhk ',
      ' khsssssshk ',
      ' khskssskhk ',
      ' khspsssphk ',
      ' kvksssskvk ',
      ' kvkwwwwkvk ',
      ' kkswrrwskk ',
      '  kwwrfwwk  ',
      '  kwwwwwwk  ',
      ' kwwwWWwwwk ',
      ' kwwwwwwwwk ',
      'kggggggggggk',
      '   kggkkggk '
    ],
    jump: [
      '    kggk    ',
      '  kkhhhhkk  ',
      ' khhHHHHhhk ',
      ' khsssssshk ',
      ' khskssskhk ',
      ' khspsssphk ',
      'skvksssskvks',
      ' kvkwwwwkvk ',
      '  kwwrrwwk  ',
      '  kwwwwwwk  ',
      ' kwwwWWwwwk ',
      'kwwwwwwwwwwk',
      'kggggggggggk',
      '            ',
      '            '
    ]
  };

  // =========================================================
  // MARIO-STYLE PLATFORMER GAME STATE & WORLD GENERATION
  // =========================================================
  const TRIVIA_NOTES = [
    'BONUS! Raka & Nadya bertemu pertama kali di komunitas game indie!',
    'POWER UP! Cinta +100 HP untuk kedua mempelai!',
    'FUN FACT: Kencan pertama mereka di kedai kopi Dago Bandung!',
    'SECRET BLOCK! Jangan lupa isi buku tamu & RSVP di Stage 1-9!',
    'COIN BONUS! Terima kasih sudah ikut berpetualang!',
    'QUEST TIP: Kamu bisa ganti karakter P1/P2 di pojok kanan atas!',
    'HEART UP! Doa restu kalian adalah kekuatan terbesar kami!',
    'BONUS STAGE! Sedikit lagi sampai di Kastil Pernikahan!',
    'FINAL BOOST! Lompat dan raih bendera kastil di Stage 1-10!'
  ];

  const stageCount = sections.length;
  let viewW = window.innerWidth;
  let stageStride = viewW;
  let worldMaxX = Math.max(1, (stageCount - 1) * stageStride);

  const game = {
    started: false,
    score: 0,
    coins: 0,
    currentStage: 0,
    reachedStages: new Set([0]),
    cleared: false,
    autoWalk: false,
    autoPauseTimer: 0,
    targetWorldX: null,
    time: 0,
    flagDrop: 0,
    player: {
      worldX: 0,
      vx: 0,
      y: 0,
      vy: 0,
      grounded: true,
      facing: 1,
      walkCycle: 0,
      character: 'groom'
    },
    input: {
      left: false,
      right: false
    },
    coinsList: [],
    blocksList: [],
    pipesList: [],
    checkpoints: [],
    particles: [],
    popups: [],
    fireworks: []
  };

  function buildWorldEntities() {
    game.coinsList = [];
    game.blocksList = [];
    game.pipesList = [];
    game.checkpoints = [];

    // Use normalized coordinates u in [0, stageCount - 1] so resizing never breaks positions!
    for (let i = 0; i < stageCount - 1; i += 1) {
      // 4 coins in a playful Mario arc between stage i and i+1
      const coinOffsets = [0.22, 0.34, 0.46, 0.68];
      const coinHeights = [22, 46, 46, 22];
      coinOffsets.forEach((off, idx) => {
        game.coinsList.push({
          u: i + off,
          height: coinHeights[idx],
          collected: false
        });
      });

      // 1 interactive ? Question Block per segment
      game.blocksList.push({
        u: i + 0.54,
        height: 58,
        hit: false,
        bounce: 0,
        note: TRIVIA_NOTES[i % TRIVIA_NOTES.length]
      });

      // Decorative Mario green warp pipe
      game.pipesList.push({
        u: i + 0.8,
        h: 28 + (i % 2) * 10
      });

      // Stage checkpoint flagpole at start of stage i+1 (except final castle)
      if (i + 1 < stageCount - 1) {
        game.checkpoints.push({
          u: i + 1,
          stageIndex: i + 1,
          raised: false,
          flagProgress: 0
        });
      }
    }
  }
  buildWorldEntities();

  function addScore(pts, screenX, screenY, label) {
    game.score += pts;
    if (hudScore) hudScore.textContent = String(game.score).padStart(6, '0');
    if (finaleScoreEl) finaleScoreEl.textContent = String(game.score);
    if (screenX != null && screenY != null) {
      game.popups.push({
        x: screenX,
        y: screenY,
        text: label || `+${pts}`,
        life: 1.0
      });
    }
  }

  function addCoin(screenX, screenY) {
    game.coins += 1;
    if (hudCoins) {
      hudCoins.innerHTML = `<span class="pq-coin-dot" aria-hidden="true"></span>×${String(game.coins).padStart(2, '0')}`;
    }
    if (finaleCoinsEl) finaleCoinsEl.textContent = String(game.coins);
    addScore(100, screenX, screenY, '+100');
  }

  function spawnParticles(x, y, color, count = 6, type = 'square') {
    for (let i = 0; i < count; i += 1) {
      const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.5;
      const spd = 45 + Math.random() * 90;
      game.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 40,
        color,
        size: type === 'heart' ? 5 : 4,
        life: 0.75 + Math.random() * 0.35,
        type
      });
    }
  }

  function spawnFirework(w, h) {
    const colors = ['#ffd447', '#ff5c8a', '#5ce6ff', '#7dff8b', '#ffffff'];
    const cx = w * (0.15 + Math.random() * 0.7);
    const cy = h * (0.12 + Math.random() * 0.34);
    const col = colors[Math.floor(Math.random() * colors.length)];
    for (let i = 0; i < 16; i += 1) {
      const ang = (Math.PI * 2 * i) / 16;
      const spd = 38 + Math.random() * 68;
      game.fireworks.push({
        x: cx,
        y: cy,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        color: col,
        life: 0.9 + Math.random() * 0.5
      });
    }
  }

  function updateStageSizing() {
    const prevProgress = worldMaxX > 0 ? game.player.worldX / worldMaxX : 0;
    viewW = window.innerWidth;
    stageStride = viewW;
    worldMaxX = Math.max(1, (stageCount - 1) * stageStride);
    sections.forEach((sec) => {
      sec.style.width = `${stageStride}px`;
    });
    game.player.worldX = prevProgress * worldMaxX;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (skyCanvas && viewportEl) {
      const rect = viewportEl.getBoundingClientRect();
      skyCanvas.width = Math.max(1, Math.floor(rect.width * dpr));
      skyCanvas.height = Math.max(1, Math.floor(rect.height * dpr));
    }
    if (gameCanvas) {
      const rect = gameCanvas.getBoundingClientRect();
      gameCanvas.width = Math.max(1, Math.floor(rect.width * dpr));
      gameCanvas.height = Math.max(1, Math.floor(rect.height * dpr));
    }
  }

  function triggerJump() {
    if (!game.started) return;
    if (game.player.grounded) {
      game.player.vy = 460;
      game.player.grounded = false;
      sfx.jump();
      const playerScreenX = getPlayerScreenX();
      const groundScreenY = getGroundY() - game.player.y;
      spawnParticles(playerScreenX, groundScreenY, '#fff3c4', 5, 'square');
    }
  }

  function setAutoWalk(enabled) {
    game.autoWalk = enabled;
    game.autoPauseTimer = 0;
    if (enabled) game.targetWorldX = null;
    if (ctrlAuto) {
      ctrlAuto.classList.toggle('is-active', enabled);
      ctrlAuto.setAttribute('aria-pressed', String(enabled));
    }
    if (ctrlAutoLabel) {
      ctrlAutoLabel.textContent = enabled ? 'AUTO ❚❚' : 'AUTO ▶';
    }
  }

  function walkToStage(index) {
    const clamped = Math.max(0, Math.min(stageCount - 1, index));
    setAutoWalk(false);
    game.targetWorldX = clamped * stageStride;
    navDrawer?.classList.remove('is-open');
    ctrlMap?.setAttribute('aria-expanded', 'false');
    ctrlMap?.classList.remove('is-active');
  }

  function updateStageIndicators() {
    const progress = worldMaxX > 0 ? Math.max(0, Math.min(1, game.player.worldX / worldMaxX)) : 0;
    const pct = Math.round(progress * 100);
    const stageIdx = Math.max(0, Math.min(stageCount - 1, Math.round(game.player.worldX / stageStride)));

    if (hudPercent) hudPercent.textContent = `${pct}%`;
    if (hudProgressFill) hudProgressFill.style.width = `${pct}%`;

    if (stageIdx !== game.currentStage) {
      game.currentStage = stageIdx;
      const worldLabel = sections[stageIdx]?.dataset.world || `1-${stageIdx + 1}`;
      if (hudWorld) hudWorld.textContent = worldLabel;
      navLinks.forEach((a, idx) => a.classList.toggle('is-current', idx === stageIdx));

      if (!game.reachedStages.has(stageIdx)) {
        game.reachedStages.add(stageIdx);
        if (stageIdx > 0 && stageIdx < stageCount - 1) {
          addScore(150);
        }
      }
    }

    // Trigger Course Clear Celebration when player reaches the Final Castle!
    if (!game.cleared && progress >= 0.965) {
      game.cleared = true;
      setAutoWalk(false);
      sfx.clear();
      addScore(1000, getPlayerScreenX(), getGroundY() - 72, 'CLEAR +1000');
      showToast('COURSE CLEAR! Selamat datang di Kastil Raka & Nadya!', 3800);
      if (skyCanvas) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        for (let f = 0; f < 4; f += 1) {
          setTimeout(() => spawnFirework(skyCanvas.width / dpr, skyCanvas.height / dpr), f * 260);
        }
      }
    }
  }

  // Hook RSVP submit to grant bonus score & sound effect!
  rsvpForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const guestName = rsvpForm.guestName.value.trim();
    const attendance = rsvpForm.attendance.value;
    const guestCount = attendance === 'tidak_hadir' ? 0 : Math.max(1, Math.min(20, Number(rsvpForm.guestCount.value) || 1));
    const message = rsvpForm.message.value.trim();

    if (!guestName || !message) {
      showToast('Mohon isi nama dan ucapan terlebih dahulu.');
      return;
    }

    const payload = { guestName, attendance, guestCount, message };
    let savedEntry = {
      guest_name: guestName,
      attendance,
      guest_count: guestCount,
      message,
      created_at: new Date().toISOString()
    };

    if (apiBase) {
      try {
        const res = await fetch(apiBase, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
        if (res.ok) {
          const data = await res.json();
          if (data?.rsvp) savedEntry = data.rsvp;
        }
      } catch {
        // fallback seamlessly to localStorage
      }
    }

    wishes = [savedEntry, ...wishes];
    saveLocalWishes(wishes);
    renderWishes(wishes);
    rsvpForm.message.value = '';
    sfx.checkpoint();
    addScore(500, getPlayerScreenX(), getGroundY() - 60, 'RSVP +500');
    showToast('SAVE COMPLETE! Ucapan & RSVP tersimpan (+500 PTS)!');
  });

  // =========================================================
  // CONTROLS (KEYBOARD, ON-SCREEN GAMEPAD, TOUCH SWIPE, WHEEL)
  // =========================================================
  function isTypingTarget(el) {
    if (!el) return false;
    const tag = el.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
  }

  window.addEventListener('keydown', (e) => {
    if (!game.started || isTypingTarget(document.activeElement)) return;
    if (e.code === 'ArrowRight' || e.code === 'KeyD') {
      e.preventDefault();
      setAutoWalk(false);
      game.targetWorldX = null;
      game.input.right = true;
      ctrlRight?.classList.add('is-pressed');
    } else if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
      e.preventDefault();
      setAutoWalk(false);
      game.targetWorldX = null;
      game.input.left = true;
      ctrlLeft?.classList.add('is-pressed');
    } else if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
      e.preventDefault();
      ctrlJump?.classList.add('is-pressed');
      triggerJump();
    }
  });

  window.addEventListener('keyup', (e) => {
    if (e.code === 'ArrowRight' || e.code === 'KeyD') {
      game.input.right = false;
      ctrlRight?.classList.remove('is-pressed');
    } else if (e.code === 'ArrowLeft' || e.code === 'KeyA') {
      game.input.left = false;
      ctrlLeft?.classList.remove('is-pressed');
    } else if (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') {
      ctrlJump?.classList.remove('is-pressed');
    }
  });

  function bindHoldButton(btn, keyName) {
    if (!btn) return;
    const down = (e) => {
      e.preventDefault();
      if (!game.started) return;
      setAutoWalk(false);
      game.targetWorldX = null;
      game.input[keyName] = true;
      btn.classList.add('is-pressed');
    };
    const up = (e) => {
      e.preventDefault();
      game.input[keyName] = false;
      btn.classList.remove('is-pressed');
    };
    btn.addEventListener('pointerdown', down);
    btn.addEventListener('pointerup', up);
    btn.addEventListener('pointerleave', up);
    btn.addEventListener('pointercancel', up);
  }

  bindHoldButton(ctrlLeft, 'left');
  bindHoldButton(ctrlRight, 'right');

  ctrlJump?.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    ctrlJump.classList.add('is-pressed');
    triggerJump();
  });
  ctrlJump?.addEventListener('pointerup', () => ctrlJump.classList.remove('is-pressed'));
  ctrlJump?.addEventListener('pointerleave', () => ctrlJump.classList.remove('is-pressed'));

  gameCanvas?.addEventListener('pointerdown', () => {
    triggerJump();
  });

  ctrlAuto?.addEventListener('click', () => {
    if (!game.started) return;
    if (game.player.worldX >= worldMaxX - 10) {
      game.player.worldX = 0;
      game.cleared = false;
      game.flagDrop = 0;
    }
    setAutoWalk(!game.autoWalk);
    if (game.autoWalk) showToast('Mode Jalan Otomatis Aktif!');
  });

  ctrlMap?.addEventListener('click', () => {
    const isOpen = navDrawer?.classList.toggle('is-open');
    ctrlMap.setAttribute('aria-expanded', String(Boolean(isOpen)));
    ctrlMap.classList.toggle('is-active', Boolean(isOpen));
  });

  navLinks.forEach((link) => {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      const idx = Number(link.dataset.stageIndex) || 0;
      walkToStage(idx);
    });
  });

  charToggleBtn?.addEventListener('click', () => {
    game.player.character = game.player.character === 'groom' ? 'bride' : 'groom';
    if (charToggleLabel) {
      charToggleLabel.textContent = game.player.character === 'groom' ? 'P1' : 'P2';
    }
    sfx.coin();
    showToast(game.player.character === 'groom' ? 'Karakter: Player 1 (Raka)' : 'Karakter: Player 2 (Nadya)');
  });

  replayBtn?.addEventListener('click', () => {
    game.player.worldX = 0;
    game.player.vx = 0;
    game.player.y = 0;
    game.player.vy = 0;
    game.player.facing = 1;
    game.cleared = false;
    game.flagDrop = 0;
    game.targetWorldX = null;
    setAutoWalk(false);
    buildWorldEntities();
    sfx.start();
    showToast('Petualangan dimulai kembali dari World 1-1!');
  });

  // Touch horizontal drag on world viewport walks the character smoothly!
  let touchStartX = null;
  let touchStartY = null;
  let touchDraggingHorizontal = false;

  viewportEl?.addEventListener('touchstart', (e) => {
    if (!game.started || e.touches.length !== 1) return;
    if (isTypingTarget(e.target)) return;
    touchStartX = e.touches[0].clientX;
    touchStartY = e.touches[0].clientY;
    touchDraggingHorizontal = false;
  }, { passive: true });

  viewportEl?.addEventListener('touchmove', (e) => {
    if (touchStartX === null || !game.started || e.touches.length !== 1) return;
    const dx = e.touches[0].clientX - touchStartX;
    const dy = e.touches[0].clientY - touchStartY;
    if (!touchDraggingHorizontal && Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * 1.3) {
      touchDraggingHorizontal = true;
      setAutoWalk(false);
      game.targetWorldX = null;
    }
    if (touchDraggingHorizontal) {
      const deltaWorld = -dx * 1.15;
      const prevX = game.player.worldX;
      let nextX = Math.max(0, Math.min(worldMaxX, prevX + deltaWorld));
      for (const pipe of game.pipesList) {
        const pipeLeft = pipe.u * stageStride;
        const pipeRight = pipeLeft + 34;
        if (game.player.y < pipe.h - 2) {
          if (nextX > prevX && prevX + 14 <= pipeLeft + 6 && nextX + 14 > pipeLeft) {
            nextX = pipeLeft - 14;
          } else if (nextX < prevX && prevX - 14 >= pipeRight - 6 && nextX - 14 < pipeRight) {
            nextX = pipeRight + 14;
          }
        }
      }
      game.player.worldX = nextX;
      if (Math.abs(nextX - prevX) > 0.5) {
        game.player.facing = nextX > prevX ? 1 : -1;
        game.player.walkCycle += Math.abs(nextX - prevX) * 0.04;
      }
      touchStartX = e.touches[0].clientX;
      touchStartY = e.touches[0].clientY;
    }
  }, { passive: true });

  viewportEl?.addEventListener('touchend', () => {
    touchStartX = null;
    touchStartY = null;
    touchDraggingHorizontal = false;
  });

  // Mouse wheel horizontal/vertical scroll outside scrollable card drives character smoothly!
  viewportEl?.addEventListener('wheel', (e) => {
    if (!game.started) return;
    const card = e.target.closest('.pq-stage-card');
    if (card && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      const canScrollDown = e.deltaY > 0 && card.scrollTop + card.clientHeight < card.scrollHeight - 2;
      const canScrollUp = e.deltaY < 0 && card.scrollTop > 2;
      if (canScrollDown || canScrollUp) return;
    }
    e.preventDefault();
    setAutoWalk(false);
    game.targetWorldX = null;
    const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    game.player.vx = Math.max(-520, Math.min(520, game.player.vx + delta * 3.2));
  }, { passive: false });

  // =========================================================
  // RENDERING HELPERS (SKY BIOME + MARIO STAGE CANVAS)
  // =========================================================
  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function lerpRgb(c1, c2, t) {
    const r = Math.round(lerp(c1[0], c2[0], t));
    const g = Math.round(lerp(c1[1], c2[1], t));
    const b = Math.round(lerp(c1[2], c2[2], t));
    return `rgb(${r},${g},${b})`;
  }

  function getBiomeColors(p) {
    // p in [0..1]: 0..0.45 Sunny Mario Day, 0.45..0.75 Golden Sunset, 0.75..1.0 Starlight Castle Night
    const dayTop = [42, 102, 232];
    const dayBot = [154, 214, 255];
    const sunTop = [74, 58, 148];
    const sunBot = [245, 148, 102];
    const nightTop = [12, 19, 48];
    const nightBot = [36, 54, 110];

    if (p < 0.45) {
      const t = Math.max(0, (p - 0.25) / 0.2);
      return {
        top: lerpRgb(dayTop, sunTop, t * 0.3),
        bot: lerpRgb(dayBot, sunBot, t * 0.3),
        hillFar: '#279e54',
        hillNear: '#32bd64',
        cloud: '#ffffff',
        cloudShade: '#cfe4ff',
        starAlpha: 0,
        brick: '#c96530',
        brickHi: '#ec9256',
        brickDark: '#692a0e',
        grass: '#38c759',
        grassHi: '#7ef28a'
      };
    }
    if (p < 0.76) {
      const t = (p - 0.45) / 0.31;
      return {
        top: lerpRgb(sunTop, nightTop, t * 0.65),
        bot: lerpRgb(sunBot, nightBot, t * 0.65),
        hillFar: lerpRgb([39, 158, 84], [30, 82, 62], t),
        hillNear: lerpRgb([50, 189, 100], [42, 114, 78], t),
        cloud: lerpRgb([255, 224, 196], [110, 122, 170], t),
        cloudShade: lerpRgb([224, 142, 120], [62, 72, 118], t),
        starAlpha: Math.max(0, (t - 0.35) * 1.4),
        brick: lerpRgb([201, 101, 48], [108, 86, 138], t),
        brickHi: lerpRgb([236, 146, 86], [148, 124, 178], t),
        brickDark: lerpRgb([105, 42, 14], [46, 36, 70], t),
        grass: lerpRgb([56, 199, 89], [54, 158, 106], t),
        grassHi: lerpRgb([126, 242, 138], [104, 214, 152], t)
      };
    }
    return {
      top: `rgb(${nightTop.join(',')})`,
      bot: `rgb(${nightBot.join(',')})`,
      hillFar: '#1b4d38',
      hillNear: '#266b4c',
      cloud: '#4a578a',
      cloudShade: '#2d3761',
      starAlpha: 1,
      brick: '#645285',
      brickHi: '#8d79b3',
      brickDark: '#2c2245',
      grass: '#369e6a',
      grassHi: '#68d698'
    };
  }

  function getPlayerScreenX() {
    return Math.min(viewW * 0.28, 220);
  }

  function getGroundY() {
    if (!gameCanvas) return 96;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    return gameCanvas.height / dpr - 36;
  }

  function drawPixelSprite(ctx, grid, palette, cx, bottomY, scale, flipX = false) {
    const rows = grid.length;
    const cols = grid[0].length;
    const drawW = cols * scale;
    const drawH = rows * scale;
    const startX = Math.round(cx - drawW / 2);
    const startY = Math.round(bottomY - drawH);

    for (let r = 0; r < rows; r += 1) {
      const row = grid[r];
      for (let c = 0; c < cols; c += 1) {
        const ch = row[c];
        const col = palette[ch];
        if (!col) continue;
        const dc = flipX ? (cols - 1 - c) : c;
        ctx.fillStyle = col;
        ctx.fillRect(startX + dc * scale, startY + r * scale, scale, scale);
      }
    }
  }

  function drawSkyScene(progress) {
    if (!skyCanvas) return;
    const ctx = skyCanvas.getContext('2d');
    if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = skyCanvas.width / dpr;
    const h = skyCanvas.height / dpr;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.imageSmoothingEnabled = false;

    const biome = getBiomeColors(progress);
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, biome.top);
    grad.addColorStop(1, biome.bot);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Twinkling pixel stars in twilight/night
    if (biome.starAlpha > 0.02) {
      ctx.fillStyle = `rgba(255, 248, 200, ${Math.min(1, biome.starAlpha)})`;
      for (let i = 0; i < 38; i += 1) {
        const sx = ((i * 137.5 - game.player.worldX * 0.04) % (w + 40) + (w + 40)) % (w + 40) - 20;
        const sy = 16 + ((i * 61) % Math.max(80, Math.floor(h * 0.58)));
        const twinkle = Math.sin(game.time * 3.5 + i) > -0.35 ? 3 : 2;
        ctx.fillRect(Math.round(sx), Math.round(sy), twinkle, twinkle);
      }
    }

    // Parallax fluffy pixel clouds
    const cloudOffset = game.player.worldX * 0.14 + game.time * 8;
    for (let i = 0; i < 6; i += 1) {
      const span = w + 180;
      const cx = (((i * 220 - cloudOffset) % span) + span) % span - 90;
      const cy = 28 + (i % 3) * 46;
      ctx.fillStyle = biome.cloudShade;
      ctx.fillRect(Math.round(cx), Math.round(cy + 16), 72, 10);
      ctx.fillStyle = biome.cloud;
      ctx.fillRect(Math.round(cx + 8), Math.round(cy + 8), 56, 14);
      ctx.fillRect(Math.round(cx + 18), Math.round(cy), 34, 14);
      ctx.fillRect(Math.round(cx + 2), Math.round(cy + 12), 68, 10);
    }

    // Parallax pixel hills sitting cleanly right above the ground canvas
    const horizonY = h - parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--game-h')) + 46;
    const farShift = game.player.worldX * 0.22;
    ctx.fillStyle = biome.hillFar;
    for (let i = -1; i < Math.ceil(w / 240) + 2; i += 1) {
      const hx = i * 240 - (farShift % 240);
      ctx.beginPath();
      ctx.moveTo(hx, horizonY + 80);
      ctx.quadraticCurveTo(hx + 120, horizonY - 90, hx + 240, horizonY + 80);
      ctx.fill();
    }

    const nearShift = game.player.worldX * 0.42;
    ctx.fillStyle = biome.hillNear;
    for (let i = -1; i < Math.ceil(w / 190) + 2; i += 1) {
      const hx = i * 190 - (nearShift % 190);
      ctx.beginPath();
      ctx.moveTo(hx, horizonY + 80);
      ctx.quadraticCurveTo(hx + 95, horizonY - 46, hx + 190, horizonY + 80);
      ctx.fill();
    }

    // 8-bit Fireworks particles in the sky!
    for (let i = game.fireworks.length - 1; i >= 0; i -= 1) {
      const fw = game.fireworks[i];
      ctx.globalAlpha = Math.max(0, fw.life);
      ctx.fillStyle = fw.color;
      ctx.fillRect(Math.round(fw.x), Math.round(fw.y), 4, 4);
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  function drawGameStage(progress) {
    if (!gameCanvas) return;
    const ctx = gameCanvas.getContext('2d');
    if (!ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = gameCanvas.width / dpr;
    const h = gameCanvas.height / dpr;
    const groundY = h - 36;
    const playerScreenX = getPlayerScreenX();
    const camX = game.player.worldX - playerScreenX;
    const biome = getBiomeColors(progress);

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = false;

    // 1. Scrolling Mario Grass & Brick Ground
    const tileW = 32;
    const brickStart = -(Math.floor(camX) % tileW) - tileW;
    ctx.fillStyle = biome.brick;
    ctx.fillRect(0, groundY + 8, w, h - groundY - 8);

    for (let row = 0; row < 2; row += 1) {
      const y = groundY + 8 + row * 14;
      const rowOff = row % 2 === 1 ? tileW / 2 : 0;
      for (let x = brickStart - tileW; x < w + tileW; x += tileW) {
        const bx = Math.round(x + rowOff);
        ctx.fillStyle = biome.brickHi;
        ctx.fillRect(bx, y, tileW, 2);
        ctx.fillRect(bx, y, 2, 14);
        ctx.fillStyle = biome.brickDark;
        ctx.fillRect(bx, y + 12, tileW, 2);
        ctx.fillRect(bx + tileW - 2, y, 2, 14);
      }
    }

    // Lush pixel grass cap
    ctx.fillStyle = '#134a22';
    ctx.fillRect(0, groundY, w, 2);
    ctx.fillStyle = biome.grassHi;
    ctx.fillRect(0, groundY + 2, w, 3);
    ctx.fillStyle = biome.grass;
    ctx.fillRect(0, groundY + 5, w, 4);
    ctx.fillStyle = '#134a22';
    ctx.fillRect(0, groundY + 9, w, 2);

    // 2. Green Warp Pipes
    game.pipesList.forEach((pipe) => {
      const sx = pipe.u * stageStride - camX;
      if (sx < -60 || sx > w + 60) return;
      const pw = 34;
      const ph = pipe.h;
      const py = groundY - ph;
      // Body
      ctx.fillStyle = '#0c451b';
      ctx.fillRect(Math.round(sx + 3), py + 11, pw - 6, ph - 11);
      ctx.fillStyle = '#25a347';
      ctx.fillRect(Math.round(sx + 5), py + 11, pw - 10, ph - 11);
      ctx.fillStyle = '#7bf08d';
      ctx.fillRect(Math.round(sx + 8), py + 11, 5, ph - 11);
      // Lip
      ctx.fillStyle = '#0c451b';
      ctx.fillRect(Math.round(sx), py, pw, 12);
      ctx.fillStyle = '#25a347';
      ctx.fillRect(Math.round(sx + 2), py + 2, pw - 4, 8);
      ctx.fillStyle = '#7bf08d';
      ctx.fillRect(Math.round(sx + 6), py + 2, 6, 8);
    });

    // 3. Stage Checkpoint Poles
    game.checkpoints.forEach((cp) => {
      const sx = cp.u * stageStride - camX;
      if (sx < -40 || sx > w + 40) return;
      const poleH = 62;
      ctx.fillStyle = '#d7e0f5';
      ctx.fillRect(Math.round(sx - 2), groundY - poleH, 4, poleH);
      ctx.fillStyle = cp.raised ? '#ffd447' : '#8594ba';
      ctx.fillRect(Math.round(sx - 4), groundY - poleH - 6, 8, 8);
      // Pennant rises when passed
      const fy = groundY - 20 - cp.flagProgress * 38;
      ctx.fillStyle = cp.raised ? '#ff4d7d' : '#52628a';
      ctx.fillRect(Math.round(sx + 2), Math.round(fy), 22, 12);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(Math.round(sx + 9), Math.round(fy + 4), 6, 4);
    });

    // 4. Interactive ? Question Blocks
    game.blocksList.forEach((blk) => {
      const sx = blk.u * stageStride - camX;
      if (sx < -40 || sx > w + 40) return;
      const size = 26;
      const by = groundY - blk.height - size - blk.bounce;
      ctx.fillStyle = '#472606';
      ctx.fillRect(Math.round(sx - size / 2), Math.round(by), size, size);
      ctx.fillStyle = blk.hit ? '#8b7355' : '#f7b731';
      ctx.fillRect(Math.round(sx - size / 2 + 2), Math.round(by + 2), size - 4, size - 4);
      if (!blk.hit) {
        ctx.fillStyle = '#fff0a6';
        ctx.fillRect(Math.round(sx - size / 2 + 2), Math.round(by + 2), size - 4, 3);
        ctx.fillStyle = '#ffffff';
        ctx.font = 'bold 13px "Press Start 2P", monospace';
        ctx.textAlign = 'center';
        ctx.fillText('?', Math.round(sx + 1), Math.round(by + 19));
      } else {
        ctx.fillStyle = '#5c4a35';
        ctx.fillRect(Math.round(sx - 3), Math.round(by + 11), 6, 4);
      }
    });

    // 5. Spinning Golden Pixel Coins
    const coinStretch = Math.max(0.25, Math.abs(Math.cos(game.time * 5)));
    game.coinsList.forEach((c) => {
      if (c.collected) return;
      const sx = c.u * stageStride - camX;
      if (sx < -30 || sx > w + 30) return;
      const cy = groundY - c.height - Math.sin(game.time * 4 + c.u * 4) * 3;
      const cw = Math.max(4, Math.round(14 * coinStretch));
      ctx.fillStyle = '#6e4200';
      ctx.fillRect(Math.round(sx - cw / 2 - 2), Math.round(cy - 10), cw + 4, 20);
      ctx.fillStyle = '#ffd447';
      ctx.fillRect(Math.round(sx - cw / 2), Math.round(cy - 8), cw, 16);
      if (cw >= 8) {
        ctx.fillStyle = '#fff7c2';
        ctx.fillRect(Math.round(sx - cw / 2 + 2), Math.round(cy - 6), 3, 12);
      }
    });

    // 6. Final Wedding Castle, Goal Flagpole & Partner NPC at Stage 1-10!
    const finaleWorldX = (stageCount - 1) * stageStride;
    const finaleSx = finaleWorldX - camX;
    if (finaleSx > -180 && finaleSx < w + 260) {
      // Flagpole
      const flagX = Math.round(finaleSx + 54);
      ctx.fillStyle = '#e2e8f8';
      ctx.fillRect(flagX, groundY - 96, 4, 96);
      ctx.fillStyle = '#ffd447';
      ctx.fillRect(flagX - 3, groundY - 103, 10, 8);
      const bannerY = Math.round(groundY - 92 + game.flagDrop * 56);
      ctx.fillStyle = '#ff4d7d';
      ctx.fillRect(flagX - 24, bannerY, 24, 16);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(flagX - 15, bannerY + 5, 6, 6);

      // Charming Pixel Wedding Castle right behind flagpole
      const cx = Math.round(finaleSx + 132);
      ctx.fillStyle = '#292242';
      ctx.fillRect(cx - 42, groundY - 68, 84, 68);
      ctx.fillStyle = '#dcd9ed';
      ctx.fillRect(cx - 40, groundY - 66, 80, 66);
      ctx.fillStyle = '#b1acc9';
      ctx.fillRect(cx + 14, groundY - 66, 26, 66);
      // Battlements
      for (let bx = -42; bx < 42; bx += 14) {
        ctx.fillStyle = '#292242';
        ctx.fillRect(cx + bx, groundY - 76, 10, 10);
        ctx.fillStyle = '#dcd9ed';
        ctx.fillRect(cx + bx + 2, groundY - 74, 6, 8);
      }
      // Center Tower & Red Roof
      ctx.fillStyle = '#292242';
      ctx.fillRect(cx - 16, groundY - 96, 32, 30);
      ctx.fillStyle = '#dcd9ed';
      ctx.fillRect(cx - 14, groundY - 94, 28, 28);
      ctx.fillStyle = '#e94560';
      ctx.beginPath();
      ctx.moveTo(cx - 18, groundY - 94);
      ctx.lineTo(cx, groundY - 114);
      ctx.lineTo(cx + 18, groundY - 94);
      ctx.fill();
      // Doorway & Warm Windows
      ctx.fillStyle = '#47281a';
      ctx.fillRect(cx - 12, groundY - 30, 24, 30);
      ctx.fillStyle = '#ffd447';
      ctx.fillRect(cx - 12, groundY - 33, 24, 3);
      ctx.fillRect(cx - 30, groundY - 52, 10, 14);
      ctx.fillRect(cx + 20, groundY - 52, 10, 14);
      ctx.fillRect(cx - 5, groundY - 86, 10, 12);

      // Partner NPC waiting happily at the finale!
      const partnerIsBride = game.player.character === 'groom';
      const partnerFrames = partnerIsBride ? BRIDE_FRAMES : GROOM_FRAMES;
      const partnerPal = partnerIsBride ? BRIDE_PAL : GROOM_PAL;
      const partnerHop = game.cleared ? Math.abs(Math.sin(game.time * 8)) * 12 : Math.abs(Math.sin(game.time * 2.5)) * 3;
      const partnerX = finaleSx + 28;
      drawPixelSprite(ctx, game.cleared ? partnerFrames.jump : partnerFrames.idle, partnerPal, partnerX, groundY - partnerHop, 3, true);

      // Floating pixel heart between couple when cleared!
      if (game.cleared) {
        const hy = groundY - 62 - Math.sin(game.time * 5) * 5;
        ctx.fillStyle = '#ff4d7d';
        ctx.fillRect(Math.round(finaleSx + 12), Math.round(hy), 12, 8);
        ctx.fillRect(Math.round(finaleSx + 14), Math.round(hy - 3), 3, 3);
        ctx.fillRect(Math.round(finaleSx + 19), Math.round(hy - 3), 3, 3);
        ctx.fillRect(Math.round(finaleSx + 15), Math.round(hy + 8), 6, 3);
      }
    }

    // 7. Playable Pixel Character (Groom or Bride)
    const isBride = game.player.character === 'bride';
    const frames = isBride ? BRIDE_FRAMES : GROOM_FRAMES;
    const pal = isBride ? BRIDE_PAL : GROOM_PAL;
    let frame = frames.idle;
    if (!game.player.grounded) {
      frame = frames.jump;
    } else if (Math.abs(game.player.vx) > 18 || touchDraggingHorizontal) {
      frame = Math.floor(game.player.walkCycle) % 2 === 0 ? frames.walk1 : frames.walk2;
    } else if (game.cleared) {
      frame = Math.floor(game.time * 4) % 2 === 0 ? frames.jump : frames.idle;
    }

    // Subtle ground shadow under player
    const shadowScale = Math.max(0.45, 1 - game.player.y / 140);
    ctx.fillStyle = 'rgba(16, 22, 46, 0.28)';
    ctx.fillRect(
      Math.round(playerScreenX - 14 * shadowScale),
      Math.round(groundY - 2),
      Math.round(28 * shadowScale),
      4
    );

    drawPixelSprite(
      ctx,
      frame,
      pal,
      playerScreenX,
      groundY - game.player.y,
      3,
      game.player.facing < 0
    );

    // 8. Pixel Particles (dust, sparkles, hearts)
    for (let i = game.particles.length - 1; i >= 0; i -= 1) {
      const pt = game.particles[i];
      ctx.globalAlpha = Math.max(0, pt.life);
      ctx.fillStyle = pt.color;
      ctx.fillRect(Math.round(pt.x), Math.round(pt.y), pt.size, pt.size);
    }
    ctx.globalAlpha = 1;

    // 9. Floating Score Popups (+100, +250, CLEAR)
    ctx.font = 'bold 10px "Press Start 2P", monospace';
    ctx.textAlign = 'center';
    for (let i = game.popups.length - 1; i >= 0; i -= 1) {
      const pop = game.popups[i];
      ctx.globalAlpha = Math.max(0, pop.life);
      ctx.fillStyle = '#14182b';
      ctx.fillText(pop.text, Math.round(pop.x + 1), Math.round(pop.y + 1));
      ctx.fillStyle = '#ffd447';
      ctx.fillText(pop.text, Math.round(pop.x), Math.round(pop.y));
    }
    ctx.globalAlpha = 1;

    ctx.restore();
  }

  // =========================================================
  // MAIN 60 FPS GAME LOOP
  // =========================================================
  let lastTs = performance.now();
  let fireworkCooldown = 0;

  function tick(ts) {
    const dt = Math.min(0.05, (ts - lastTs) / 1000);
    lastTs = ts;
    game.time += dt;

    if (game.started) {
      const maxSpeed = Math.max(260, Math.min(420, stageStride * 0.48));
      const accel = maxSpeed * 6.5;
      const friction = maxSpeed * 5.8;

      // Determine desired movement direction
      if (game.targetWorldX !== null) {
        const diff = game.targetWorldX - game.player.worldX;
        if (Math.abs(diff) < 8) {
          game.player.worldX = game.targetWorldX;
          game.player.vx = 0;
          game.targetWorldX = null;
        } else {
          const dir = Math.sign(diff);
          game.player.vx = dir * Math.min(maxSpeed * 1.45, Math.max(160, Math.abs(diff) * 4.5));
          game.player.facing = dir;
        }
      } else if (game.autoWalk) {
        if (game.autoPauseTimer > 0) {
          game.autoPauseTimer -= dt;
          game.player.vx = 0;
        } else {
          const prevStage = Math.floor(game.player.worldX / stageStride);
          game.player.vx = maxSpeed * 0.56;
          game.player.facing = 1;
          const nextX = game.player.worldX + game.player.vx * dt;
          const nextStage = Math.floor(nextX / stageStride);
          if (nextStage > prevStage && nextStage < stageCount - 1) {
            game.player.worldX = nextStage * stageStride;
            game.player.vx = 0;
            game.autoPauseTimer = 2.0;
          }
          if (nextX >= worldMaxX) {
            setAutoWalk(false);
          }
        }
      } else {
        const moveDir = (game.input.right ? 1 : 0) - (game.input.left ? 1 : 0);
        if (moveDir !== 0) {
          game.player.vx += moveDir * accel * dt;
          game.player.vx = Math.max(-maxSpeed, Math.min(maxSpeed, game.player.vx));
          game.player.facing = moveDir;
        } else {
          if (Math.abs(game.player.vx) <= friction * dt) {
            game.player.vx = 0;
          } else {
            game.player.vx -= Math.sign(game.player.vx) * friction * dt;
          }
        }
      }

      // Auto-jump over green warp pipes during AUTO walk or MAP quick-jump
      if ((game.autoWalk || game.targetWorldX !== null) && game.player.grounded && Math.abs(game.player.vx) > 20) {
        const moveSign = Math.sign(game.player.vx);
        const approachingPipe = game.pipesList.some((pipe) => {
          const pipeLeft = pipe.u * stageStride;
          const pipeRight = pipeLeft + 34;
          const distAhead = moveSign > 0
            ? (pipeLeft - (game.player.worldX + 14))
            : ((game.player.worldX - 14) - pipeRight);
          return distAhead >= -4 && distAhead <= 78 && game.player.y < pipe.h;
        });
        if (approachingPipe) triggerJump();
      }

      // Horizontal integration with SOLID green pipe wall collision & world clamping
      const PLAYER_HALF_W = 14;
      const prevWorldX = game.player.worldX;
      let nextWorldX = prevWorldX + game.player.vx * dt;

      for (const pipe of game.pipesList) {
        const pipeLeft = pipe.u * stageStride;
        const pipeRight = pipeLeft + 34;
        if (game.player.y < pipe.h - 2) {
          if (nextWorldX > prevWorldX && prevWorldX + PLAYER_HALF_W <= pipeLeft + 6 && nextWorldX + PLAYER_HALF_W > pipeLeft) {
            nextWorldX = pipeLeft - PLAYER_HALF_W;
            game.player.vx = 0;
            if (!game.pipeHintShown) {
              game.pipeHintShown = true;
              showToast('Pralon hijau padat! Tekan ▲ LOMPAT atau Space untuk naik & melompati pipa!', 3600);
            }
          } else if (nextWorldX < prevWorldX && prevWorldX - PLAYER_HALF_W >= pipeRight - 6 && nextWorldX - PLAYER_HALF_W < pipeRight) {
            nextWorldX = pipeRight + PLAYER_HALF_W;
            game.player.vx = 0;
          }
        }
      }

      game.player.worldX = nextWorldX;
      if (game.player.worldX < 0) {
        game.player.worldX = 0;
        game.player.vx = 0;
      } else if (game.player.worldX > worldMaxX) {
        game.player.worldX = worldMaxX;
        game.player.vx = 0;
      }

      // Walk cycle animation + tiny running dust puffs
      if (game.player.grounded && Math.abs(game.player.vx) > 20) {
        const prevCycle = Math.floor(game.player.walkCycle);
        game.player.walkCycle += Math.abs(game.player.vx) * dt * 0.032;
        if (Math.floor(game.player.walkCycle) !== prevCycle && Math.random() < 0.45) {
          spawnParticles(getPlayerScreenX() - game.player.facing * 12, getGroundY() - game.player.y - 2, '#f7e9c4', 2, 'square');
        }
      }

      // Compute solid support height (ground or top of a green pipe!)
      const prevY = game.player.y;
      let supportY = 0;
      for (const pipe of game.pipesList) {
        const pipeLeft = pipe.u * stageStride;
        const pipeRight = pipeLeft + 34;
        if (game.player.worldX + PLAYER_HALF_W > pipeLeft + 2 && game.player.worldX - PLAYER_HALF_W < pipeRight - 2) {
          if (prevY >= pipe.h - 4) {
            supportY = Math.max(supportY, pipe.h);
          }
        }
      }

      // Jump, gravity, pipe-top landing & walking off pipe edges
      if (game.player.grounded && game.player.y > supportY) {
        game.player.grounded = false;
      }
      if (!game.player.grounded) {
        game.player.y += game.player.vy * dt;
        game.player.vy -= 1280 * dt;
        if (game.player.y <= supportY && game.player.vy <= 0) {
          game.player.y = supportY;
          game.player.vy = 0;
          game.player.grounded = true;
        }
      }

      // Synchronize horizontal invitation track 1:1 with character position!
      if (stageTrack) {
        stageTrack.style.transform = `translate3d(${-game.player.worldX.toFixed(1)}px, 0, 0)`;
      }

      // World entity interactions (Coins, ? Blocks, Checkpoints)
      const playerScreenX = getPlayerScreenX();
      const groundY = getGroundY();

      game.coinsList.forEach((c) => {
        if (c.collected) return;
        const coinX = c.u * stageStride;
        const dx = Math.abs(coinX - game.player.worldX);
        const dy = Math.abs(c.height - (game.player.y + 24));
        if (dx < 26 && dy < 32) {
          c.collected = true;
          sfx.coin();
          addCoin(playerScreenX, groundY - c.height - 16);
          spawnParticles(playerScreenX, groundY - c.height, '#ffd447', 6, 'square');
        }
      });

      game.blocksList.forEach((blk) => {
        if (blk.bounce > 0) {
          blk.bounce = Math.max(0, blk.bounce - 85 * dt);
        }
        const blkX = blk.u * stageStride;
        const dx = Math.abs(blkX - game.player.worldX);
        if (!blk.hit && game.player.vy > 0 && dx < 28 && game.player.y + 42 >= blk.height && game.player.y <= blk.height + 16) {
          blk.hit = true;
          blk.bounce = 14;
          game.player.vy = -80;
          sfx.bump();
          addScore(250, playerScreenX, groundY - blk.height - 34, '+250');
          spawnParticles(playerScreenX, groundY - blk.height - 20, '#ff5c8a', 8, 'heart');
          showToast(blk.note, 3400);
        }
      });

      game.checkpoints.forEach((cp) => {
        const cpX = cp.u * stageStride;
        if (!cp.raised && game.player.worldX >= cpX - 24) {
          cp.raised = true;
          sfx.checkpoint();
          addScore(200, playerScreenX, groundY - 64, 'CHECKPOINT!');
          spawnParticles(playerScreenX, groundY - 48, '#ffd447', 8, 'square');
        }
        if (cp.raised && cp.flagProgress < 1) {
          cp.flagProgress = Math.min(1, cp.flagProgress + dt * 2.8);
        }
      });

      if (game.cleared) {
        if (game.flagDrop < 1) {
          game.flagDrop = Math.min(1, game.flagDrop + dt * 1.4);
        }
        fireworkCooldown -= dt;
        if (fireworkCooldown <= 0 && skyCanvas) {
          const dpr = Math.min(window.devicePixelRatio || 1, 2);
          spawnFirework(skyCanvas.width / dpr, skyCanvas.height / dpr);
          fireworkCooldown = 0.85 + Math.random() * 0.7;
        }
      }

      updateStageIndicators();
    }

    // Update particles, popups & fireworks
    for (let i = game.particles.length - 1; i >= 0; i -= 1) {
      const pt = game.particles[i];
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vy += 320 * dt;
      pt.life -= dt * 1.4;
      if (pt.life <= 0) game.particles.splice(i, 1);
    }

    for (let i = game.popups.length - 1; i >= 0; i -= 1) {
      const pop = game.popups[i];
      pop.y -= 36 * dt;
      pop.life -= dt * 1.1;
      if (pop.life <= 0) game.popups.splice(i, 1);
    }

    for (let i = game.fireworks.length - 1; i >= 0; i -= 1) {
      const fw = game.fireworks[i];
      fw.x += fw.vx * dt;
      fw.y += fw.vy * dt;
      fw.vy += 45 * dt;
      fw.life -= dt * 0.9;
      if (fw.life <= 0) game.fireworks.splice(i, 1);
    }

    const progress = worldMaxX > 0 ? Math.max(0, Math.min(1, game.player.worldX / worldMaxX)) : 0;
    drawSkyScene(progress);
    drawGameStage(progress);

    requestAnimationFrame(tick);
  }

  // Open Invitation / Start Game Handler
  function openInvitation() {
    cover?.classList.add('is-opened');
    document.body.classList.remove('pq-locked');
    game.started = true;
    setMusicState(true);
    sfx.start();
    updateStageSizing();
    showToast('Tahan ▶ atau tekan → untuk mulai berjalan!', 3000);
  }

  openBtn?.addEventListener('click', openInvitation);

  window.addEventListener('resize', updateStageSizing);
  updateStageSizing();
  navLinks[0]?.classList.add('is-current');
  requestAnimationFrame(tick);
})();
