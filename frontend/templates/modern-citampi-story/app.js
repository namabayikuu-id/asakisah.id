(() => {
  const TEMPLATE_SLUG = 'modern-citampi-story';
  const STORAGE_KEY = `orvia_rsvp_${TEMPLATE_SLUG}`;
  const params = new URLSearchParams(location.search);
  const isEditMode = params.get('edit') === '1';

  const cover = document.querySelector('#cs-cover');
  const openBtn = document.querySelector('#open-invitation');
  const toastEl = document.querySelector('#cs-toast');
  const toastTextEl = document.querySelector('#cs-toast-text');
  const toastCloseBtn = document.querySelector('#cs-toast-close');
  const audioEl = document.querySelector('#bg-music');
  const musicBtn = document.querySelector('#music-toggle');
  const charToggleBtn = document.querySelector('#char-toggle');
  const charToggleLabel = document.querySelector('#char-toggle-label');

  const viewportEl = document.querySelector('#cs-world-viewport');
  const stageTrack = document.querySelector('#app');
  const sections = [...document.querySelectorAll('#app > section.cs-section')];
  const skyCanvas = document.querySelector('#cs-sky-canvas');
  const gameCanvas = document.querySelector('#cs-game-canvas');

  const hudScore = document.querySelector('#hud-score');
  const hudHearts = document.querySelector('#hud-hearts');
  const hudTime = document.querySelector('#hud-time');
  const hudChapter = document.querySelector('#hud-chapter');
  const hudPercent = document.querySelector('#hud-percent');
  const hudProgressFill = document.querySelector('#hud-progress-fill');
  const finaleHeartsEl = document.querySelector('#finale-hearts');
  const finaleScoreEl = document.querySelector('#finale-score');

  const ctrlLeft = document.querySelector('#ctrl-left');
  const ctrlRight = document.querySelector('#ctrl-right');
  const ctrlJump = document.querySelector('#ctrl-jump');
  const ctrlAuto = document.querySelector('#ctrl-auto');
  const ctrlAutoLabel = document.querySelector('#ctrl-auto-label');
  const ctrlMap = document.querySelector('#ctrl-map');
  const navDrawer = document.querySelector('#cs-nav');
  const navLinks = [...document.querySelectorAll('#cs-nav .cs-map-item')];
  const replayBtn = document.querySelector('#cs-replay-btn');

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

  function showToast(msg, duration = 3400) {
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
    const guestInput = document.querySelector('#cs-guest-input');
    if (guestInput && !guestInput.value) guestInput.value = rawGuest;
  }

  // =========================================================
  // COZY 16-BIT TOWN LIFE-SIM AUDIO SYNTHESIZER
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

  function playTone(freq, duration, type = 'triangle', gainVal = 0.055, delay = 0, slideTo = null) {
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
      playTone(440, 0.12, 'triangle', 0.06, 0);
      playTone(554.37, 0.12, 'triangle', 0.06, 0.1);
      playTone(659.25, 0.22, 'sine', 0.065, 0.2);
    },
    hop() {
      playTone(320, 0.11, 'sine', 0.05, 0, 520);
    },
    heart() {
      playTone(659.25, 0.08, 'sine', 0.055, 0);
      playTone(880.0, 0.14, 'sine', 0.06, 0.07);
    },
    talk() {
      playTone(523.25, 0.07, 'triangle', 0.06, 0);
      playTone(659.25, 0.07, 'triangle', 0.06, 0.06);
      playTone(783.99, 0.14, 'sine', 0.06, 0.12);
    },
    clear() {
      [523.25, 659.25, 783.99, 987.77, 1046.5].forEach((n, i) => {
        playTone(n, i === 4 ? 0.42 : 0.13, 'triangle', 0.065, i * 0.12);
      });
    }
  };

  // Warm Stardew/Citampi-inspired cozy town melody
  const TOWN_MELODY = [
    523.25, 0, 659.25, 587.33, 523.25, 0, 440.0, 0,
    392.0, 0, 440.0, 523.25, 587.33, 0, 0, 0,
    659.25, 0, 783.99, 659.25, 587.33, 0, 523.25, 0,
    440.0, 523.25, 587.33, 0, 523.25, 0, 0, 0
  ];

  function startBgmLoop() {
    if (bgmTimer) return;
    bgmTimer = setInterval(() => {
      if (!soundEnabled || document.hidden) return;
      const n = TOWN_MELODY[bgmStep % TOWN_MELODY.length];
      if (n > 0) {
        playTone(n, 0.28, 'triangle', 0.025);
        if (bgmStep % 4 === 0) playTone(n / 2, 0.36, 'sine', 0.024);
      }
      bgmStep += 1;
    }, 300);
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
    showToast(soundEnabled ? 'Musik Kota Citampi Aktif!' : 'Audio Dijeda');
  });

  // Countdown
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
      const code = btn.closest('.cs-gift-card')?.querySelector('[data-copy-target]')?.textContent?.replace(/\s+/g, '') || '';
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
      sfx.heart();
      showToast(`Nomor rekening ${code} disalin!`);
    });
  });

  // Lightbox
  const lightbox = document.querySelector('#cs-lightbox');
  const lightboxImg = document.querySelector('#cs-lightbox-img');
  const lightboxClose = document.querySelector('#cs-lightbox-close');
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

  // RSVP & Guestbook
  const rsvpForm = document.querySelector('#cs-rsvp-form');
  const rsvpList = document.querySelector('#cs-rsvp-list');
  const rsvpSummary = document.querySelector('#cs-rsvp-summary');
  const seedWishes = [
    {
      guest_name: 'Pak RT & Bu RT',
      attendance: 'hadir',
      guest_count: 2,
      message: 'Alhamdulillah akhirnya sah juga! Semoga rumah tangganya adem ayem sampai kakek nenek ya Bagas & Citra!'
    },
    {
      guest_name: 'Nadia & Bayu',
      attendance: 'hadir',
      guest_count: 2,
      message: 'Gemes banget tema kotanya mirip Citampi Stories! Sampai ketemu di pelaminan!'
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
      rsvpList.innerHTML = '<p class="cs-muted">Belum ada ucapan. Jadilah warga pertama yang menulis doa restu!</p>';
      return;
    }
    rsvpList.innerHTML = list.map((item) => {
      const att = ['hadir', 'ragu', 'tidak_hadir'].includes(item.attendance) ? item.attendance : 'hadir';
      const pax = att === 'hadir' && item.guest_count ? ` (${Number(item.guest_count)} org)` : '';
      return `<article class="cs-wish-item">
        <div class="cs-wish-head">
          <strong>${escapeHtml(item.guest_name)}</strong>
          <span class="cs-wish-badge is-${att}">${attendanceLabel[att]}${escapeHtml(pax)}</span>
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
    document.body.classList.add('cs-edit-mode');
    document.body.classList.remove('cs-locked');
    cover?.classList.add('is-opened');
    rsvpForm?.addEventListener('submit', (e) => e.preventDefault());
    return;
  }

  // =========================================================
  // CITAMPI TOWN LIFE-SIM ENGINE (NPCS, WARUNG, KUCING OREN)
  // =========================================================
  const NPC_DIALOGUES = [
    'PAK RT: "Selamat ya Bagas & Citra! Jangan lupa undang satu kampung!"',
    'KUCING OREN: "Meong~ ♥ (Semoga selalu bahagia dan banyak rezeki!)"',
    'MANG KOPI: "Dulu ketemu pas hujan di warung sini, eh sekarang mau nikah!"',
    'BU BUNGA: "Rangkaian melati dan janur kuningnya sudah siap di pelaminan!"',
    'SAHABAT: "Jangan lupa isi buku tamu & RSVP di Bab 09 ya!"',
    'TIPS KOTA: "Kamu bisa ganti karakter P1/P2 di tombol kanan atas!"',
    'WARGA: "Seru banget lihat mereka berdua rintis kisah cinta dari nol!"',
    'KUCING OREN: "Meong! Sebentar lagi sampai di gerbang janur kuning!"',
    'MC ACARA: "Pelaminan malam sudah bercahaya! Ayo jalan ke Bab 10!"'
  ];

  const stageCount = sections.length;
  let viewW = window.innerWidth;
  let stageStride = viewW;
  let worldMaxX = Math.max(1, (stageCount - 1) * stageStride);

  const game = {
    started: false,
    score: 0,
    hearts: 0,
    currentStage: 0,
    reachedStages: new Set([0]),
    cleared: false,
    autoWalk: false,
    autoPauseTimer: 0,
    targetWorldX: null,
    time: 0,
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
    heartsList: [],
    npcsList: [],
    buildingsList: [],
    particles: [],
    popups: [],
    fireworks: []
  };

  function buildTown() {
    game.heartsList = [];
    game.npcsList = [];
    game.buildingsList = [];

    for (let i = 0; i < stageCount - 1; i += 1) {
      [0.2, 0.34, 0.48, 0.72].forEach((off, idx) => {
        game.heartsList.push({
          u: i + off,
          height: idx === 1 || idx === 2 ? 44 : 20,
          collected: false
        });
      });

      // Town NPC / Orange Cat with interactive ! dialogue bubble
      game.npcsList.push({
        u: i + 0.56,
        isCat: i % 3 === 1,
        shirt: ['#2d9c54', '#3b78d6', '#cc5233', '#9c52b8'][i % 4],
        talked: false,
        bounce: 0,
        dialogue: NPC_DIALOGUES[i % NPC_DIALOGUES.length]
      });

      // Cozy Indonesian house or street warung along background sidewalk
      game.buildingsList.push({
        u: i + 0.3,
        kind: i % 2 === 0 ? 'house' : 'warung',
        roof: ['#cc5233', '#b8482c', '#9e3e28'][i % 3]
      });
      game.buildingsList.push({
        u: i + 0.82,
        kind: i % 2 === 0 ? 'warung' : 'palm',
        roof: '#cc5233'
      });
    }
  }
  buildTown();

  function getPlayerScreenX() {
    return Math.min(viewW * 0.28, 220);
  }

  function getGroundY() {
    if (!gameCanvas) return 100;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    return gameCanvas.height / dpr - 36;
  }

  function addScore(pts, sx, sy, label) {
    game.score += pts;
    if (hudScore) hudScore.textContent = String(game.score).padStart(6, '0');
    if (finaleScoreEl) finaleScoreEl.textContent = String(game.score);
    if (sx != null && sy != null) {
      game.popups.push({ x: sx, y: sy, text: label || `+${pts}`, life: 1.0 });
    }
  }

  function addHeart(sx, sy) {
    game.hearts += 1;
    if (hudHearts) hudHearts.textContent = `♥×${String(game.hearts).padStart(2, '0')}`;
    if (finaleHeartsEl) finaleHeartsEl.textContent = String(game.hearts);
    addScore(100, sx, sy, '+♥ 100');
  }

  function spawnParticles(x, y, color, count = 6) {
    for (let i = 0; i < count; i += 1) {
      const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.5;
      const spd = 40 + Math.random() * 80;
      game.particles.push({
        x, y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 40,
        color,
        size: 5,
        life: 0.8 + Math.random() * 0.35
      });
    }
  }

  function spawnFirework(w, h) {
    const colors = ['#ffd447', '#ff6b98', '#78f0c8', '#ffffff', '#ffb067'];
    const cx = w * (0.16 + Math.random() * 0.68);
    const cy = h * (0.12 + Math.random() * 0.34);
    const col = colors[Math.floor(Math.random() * colors.length)];
    for (let i = 0; i < 16; i += 1) {
      const ang = (Math.PI * 2 * i) / 16;
      const spd = 38 + Math.random() * 64;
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

  function triggerActionOrHop() {
    if (!game.started) return;
    // Check if near an interactive town NPC to greet them immediately!
    const playerScreenX = getPlayerScreenX();
    const groundY = getGroundY();
    let greeted = false;
    game.npcsList.forEach((npc) => {
      const nx = npc.u * stageStride;
      if (Math.abs(nx - game.player.worldX) < 62) {
        greeted = true;
        npc.bounce = 12;
        sfx.talk();
        if (!npc.talked) {
          npc.talked = true;
          addScore(250, playerScreenX, groundY - 64, '+250 ♥');
          spawnParticles(playerScreenX, groundY - 46, '#ff5c8a', 8);
        }
        showToast(npc.dialogue, 4400);
      }
    });

    if (game.player.grounded) {
      game.player.vy = 410;
      game.player.grounded = false;
      if (!greeted) sfx.hop();
      spawnParticles(playerScreenX, groundY, '#e8dcc5', 4);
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
    if (hudChapter) hudChapter.textContent = String(stageIdx + 1);
    if (hudProgressFill) hudProgressFill.style.width = `${pct}%`;

    if (stageIdx !== game.currentStage) {
      game.currentStage = stageIdx;
      const timeLabel = sections[stageIdx]?.dataset.time || 'PAGI';
      if (hudTime) hudTime.textContent = timeLabel;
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
      addScore(1000, getPlayerScreenX(), getGroundY() - 72, 'HAPPY ENDING!');
      showToast('HAPPY ENDING! Selamat datang di pelaminan Bagas & Citra!', 4500);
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
    sfx.talk();
    addScore(500, getPlayerScreenX(), getGroundY() - 62, 'RSVP +500');
    showToast('TERIMA KASIH! Ucapan & RSVP tersimpan (+500 POIN)!');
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
      triggerActionOrHop();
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
    triggerActionOrHop();
  });
  ctrlJump?.addEventListener('pointerup', () => ctrlJump.classList.remove('is-pressed'));
  ctrlJump?.addEventListener('pointerleave', () => ctrlJump.classList.remove('is-pressed'));
  gameCanvas?.addEventListener('pointerdown', () => triggerActionOrHop());

  ctrlAuto?.addEventListener('click', () => {
    if (!game.started) return;
    if (game.player.worldX >= worldMaxX - 10) {
      game.player.worldX = 0;
      game.cleared = false;
    }
    setAutoWalk(!game.autoWalk);
    if (game.autoWalk) showToast('Mode Jalan Santai Otomatis Aktif!');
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
    sfx.heart();
    showToast(game.player.character === 'groom' ? 'Karakter Aktif: Bagas (Pria)' : 'Karakter Aktif: Citra (Wanita)');
  });

  replayBtn?.addEventListener('click', () => {
    game.player.worldX = 0;
    game.player.vx = 0;
    game.player.y = 0;
    game.player.vy = 0;
    game.player.facing = 1;
    game.cleared = false;
    game.targetWorldX = null;
    setAutoWalk(false);
    buildTown();
    sfx.start();
    showToast('Kembali berjalan dari pagi di Bab 01!');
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
    const card = e.target.closest('.cs-stage-card');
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
  // CITAMPI TOWN RENDERER (HOUSES, WARUNG, KUCING OREN, JANUR)
  // =========================================================
  function lerp(a, b, t) { return a + (b - a) * t; }
  function lerpRgb(c1, c2, t) {
    return `rgb(${Math.round(lerp(c1[0], c2[0], t))},${Math.round(lerp(c1[1], c2[1], t))},${Math.round(lerp(c1[2], c2[2], t))})`;
  }

  function getTimePalette(p) {
    const mornTop = [45, 120, 201];
    const mornBot = [181, 227, 255];
    const aftTop = [92, 74, 152];
    const aftBot = [245, 156, 98];
    const nightTop = [16, 23, 54];
    const nightBot = [45, 64, 124];

    if (p < 0.42) {
      return {
        top: `rgb(${mornTop.join(',')})`,
        bot: `rgb(${mornBot.join(',')})`,
        hill: '#4ca66b',
        cloud: '#ffffff',
        starAlpha: 0,
        night: false
      };
    }
    if (p < 0.74) {
      const t = (p - 0.42) / 0.32;
      return {
        top: lerpRgb(mornTop, aftTop, t),
        bot: lerpRgb(mornBot, aftBot, t),
        hill: lerpRgb([76, 166, 107], [48, 92, 68], t),
        cloud: lerpRgb([255, 255, 255], [255, 214, 184], t),
        starAlpha: Math.max(0, (t - 0.5) * 1.4),
        night: t > 0.65
      };
    }
    const t = Math.min(1, (p - 0.74) / 0.2);
    return {
      top: lerpRgb(aftTop, nightTop, t),
      bot: lerpRgb(aftBot, nightBot, t),
      hill: '#1e4238',
      cloud: '#4b5785',
      starAlpha: 1,
      night: true
    };
  }

  function drawChibiTownCharacter(ctx, cx, bottomY, isBride, swing, facing) {
    ctx.save();
    ctx.translate(Math.round(cx), Math.round(bottomY));
    ctx.scale(facing, 1);

    const step = Math.sin(swing) * 4;
    if (!isBride) {
      // Dark trousers + shoes
      ctx.fillStyle = '#22293d';
      ctx.fillRect(-6 - step * 0.5, -14, 5, 14);
      ctx.fillRect(1 + step * 0.5, -14, 5, 14);
      // Warm Indonesian Batik shirt
      ctx.fillStyle = '#472514';
      ctx.fillRect(-9, -31, 18, 18);
      ctx.fillStyle = '#8a4b2a';
      ctx.fillRect(-7, -29, 14, 15);
      ctx.fillStyle = '#e8b04b';
      ctx.fillRect(-5, -26, 3, 3);
      ctx.fillRect(2, -22, 3, 3);
      ctx.fillRect(-3, -18, 3, 2);
      // Chibi rounded pixel head
      ctx.fillStyle = '#2b1c17';
      ctx.fillRect(-10, -49, 20, 19);
      ctx.fillStyle = '#f7c89e';
      ctx.fillRect(-8, -46, 16, 15);
      ctx.fillStyle = '#2b1c17';
      ctx.fillRect(-8, -48, 16, 6);
      ctx.fillRect(2, -41, 3, 4);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(2, -41, 1, 2);
      ctx.fillStyle = '#f799a8';
      ctx.fillRect(0, -36, 4, 2);
    } else {
      // Batik kain skirt + Pastel Kebaya
      ctx.fillStyle = '#a35629';
      ctx.fillRect(-8, -16, 16, 16);
      ctx.fillStyle = '#e8b04b';
      ctx.fillRect(-6, -12, 4, 3);
      ctx.fillRect(2, -7, 4, 3);
      ctx.fillStyle = '#472514';
      ctx.fillRect(-9, -31, 18, 16);
      ctx.fillStyle = '#fff3f6';
      ctx.fillRect(-7, -29, 14, 14);
      ctx.fillStyle = '#ffd447';
      ctx.fillRect(-2, -25, 4, 4);
      // Chibi Head + Jasmine Melati hairpiece
      ctx.fillStyle = '#2b1c17';
      ctx.fillRect(-10, -49, 20, 20);
      ctx.fillStyle = '#f9cfa6';
      ctx.fillRect(-7, -46, 15, 15);
      ctx.fillStyle = '#2b1c17';
      ctx.fillRect(-8, -48, 16, 5);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-9, -47, 5, 5);
      ctx.fillStyle = '#ffd447';
      ctx.fillRect(-8, -46, 2, 2);
      ctx.fillStyle = '#2b1c17';
      ctx.fillRect(2, -41, 3, 4);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(2, -41, 1, 2);
      ctx.fillStyle = '#f799a8';
      ctx.fillRect(0, -36, 4, 2);
    }
    ctx.restore();
  }

  function drawTownNpc(ctx, sx, groundY, npc) {
    const bounce = Math.round(npc.bounce);
    if (npc.isCat) {
      // Cute Citampi Kucing Oren!
      const y = groundY - bounce;
      ctx.fillStyle = '#a85314';
      ctx.fillRect(sx - 9, y - 16, 18, 16);
      ctx.fillStyle = '#f59331';
      ctx.fillRect(sx - 7, y - 14, 14, 14);
      ctx.fillRect(sx - 6, y - 22, 12, 10);
      ctx.fillStyle = '#a85314';
      ctx.fillRect(sx - 6, y - 25, 4, 4);
      ctx.fillRect(sx + 2, y - 25, 4, 4);
      ctx.fillStyle = '#1c1a24';
      ctx.fillRect(sx - 4, y - 19, 2, 2);
      ctx.fillRect(sx + 2, y - 19, 2, 2);
      ctx.fillStyle = '#ffc77d';
      ctx.fillRect(sx - 3, y - 10, 6, 5);
    } else {
      const y = groundY - bounce;
      ctx.fillStyle = '#2c2f3d';
      ctx.fillRect(sx - 6, y - 14, 12, 14);
      ctx.fillStyle = npc.shirt;
      ctx.fillRect(sx - 8, y - 29, 16, 16);
      ctx.fillStyle = '#f5c49a';
      ctx.fillRect(sx - 7, y - 43, 14, 14);
      ctx.fillStyle = '#2b1c17';
      ctx.fillRect(sx - 8, y - 46, 16, 5);
      ctx.fillRect(sx - 4, y - 38, 2, 3);
      ctx.fillRect(sx + 2, y - 38, 2, 3);
    }

    // Floating RPG "!" Speech Bubble
    const bob = Math.sin(game.time * 5 + npc.u * 4) * 3;
    const by = Math.round(groundY - (npc.isCat ? 48 : 68) - bounce + bob);
    ctx.fillStyle = '#472514';
    ctx.fillRect(sx - 11, by, 22, 18);
    ctx.fillStyle = npc.talked ? '#e8f5e9' : '#ffd447';
    ctx.fillRect(sx - 9, by + 2, 18, 14);
    ctx.fillStyle = npc.talked ? '#2d9c54' : '#c92a4d';
    ctx.font = 'bold 10px "Press Start 2P", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(npc.talked ? '♥' : '!', sx + 1, by + 13);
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

    const pal = getTimePalette(progress);
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, pal.top);
    grad.addColorStop(1, pal.bot);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    if (pal.starAlpha > 0.02) {
      ctx.fillStyle = `rgba(255, 248, 200, ${Math.min(1, pal.starAlpha)})`;
      for (let i = 0; i < 38; i += 1) {
        const sx = ((i * 137 - game.player.worldX * 0.04) % (w + 40) + (w + 40)) % (w + 40) - 20;
        const sy = 14 + ((i * 57) % Math.max(80, Math.floor(h * 0.54)));
        ctx.fillRect(Math.round(sx), Math.round(sy), 3, 3);
      }
    }

    // Soft pixel tropical clouds
    const cloudShift = game.player.worldX * 0.12 + game.time * 6;
    for (let i = 0; i < 5; i += 1) {
      const span = w + 200;
      const cx = (((i * 250 - cloudShift) % span) + span) % span - 100;
      const cy = 24 + (i % 3) * 44;
      ctx.fillStyle = pal.cloud;
      ctx.fillRect(Math.round(cx), Math.round(cy + 8), 66, 12);
      ctx.fillRect(Math.round(cx + 12), Math.round(cy), 42, 12);
    }

    // Tropical hills behind town
    const horizonY = h - parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--game-h')) + 46;
    const shift = game.player.worldX * 0.2;
    ctx.fillStyle = pal.hill;
    for (let i = -1; i < Math.ceil(w / 240) + 2; i += 1) {
      const hx = i * 240 - (shift % 240);
      ctx.beginPath();
      ctx.moveTo(hx, horizonY + 80);
      ctx.quadraticCurveTo(hx + 120, horizonY - 82, hx + 240, horizonY + 80);
      ctx.fill();
    }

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
    const isNight = progress > 0.68;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = false;

    // 1. Indonesian Town Houses, Warung Stalls & Palm Trees behind sidewalk
    game.buildingsList.forEach((bld) => {
      const sx = Math.round(bld.u * stageStride - camX);
      if (sx < -120 || sx > w + 120) return;
      if (bld.kind === 'house') {
        // Warm Indonesian home with terracotta tiled roof
        ctx.fillStyle = '#472514';
        ctx.fillRect(sx - 38, groundY - 56, 76, 56);
        ctx.fillStyle = isNight ? '#d9cdb8' : '#fff3d9';
        ctx.fillRect(sx - 36, groundY - 54, 72, 54);
        // Roof
        ctx.fillStyle = bld.roof;
        ctx.fillRect(sx - 44, groundY - 70, 88, 18);
        ctx.fillStyle = '#e87354';
        ctx.fillRect(sx - 40, groundY - 66, 80, 4);
        // Door & glowing windows
        ctx.fillStyle = '#754126';
        ctx.fillRect(sx - 9, groundY - 30, 18, 30);
        ctx.fillStyle = isNight ? '#ffde70' : '#8fd6ff';
        ctx.fillRect(sx - 28, groundY - 36, 13, 15);
        ctx.fillRect(sx + 15, groundY - 36, 13, 15);
      } else if (bld.kind === 'warung') {
        // Cozy red-white striped street warung!
        ctx.fillStyle = '#5c311b';
        ctx.fillRect(sx - 32, groundY - 46, 64, 46);
        ctx.fillStyle = isNight ? '#ffe3b3' : '#f7e4c3';
        ctx.fillRect(sx - 29, groundY - 43, 58, 43);
        ctx.fillStyle = '#8c542e';
        ctx.fillRect(sx - 32, groundY - 18, 64, 18);
        for (let k = 0; k < 8; k += 1) {
          ctx.fillStyle = k % 2 === 0 ? '#e04848' : '#fffaf0';
          ctx.fillRect(sx - 36 + k * 9, groundY - 54, 9, 12);
        }
      } else {
        // Tropical palm tree
        ctx.fillStyle = '#7d5030';
        ctx.fillRect(sx - 4, groundY - 64, 8, 64);
        ctx.fillStyle = '#2d9c54';
        ctx.fillRect(sx - 24, groundY - 72, 48, 12);
        ctx.fillRect(sx - 16, groundY - 82, 32, 12);
      }
    });

    // 2. Cozy Sidewalk & Indonesian Asphalt Road
    ctx.fillStyle = isNight ? '#827c96' : '#e8dcc5';
    ctx.fillRect(0, groundY, w, 16);
    ctx.fillStyle = isNight ? '#59546b' : '#b8a890';
    ctx.fillRect(0, groundY, w, 2);
    ctx.fillRect(0, groundY + 14, w, 2);
    const tileW = 28;
    const tileStart = -(Math.floor(camX) % tileW) - tileW;
    for (let x = tileStart; x < w + tileW; x += tileW) {
      ctx.fillRect(Math.round(x), groundY + 2, 2, 12);
    }

    ctx.fillStyle = isNight ? '#26293b' : '#4a4e61';
    ctx.fillRect(0, groundY + 16, w, h - groundY - 16);
    const dashW = 44;
    const dashStart = -(Math.floor(camX) % dashW) - dashW;
    ctx.fillStyle = '#ffd447';
    for (let x = dashStart; x < w + dashW; x += dashW) {
      ctx.fillRect(Math.round(x), groundY + 25, 22, 3);
    }

    // 3. Town NPCs & Orange Cats
    game.npcsList.forEach((npc) => {
      const sx = Math.round(npc.u * stageStride - camX);
      if (sx < -50 || sx > w + 50) return;
      drawTownNpc(ctx, sx, groundY, npc);
    });

    // 4. Floating Pink Pixel Hearts
    game.heartsList.forEach((ht) => {
      if (ht.collected) return;
      const sx = Math.round(ht.u * stageStride - camX);
      if (sx < -30 || sx > w + 30) return;
      const hy = Math.round(groundY - ht.height - Math.sin(game.time * 4.5 + ht.u * 4) * 4);
      ctx.fillStyle = '#8f1d38';
      ctx.fillRect(sx - 8, hy - 6, 16, 10);
      ctx.fillRect(sx - 5, hy + 4, 10, 4);
      ctx.fillStyle = '#ff4d7d';
      ctx.fillRect(sx - 6, hy - 5, 5, 5);
      ctx.fillRect(sx + 1, hy - 5, 5, 5);
      ctx.fillRect(sx - 6, hy - 2, 12, 6);
      ctx.fillRect(sx - 3, hy + 4, 6, 3);
      ctx.fillStyle = '#ffc2d4';
      ctx.fillRect(sx - 5, hy - 4, 2, 2);
    });

    // 5. Bab 10 Final Pelaminan Janur Kuning & Partner NPC!
    const finaleSx = Math.round((stageCount - 1) * stageStride - camX);
    if (finaleSx > -180 && finaleSx < w + 260) {
      const ax = finaleSx + 74;
      // Janur Kuning Wedding Arch
      ctx.fillStyle = '#5c311b';
      ctx.fillRect(ax - 44, groundY - 82, 9, 82);
      ctx.fillRect(ax + 35, groundY - 82, 9, 82);
      ctx.fillStyle = '#2d9c54';
      ctx.fillRect(ax - 48, groundY - 92, 96, 14);
      ctx.fillStyle = '#ffe047';
      ctx.fillRect(ax - 44, groundY - 90, 88, 10);
      for (let fx = -38; fx <= 34; fx += 10) {
        ctx.fillStyle = '#ffe047';
        ctx.fillRect(ax + fx, groundY - 80, 4, 12);
      }
      // Corner floral clusters + glowing bulbs
      ctx.fillStyle = '#ff5c8a';
      ctx.fillRect(ax - 48, groundY - 96, 14, 14);
      ctx.fillRect(ax + 34, groundY - 96, 14, 14);
      ctx.fillStyle = '#ffd447';
      ctx.fillRect(ax - 8, groundY - 102, 16, 10);

      // Partner NPC + cheering Kucing Oren!
      const partnerIsBride = game.player.character === 'groom';
      const hop = game.cleared ? Math.abs(Math.sin(game.time * 7)) * 10 : Math.abs(Math.sin(game.time * 2.2)) * 3;
      drawChibiTownCharacter(ctx, finaleSx + 36, groundY - hop, partnerIsBride, 0, -1);

      // Happy Orange Cat beside arch
      ctx.fillStyle = '#f59331';
      ctx.fillRect(ax + 52, groundY - 14, 14, 14);
      ctx.fillRect(ax + 53, groundY - 21, 11, 9);
      ctx.fillStyle = '#1c1a24';
      ctx.fillRect(ax + 55, groundY - 18, 2, 2);
      ctx.fillRect(ax + 60, groundY - 18, 2, 2);

      if (game.cleared) {
        const hy = groundY - 62 - Math.sin(game.time * 5) * 5;
        ctx.fillStyle = '#ff4d7d';
        ctx.fillRect(Math.round(finaleSx + 14), Math.round(hy), 12, 8);
        ctx.fillRect(Math.round(finaleSx + 17), Math.round(hy + 8), 6, 3);
      }
    }

    // 6. Playable Player Character
    const shadowScale = Math.max(0.45, 1 - game.player.y / 140);
    ctx.fillStyle = 'rgba(43, 20, 9, 0.28)';
    ctx.fillRect(Math.round(playerScreenX - 12 * shadowScale), groundY - 2, Math.round(24 * shadowScale), 4);

    drawChibiTownCharacter(
      ctx,
      playerScreenX,
      groundY - game.player.y,
      game.player.character === 'bride',
      game.player.walkCycle,
      game.player.facing
    );

    // 7. Particles & Popups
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
      ctx.fillStyle = '#2b1409';
      ctx.fillText(pop.text, Math.round(pop.x + 1), Math.round(pop.y + 1));
      ctx.fillStyle = '#ffd447';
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
      const maxSpeed = Math.max(250, Math.min(410, stageStride * 0.46));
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
          game.player.vx = maxSpeed * 0.54;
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
      }

      if (!game.player.grounded) {
        game.player.y += game.player.vy * dt;
        game.player.vy -= 1260 * dt;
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

      game.heartsList.forEach((ht) => {
        if (ht.collected) return;
        const hx = ht.u * stageStride;
        if (Math.abs(hx - game.player.worldX) < 26 && Math.abs(ht.height - (game.player.y + 22)) < 34) {
          ht.collected = true;
          sfx.heart();
          addHeart(playerScreenX, groundY - ht.height - 16);
          spawnParticles(playerScreenX, groundY - ht.height, '#ff5c8a', 6);
        }
      });

      game.npcsList.forEach((npc) => {
        if (npc.bounce > 0) npc.bounce = Math.max(0, npc.bounce - 70 * dt);
        const nx = npc.u * stageStride;
        // Jumping right above an NPC also triggers their dialogue!
        if (!npc.talked && game.player.vy > 0 && Math.abs(nx - game.player.worldX) < 42 && game.player.y > 10) {
          npc.talked = true;
          npc.bounce = 12;
          sfx.talk();
          addScore(250, playerScreenX, groundY - 64, '+250 ♥');
          spawnParticles(playerScreenX, groundY - 46, '#ffd447', 8);
          showToast(npc.dialogue, 4400);
        }
      });

      if (game.cleared) {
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
      pt.vy += 300 * dt;
      pt.life -= dt * 1.3;
      if (pt.life <= 0) game.particles.splice(i, 1);
    }
    for (let i = game.popups.length - 1; i >= 0; i -= 1) {
      const pop = game.popups[i];
      pop.y -= 34 * dt;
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
    document.body.classList.remove('cs-locked');
    game.started = true;
    setMusicState(true);
    sfx.start();
    updateStageSizing();
    showToast('Tahan ▶ atau tekan → untuk mulai menyusuri kota!', 3200);
  }

  openBtn?.addEventListener('click', openInvitation);
  window.addEventListener('resize', updateStageSizing);
  updateStageSizing();
  navLinks[0]?.classList.add('is-current');
  requestAnimationFrame(tick);
})();
