(() => {
  const TEMPLATE_SLUG = 'modern-voxel-craft';
  const STORAGE_KEY = `orvia_rsvp_${TEMPLATE_SLUG}`;
  const params = new URLSearchParams(location.search);
  const isEditMode = params.get('edit') === '1';

  const cover = document.querySelector('#vc-cover');
  const openBtn = document.querySelector('#open-invitation');
  const toastEl = document.querySelector('#vc-toast');
  const toastTextEl = document.querySelector('#vc-toast-text');
  const toastCloseBtn = document.querySelector('#vc-toast-close');
  const audioEl = document.querySelector('#bg-music');
  const musicBtn = document.querySelector('#music-toggle');
  const charToggleBtn = document.querySelector('#char-toggle');
  const charToggleLabel = document.querySelector('#char-toggle-label');

  const viewportEl = document.querySelector('#vc-world-viewport');
  const stageTrack = document.querySelector('#app');
  const sections = [...document.querySelectorAll('#app > section.vc-section')];
  const skyCanvas = document.querySelector('#vc-sky-canvas');
  const gameCanvas = document.querySelector('#vc-game-canvas');

  const hudScore = document.querySelector('#hud-score');
  const hudGems = document.querySelector('#hud-gems');
  const hudBiome = document.querySelector('#hud-biome');
  const hudLevel = document.querySelector('#hud-level');
  const hudPercent = document.querySelector('#hud-percent');
  const hudProgressFill = document.querySelector('#hud-progress-fill');
  const finaleGemsEl = document.querySelector('#finale-gems');
  const finaleScoreEl = document.querySelector('#finale-score');

  const ctrlLeft = document.querySelector('#ctrl-left');
  const ctrlRight = document.querySelector('#ctrl-right');
  const ctrlJump = document.querySelector('#ctrl-jump');
  const ctrlAuto = document.querySelector('#ctrl-auto');
  const ctrlAutoLabel = document.querySelector('#ctrl-auto-label');
  const ctrlMap = document.querySelector('#ctrl-map');
  const navDrawer = document.querySelector('#vc-nav');
  const navLinks = [...document.querySelectorAll('#vc-nav .vc-map-item')];
  const replayBtn = document.querySelector('#vc-replay-btn');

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

  function showToast(msg, duration = 3000) {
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
    const guestInput = document.querySelector('#vc-guest-input');
    if (guestInput && !guestInput.value) guestInput.value = rawGuest;
  }

  // =========================================================
  // CALM AMBIENT VOXEL SYNTH + XP ORB / BLOCK SFX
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

  function playTone(freq, duration, type = 'triangle', gainVal = 0.06, delay = 0, slideTo = null) {
    if (!soundEnabled) return;
    const ctx = ensureAudioCtx();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, now + duration);
    gain.gain.setValueAtTime(gainVal, now);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  const sfx = {
    start() {
      playTone(392.0, 0.14, 'triangle', 0.07, 0);
      playTone(523.25, 0.14, 'triangle', 0.07, 0.12);
      playTone(659.25, 0.24, 'sine', 0.07, 0.24);
    },
    jump() {
      playTone(180, 0.1, 'triangle', 0.06, 0, 340);
    },
    gem() {
      // Classic crystalline XP-orb ting
      const base = 920 + Math.random() * 240;
      playTone(base, 0.11, 'sine', 0.055, 0, base * 1.25);
    },
    blockHit() {
      playTone(150, 0.08, 'square', 0.055, 0, 95);
      playTone(784.0, 0.14, 'sine', 0.06, 0.06);
      playTone(1046.5, 0.22, 'sine', 0.06, 0.14);
    },
    levelUp() {
      playTone(587.33, 0.1, 'sine', 0.06, 0);
      playTone(783.99, 0.1, 'sine', 0.06, 0.09);
      playTone(1174.66, 0.22, 'sine', 0.065, 0.18);
    },
    clear() {
      [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((n, i) => {
        playTone(n, i === 4 ? 0.45 : 0.15, 'triangle', 0.07, i * 0.13);
      });
    }
  };

  // Gentle C418-inspired calm pentatonic piano notes
  const AMBIENT_NOTES = [
    329.63, 0, 392.0, 0, 493.88, 0, 0, 0,
    293.66, 0, 392.0, 0, 440.0, 0, 0, 0,
    261.63, 0, 329.63, 0, 392.0, 0, 523.25, 0,
    293.66, 0, 349.23, 0, 440.0, 0, 0, 0
  ];

  function startBgmLoop() {
    if (bgmTimer) return;
    bgmTimer = setInterval(() => {
      if (!soundEnabled || document.hidden) return;
      const n = AMBIENT_NOTES[bgmStep % AMBIENT_NOTES.length];
      if (n > 0) {
        playTone(n, 0.55, 'sine', 0.032);
        playTone(n / 2, 0.65, 'triangle', 0.02);
      }
      bgmStep += 1;
    }, 420);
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
    showToast(soundEnabled ? 'Audio Voxel Aktif!' : 'Audio Dijeda');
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

  // Copy bank account
  document.querySelectorAll('[data-copy-account]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const code = btn.closest('.vc-gift-card')?.querySelector('[data-copy-target]')?.textContent?.replace(/\s+/g, '') || '';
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
      sfx.gem();
      showToast(`Nomor rekening ${code} disalin!`);
    });
  });

  // Lightbox
  const lightbox = document.querySelector('#vc-lightbox');
  const lightboxImg = document.querySelector('#vc-lightbox-img');
  const lightboxClose = document.querySelector('#vc-lightbox-close');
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
  // RSVP & GUESTBOOK (ORVIA PUBLIC API + LOCALSTORAGE)
  // =========================================================
  const rsvpForm = document.querySelector('#vc-rsvp-form');
  const rsvpList = document.querySelector('#vc-rsvp-list');
  const rsvpSummary = document.querySelector('#vc-rsvp-summary');
  const seedWishes = [
    {
      guest_name: 'Fajar & Nisa',
      attendance: 'hadir',
      guest_count: 2,
      message: 'Keren banget tema dunia bloknya! Selamat membangun rumah tangga bahagia Dimas & Hana!'
    },
    {
      guest_name: 'Reza Mahendra',
      attendance: 'hadir',
      guest_count: 1,
      message: 'Diamonds to you! Semoga selalu penuh berkah dan cinta.'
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
      rsvpList.innerHTML = '<p class="vc-muted">Belum ada ucapan. Jadilah player pertama yang mengisi buku tamu!</p>';
      return;
    }
    rsvpList.innerHTML = list.map((item) => {
      const att = ['hadir', 'ragu', 'tidak_hadir'].includes(item.attendance) ? item.attendance : 'hadir';
      const pax = att === 'hadir' && item.guest_count ? ` (${Number(item.guest_count)} org)` : '';
      return `<article class="vc-wish-item">
        <div class="vc-wish-head">
          <strong>${escapeHtml(item.guest_name)}</strong>
          <span class="vc-wish-badge is-${att}">${attendanceLabel[att]}${escapeHtml(pax)}</span>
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

  if (isEditMode) {
    document.body.classList.add('vc-edit-mode');
    document.body.classList.remove('vc-locked');
    cover?.classList.add('is-opened');
    rsvpForm?.addEventListener('submit', (e) => e.preventDefault());
    return;
  }

  // =========================================================
  // PLAYABLE VOXEL ENGINE (BLOCKY STEVE/ALEX + BIOMES)
  // =========================================================
  const ADVANCEMENTS = [
    'ADVANCEMENT! Dimas & Hana pertama kenal saat membangun proyek kampus bareng!',
    'DIAMOND FOUND! Cinta sejati lebih berharga dari 64 blok diamond!',
    'CRAFTING LOVE! Resep bahagia: 100% sabar + 100% saling dukung!',
    'SERVER TIP: Jangan lupa isi Book & Quill RSVP di Biome 09 ya!',
    'XP BOOST! Terima kasih sudah ikut menjelajahi dunia kami!',
    'SKIN SWAP: Kamu bisa ganti karakter P1/P2 di pojok kanan atas!',
    'TORCH LIT! Doa restu kalian menerangi langkah baru kami!',
    'BIOME ALERT! Sebentar lagi sampai di Kapel Kuarsa!',
    'BEACON READY! Ayo capai Kapel Kuarsa di Biome 10!'
  ];

  const stageCount = sections.length;
  let viewW = window.innerWidth;
  let stageStride = viewW;
  let worldMaxX = Math.max(1, (stageCount - 1) * stageStride);

  const game = {
    started: false,
    score: 0,
    gems: 0,
    currentStage: 0,
    reachedStages: new Set([0]),
    cleared: false,
    autoWalk: false,
    autoPauseTimer: 0,
    targetWorldX: null,
    time: 0,
    beaconRise: 0,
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
    input: { left: false, right: false },
    gemsList: [],
    blocksList: [],
    treesList: [],
    waypoints: [],
    particles: [],
    popups: [],
    fireworks: []
  };

  function buildWorld() {
    game.gemsList = [];
    game.blocksList = [];
    game.treesList = [];
    game.waypoints = [];

    for (let i = 0; i < stageCount - 1; i += 1) {
      [0.2, 0.34, 0.48, 0.72].forEach((off, idx) => {
        game.gemsList.push({
          u: i + off,
          height: idx === 1 || idx === 2 ? 48 : 22,
          collected: false
        });
      });

      game.blocksList.push({
        u: i + 0.56,
        height: 60,
        hit: false,
        bounce: 0,
        note: ADVANCEMENTS[i % ADVANCEMENTS.length]
      });

      game.treesList.push({
        u: i + 0.82,
        tall: i % 2 === 0
      });

      if (i + 1 < stageCount - 1) {
        game.waypoints.push({
          u: i + 1,
          lit: false
        });
      }
    }
  }
  buildWorld();

  function getPlayerScreenX() {
    return Math.min(viewW * 0.28, 220);
  }

  function getGroundY() {
    if (!gameCanvas) return 100;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    return gameCanvas.height / dpr - 38;
  }

  function addScore(pts, sx, sy, label) {
    game.score += pts;
    if (hudScore) hudScore.textContent = String(game.score).padStart(6, '0');
    if (finaleScoreEl) finaleScoreEl.textContent = String(game.score);
    if (sx != null && sy != null) {
      game.popups.push({ x: sx, y: sy, text: label || `+${pts} XP`, life: 1.0 });
    }
  }

  function addGem(sx, sy) {
    game.gems += 1;
    if (hudGems) {
      hudGems.innerHTML = `<span class="vc-gem-dot" aria-hidden="true"></span>×${String(game.gems).padStart(2, '0')}`;
    }
    if (finaleGemsEl) finaleGemsEl.textContent = String(game.gems);
    addScore(100, sx, sy, '+100 XP');
  }

  function spawnParticles(x, y, color, count = 6) {
    for (let i = 0; i < count; i += 1) {
      const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.5;
      const spd = 45 + Math.random() * 90;
      game.particles.push({
        x, y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 45,
        color,
        size: 5,
        life: 0.75 + Math.random() * 0.35
      });
    }
  }

  function spawnFirework(w, h) {
    const colors = ['#3ce6e0', '#7cf048', '#ffd447', '#ff5c8a', '#ffffff'];
    const cx = w * (0.16 + Math.random() * 0.68);
    const cy = h * (0.12 + Math.random() * 0.34);
    const col = colors[Math.floor(Math.random() * colors.length)];
    for (let i = 0; i < 16; i += 1) {
      const ang = (Math.PI * 2 * i) / 16;
      const spd = 40 + Math.random() * 68;
      game.fireworks.push({
        x: cx, y: cy,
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
    sections.forEach((sec) => { sec.style.width = `${stageStride}px`; });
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
      game.player.vy = 435;
      game.player.grounded = false;
      sfx.jump();
      spawnParticles(getPlayerScreenX(), getGroundY(), '#866043', 5);
    }
  }

  function setAutoWalk(enabled) {
    game.autoWalk = enabled;
    game.autoPauseTimer = 0;
    if (enabled) game.targetWorldX = null;
    ctrlAuto?.classList.toggle('is-active', enabled);
    ctrlAuto?.setAttribute('aria-pressed', String(enabled));
    if (ctrlAutoLabel) ctrlAutoLabel.textContent = enabled ? 'AUTO ❚❚' : 'AUTO ▶';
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
    if (hudLevel) hudLevel.textContent = String(stageIdx + 1);
    if (hudProgressFill) hudProgressFill.style.width = `${pct}%`;

    if (stageIdx !== game.currentStage) {
      game.currentStage = stageIdx;
      const biomeLabel = sections[stageIdx]?.dataset.biome || `BIOME ${stageIdx + 1}`;
      if (hudBiome) hudBiome.textContent = biomeLabel;
      navLinks.forEach((b, idx) => b.classList.toggle('is-current', idx === stageIdx));
      if (!game.reachedStages.has(stageIdx)) {
        game.reachedStages.add(stageIdx);
        if (stageIdx > 0 && stageIdx < stageCount - 1) addScore(150);
      }
    }

    if (!game.cleared && progress >= 0.965) {
      game.cleared = true;
      setAutoWalk(false);
      sfx.clear();
      addScore(1000, getPlayerScreenX(), getGroundY() - 72, 'ADVANCEMENT!');
      showToast('ADVANCEMENT MADE! Sampai di Kapel Kuarsa Dimas & Hana!', 4200);
      if (skyCanvas) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        for (let f = 0; f < 4; f += 1) {
          setTimeout(() => spawnFirework(skyCanvas.width / dpr, skyCanvas.height / dpr), f * 260);
        }
      }
    }
  }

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
        // fallback to localStorage
      }
    }

    wishes = [savedEntry, ...wishes];
    saveLocalWishes(wishes);
    renderWishes(wishes);
    rsvpForm.message.value = '';
    sfx.levelUp();
    addScore(500, getPlayerScreenX(), getGroundY() - 62, 'RSVP +500 XP');
    showToast('BOOK SIGNED! Ucapan & RSVP tersimpan (+500 XP)!');
  });

  // Controls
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
  gameCanvas?.addEventListener('pointerdown', () => triggerJump());

  ctrlAuto?.addEventListener('click', () => {
    if (!game.started) return;
    if (game.player.worldX >= worldMaxX - 10) {
      game.player.worldX = 0;
      game.cleared = false;
      game.beaconRise = 0;
    }
    setAutoWalk(!game.autoWalk);
    if (game.autoWalk) showToast('Mode Auto-Walk Aktif!');
  });

  ctrlMap?.addEventListener('click', () => {
    const isOpen = navDrawer?.classList.toggle('is-open');
    ctrlMap.setAttribute('aria-expanded', String(Boolean(isOpen)));
    ctrlMap.classList.toggle('is-active', Boolean(isOpen));
  });

  navLinks.forEach((btn) => {
    btn.addEventListener('click', () => walkToStage(Number(btn.dataset.stageIndex) || 0));
  });

  charToggleBtn?.addEventListener('click', () => {
    game.player.character = game.player.character === 'groom' ? 'bride' : 'groom';
    if (charToggleLabel) charToggleLabel.textContent = game.player.character === 'groom' ? 'P1' : 'P2';
    sfx.gem();
    showToast(game.player.character === 'groom' ? 'Skin Aktif: Player 1 (Dimas)' : 'Skin Aktif: Player 2 (Hana)');
  });

  replayBtn?.addEventListener('click', () => {
    game.player.worldX = 0;
    game.player.vx = 0;
    game.player.y = 0;
    game.player.vy = 0;
    game.player.facing = 1;
    game.cleared = false;
    game.beaconRise = 0;
    game.targetWorldX = null;
    setAutoWalk(false);
    buildWorld();
    sfx.start();
    showToast('Respawn di Biome 01!');
  });

  // Touch swipe & wheel support
  let touchStartX = null;
  let touchStartY = null;
  let touchDragging = false;

  viewportEl?.addEventListener('touchstart', (e) => {
    if (!game.started || e.touches.length !== 1 || isTypingTarget(e.target)) return;
    touchStartX = e.touches[0].clientX;
    touchStartY = e.touches[0].clientY;
    touchDragging = false;
  }, { passive: true });

  viewportEl?.addEventListener('touchmove', (e) => {
    if (touchStartX === null || !game.started || e.touches.length !== 1) return;
    const dx = e.touches[0].clientX - touchStartX;
    const dy = e.touches[0].clientY - touchStartY;
    if (!touchDragging && Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * 1.3) {
      touchDragging = true;
      setAutoWalk(false);
      game.targetWorldX = null;
    }
    if (touchDragging) {
      const deltaWorld = -dx * 1.15;
      game.player.worldX = Math.max(0, Math.min(worldMaxX, game.player.worldX + deltaWorld));
      if (Math.abs(deltaWorld) > 0.5) {
        game.player.facing = deltaWorld > 0 ? 1 : -1;
        game.player.walkCycle += Math.abs(deltaWorld) * 0.04;
      }
      touchStartX = e.touches[0].clientX;
      touchStartY = e.touches[0].clientY;
    }
  }, { passive: true });

  viewportEl?.addEventListener('touchend', () => {
    touchStartX = null;
    touchStartY = null;
    touchDragging = false;
  });

  viewportEl?.addEventListener('wheel', (e) => {
    if (!game.started) return;
    const card = e.target.closest('.vc-stage-card');
    if (card && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      const canDown = e.deltaY > 0 && card.scrollTop + card.clientHeight < card.scrollHeight - 2;
      const canUp = e.deltaY < 0 && card.scrollTop > 2;
      if (canDown || canUp) return;
    }
    e.preventDefault();
    setAutoWalk(false);
    game.targetWorldX = null;
    const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
    game.player.vx = Math.max(-520, Math.min(520, game.player.vx + delta * 3.2));
  }, { passive: false });

  // =========================================================
  // BLOCKY VOXEL RENDERER (SKY, TERRAIN, TREES, CHARACTERS)
  // =========================================================
  function lerp(a, b, t) { return a + (b - a) * t; }
  function lerpRgb(c1, c2, t) {
    return `rgb(${Math.round(lerp(c1[0], c2[0], t))},${Math.round(lerp(c1[1], c2[1], t))},${Math.round(lerp(c1[2], c2[2], t))})`;
  }

  function getBiome(p) {
    const dayTop = [79, 145, 255];
    const dayBot = [194, 229, 255];
    const sunTop = [74, 58, 146];
    const sunBot = [242, 144, 96];
    const nightTop = [11, 17, 41];
    const nightBot = [34, 51, 105];

    if (p < 0.45) {
      const t = Math.max(0, (p - 0.25) / 0.2);
      return {
        top: lerpRgb(dayTop, sunTop, t * 0.25),
        bot: lerpRgb(dayBot, sunBot, t * 0.25),
        cloud: '#ffffff',
        cloudShade: '#d2e4fa',
        hill: '#4d8c35',
        starAlpha: 0,
        night: false
      };
    }
    if (p < 0.76) {
      const t = (p - 0.45) / 0.31;
      return {
        top: lerpRgb(sunTop, nightTop, t * 0.65),
        bot: lerpRgb(sunBot, nightBot, t * 0.65),
        cloud: lerpRgb([255, 224, 198], [105, 118, 165], t),
        cloudShade: lerpRgb([214, 138, 118], [58, 68, 110], t),
        hill: lerpRgb([77, 140, 53], [32, 74, 50], t),
        starAlpha: Math.max(0, (t - 0.35) * 1.4),
        night: t > 0.55
      };
    }
    return {
      top: `rgb(${nightTop.join(',')})`,
      bot: `rgb(${nightBot.join(',')})`,
      cloud: '#465485',
      cloudShade: '#2a345c',
      hill: '#1f4d36',
      starAlpha: 1,
      night: true
    };
  }

  function drawVoxelCharacter(ctx, cx, bottomY, isBride, swing, facing, jumping) {
    ctx.save();
    ctx.translate(Math.round(cx), Math.round(bottomY));
    ctx.scale(facing, 1);

    const legOffset = jumping ? 4 : Math.sin(swing) * 5;
    const armOffset = jumping ? -8 : -Math.sin(swing) * 5;

    if (!isBride) {
      // Back leg & front leg
      ctx.fillStyle = '#152240';
      ctx.fillRect(-5 - legOffset * 0.5, -18, 7, 18);
      ctx.fillStyle = '#203461';
      ctx.fillRect(-2 + legOffset * 0.5, -18, 7, 18);
      // Shoes
      ctx.fillStyle = '#2b1b14';
      ctx.fillRect(-5 - legOffset * 0.5, -4, 7, 4);
      ctx.fillRect(-2 + legOffset * 0.5, -4, 7, 4);
      // Blocky Tuxedo Torso
      ctx.fillStyle = '#1c2d54';
      ctx.fillRect(-7, -36, 14, 19);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-3, -36, 6, 11);
      ctx.fillStyle = '#3ce6e0';
      ctx.fillRect(-4, -34, 8, 3);
      // Swinging Arm
      ctx.fillStyle = '#284073';
      ctx.fillRect(-2 + armOffset * 0.6, -35, 6, 15);
      ctx.fillStyle = '#f0be96';
      ctx.fillRect(-2 + armOffset * 0.6, -22, 6, 4);
      // Square Minecraft Head
      ctx.fillStyle = '#1b1d26';
      ctx.fillRect(-10, -53, 20, 18);
      ctx.fillStyle = '#f0be96';
      ctx.fillRect(-8, -51, 16, 15);
      ctx.fillStyle = '#2e1e17';
      ctx.fillRect(-8, -51, 16, 5);
      ctx.fillRect(-8, -46, 3, 4);
      // Minecraft rectangular eye facing right
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(1, -44, 3, 3);
      ctx.fillStyle = '#22386b';
      ctx.fillRect(4, -44, 3, 3);
    } else {
      // Blocky Bridal Gown
      ctx.fillStyle = '#e5e2f2';
      ctx.fillRect(-8 - legOffset * 0.25, -18, 16, 18);
      ctx.fillStyle = '#fffcff';
      ctx.fillRect(-7 + legOffset * 0.25, -36, 14, 34);
      ctx.fillStyle = '#ffd447';
      ctx.fillRect(-8, -4, 16, 4);
      ctx.fillRect(-7, -32, 14, 3);
      // Tiny rose bouquet
      ctx.fillStyle = '#ff5c8a';
      ctx.fillRect(2, -26, 6, 5);
      ctx.fillStyle = '#52cc72';
      ctx.fillRect(3, -22, 4, 3);
      // Arm
      ctx.fillStyle = '#f0be96';
      ctx.fillRect(-2 + armOffset * 0.5, -34, 5, 13);
      // Square Head + Long Hair + Golden Diamond Crown
      ctx.fillStyle = '#1b1d26';
      ctx.fillRect(-10, -53, 20, 18);
      ctx.fillStyle = '#2e1e17';
      ctx.fillRect(-10, -51, 7, 22);
      ctx.fillStyle = '#f0be96';
      ctx.fillRect(-6, -51, 14, 15);
      ctx.fillStyle = '#2e1e17';
      ctx.fillRect(-8, -51, 16, 4);
      ctx.fillStyle = '#ffd447';
      ctx.fillRect(-6, -56, 12, 4);
      ctx.fillStyle = '#3ce6e0';
      ctx.fillRect(-2, -58, 4, 3);
      // Eye & blush
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(1, -44, 3, 3);
      ctx.fillStyle = '#22386b';
      ctx.fillRect(4, -44, 3, 3);
      ctx.fillStyle = '#f79eb0';
      ctx.fillRect(1, -40, 4, 2);
    }

    ctx.restore();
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

    const biome = getBiome(progress);
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, biome.top);
    grad.addColorStop(1, biome.bot);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Square Minecraft Sun or Moon!
    const celestialX = w * 0.82 - progress * 80;
    const celestialY = 26 + progress * 30;
    if (!biome.night) {
      ctx.fillStyle = '#fff2a6';
      ctx.fillRect(Math.round(celestialX - 22), Math.round(celestialY), 44, 44);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(Math.round(celestialX - 16), Math.round(celestialY + 6), 32, 32);
    } else {
      ctx.fillStyle = '#eef5ff';
      ctx.fillRect(Math.round(celestialX - 16), Math.round(celestialY), 32, 32);
      ctx.fillStyle = '#c5d4eb';
      ctx.fillRect(Math.round(celestialX - 10), Math.round(celestialY + 6), 10, 10);
    }

    // Twinkling square stars
    if (biome.starAlpha > 0.02) {
      ctx.fillStyle = `rgba(255, 248, 200, ${Math.min(1, biome.starAlpha)})`;
      for (let i = 0; i < 40; i += 1) {
        const sx = ((i * 131.5 - game.player.worldX * 0.04) % (w + 40) + (w + 40)) % (w + 40) - 20;
        const sy = 14 + ((i * 59) % Math.max(80, Math.floor(h * 0.56)));
        const sz = Math.sin(game.time * 3 + i) > -0.3 ? 3 : 2;
        ctx.fillRect(Math.round(sx), Math.round(sy), sz, sz);
      }
    }

    // Iconic flat rectangular Minecraft clouds
    const cloudShift = game.player.worldX * 0.12 + game.time * 7;
    for (let i = 0; i < 6; i += 1) {
      const span = w + 220;
      const cx = (((i * 230 - cloudShift) % span) + span) % span - 110;
      const cy = 22 + (i % 3) * 44;
      const cw = 84 + (i % 2) * 30;
      ctx.fillStyle = biome.cloud;
      ctx.fillRect(Math.round(cx), Math.round(cy), cw, 16);
      ctx.fillStyle = biome.cloudShade;
      ctx.fillRect(Math.round(cx), Math.round(cy + 12), cw, 4);
    }

    // Terraced blocky voxel hills along horizon
    const horizonY = h - parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--game-h')) + 42;
    const hillShift = game.player.worldX * 0.25;
    const stepW = 36;
    ctx.fillStyle = biome.hill;
    for (let i = -2; i < Math.ceil(w / stepW) + 3; i += 1) {
      const worldCol = Math.floor(hillShift / stepW) + i;
      const sx = i * stepW - (hillShift % stepW);
      const tier = Math.abs((Math.sin(worldCol * 0.65) + Math.cos(worldCol * 0.35)) * 26);
      ctx.fillRect(Math.round(sx), Math.round(horizonY - tier), stepW + 1, tier + 80);
    }

    // Fireworks
    for (let i = game.fireworks.length - 1; i >= 0; i -= 1) {
      const fw = game.fireworks[i];
      ctx.globalAlpha = Math.max(0, fw.life);
      ctx.fillStyle = fw.color;
      ctx.fillRect(Math.round(fw.x), Math.round(fw.y), 5, 5);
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
    const groundY = h - 38;
    const playerScreenX = getPlayerScreenX();
    const camX = game.player.worldX - playerScreenX;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = false;

    // 1. Layered Minecraft Grass + Dirt + Stone/Diamond Ore Blocks
    const b = 22;
    const startCol = Math.floor(camX / b) - 1;
    const colsCount = Math.ceil(w / b) + 3;
    for (let i = 0; i < colsCount; i += 1) {
      const colIdx = startCol + i;
      const sx = Math.round(colIdx * b - camX);
      // Grass + Dirt top block
      ctx.fillStyle = '#866043';
      ctx.fillRect(sx, groundY, b, b);
      ctx.fillStyle = '#5d9b3b';
      ctx.fillRect(sx, groundY, b, 7);
      ctx.fillStyle = '#7ec951';
      ctx.fillRect(sx, groundY, b, 2);
      ctx.fillStyle = '#47782c';
      ctx.fillRect(sx + ((colIdx * 7) & 7), groundY + 6, 5, 3);
      ctx.fillStyle = '#6b4a32';
      ctx.fillRect(sx + 4, groundY + 12, 4, 4);
      ctx.fillRect(sx + 13, groundY + 16, 4, 4);
      ctx.fillStyle = '#4a3221';
      ctx.fillRect(sx, groundY + b - 1, b, 1);

      // Stone + occasional sparkling Diamond Ore row below!
      ctx.fillStyle = '#7a7d85';
      ctx.fillRect(sx, groundY + b, b, h - groundY - b);
      ctx.fillStyle = '#61646b';
      ctx.fillRect(sx + 2, groundY + b + 4, 6, 4);
      ctx.fillRect(sx + 12, groundY + b + 9, 6, 4);
      if (Math.abs(colIdx) % 7 === 2) {
        ctx.fillStyle = '#3ce6e0';
        ctx.fillRect(sx + 4, groundY + b + 5, 5, 4);
        ctx.fillRect(sx + 13, groundY + b + 10, 4, 4);
        ctx.fillStyle = '#c2fffd';
        ctx.fillRect(sx + 4, groundY + b + 5, 2, 2);
      } else if (Math.abs(colIdx) % 9 === 5) {
        ctx.fillStyle = '#f7c931';
        ctx.fillRect(sx + 5, groundY + b + 6, 5, 4);
        ctx.fillRect(sx + 12, groundY + b + 11, 5, 3);
      }
    }

    // 2. Blocky Oak Trees along path
    game.treesList.forEach((tr) => {
      const sx = Math.round(tr.u * stageStride - camX);
      if (sx < -70 || sx > w + 70) return;
      const trunkH = tr.tall ? 46 : 36;
      ctx.fillStyle = '#5c3d22';
      ctx.fillRect(sx - 6, groundY - trunkH, 12, trunkH);
      ctx.fillStyle = '#7a5432';
      ctx.fillRect(sx - 3, groundY - trunkH, 4, trunkH);
      // Leaf canopy cubes
      ctx.fillStyle = '#2d6b23';
      ctx.fillRect(sx - 24, groundY - trunkH - 22, 48, 24);
      ctx.fillStyle = '#459136';
      ctx.fillRect(sx - 22, groundY - trunkH - 20, 44, 18);
      ctx.fillRect(sx - 14, groundY - trunkH - 34, 28, 16);
      ctx.fillStyle = '#68ba50';
      ctx.fillRect(sx - 12, groundY - trunkH - 34, 24, 4);
    });

    // 3. Waypoint Lantern Posts
    game.waypoints.forEach((wp) => {
      const sx = Math.round(wp.u * stageStride - camX);
      if (sx < -40 || sx > w + 40) return;
      ctx.fillStyle = '#5c3d22';
      ctx.fillRect(sx - 3, groundY - 56, 6, 56);
      ctx.fillStyle = '#2d323d';
      ctx.fillRect(sx - 7, groundY - 68, 14, 14);
      ctx.fillStyle = wp.lit ? '#3ce6e0' : '#7a8291';
      ctx.fillRect(sx - 5, groundY - 66, 10, 10);
      if (wp.lit) {
        ctx.fillStyle = 'rgba(60, 230, 224, 0.25)';
        ctx.fillRect(sx - 3, 0, 6, groundY - 68);
      }
    });

    // 4. Interactive Gold/Diamond Lucky Blocks
    game.blocksList.forEach((blk) => {
      const sx = Math.round(blk.u * stageStride - camX);
      if (sx < -40 || sx > w + 40) return;
      const sz = 26;
      const by = Math.round(groundY - blk.height - sz - blk.bounce);
      ctx.fillStyle = '#2b1e0a';
      ctx.fillRect(sx - sz / 2, by, sz, sz);
      ctx.fillStyle = blk.hit ? '#70737c' : '#f5c431';
      ctx.fillRect(sx - sz / 2 + 2, by + 2, sz - 4, sz - 4);
      if (!blk.hit) {
        ctx.fillStyle = '#fff4a8';
        ctx.fillRect(sx - sz / 2 + 2, by + 2, sz - 4, 3);
        ctx.fillStyle = '#3ce6e0';
        ctx.fillRect(sx - 4, by + 9, 8, 8);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(sx - 2, by + 11, 3, 3);
      }
    });

    // 5. Floating Glowing Cyan Diamonds
    game.gemsList.forEach((g) => {
      if (g.collected) return;
      const sx = Math.round(g.u * stageStride - camX);
      if (sx < -30 || sx > w + 30) return;
      const gy = Math.round(groundY - g.height - Math.sin(game.time * 4.5 + g.u * 4) * 4);
      ctx.save();
      ctx.translate(sx, gy);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = '#0c5c61';
      ctx.fillRect(-8, -8, 16, 16);
      ctx.fillStyle = '#3ce6e0';
      ctx.fillRect(-6, -6, 12, 12);
      ctx.fillStyle = '#d4fffd';
      ctx.fillRect(-4, -4, 5, 5);
      ctx.restore();
    });

    // 6. Final Quartz Wedding Chapel, Glowing Beacon & Partner NPC at Stage 10!
    const finaleSx = Math.round((stageCount - 1) * stageStride - camX);
    if (finaleSx > -180 && finaleSx < w + 260) {
      const cx = finaleSx + 115;
      // Glowing Cyan Sky Beacon Beam
      if (game.cleared) {
        const beamH = Math.round(groundY * game.beaconRise);
        ctx.fillStyle = 'rgba(60, 230, 224, 0.35)';
        ctx.fillRect(cx - 8, groundY - 94 - beamH, 16, beamH);
        ctx.fillStyle = '#d4fffd';
        ctx.fillRect(cx - 3, groundY - 94 - beamH, 6, beamH);
      }
      // Quartz Chapel Body
      ctx.fillStyle = '#2b2f3a';
      ctx.fillRect(cx - 46, groundY - 70, 92, 70);
      ctx.fillStyle = '#f2ede4';
      ctx.fillRect(cx - 44, groundY - 68, 88, 68);
      ctx.fillStyle = '#d9d1c3';
      ctx.fillRect(cx + 16, groundY - 68, 28, 68);
      // Stepped Gold & Quartz Roof
      ctx.fillStyle = '#f5c431';
      ctx.fillRect(cx - 46, groundY - 82, 14, 14);
      ctx.fillRect(cx + 32, groundY - 82, 14, 14);
      ctx.fillStyle = '#f2ede4';
      ctx.fillRect(cx - 32, groundY - 84, 64, 16);
      ctx.fillStyle = '#3ce6e0';
      ctx.fillRect(cx - 9, groundY - 98, 18, 14);
      // Door & glowing windows
      ctx.fillStyle = '#5c381f';
      ctx.fillRect(cx - 12, groundY - 32, 24, 32);
      ctx.fillStyle = '#ffda66';
      ctx.fillRect(cx - 34, groundY - 50, 12, 18);
      ctx.fillRect(cx + 22, groundY - 50, 12, 18);
      // Pink pixel heart
      ctx.fillStyle = '#ff4d7d';
      ctx.fillRect(cx - 6, groundY - 60, 12, 8);
      ctx.fillRect(cx - 3, groundY - 52, 6, 3);

      // Partner NPC waiting happily!
      const partnerIsBride = game.player.character === 'groom';
      const hop = game.cleared ? Math.abs(Math.sin(game.time * 7.5)) * 12 : Math.abs(Math.sin(game.time * 2.4)) * 3;
      drawVoxelCharacter(ctx, finaleSx + 30, groundY - hop, partnerIsBride, 0, -1, game.cleared && hop > 4);

      if (game.cleared) {
        const hy = groundY - 66 - Math.sin(game.time * 5) * 5;
        ctx.fillStyle = '#ff4d7d';
        ctx.fillRect(Math.round(finaleSx + 12), Math.round(hy), 12, 8);
        ctx.fillRect(Math.round(finaleSx + 15), Math.round(hy + 8), 6, 3);
      }
    }

    // 7. Playable Blocky Player Character
    const shadowScale = Math.max(0.45, 1 - game.player.y / 140);
    ctx.fillStyle = 'rgba(18, 21, 28, 0.3)';
    ctx.fillRect(Math.round(playerScreenX - 13 * shadowScale), groundY - 2, Math.round(26 * shadowScale), 4);

    drawVoxelCharacter(
      ctx,
      playerScreenX,
      groundY - game.player.y,
      game.player.character === 'bride',
      game.player.walkCycle,
      game.player.facing,
      !game.player.grounded
    );

    // 8. Voxel Block Particles & Popups
    for (let i = game.particles.length - 1; i >= 0; i -= 1) {
      const pt = game.particles[i];
      ctx.globalAlpha = Math.max(0, pt.life);
      ctx.fillStyle = pt.color;
      ctx.fillRect(Math.round(pt.x), Math.round(pt.y), pt.size, pt.size);
    }
    ctx.globalAlpha = 1;

    ctx.font = 'bold 9.5px "Press Start 2P", monospace';
    ctx.textAlign = 'center';
    for (let i = game.popups.length - 1; i >= 0; i -= 1) {
      const pop = game.popups[i];
      ctx.globalAlpha = Math.max(0, pop.life);
      ctx.fillStyle = '#12141a';
      ctx.fillText(pop.text, Math.round(pop.x + 1), Math.round(pop.y + 1));
      ctx.fillStyle = '#7cf048';
      ctx.fillText(pop.text, Math.round(pop.x), Math.round(pop.y));
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  // =========================================================
  // 60 FPS MAIN LOOP
  // =========================================================
  let lastTs = performance.now();
  let fireworkCd = 0;

  function tick(ts) {
    const dt = Math.min(0.05, (ts - lastTs) / 1000);
    lastTs = ts;
    game.time += dt;

    if (game.started) {
      const maxSpeed = Math.max(260, Math.min(420, stageStride * 0.48));
      const accel = maxSpeed * 6.5;
      const friction = maxSpeed * 5.8;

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
          if (nextX >= worldMaxX) setAutoWalk(false);
        }
      } else {
        const moveDir = (game.input.right ? 1 : 0) - (game.input.left ? 1 : 0);
        if (moveDir !== 0) {
          game.player.vx += moveDir * accel * dt;
          game.player.vx = Math.max(-maxSpeed, Math.min(maxSpeed, game.player.vx));
          game.player.facing = moveDir;
        } else if (Math.abs(game.player.vx) <= friction * dt) {
          game.player.vx = 0;
        } else {
          game.player.vx -= Math.sign(game.player.vx) * friction * dt;
        }
      }

      game.player.worldX = Math.max(0, Math.min(worldMaxX, game.player.worldX + game.player.vx * dt));

      if (game.player.grounded && Math.abs(game.player.vx) > 20) {
        game.player.walkCycle += Math.abs(game.player.vx) * dt * 0.05;
        if (Math.random() < 0.22) {
          spawnParticles(getPlayerScreenX() - game.player.facing * 10, getGroundY() - 2, '#7bc44f', 1);
        }
      }

      if (!game.player.grounded) {
        game.player.y += game.player.vy * dt;
        game.player.vy -= 1280 * dt;
        if (game.player.y <= 0) {
          game.player.y = 0;
          game.player.vy = 0;
          game.player.grounded = true;
        }
      }

      if (stageTrack) {
        stageTrack.style.transform = `translate3d(${-game.player.worldX.toFixed(1)}px, 0, 0)`;
      }

      const playerScreenX = getPlayerScreenX();
      const groundY = getGroundY();

      game.gemsList.forEach((g) => {
        if (g.collected) return;
        const gx = g.u * stageStride;
        if (Math.abs(gx - game.player.worldX) < 26 && Math.abs(g.height - (game.player.y + 24)) < 34) {
          g.collected = true;
          sfx.gem();
          addGem(playerScreenX, groundY - g.height - 16);
          spawnParticles(playerScreenX, groundY - g.height, '#3ce6e0', 6);
        }
      });

      game.blocksList.forEach((blk) => {
        if (blk.bounce > 0) blk.bounce = Math.max(0, blk.bounce - 85 * dt);
        const bx = blk.u * stageStride;
        if (!blk.hit && game.player.vy > 0 && Math.abs(bx - game.player.worldX) < 30 && game.player.y + 44 >= blk.height && game.player.y <= blk.height + 18) {
          blk.hit = true;
          blk.bounce = 14;
          game.player.vy = -80;
          sfx.blockHit();
          addScore(250, playerScreenX, groundY - blk.height - 34, '+250 XP');
          spawnParticles(playerScreenX, groundY - blk.height - 20, '#ffd447', 8);
          showToast(blk.note, 4200);
        }
      });

      game.waypoints.forEach((wp) => {
        const wx = wp.u * stageStride;
        if (!wp.lit && game.player.worldX >= wx - 24) {
          wp.lit = true;
          sfx.levelUp();
          addScore(200, playerScreenX, groundY - 64, 'WAYPOINT!');
          spawnParticles(playerScreenX, groundY - 54, '#3ce6e0', 7);
        }
      });

      if (game.cleared) {
        if (game.beaconRise < 1) game.beaconRise = Math.min(1, game.beaconRise + dt * 1.4);
        fireworkCd -= dt;
        if (fireworkCd <= 0 && skyCanvas) {
          const dpr = Math.min(window.devicePixelRatio || 1, 2);
          spawnFirework(skyCanvas.width / dpr, skyCanvas.height / dpr);
          fireworkCd = 0.85 + Math.random() * 0.7;
        }
      }

      updateStageIndicators();
    }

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

  function openInvitation() {
    cover?.classList.add('is-opened');
    document.body.classList.remove('vc-locked');
    game.started = true;
    setMusicState(true);
    sfx.start();
    updateStageSizing();
    showToast('Tahan ▶ atau tekan → untuk mulai menjelajahi dunia blok!', 3200);
  }

  openBtn?.addEventListener('click', openInvitation);
  window.addEventListener('resize', updateStageSizing);
  updateStageSizing();
  navLinks[0]?.classList.add('is-current');
  requestAnimationFrame(tick);
})();
