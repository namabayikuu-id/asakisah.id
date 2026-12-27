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
    showToast(soundEnabled ? 'Alunan Musik Adat Jawa Aktif!' : 'Audio Dijeda');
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
      message: 'Indah banget nuansa Adat Jawa pixel-nya! Dari batik, pendopo, sampai janur kuningnya terasa hangat!'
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
      rsvpList.innerHTML = '<p class="cs-muted">Belum ada ucapan. Jadilah tamu pertama yang menulis doa restu!</p>';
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
  // ADAT JAWA PIXEL TOWN ENGINE (SESEPUH, WARUNG, KUCING OREN)
  // =========================================================
  const NPC_DIALOGUES = [
    'PAK RT: "Sugeng rawuh! Selamat ya Bagas & Citra, mugi tansah rukun lan rahayu!"',
    'KUCING OREN: "Meong~ ♥ (Semoga selalu bahagia dan banyak rezeki di Tanah Jawa!)"',
    'MANG KOPI: "Dari Priangan sampai Solo dan Jawa Timur, semuanya ikut merestui!"',
    'BU MELATI: "Rangkaian ronce melati dan janur kuning sudah terpasang di pendopo!"',
    'SAHABAT: "Jangan lupa isi buku tamu & konfirmasi RSVP di Bab 09 ya!"',
    'TIPS JAWA: "Kamu bisa ganti karakter P1 (Blangkon) / P2 (Kebaya) di kanan atas!"',
    'SESEPUH: "Mugi dados keluarga sakinah mawaddah warahmah sampai kakek nenek!"',
    'KUCING OREN: "Meong! Sebentar lagi sampai di gerbang janur kuning pendopo!"',
    'MC ACARA: "Lampion pendopo malam sudah bercahaya! Ayo jalan ke Bab 10!"'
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
  // AUTHENTIC 16-BIT CITAMPI STORIES TOWN RENDERER
  // =========================================================
  const townBgImg = new Image();
  let townBgReady = false;
  townBgImg.onload = () => { townBgReady = true; };
  townBgImg.src = 'assets/world-bg.jpg?v=20261226-02';

  function drawChibiTownCharacter(ctx, cx, bottomY, isBride, swing, facing) {
    ctx.save();
    ctx.translate(Math.round(cx), Math.round(bottomY));
    ctx.scale(facing, 1);

    const step = Math.sin(swing) * 4;
    const arm = -Math.sin(swing) * 4;
    const bob = Math.abs(Math.sin(swing)) * 1.5;
    ctx.translate(0, -bob);

    if (!isBride) {
      // Soft dark-brown outline & shoes/trousers (warm Citampi chibi style)
      ctx.fillStyle = '#3b2318';
      ctx.fillRect(-7 - step * 0.45, -14, 6, 14);
      ctx.fillRect(1 + step * 0.45, -14, 6, 14);
      ctx.fillStyle = '#2d3448';
      ctx.fillRect(-6 - step * 0.45, -13, 4, 10);
      ctx.fillRect(2 + step * 0.45, -13, 4, 10);
      ctx.fillStyle = '#5c331e';
      ctx.fillRect(-6 - step * 0.45, -4, 5, 3);
      ctx.fillRect(2 + step * 0.45, -4, 5, 3);

      // Detailed Sogan Batik Beskap + White Jasmine Garland
      ctx.fillStyle = '#3b2318';
      ctx.fillRect(-10, -32, 20, 20);
      ctx.fillStyle = '#7d4423';
      ctx.fillRect(-8, -30, 16, 17);
      ctx.fillStyle = '#a35d33';
      ctx.fillRect(-8, -30, 5, 17);
      // Golden Batik motif pixels
      ctx.fillStyle = '#e8b34d';
      ctx.fillRect(-6, -27, 2, 2);
      ctx.fillRect(3, -25, 2, 2);
      ctx.fillRect(-5, -20, 2, 2);
      ctx.fillRect(4, -18, 2, 2);
      // Jasmine garland (ronce melati)
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-3, -30, 2, 7);
      ctx.fillRect(2, -30, 2, 7);
      ctx.fillRect(-1, -24, 3, 5);
      ctx.fillStyle = '#ffe57f';
      ctx.fillRect(0, -25, 1, 2);
      // Swinging arm
      ctx.fillStyle = '#6b381c';
      ctx.fillRect(-2 + arm * 0.5, -29, 5, 11);
      ctx.fillStyle = '#f5c59b';
      ctx.fillRect(-2 + arm * 0.5, -19, 4, 3);

      // Rounded Citampi Chibi Head + Blangkon!
      ctx.fillStyle = '#3b2318';
      ctx.fillRect(-11, -52, 22, 21);
      ctx.fillStyle = '#f7c9a0';
      ctx.fillRect(-9, -49, 18, 17);
      ctx.fillStyle = '#ffdfc2';
      ctx.fillRect(-8, -48, 5, 14);
      // Javanese Sogan Blangkon + bangs
      ctx.fillStyle = '#3b2318';
      ctx.fillRect(-11, -55, 22, 8);
      ctx.fillStyle = '#8c4f28';
      ctx.fillRect(-9, -54, 18, 6);
      ctx.fillStyle = '#e8b34d';
      ctx.fillRect(-7, -53, 14, 2);
      ctx.fillRect(-5, -50, 10, 1);
      ctx.fillStyle = '#2e1d17';
      ctx.fillRect(-8, -48, 15, 3);
      // Warm sparkling anime-pixel eye, blush & happy smile
      ctx.fillStyle = '#2e1c16';
      ctx.fillRect(2, -43, 4, 5);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(2, -43, 2, 2);
      ctx.fillStyle = '#f799a8';
      ctx.fillRect(-1, -38, 4, 2);
      ctx.fillStyle = '#b85c52';
      ctx.fillRect(3, -36, 4, 2);
    } else {
      // Batik Kain Skirt + Pastel Pink Kebaya Modern
      ctx.fillStyle = '#3b2318';
      ctx.fillRect(-9, -17, 18, 17);
      ctx.fillStyle = '#8f4c24';
      ctx.fillRect(-8, -16, 16, 15);
      ctx.fillStyle = '#e8b34d';
      ctx.fillRect(-6, -13, 3, 2);
      ctx.fillRect(2, -10, 3, 2);
      ctx.fillRect(-4, -6, 3, 2);
      // Pink Kebaya bodice + golden brooch
      ctx.fillStyle = '#3b2318';
      ctx.fillRect(-10, -32, 20, 17);
      ctx.fillStyle = '#ffe5ee';
      ctx.fillRect(-8, -30, 16, 14);
      ctx.fillStyle = '#f7c1d4';
      ctx.fillRect(3, -30, 5, 14);
      ctx.fillStyle = '#ffd447';
      ctx.fillRect(-1, -27, 4, 4);
      ctx.fillStyle = '#a35629';
      ctx.fillRect(-8, -28, 4, 11);
      // Swinging arm
      ctx.fillStyle = '#ffe5ee';
      ctx.fillRect(-2 + arm * 0.45, -29, 5, 9);
      ctx.fillStyle = '#f9cfa6';
      ctx.fillRect(-2 + arm * 0.45, -20, 4, 3);

      // Rounded Citampi Chibi Head + Konde + Jasmine Melati Ornaments!
      ctx.fillStyle = '#3b2318';
      ctx.fillRect(-12, -52, 23, 22);
      ctx.fillStyle = '#2e1d17';
      ctx.fillRect(-11, -51, 21, 18);
      ctx.fillStyle = '#f9cfa6';
      ctx.fillRect(-8, -49, 17, 17);
      ctx.fillStyle = '#ffe6cc';
      ctx.fillRect(-7, -48, 5, 14);
      ctx.fillStyle = '#2e1d17';
      ctx.fillRect(-9, -51, 18, 5);
      // Golden Cunduk Mentul + Cascading White Jasmine Melati
      ctx.fillStyle = '#ffd447';
      ctx.fillRect(-6, -56, 3, 4);
      ctx.fillRect(0, -57, 3, 5);
      ctx.fillRect(5, -55, 3, 3);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-11, -48, 4, 15);
      ctx.fillStyle = '#fff0a8';
      ctx.fillRect(-10, -45, 2, 2);
      ctx.fillRect(-10, -39, 2, 2);
      // Sparkling chibi eyes, rosy cheeks & sweet smile
      ctx.fillStyle = '#2e1c16';
      ctx.fillRect(2, -43, 4, 5);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(2, -43, 2, 2);
      ctx.fillStyle = '#f799ad';
      ctx.fillRect(-1, -38, 4, 2);
      ctx.fillStyle = '#c45c6c';
      ctx.fillRect(3, -36, 4, 2);
    }
    ctx.restore();
  }

  function drawOrangeCat(ctx, sx, groundY, bounce = 0) {
    const y = Math.round(groundY - bounce);
    const tailWag = Math.round(Math.sin(game.time * 4.5 + sx * 0.05) * 3);
    const blink = Math.sin(game.time * 1.9 + sx) > 0.94;
    // Soft shadow
    ctx.fillStyle = 'rgba(59, 35, 24, 0.25)';
    ctx.fillRect(sx - 11, groundY - 2, 22, 4);
    // Swishing tabby tail
    ctx.fillStyle = '#8f4410';
    ctx.fillRect(sx + 8, y - 14 + tailWag, 5, 9);
    ctx.fillStyle = '#f28c28';
    ctx.fillRect(sx + 9, y - 13 + tailWag, 3, 7);
    // Chubby tabby body with stripes
    ctx.fillStyle = '#472514';
    ctx.fillRect(sx - 10, y - 16, 20, 16);
    ctx.fillStyle = '#f59836';
    ctx.fillRect(sx - 8, y - 14, 16, 13);
    ctx.fillStyle = '#d16b1b';
    ctx.fillRect(sx - 8, y - 11, 4, 2);
    ctx.fillRect(sx + 4, y - 11, 4, 2);
    ctx.fillStyle = '#fff0cf';
    ctx.fillRect(sx - 4, y - 9, 8, 8);
    // Cute tabby head & pointed ears
    ctx.fillStyle = '#472514';
    ctx.fillRect(sx - 8, y - 26, 16, 13);
    ctx.fillRect(sx - 8, y - 29, 5, 4);
    ctx.fillRect(sx + 3, y - 29, 5, 4);
    ctx.fillStyle = '#f59836';
    ctx.fillRect(sx - 7, y - 25, 14, 11);
    ctx.fillStyle = '#ffb5c2';
    ctx.fillRect(sx - 6, y - 27, 2, 2);
    ctx.fillRect(sx + 4, y - 27, 2, 2);
    ctx.fillStyle = '#d16b1b';
    ctx.fillRect(sx - 2, y - 25, 4, 2);
    // Happy blinking eyes & pink nose
    ctx.fillStyle = '#2e1c16';
    if (blink) {
      ctx.fillRect(sx - 5, y - 20, 3, 1);
      ctx.fillRect(sx + 2, y - 20, 3, 1);
    } else {
      ctx.fillRect(sx - 5, y - 21, 3, 3);
      ctx.fillRect(sx + 2, y - 21, 3, 3);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(sx - 5, y - 21, 1, 1);
      ctx.fillRect(sx + 2, y - 21, 1, 1);
    }
    ctx.fillStyle = '#ff85a2';
    ctx.fillRect(sx - 1, y - 18, 2, 2);
  }

  function drawTownNpc(ctx, sx, groundY, npc) {
    const bounce = Math.round(npc.bounce);
    if (npc.isCat) {
      drawOrangeCat(ctx, sx, groundY, bounce);
    } else {
      const y = groundY - bounce;
      ctx.fillStyle = 'rgba(59, 35, 24, 0.24)';
      ctx.fillRect(sx - 10, groundY - 2, 20, 4);
      ctx.fillStyle = '#3b2318';
      ctx.fillRect(sx - 7, y - 15, 14, 15);
      ctx.fillStyle = '#2f384d';
      ctx.fillRect(sx - 6, y - 14, 12, 13);
      ctx.fillStyle = '#3b2318';
      ctx.fillRect(sx - 9, y - 31, 18, 17);
      ctx.fillStyle = npc.shirt;
      ctx.fillRect(sx - 8, y - 30, 16, 15);
      ctx.fillStyle = 'rgba(255,255,255,0.22)';
      ctx.fillRect(sx - 8, y - 30, 5, 15);
      ctx.fillStyle = '#3b2318';
      ctx.fillRect(sx - 9, y - 48, 18, 18);
      ctx.fillStyle = '#f5c59b';
      ctx.fillRect(sx - 7, y - 46, 14, 15);
      ctx.fillStyle = '#2e1d17';
      ctx.fillRect(sx - 8, y - 48, 16, 6);
      ctx.fillRect(sx - 5, y - 41, 3, 4);
      ctx.fillRect(sx + 2, y - 41, 3, 4);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(sx - 5, y - 41, 1, 2);
      ctx.fillRect(sx + 2, y - 41, 1, 2);
      ctx.fillStyle = '#f799a8';
      ctx.fillRect(sx - 6, y - 36, 3, 2);
      ctx.fillRect(sx + 3, y - 36, 3, 2);
    }

    // Cozy RPG "!" Speech Bubble with pointer tail
    const bob = Math.sin(game.time * 5 + npc.u * 4) * 3;
    const by = Math.round(groundY - (npc.isCat ? 52 : 72) - bounce + bob);
    ctx.fillStyle = '#472514';
    ctx.fillRect(sx - 12, by, 24, 19);
    ctx.fillRect(sx - 3, by + 19, 6, 4);
    ctx.fillStyle = npc.talked ? '#e8f8ed' : '#fff2bd';
    ctx.fillRect(sx - 10, by + 2, 20, 15);
    ctx.fillStyle = npc.talked ? '#2d9c54' : '#e84a70';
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

    // 1. Authentic 16-bit Citampi Indonesian Neighborhood Panorama (seamlessly mirrored-tiled!)
    if (townBgReady && townBgImg.naturalWidth > 0) {
      const scale = Math.max(h / townBgImg.naturalHeight, 1);
      const tileW = Math.ceil(townBgImg.naturalWidth * scale);
      const tileH = Math.ceil(townBgImg.naturalHeight * scale);
      const scrollX = game.player.worldX * 0.34;
      const startTile = Math.floor(scrollX / tileW) - 1;
      const count = Math.ceil(w / tileW) + 3;
      ctx.imageSmoothingEnabled = true;
      for (let i = 0; i < count; i += 1) {
        const idx = startTile + i;
        const dx = Math.round(idx * tileW - scrollX);
        ctx.save();
        if (Math.abs(idx) % 2 === 1) {
          ctx.translate(dx + tileW, 0);
          ctx.scale(-1, 1);
          ctx.drawImage(townBgImg, 0, 0, tileW, tileH);
        } else {
          ctx.drawImage(townBgImg, dx, 0, tileW, tileH);
        }
        ctx.restore();
      }

      // Cozy Citampi Time-of-Day Cycle: Morning -> Golden Sore -> Starry Lampion Malam!
      if (progress > 0.35 && progress <= 0.7) {
        const t = (progress - 0.35) / 0.35;
        const soreGrad = ctx.createLinearGradient(0, 0, 0, h);
        soreGrad.addColorStop(0, `rgba(110, 58, 128, ${(t * 0.36).toFixed(3)})`);
        soreGrad.addColorStop(0.55, `rgba(242, 132, 68, ${(t * 0.44).toFixed(3)})`);
        soreGrad.addColorStop(1, `rgba(255, 198, 108, ${(t * 0.25).toFixed(3)})`);
        ctx.fillStyle = soreGrad;
        ctx.fillRect(0, 0, w, h);
      } else if (progress > 0.7) {
        const t = Math.min(1, (progress - 0.7) / 0.22);
        const nightGrad = ctx.createLinearGradient(0, 0, 0, h);
        nightGrad.addColorStop(0, `rgba(12, 18, 48, ${(0.38 + t * 0.48).toFixed(3)})`);
        nightGrad.addColorStop(0.6, `rgba(26, 36, 78, ${(0.3 + t * 0.4).toFixed(3)})`);
        nightGrad.addColorStop(1, `rgba(20, 24, 52, ${(0.25 + t * 0.34).toFixed(3)})`);
        ctx.fillStyle = nightGrad;
        ctx.fillRect(0, 0, w, h);
      }
    } else {
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, '#3d85d6');
      grad.addColorStop(1, '#fff3d6');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }

    ctx.imageSmoothingEnabled = false;

    // 2. Twinkling Stars & Warm Golden Fireflies in Evening/Night!
    if (progress > 0.62) {
      const alpha = Math.min(1, (progress - 0.62) / 0.26);
      ctx.fillStyle = `rgba(255, 248, 200, ${alpha.toFixed(2)})`;
      for (let i = 0; i < 36; i += 1) {
        const sx = ((i * 137 - game.player.worldX * 0.04) % (w + 40) + (w + 40)) % (w + 40) - 20;
        const sy = 14 + ((i * 57) % Math.max(80, Math.floor(h * 0.45)));
        ctx.fillRect(Math.round(sx), Math.round(sy), 3, 3);
      }
      // Warm drifting evening fireflies!
      for (let i = 0; i < 14; i += 1) {
        const fx = (((i * 123 + Math.sin(game.time * 1.2 + i) * 30 - game.player.worldX * 0.2) % (w + 40)) + (w + 40)) % (w + 40) - 20;
        const fy = h * 0.42 + ((i * 41) % Math.max(60, Math.floor(h * 0.4))) + Math.cos(game.time * 2 + i) * 10;
        const glow = (0.4 + 0.6 * Math.abs(Math.sin(game.time * 3 + i))) * alpha;
        ctx.fillStyle = `rgba(255, 224, 102, ${glow.toFixed(2)})`;
        ctx.fillRect(Math.round(fx), Math.round(fy), 4, 4);
      }
    }

    // 3. Festive Evening Fireworks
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
    const groundY = h - 38;
    const playerScreenX = getPlayerScreenX();
    const camX = game.player.worldX - playerScreenX;
    const isNight = progress > 0.68;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = false;

    // 1. Cozy Indonesian Sidewalk Tiles, Curbs, Drainage Grates & Asphalt Road
    ctx.fillStyle = isNight ? '#756f87' : '#e6dac4';
    ctx.fillRect(0, groundY, w, 17);
    ctx.fillStyle = isNight ? '#918aa6' : '#f7efe0';
    ctx.fillRect(0, groundY, w, 3);
    ctx.fillStyle = isNight ? '#4f4a61' : '#b3a186';
    ctx.fillRect(0, groundY + 14, w, 3);
    const tileW = 32;
    const startTile = Math.floor(camX / tileW) - 1;
    for (let i = 0; i < Math.ceil(w / tileW) + 3; i += 1) {
      const tIdx = startTile + i;
      const sx = Math.round(tIdx * tileW - camX);
      ctx.fillStyle = isNight ? '#58536b' : '#c2b195';
      ctx.fillRect(sx, groundY + 2, 2, 12);
      // Occasional streetlamp & potted bougainvillea on sidewalk edge
      if (Math.abs(tIdx) % 10 === 4) {
        ctx.fillStyle = '#3b2318';
        ctx.fillRect(sx + 10, groundY - 62, 4, 62);
        ctx.fillStyle = '#2e2624';
        ctx.fillRect(sx + 6, groundY - 72, 12, 12);
        ctx.fillStyle = isNight ? '#ffe066' : '#f2ebd9';
        ctx.fillRect(sx + 8, groundY - 70, 8, 8);
        if (isNight) {
          ctx.fillStyle = 'rgba(255, 224, 102, 0.22)';
          ctx.fillRect(sx - 2, groundY - 78, 28, 26);
        }
      }
      if (Math.abs(tIdx) % 9 === 1) {
        ctx.fillStyle = '#2d2f3a';
        ctx.fillRect(sx + 6, groundY + 17, 18, 5);
        ctx.fillStyle = '#606578';
        ctx.fillRect(sx + 8, groundY + 18, 3, 3);
        ctx.fillRect(sx + 13, groundY + 18, 3, 3);
        ctx.fillRect(sx + 18, groundY + 18, 3, 3);
      }
    }

    ctx.fillStyle = isNight ? '#26293b' : '#525669';
    ctx.fillRect(0, groundY + 17, w, h - groundY - 17);
    const dashW = 48;
    const dashStart = -(Math.floor(camX) % dashW) - dashW;
    ctx.fillStyle = '#ffd447';
    for (let x = dashStart; x < w + dashW; x += dashW) {
      ctx.fillRect(Math.round(x), groundY + 26, 24, 3);
    }

    // 2. Town NPCs & Animated Tabby Orange Cats
    game.npcsList.forEach((npc) => {
      const sx = Math.round(npc.u * stageStride - camX);
      if (sx < -50 || sx > w + 50) return;
      drawTownNpc(ctx, sx, groundY, npc);
    });

    // 3. Floating Glowing Pink Pixel Hearts
    game.heartsList.forEach((ht) => {
      if (ht.collected) return;
      const sx = Math.round(ht.u * stageStride - camX);
      if (sx < -30 || sx > w + 30) return;
      const hy = Math.round(groundY - ht.height - Math.sin(game.time * 4.5 + ht.u * 4) * 4);
      ctx.fillStyle = 'rgba(255, 77, 125, 0.25)';
      ctx.fillRect(sx - 10, hy - 8, 20, 16);
      ctx.fillStyle = '#6e172e';
      ctx.fillRect(sx - 8, hy - 6, 16, 10);
      ctx.fillRect(sx - 5, hy + 4, 10, 4);
      ctx.fillStyle = '#ff4d7d';
      ctx.fillRect(sx - 6, hy - 5, 5, 5);
      ctx.fillRect(sx + 1, hy - 5, 5, 5);
      ctx.fillRect(sx - 6, hy - 2, 12, 6);
      ctx.fillRect(sx - 3, hy + 4, 6, 3);
      ctx.fillStyle = '#ffd1df';
      ctx.fillRect(sx - 5, hy - 4, 2, 2);
    });

    // 4. Bab 10 Ornate Woven Janur Kuning Wedding Arch, Glowing Lanterns & Partner NPC!
    const finaleSx = Math.round((stageCount - 1) * stageStride - camX);
    if (finaleSx > -180 && finaleSx < w + 260) {
      const ax = finaleSx + 76;
      // Decorative Janur Kuning Pillars & Woven Arch
      ctx.fillStyle = '#472514';
      ctx.fillRect(ax - 46, groundY - 86, 12, 86);
      ctx.fillRect(ax + 34, groundY - 86, 12, 86);
      ctx.fillStyle = '#ffe052';
      ctx.fillRect(ax - 44, groundY - 84, 8, 84);
      ctx.fillRect(ax + 36, groundY - 84, 8, 84);
      ctx.fillStyle = '#2d9c54';
      ctx.fillRect(ax - 50, groundY - 96, 100, 16);
      ctx.fillStyle = '#ffe86b';
      ctx.fillRect(ax - 46, groundY - 94, 92, 11);
      // Woven diagonal janur pattern + hanging jasmine ronce garlands
      for (let fx = -40; fx <= 36; fx += 10) {
        ctx.fillStyle = '#d4a619';
        ctx.fillRect(ax + fx, groundY - 92, 4, 7);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(ax + fx + 2, groundY - 82, 3, 14 + (Math.abs(fx) < 15 ? 4 : 0));
      }
      // Corner floral bouquets & warm wedding lanterns
      ctx.fillStyle = '#ff6b98';
      ctx.fillRect(ax - 50, groundY - 100, 14, 14);
      ctx.fillRect(ax + 36, groundY - 100, 14, 14);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(ax - 46, groundY - 96, 6, 6);
      ctx.fillRect(ax + 40, groundY - 96, 6, 6);
      ctx.fillStyle = '#ffd447';
      ctx.fillRect(ax - 10, groundY - 106, 20, 12);

      // Partner NPC + happy blinking Orange Cat!
      const partnerIsBride = game.player.character === 'groom';
      const hop = game.cleared ? Math.abs(Math.sin(game.time * 7)) * 10 : Math.abs(Math.sin(game.time * 2.2)) * 3;
      drawChibiTownCharacter(ctx, finaleSx + 36, groundY - hop, partnerIsBride, 0, -1);
      drawOrangeCat(ctx, ax + 58, groundY, game.cleared ? Math.abs(Math.sin(game.time * 6)) * 5 : 0);

      if (game.cleared) {
        const hy = groundY - 68 - Math.sin(game.time * 5) * 5;
        ctx.fillStyle = '#ff4d7d';
        ctx.fillRect(Math.round(finaleSx + 14), Math.round(hy), 12, 8);
        ctx.fillRect(Math.round(finaleSx + 17), Math.round(hy + 8), 6, 3);
      }
    }

    // 5. Playable Citampi Chibi Character
    const shadowScale = Math.max(0.45, 1 - game.player.y / 140);
    ctx.fillStyle = 'rgba(43, 20, 9, 0.28)';
    ctx.fillRect(Math.round(playerScreenX - 13 * shadowScale), groundY - 2, Math.round(26 * shadowScale), 5);

    drawChibiTownCharacter(
      ctx,
      playerScreenX,
      groundY - game.player.y,
      game.player.character === 'bride',
      game.player.walkCycle,
      game.player.facing
    );

    // 6. Particles & Popups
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
