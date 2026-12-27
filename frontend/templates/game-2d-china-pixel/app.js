(() => {
  const TEMPLATE_SLUG = 'game-2d-china-pixel';
  const STORAGE_KEY = `orvia_rsvp_${TEMPLATE_SLUG}`;
  const params = new URLSearchParams(window.location.search);
  const isEditMode = params.get('edit') === '1';

  const cover = document.getElementById('cn-cover');
  const openBtn = document.getElementById('open-invitation');
  const stageTrack = document.getElementById('app');
  const sections = Array.from(document.querySelectorAll('.cn-section'));
  const viewportEl = document.getElementById('cn-world-viewport');
  const skyCanvas = document.getElementById('cn-sky-canvas');
  const gameCanvas = document.getElementById('cn-game-canvas');

  const hudScore = document.getElementById('hud-score');
  const hudGold = document.getElementById('hud-gold');
  const hudTime = document.getElementById('hud-time');
  const hudChapter = document.getElementById('hud-chapter');
  const hudPercent = document.getElementById('hud-percent');
  const hudProgressFill = document.getElementById('hud-progress-fill');
  const finalScoreEl = document.getElementById('final-score');
  const finalGoldEl = document.getElementById('final-gold');

  const cardToggleBtn = document.getElementById('card-toggle');
  const charToggleBtn = document.getElementById('char-toggle');
  const charToggleLabel = document.getElementById('char-toggle-label');
  const musicBtn = document.getElementById('music-toggle');
  const bgAudio = document.getElementById('bg-music');

  const ctrlLeft = document.getElementById('ctrl-left');
  const ctrlRight = document.getElementById('ctrl-right');
  const ctrlJump = document.getElementById('ctrl-jump');
  const ctrlAuto = document.getElementById('ctrl-auto');
  const ctrlMap = document.getElementById('ctrl-map');
  const mapDrawer = document.getElementById('cn-nav');
  const navLinks = Array.from(document.querySelectorAll('.cn-map-item'));
  const replayBtn = document.getElementById('replay-quest');

  const toastEl = document.getElementById('cn-toast');
  const toastTextEl = document.getElementById('cn-toast-text');
  const toastCloseBtn = document.getElementById('cn-toast-close');
  const lightbox = document.getElementById('cn-lightbox');
  const lightboxImg = document.getElementById('cn-lightbox-img');
  const lightboxClose = document.getElementById('cn-lightbox-close');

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
    if (toastEl) toastEl.classList.remove('is-visible');
  }
  function showToast(msg, duration = 3000) {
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
    document.querySelectorAll('[data-guest-name]').forEach((el) => {
      el.textContent = guestName;
    });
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
  lightbox?.addEventListener('click', (e) => {
    if (e.target === lightbox) lightbox.close();
  });

  // =========================================================
  // CHINESE GUZHENG PENTATONIC CHIPTUNE AUDIO ENGINE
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
    if (audioCtx && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playTone(freq, duration = 0.14, type = 'triangle', gainVal = 0.06, delay = 0) {
    if (!soundEnabled || isEditMode) return;
    const ctx = ensureAudio();
    if (!ctx) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    gain.gain.setValueAtTime(0.001, t0);
    gain.gain.linearRampToValueAtTime(gainVal, t0 + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  const sfx = {
    gold() {
      playTone(783.99, 0.08, 'triangle', 0.07, 0);
      playTone(1046.5, 0.15, 'sine', 0.065, 0.06);
    },
    jump() {
      playTone(523.25, 0.07, 'triangle', 0.05, 0);
      playTone(659.25, 0.1, 'triangle', 0.04, 0.05);
    },
    talk() {
      playTone(523.25, 0.07, 'triangle', 0.06, 0);
      playTone(659.25, 0.08, 'triangle', 0.06, 0.07);
      playTone(783.99, 0.14, 'sine', 0.06, 0.14);
    },
    start() {
      [523.25, 587.33, 659.25, 783.99, 1046.5].forEach((f, i) => playTone(f, 0.15, 'triangle', 0.06, i * 0.07));
    },
    clear() {
      [523.25, 659.25, 783.99, 1046.5, 1174.66, 1318.51].forEach((f, i) => playTone(f, 0.22, 'triangle', 0.07, i * 0.09));
    }
  };

  // Authentic Chinese Gong-Shang-Jue-Zhi-Yu Pentatonic Guzheng melody (C5-D5-E5-G5-A5-C6)
  const GUZHENG_MELODY = [
    523.25, 659.25, 783.99, 880.0, 1046.5, 880.0, 783.99, 0,
    659.25, 783.99, 659.25, 587.33, 523.25, 0, 587.33, 659.25,
    783.99, 880.0, 1046.5, 0, 880.0, 783.99, 659.25, 587.33,
    659.25, 587.33, 523.25, 440.0, 523.25, 0, 0, 0
  ];
  const GUZHENG_BASS = [
    261.63, 0, 0, 0, 392.0, 0, 0, 0,
    329.63, 0, 0, 0, 261.63, 0, 0, 0,
    392.0, 0, 0, 0, 329.63, 0, 0, 0,
    293.66, 0, 261.63, 0, 261.63, 0, 0, 0
  ];

  function startBgm() {
    if (bgmTimer || isEditMode) return;
    bgmTimer = setInterval(() => {
      if (!soundEnabled || document.hidden) return;
      const idx = bgmStep % GUZHENG_MELODY.length;
      if (GUZHENG_MELODY[idx] > 0) playTone(GUZHENG_MELODY[idx], 0.22, 'triangle', 0.036, 0);
      if (GUZHENG_BASS[idx] > 0) playTone(GUZHENG_BASS[idx], 0.34, 'sine', 0.028, 0);
      bgmStep += 1;
    }, 235);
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
      if (bgAudio) {
        bgAudio.volume = 0.2;
        bgAudio.play().catch(() => {});
      }
    } else {
      stopBgm();
      bgAudio?.pause();
    }
  }

  musicBtn?.addEventListener('click', () => {
    setMusicState(!soundEnabled);
    showToast(soundEnabled ? 'Alunan Guzheng Lampion Aktif!' : 'Audio Dijeda');
  });

  // Countdown
  const countdownEl = document.querySelector('[data-countdown-date]');
  const targetTime = new Date(countdownEl?.getAttribute('data-countdown-date') || '2030-10-18T10:00:00+07:00').getTime();
  function updateCountdown() {
    const diff = Math.max(0, targetTime - Date.now());
    const days = Math.floor(diff / 86400000);
    const hours = Math.floor((diff / 3600000) % 24);
    const mins = Math.floor((diff / 60000) % 60);
    const secs = Math.floor((diff / 1000) % 60);
    const pad = (n) => String(n).padStart(2, '0');
    const d = document.getElementById('cd-days');
    const h = document.getElementById('cd-hours');
    const m = document.getElementById('cd-mins');
    const s = document.getElementById('cd-secs');
    if (d) d.textContent = pad(days);
    if (h) h.textContent = pad(hours);
    if (m) m.textContent = pad(mins);
    if (s) s.textContent = pad(secs);
  }
  updateCountdown();
  setInterval(updateCountdown, 1000);

  // =========================================================
  // RSVP & GUESTBOOK
  // =========================================================
  const seedWishes = [
    {
      guest_name: 'Koko Hendra & Cece Grace',
      attendance: 'hadir',
      guest_count: 2,
      message: 'Xin Hun Kuai Le Kevin & Mei Ling! Tema Hanfu & lampion pixel-nya keren banget!'
    },
    {
      guest_name: 'Keluarga Wijaya PIK',
      attendance: 'hadir',
      guest_count: 4,
      message: 'Bainian Haohe! Semoga langgeng, rukun, dan penuh berkat selalu.'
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
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(list.slice(0, 60)));
    } catch {}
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
      rsvpList.innerHTML = '<p class="cn-muted">Belum ada ucapan. Jadilah tamu pertama yang mengirim doa restu!</p>';
      return;
    }
    rsvpList.innerHTML = list.map((item) => {
      const att = ['hadir', 'ragu', 'tidak_hadir'].includes(item.attendance) ? item.attendance : 'hadir';
      const pax = att === 'hadir' && item.guest_count ? ` (${Number(item.guest_count)} org)` : '';
      return `<article class="cn-wish-item">
        <div class="cn-wish-head">
          <strong>${escapeHtml(item.guest_name)}</strong>
          <span class="cn-wish-badge is-${att}">${attendanceLabel[att]}${escapeHtml(pax)}</span>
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
    document.body.classList.add('cn-edit-mode');
    document.body.classList.remove('cn-locked');
    cover?.classList.add('is-opened');
    rsvpForm?.addEventListener('submit', (e) => e.preventDefault());
    return;
  }

  // =========================================================
  // IMPERIAL HANFU 16-BIT ENGINE (PALACE, LANTERNS, PANDA)
  // =========================================================
  const NPC_DIALOGUES = [
    'PENJAGA GERBANG: "Gong Xi! Xin Hun Kuai Le untuk Kevin & Mei Ling!"',
    'PANDA LUCU: "Kriuk bambu~ 囍 (Semoga penuh rezeki, harmonis, dan bahagia!)"',
    'MASTER TEH: "Teh bunga melati & peralatan Tea Pai sudah siap di paviliun!"',
    'PERANGKAI LAMPION: "Lampion merah dan lentera langit siap menyala malam ini!"',
    'SAHABAT: "Jangan lupa isi ucapan & konfirmasi RSVP di Bab 09 ya!"',
    'TIPS ISTANA: "Kamu bisa ganti karakter P1 (Hanfu) / P2 (Xiuhefu) di kanan atas!"',
    'SESEPUH KELUARGA: "Bainian Haohe! Langgeng harmonis seratus tahun bersama!"',
    'PANDA LUCU: "Sebentar lagi sampai di Gerbang Paifang Pelaminan!"',
    'MC ACARA: "Kembang api Festival Lampion menyala di Bab 10! Mari rayakan!"'
  ];

  const stageCount = sections.length;
  let viewW = window.innerWidth;
  let stageStride = viewW;
  let worldMaxX = Math.max(1, (stageCount - 1) * stageStride);

  // Rising Glowing Kongming Sky Lanterns
  const skyLanterns = Array.from({ length: 18 }, (_, i) => ({
    x: (i * 119) % 1400,
    y: (i * 71) % 680,
    vy: 14 + (i % 4) * 5,
    phase: i * 0.9,
    size: i % 3 === 0 ? 10 : 7
  }));

  const game = {
    started: false,
    score: 0,
    gold: 0,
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
    goldList: [],
    npcsList: [],
    particles: [],
    popups: [],
    fireworks: []
  };

  function buildImperialWorld() {
    game.goldList = [];
    game.npcsList = [];
    const robeColors = ['#b81920', '#1e7a5c', '#c77d1a', '#7d2042', '#265c8c'];
    for (let i = 0; i < stageCount - 1; i += 1) {
      [0.2, 0.35, 0.5, 0.74].forEach((off, idx) => {
        game.goldList.push({
          u: i + off,
          height: idx === 1 || idx === 2 ? 44 : 20,
          collected: false
        });
      });
      game.npcsList.push({
        u: i + 0.62,
        isPanda: i % 3 === 1,
        robe: robeColors[i % robeColors.length],
        dialogue: NPC_DIALOGUES[i % NPC_DIALOGUES.length],
        talked: false,
        bounce: 0
      });
    }
  }
  buildImperialWorld();

  function formatScore(val) {
    return String(Math.floor(val)).padStart(6, '0');
  }

  function updateHud() {
    if (hudScore) hudScore.textContent = formatScore(game.score);
    if (hudGold) hudGold.textContent = `元×${String(game.gold).padStart(2, '0')}`;
    if (finalScoreEl) finalScoreEl.textContent = formatScore(game.score);
    if (finalGoldEl) finalGoldEl.textContent = String(game.gold).padStart(2, '0');
  }

  function addPopup(x, y, text) {
    game.popups.push({ x, y, text, life: 1 });
  }

  function spawnParticles(x, y, color, count = 8) {
    for (let i = 0; i < count; i += 1) {
      const ang = (Math.PI * 2 * i) / count + Math.random() * 0.4;
      const spd = 48 + Math.random() * 95;
      game.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 45,
        color,
        size: 4 + Math.floor(Math.random() * 3),
        life: 1
      });
    }
  }

  function spawnFirework(w, h) {
    const cx = 80 + Math.random() * Math.max(120, w - 160);
    const cy = 46 + Math.random() * Math.max(80, h * 0.42);
    const palette = ['#f5c542', '#ff4d4d', '#ffd97d', '#4ce0a8', '#ffffff'];
    const color = palette[Math.floor(Math.random() * palette.length)];
    for (let i = 0; i < 18; i += 1) {
      const ang = (Math.PI * 2 * i) / 18;
      const spd = 44 + Math.random() * 72;
      game.fireworks.push({
        x: cx,
        y: cy,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        color,
        life: 1
      });
    }
  }

  function addScore(pts, sx, sy, label) {
    game.score += pts;
    updateHud();
    if (label && sx !== undefined) addPopup(sx, sy, label);
  }

  function addGold(sx, sy) {
    game.gold += 1;
    addScore(100, sx, sy, '+1 元');
  }

  function getPlayerScreenX() {
    return Math.max(54, Math.min(180, Math.round(viewW * 0.2)));
  }

  function getGroundY() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    return (gameCanvas ? gameCanvas.height / dpr : 136) - 38;
  }

  function updateStageSizing() {
    const prevProgress = worldMaxX > 0 ? game.player.worldX / worldMaxX : 0;
    viewW = window.innerWidth;
    stageStride = viewW;
    worldMaxX = Math.max(1, (stageCount - 1) * stageStride);
    sections.forEach((sec) => { sec.style.width = `${stageStride}px`; });
    game.player.worldX = Math.max(0, Math.min(worldMaxX, prevProgress * worldMaxX));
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

  function setAutoWalk(enabled) {
    game.autoWalk = Boolean(enabled);
    if (game.autoWalk) {
      game.targetWorldX = null;
      game.autoPauseTimer = 0;
    }
    ctrlAuto?.classList.toggle('is-active', game.autoWalk);
    ctrlAuto?.setAttribute('aria-pressed', String(game.autoWalk));
    if (ctrlAuto) ctrlAuto.textContent = game.autoWalk ? 'STOP ■' : 'AUTO ▶';
  }

  function toggleMap(force) {
    if (!mapDrawer) return;
    const next = typeof force === 'boolean' ? force : !mapDrawer.classList.contains('is-open');
    mapDrawer.classList.toggle('is-open', next);
    ctrlMap?.setAttribute('aria-expanded', String(next));
  }

  function jumpToStage(idx) {
    const clamped = Math.max(0, Math.min(stageCount - 1, idx));
    setAutoWalk(false);
    game.targetWorldX = clamped * stageStride;
    toggleMap(false);
  }

  function triggerJumpOrTalk() {
    if (!game.started) return;
    const playerScreenX = getPlayerScreenX();
    const groundY = getGroundY();

    const nearbyNpc = game.npcsList.find((npc) => Math.abs(npc.u * stageStride - game.player.worldX) < 58);
    if (nearbyNpc) {
      nearbyNpc.talked = true;
      nearbyNpc.bounce = 14;
      sfx.talk();
      addScore(250, playerScreenX, groundY - 64, '+250 囍');
      spawnParticles(playerScreenX, groundY - 46, '#f5c542', 10);
      showToast(nearbyNpc.dialogue, 4400);
    }

    if (game.player.grounded) {
      game.player.vy = 430;
      game.player.grounded = false;
      if (!nearbyNpc) sfx.jump();
    }
  }

  function updateStageIndicators() {
    const progress = worldMaxX > 0 ? Math.max(0, Math.min(1, game.player.worldX / worldMaxX)) : 0;
    const nearest = Math.max(0, Math.min(stageCount - 1, Math.round(game.player.worldX / stageStride)));
    if (nearest !== game.currentStage) {
      game.currentStage = nearest;
      if (!game.reachedStages.has(nearest)) {
        game.reachedStages.add(nearest);
        addScore(150);
      }
      navLinks.forEach((btn, i) => btn.classList.toggle('is-current', i === nearest));
    }
    if (hudChapter) hudChapter.textContent = String(nearest + 1);
    if (hudPercent) hudPercent.textContent = `${Math.round(progress * 100)}%`;
    if (hudProgressFill) hudProgressFill.style.width = `${(progress * 100).toFixed(1)}%`;
    if (hudTime) {
      hudTime.textContent = sections[nearest]?.getAttribute('data-time') || (progress < 0.35 ? 'PAGI' : progress < 0.7 ? 'SORE' : 'MALAM');
    }
    if (!game.cleared && progress >= 0.985) {
      game.cleared = true;
      sfx.clear();
      addScore(1000, getPlayerScreenX(), getGroundY() - 78, '囍 CLEAR +1000!');
      showToast('Gong Xi! Kamu tiba di Gerbang Paifang Pelaminan Kevin & Mei Ling!', 4800);
    }
  }

  // Controls (bulletproof mobile long-press without text selection or context menu)
  function bindHoldButton(btn, key) {
    if (!btn) return;
    const start = (e) => {
      e.preventDefault();
      if (!game.started) return;
      setAutoWalk(false);
      game.targetWorldX = null;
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
  bindHoldButton(ctrlLeft, 'left');
  bindHoldButton(ctrlRight, 'right');

  ctrlJump?.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    triggerJumpOrTalk();
  });
  ctrlJump?.addEventListener('contextmenu', (e) => e.preventDefault());
  ctrlJump?.addEventListener('selectstart', (e) => e.preventDefault());
  ctrlJump?.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
  ctrlAuto?.addEventListener('click', () => {
    if (!game.started) return;
    setAutoWalk(!game.autoWalk);
  });
  ctrlMap?.addEventListener('click', () => toggleMap());
  navLinks.forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.getAttribute('data-stage') || 0);
      jumpToStage(idx);
    });
  });

  cardToggleBtn?.addEventListener('click', () => {
    const hidden = document.body.classList.toggle('cn-hide-card');
    cardToggleBtn.setAttribute('aria-pressed', String(hidden));
    showToast(hidden ? 'Mode Pemandangan Istana Penuh Aktif (ketuk 👁 untuk tampilkan kartu)' : 'Kartu Undangan Ditampilkan');
  });

  charToggleBtn?.addEventListener('click', () => {
    game.player.character = game.player.character === 'groom' ? 'bride' : 'groom';
    if (charToggleLabel) charToggleLabel.textContent = game.player.character === 'groom' ? 'P1' : 'P2';
    showToast(game.player.character === 'groom' ? 'Karakter: Kevin (Dragon Hanfu)' : 'Karakter: Mei Ling (Phoenix Xiuhefu)');
  });

  replayBtn?.addEventListener('click', () => {
    setAutoWalk(false);
    game.targetWorldX = null;
    game.player.worldX = 0;
    game.player.vx = 0;
    game.cleared = false;
    updateStageIndicators();
    showToast('Kembali ke Bab 01 · Pelataran Lampion Emas!');
  });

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
      showToast('Mohon lengkapi nama dan ucapan terlebih dahulu.');
      return;
    }
    wishes = [entry, ...wishes];
    saveLocalWishes(wishes);
    renderWishes(wishes);
    rsvpForm.reset();
    sfx.gold();
    addScore(300);
    showToast('Xie Xie! Ucapan & konfirmasi RSVP Anda telah tersimpan.');
    if (apiBase) {
      fetch(apiBase, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(entry)
      }).catch(() => {});
    }
  });

  // Keyboard
  window.addEventListener('keydown', (e) => {
    if (!game.started) return;
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
    if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
      setAutoWalk(false);
      game.targetWorldX = null;
      game.input.right = true;
    } else if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
      setAutoWalk(false);
      game.targetWorldX = null;
      game.input.left = true;
    } else if (e.key === ' ' || e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
      e.preventDefault();
      triggerJumpOrTalk();
    }
  });
  window.addEventListener('keyup', (e) => {
    if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') game.input.right = false;
    if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') game.input.left = false;
  });

  // Touch drag & wheel support
  let touchStartX = 0;
  let touchStartY = 0;
  let touchLastX = 0;
  let touchDragging = false;
  viewportEl?.addEventListener('touchstart', (e) => {
    if (!game.started || e.touches.length !== 1) return;
    touchStartX = touchLastX = e.touches[0].clientX;
    touchStartY = e.touches[0].clientY;
    touchDragging = false;
  }, { passive: true });
  viewportEl?.addEventListener('touchmove', (e) => {
    if (!game.started || e.touches.length !== 1) return;
    const cx = e.touches[0].clientX;
    const cy = e.touches[0].clientY;
    if (!touchDragging && Math.abs(cx - touchStartX) > 12 && Math.abs(cx - touchStartX) > Math.abs(cy - touchStartY)) {
      touchDragging = true;
      setAutoWalk(false);
      game.targetWorldX = null;
    }
    if (touchDragging) {
      const dx = touchLastX - cx;
      game.player.worldX = Math.max(0, Math.min(worldMaxX, game.player.worldX + dx * 1.15));
      if (Math.abs(dx) > 1) {
        game.player.facing = dx > 0 ? 1 : -1;
        game.player.walkCycle += Math.abs(dx) * 0.08;
      }
      touchLastX = cx;
    }
  }, { passive: true });

  viewportEl?.addEventListener('wheel', (e) => {
    if (!game.started) return;
    const card = e.target.closest('.cn-stage-card');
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
  // AUTHENTIC 16-BIT CHINESE IMPERIAL & LANTERN RENDERER
  // =========================================================
  const palaceBgImg = new Image();
  let palaceBgReady = false;
  palaceBgImg.onload = () => { palaceBgReady = true; };
  palaceBgImg.src = 'assets/world-bg.jpg?v=20261227-03';

  function drawHanfuCharacter(ctx, cx, bottomY, isBride, swing, facing) {
    ctx.save();
    ctx.translate(Math.round(cx), Math.round(bottomY));
    ctx.scale(facing, 1);

    const step = Math.sin(swing) * 4;
    const arm = -Math.sin(swing) * 4;
    const bob = Math.abs(Math.sin(swing)) * 1.5;
    ctx.translate(0, -bob);

    if (!isBride) {
      // Groom: Crimson & Gold Dragon-Embroidered Tang/Hanfu Wedding Robe
      ctx.fillStyle = '#2c0b0e';
      ctx.fillRect(-9, -15, 18, 15);
      ctx.fillStyle = '#8f131a';
      ctx.fillRect(-8, -14, 16, 12);
      ctx.fillStyle = '#f5c542';
      ctx.fillRect(-8, -5, 16, 2);
      // Dark embroidered boots
      ctx.fillStyle = '#1f0b0d';
      ctx.fillRect(-6 - step * 0.4, -3, 5, 3);
      ctx.fillRect(2 + step * 0.4, -3, 5, 3);

      // Upper Crimson Silk Robe + Golden Dragon Trim & Jade Belt
      ctx.fillStyle = '#2c0b0e';
      ctx.fillRect(-11, -33, 22, 20);
      ctx.fillStyle = '#b81920';
      ctx.fillRect(-9, -31, 18, 17);
      // Golden Mandarin Collar & Center Frog Clasps
      ctx.fillStyle = '#f5c542';
      ctx.fillRect(-3, -31, 6, 16);
      ctx.fillStyle = '#a8161d';
      ctx.fillRect(-1, -29, 2, 12);
      ctx.fillStyle = '#ffe58f';
      ctx.fillRect(-3, -27, 6, 2);
      ctx.fillRect(-3, -22, 6, 2);
      // Jade pendant at waist
      ctx.fillStyle = '#2ec492';
      ctx.fillRect(4, -18, 3, 4);
      // Swinging Hanfu sleeve
      ctx.fillStyle = '#99141a';
      ctx.fillRect(-2 + arm * 0.45, -29, 6, 12);
      ctx.fillStyle = '#f5c542';
      ctx.fillRect(-2 + arm * 0.45, -19, 6, 2);

      // Chibi Head + Neat Dark Hair
      ctx.fillStyle = '#2c0b0e';
      ctx.fillRect(-11, -53, 22, 21);
      ctx.fillStyle = '#f9cfa6';
      ctx.fillRect(-9, -50, 18, 17);
      ctx.fillStyle = '#ffe5cc';
      ctx.fillRect(-8, -49, 5, 14);
      ctx.fillStyle = '#1f1417';
      ctx.fillRect(-11, -54, 22, 8);
      ctx.fillRect(-10, -49, 4, 6);
      // Sparkling eye, blush & warm smile
      ctx.fillStyle = '#241416';
      ctx.fillRect(2, -44, 4, 5);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(2, -44, 2, 2);
      ctx.fillStyle = '#f799a8';
      ctx.fillRect(-1, -39, 4, 2);
      ctx.fillStyle = '#b84b4b';
      ctx.fillRect(3, -37, 4, 2);
    } else {
      // Bride: Crimson & Gold Phoenix Xiuhefu Gown + Golden Fengguan Crown!
      ctx.fillStyle = '#2c0b0e';
      ctx.fillRect(-10, -17, 20, 17);
      ctx.fillStyle = '#a8161d';
      ctx.fillRect(-9, -16, 18, 15);
      ctx.fillStyle = '#f5c542';
      ctx.fillRect(-9, -6, 18, 4);
      ctx.fillRect(-6, -12, 3, 3);
      ctx.fillRect(2, -12, 3, 3);

      // Xiuhefu embroidered jacket
      ctx.fillStyle = '#2c0b0e';
      ctx.fillRect(-11, -33, 22, 18);
      ctx.fillStyle = '#cc1d24';
      ctx.fillRect(-9, -31, 18, 15);
      // Gold cloud collar & phoenix embroidery
      ctx.fillStyle = '#f5c542';
      ctx.fillRect(-7, -31, 14, 4);
      ctx.fillRect(-2, -26, 4, 8);
      ctx.fillStyle = '#fff3c4';
      ctx.fillRect(-1, -25, 2, 2);
      // Flowing red-gold sleeve
      ctx.fillStyle = '#b81920';
      ctx.fillRect(-3 + arm * 0.4, -29, 6, 12);
      ctx.fillStyle = '#f5c542';
      ctx.fillRect(-3 + arm * 0.4, -19, 6, 2);

      // Chibi Head + Ornate Golden Phoenix Crown (Fengguan) + Pearl Tassels!
      ctx.fillStyle = '#2c0b0e';
      ctx.fillRect(-12, -53, 24, 22);
      ctx.fillStyle = '#1f1417';
      ctx.fillRect(-11, -52, 22, 18);
      ctx.fillStyle = '#fce0c5';
      ctx.fillRect(-8, -50, 17, 17);
      ctx.fillStyle = '#fff0df';
      ctx.fillRect(-7, -49, 5, 14);
      ctx.fillStyle = '#1f1417';
      ctx.fillRect(-9, -52, 18, 5);
      // Golden Phoenix Crown + Turquoise Jade Jewels + Hanging Pearl Tassels!
      ctx.fillStyle = '#f5c542';
      ctx.fillRect(-10, -58, 20, 6);
      ctx.fillRect(-6, -61, 12, 4);
      ctx.fillRect(-2, -63, 4, 3);
      ctx.fillStyle = '#2ec492';
      ctx.fillRect(-5, -57, 3, 2);
      ctx.fillRect(2, -57, 3, 2);
      ctx.fillStyle = '#fff8e8';
      ctx.fillRect(-11, -52, 2, 12);
      ctx.fillRect(9, -52, 2, 12);
      // Sparkling eyes, rosy cheeks & red lipstick smile
      ctx.fillStyle = '#241416';
      ctx.fillRect(2, -44, 4, 5);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(2, -44, 2, 2);
      ctx.fillStyle = '#f990a6';
      ctx.fillRect(-1, -39, 4, 2);
      ctx.fillStyle = '#c92a37';
      ctx.fillRect(3, -37, 4, 2);
    }
    ctx.restore();
  }

  function drawPandaCub(ctx, sx, groundY, bounce = 0) {
    const y = Math.round(groundY - bounce);
    const blink = Math.sin(game.time * 2.1 + sx) > 0.94;
    const chew = Math.round(Math.sin(game.time * 5 + sx * 0.04) * 1.5);
    ctx.fillStyle = 'rgba(44, 11, 14, 0.28)';
    ctx.fillRect(sx - 12, groundY - 2, 24, 4);
    // Chubby Black & White Panda Body
    ctx.fillStyle = '#1d191e';
    ctx.fillRect(sx - 11, y - 16, 22, 16);
    ctx.fillStyle = '#fffaf5';
    ctx.fillRect(sx - 8, y - 14, 16, 12);
    // Black shoulder & leg band + festive red ribbon
    ctx.fillStyle = '#1d191e';
    ctx.fillRect(sx - 10, y - 14, 5, 13);
    ctx.fillRect(sx + 5, y - 14, 5, 13);
    ctx.fillStyle = '#cc1d24';
    ctx.fillRect(sx - 6, y - 15, 12, 3);
    ctx.fillStyle = '#f5c542';
    ctx.fillRect(sx - 2, y - 14, 4, 3);
    // Round Panda Head + Black Round Ears
    ctx.fillStyle = '#1d191e';
    ctx.fillRect(sx - 10, y - 30, 6, 6);
    ctx.fillRect(sx + 4, y - 30, 6, 6);
    ctx.fillRect(sx - 9, y - 27, 18, 14);
    ctx.fillStyle = '#fffaf5';
    ctx.fillRect(sx - 8, y - 26, 16, 12);
    // Iconic Black Eye Patches & Sparkling Eyes
    ctx.fillStyle = '#1d191e';
    ctx.fillRect(sx - 7, y - 23, 5, 5);
    ctx.fillRect(sx + 2, y - 23, 5, 5);
    if (!blink) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(sx - 5, y - 22, 2, 2);
      ctx.fillRect(sx + 3, y - 22, 2, 2);
    }
    ctx.fillStyle = '#ff99b0';
    ctx.fillRect(sx - 7, y - 17, 3, 2);
    ctx.fillRect(sx + 4, y - 17, 3, 2);
    // Cute Green Bamboo Shoot in paw!
    ctx.fillStyle = '#2d9c54';
    ctx.fillRect(sx + 8, y - 18 + chew, 3, 14);
    ctx.fillStyle = '#6fe38f';
    ctx.fillRect(sx + 10, y - 16 + chew, 4, 3);
  }

  function drawImperialNpc(ctx, sx, groundY, npc) {
    const bounce = Math.round(npc.bounce);
    if (npc.isPanda) {
      drawPandaCub(ctx, sx, groundY, bounce);
    } else {
      const y = groundY - bounce;
      ctx.fillStyle = 'rgba(44, 11, 14, 0.24)';
      ctx.fillRect(sx - 10, groundY - 2, 20, 4);
      // Tang suit NPC
      ctx.fillStyle = '#2c0b0e';
      ctx.fillRect(sx - 9, y - 31, 18, 31);
      ctx.fillStyle = npc.robe;
      ctx.fillRect(sx - 8, y - 30, 16, 28);
      ctx.fillStyle = '#f5c542';
      ctx.fillRect(sx - 2, y - 30, 4, 14);
      ctx.fillRect(sx - 8, y - 15, 16, 3);
      // Head
      ctx.fillStyle = '#2c0b0e';
      ctx.fillRect(sx - 9, y - 48, 18, 18);
      ctx.fillStyle = '#f9cfa6';
      ctx.fillRect(sx - 7, y - 46, 14, 15);
      ctx.fillStyle = '#1f1417';
      ctx.fillRect(sx - 8, y - 48, 16, 6);
      ctx.fillRect(sx - 5, y - 41, 3, 4);
      ctx.fillRect(sx + 2, y - 41, 3, 4);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(sx - 5, y - 41, 1, 2);
      ctx.fillRect(sx + 2, y - 41, 1, 2);
    }

    const bob = Math.sin(game.time * 5 + npc.u * 4) * 3;
    const by = Math.round(groundY - (npc.isPanda ? 52 : 72) - bounce + bob);
    ctx.fillStyle = '#2c0b0e';
    ctx.fillRect(sx - 12, by, 24, 19);
    ctx.fillRect(sx - 3, by + 19, 6, 4);
    ctx.fillStyle = npc.talked ? '#e6f7ee' : '#fff0c2';
    ctx.fillRect(sx - 10, by + 2, 20, 15);
    ctx.fillStyle = npc.talked ? '#1e7a5c' : '#a8161d';
    ctx.font = 'bold 10px "Press Start 2P", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(npc.talked ? '囍' : '!', sx + 1, by + 13);
  }

  function drawPlumWillowTree(ctx, sx, groundY, isWillow, swayPhase) {
    const sway = Math.round(Math.sin(game.time * 1.8 + swayPhase) * 2);
    ctx.fillStyle = '#331514';
    ctx.fillRect(sx - 8, groundY - 94, 16, 94);
    ctx.fillStyle = '#5e2c24';
    ctx.fillRect(sx - 5, groundY - 92, 10, 92);
    ctx.fillStyle = '#7d4034';
    ctx.fillRect(sx - 3, groundY - 90, 3, 88);

    if (isWillow) {
      // Graceful Jiangnan Weeping Willow with swaying green curtains!
      const puffs = [
        [sx - 38 + sway, groundY - 122, 34, 24],
        [sx + 6 + sway, groundY - 120, 36, 24],
        [sx - 20 + sway, groundY - 140, 44, 24]
      ];
      puffs.forEach(([px, py, pw, ph]) => {
        ctx.fillStyle = '#1d5438';
        ctx.fillRect(px, py + 4, pw, ph);
        ctx.fillStyle = '#2e7d4f';
        ctx.fillRect(px + 2, py + 2, pw - 4, ph - 4);
        ctx.fillStyle = '#5fb36a';
        ctx.fillRect(px + 5, py, pw - 10, Math.max(6, ph - 10));
      });
      for (let dx = -34; dx <= 34; dx += 11) {
        const len = 34 + ((Math.abs(dx) * 3) % 18);
        ctx.fillStyle = '#3c8f58';
        ctx.fillRect(sx + dx + sway, groundY - 102, 3, len);
        ctx.fillStyle = '#7cd179';
        ctx.fillRect(sx + dx + sway + 1, groundY - 96, 2, len - 10);
      }
    } else {
      // Blooming Crimson & Pink Chinese Plum Blossom Tree (Meihua)!
      ctx.fillStyle = '#47211d';
      ctx.fillRect(sx - 28, groundY - 100, 24, 7);
      ctx.fillRect(sx + 6, groundY - 96, 26, 7);
      const puffs = [
        [sx - 38 + sway, groundY - 122, 34, 24],
        [sx + 8 + sway, groundY - 120, 36, 24],
        [sx - 20 + sway, groundY - 142, 46, 26],
        [sx - 46 + sway, groundY - 106, 22, 18],
        [sx + 26 + sway, groundY - 104, 24, 18]
      ];
      puffs.forEach(([px, py, pw, ph]) => {
        ctx.fillStyle = '#991b3b';
        ctx.fillRect(px, py + 4, pw, ph);
        ctx.fillStyle = '#e03e6b';
        ctx.fillRect(px + 2, py + 2, pw - 4, ph - 4);
        ctx.fillStyle = '#ff99ba';
        ctx.fillRect(px + 5, py, pw - 10, Math.max(6, ph - 10));
        ctx.fillStyle = '#ffe6ef';
        ctx.fillRect(px + 9, py + 2, Math.max(6, pw - 20), 4);
      });
    }
  }

  function drawMidPaifang(ctx, sx, groundY) {
    // Walk-through Carved Crimson & Gold Imperial Courtyard Arch!
    ctx.fillStyle = '#dfd5c8';
    ctx.fillRect(sx - 48, groundY - 14, 14, 14);
    ctx.fillRect(sx + 34, groundY - 14, 14, 14);
    ctx.fillStyle = '#99141b';
    ctx.fillRect(sx - 46, groundY - 118, 10, 104);
    ctx.fillRect(sx + 36, groundY - 118, 10, 104);
    ctx.fillStyle = '#d92b33';
    ctx.fillRect(sx - 44, groundY - 116, 3, 100);
    ctx.fillRect(sx + 38, groundY - 116, 3, 100);
    // Carved golden frieze beam
    ctx.fillStyle = '#a8161d';
    ctx.fillRect(sx - 56, groundY - 124, 112, 14);
    ctx.fillStyle = '#f5c542';
    ctx.fillRect(sx - 54, groundY - 122, 108, 2);
    ctx.fillRect(sx - 54, groundY - 112, 108, 2);
    // Upturned Golden Imperial Pagoda Roof Eaves!
    ctx.fillStyle = '#2c0b0e';
    ctx.fillRect(sx - 64, groundY - 134, 128, 12);
    ctx.fillStyle = '#e8b331';
    ctx.fillRect(sx - 62, groundY - 132, 124, 8);
    ctx.fillStyle = '#ffe27a';
    ctx.fillRect(sx - 68, groundY - 137, 12, 6);
    ctx.fillRect(sx + 56, groundY - 137, 12, 6);
    // Swaying glowing Red Silk Lanterns under arch eaves!
    const sway = Math.round(Math.sin(game.time * 2.3 + sx * 0.02) * 1.5);
    [-26, 26].forEach((ox) => {
      ctx.fillStyle = 'rgba(255, 168, 72, 0.25)';
      ctx.fillRect(sx + ox - 12 + sway, groundY - 110, 24, 24);
      ctx.fillStyle = '#e02828';
      ctx.fillRect(sx + ox - 7 + sway, groundY - 108, 14, 13);
      ctx.fillStyle = '#ffae42';
      ctx.fillRect(sx + ox - 4 + sway, groundY - 106, 8, 9);
      ctx.fillStyle = '#fff3b8';
      ctx.fillRect(sx + ox - 2 + sway, groundY - 104, 4, 5);
      ctx.fillStyle = '#f5c542';
      ctx.fillRect(sx + ox - 5 + sway, groundY - 110, 10, 2);
      ctx.fillRect(sx + ox - 5 + sway, groundY - 95, 10, 2);
      ctx.fillRect(sx + ox - 1 + sway, groundY - 93, 2, 7);
    });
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

    // Bright Sunlit Morning to Lantern Night Sky Backdrop
    const skyGrad = ctx.createLinearGradient(0, 0, 0, h);
    if (progress <= 0.4) {
      skyGrad.addColorStop(0, '#8cc8de');
      skyGrad.addColorStop(0.55, '#f6e4cc');
      skyGrad.addColorStop(1, '#ecd0b0');
    } else if (progress <= 0.72) {
      skyGrad.addColorStop(0, '#78446b');
      skyGrad.addColorStop(0.55, '#d97654');
      skyGrad.addColorStop(1, '#b5563e');
    } else {
      skyGrad.addColorStop(0, '#1e1438');
      skyGrad.addColorStop(0.55, '#471d36');
      skyGrad.addColorStop(1, '#36121c');
    }
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, w, h);

    // 1. Crisp 16-bit Imperial Palace & Jiangnan Moon Gate Panorama — full-height edge-to-edge!
    if (palaceBgReady && palaceBgImg.naturalWidth > 0) {
      const scale = Math.max(h / palaceBgImg.naturalHeight, 0.9);
      const tileW = Math.ceil(palaceBgImg.naturalWidth * scale);
      const tileH = Math.ceil(palaceBgImg.naturalHeight * scale);
      const drawY = Math.round(h - tileH);
      const scrollX = game.player.worldX * 0.34;
      const startTile = Math.floor(scrollX / tileW) - 1;
      const count = Math.ceil(w / tileW) + 3;
      ctx.imageSmoothingEnabled = true;
      for (let i = 0; i < count; i += 1) {
        const idx = startTile + i;
        const dx = Math.round(idx * tileW - scrollX);
        ctx.save();
        if (Math.abs(idx) % 2 === 1) {
          ctx.translate(dx + tileW, drawY);
          ctx.scale(-1, 1);
          ctx.drawImage(palaceBgImg, 0, 0, tileW, tileH);
        } else {
          ctx.drawImage(palaceBgImg, dx, drawY, tileW, tileH);
        }
        ctx.restore();
      }

      if (drawY > 4) {
        const feather = ctx.createLinearGradient(0, drawY, 0, drawY + 44);
        feather.addColorStop(0, progress > 0.72 ? 'rgba(30, 20, 56, 0.85)' : 'rgba(120, 136, 176, 0.78)');
        feather.addColorStop(1, 'rgba(120, 136, 176, 0)');
        ctx.fillStyle = feather;
        ctx.fillRect(0, drawY, w, 44);
      }

      // Gentle Luminous Grading (ZERO dark mud so golden carvings, red lanterns & moon gate always pop!)
      if (progress > 0.4 && progress <= 0.72) {
        const t = (progress - 0.4) / 0.32;
        const duskGrad = ctx.createLinearGradient(0, 0, 0, h);
        duskGrad.addColorStop(0, `rgba(176, 48, 36, ${(t * 0.16).toFixed(3)})`);
        duskGrad.addColorStop(1, `rgba(245, 165, 58, ${(t * 0.1).toFixed(3)})`);
        ctx.fillStyle = duskGrad;
        ctx.fillRect(0, 0, w, h);
      } else if (progress > 0.72) {
        const t = Math.min(1, (progress - 0.72) / 0.22);
        const nightGrad = ctx.createLinearGradient(0, 0, 0, h);
        nightGrad.addColorStop(0, `rgba(22, 12, 46, ${(0.18 + t * 0.16).toFixed(3)})`);
        nightGrad.addColorStop(1, `rgba(38, 10, 20, ${(0.12 + t * 0.12).toFixed(3)})`);
        ctx.fillStyle = nightGrad;
        ctx.fillRect(0, 0, w, h);
      }
    }

    ctx.imageSmoothingEnabled = false;

    // 2. Gently Rising Glowing Kongming Sky Lanterns!
    skyLanterns.forEach((ln) => {
      const lx = ((ln.x + Math.sin(game.time * 1.1 + ln.phase) * 14 - game.player.worldX * 0.14) % (w + 40) + (w + 40)) % (w + 40) - 20;
      const ly = h - (((ln.y + game.time * ln.vy) % (h + 40)) - 20);
      const sz = ln.size;
      ctx.fillStyle = 'rgba(255, 176, 62, 0.24)';
      ctx.fillRect(Math.round(lx - 3), Math.round(ly - 3), sz + 6, sz + 8);
      ctx.fillStyle = '#d94426';
      ctx.fillRect(Math.round(lx), Math.round(ly), sz, sz + 2);
      ctx.fillStyle = '#ffbf47';
      ctx.fillRect(Math.round(lx + 1), Math.round(ly + 1), sz - 2, sz);
      ctx.fillStyle = '#fff5cc';
      ctx.fillRect(Math.round(lx + 2), Math.round(ly + sz - 2), Math.max(2, sz - 4), 2);
    });

    // 3. Evening Stars
    if (progress > 0.62) {
      const alpha = Math.min(1, (progress - 0.62) / 0.25);
      ctx.fillStyle = `rgba(255, 244, 198, ${alpha.toFixed(2)})`;
      for (let i = 0; i < 30; i += 1) {
        const sx = ((i * 149 - game.player.worldX * 0.04) % (w + 40) + (w + 40)) % (w + 40) - 20;
        const sy = 14 + ((i * 59) % Math.max(70, Math.floor(h * 0.36)));
        ctx.fillRect(Math.round(sx), Math.round(sy), 3, 3);
      }
    }

    // 4. Festive Golden & Crimson Imperial Fireworks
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
    const isNight = progress > 0.7;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, w, h);
    ctx.imageSmoothingEnabled = false;

    // 0. Lush Foreground Plum Blossom Trees, Weeping Willows & Walk-Through Crimson Paifang Arches!
    const landmarkSpacing = 310;
    const firstLandmark = Math.floor((camX - 120) / landmarkSpacing);
    const lastLandmark = Math.ceil((camX + w + 120) / landmarkSpacing);
    for (let idx = firstLandmark; idx <= lastLandmark; idx += 1) {
      const lx = Math.round(idx * landmarkSpacing - camX);
      const mod = ((idx % 3) + 3) % 3;
      if (mod === 0) {
        drawPlumWillowTree(ctx, lx, groundY, false, idx * 1.1);
      } else if (mod === 1) {
        drawMidPaifang(ctx, lx, groundY);
      } else {
        drawPlumWillowTree(ctx, lx, groundY, true, idx * 1.3);
      }
    }

    // Carved Crimson & Gold Imperial Palace Balustrade Railing behind walkway
    ctx.fillStyle = isNight ? '#7a161c' : '#a8161d';
    ctx.fillRect(0, groundY - 22, w, 4);
    ctx.fillStyle = '#f5c542';
    ctx.fillRect(0, groundY - 23, w, 2);
    ctx.fillStyle = isNight ? '#5c1015' : '#851218';
    ctx.fillRect(0, groundY - 11, w, 3);
    const railStep = 40;
    const railStart = Math.floor(camX / railStep) - 1;
    for (let i = 0; i < Math.ceil(w / railStep) + 3; i += 1) {
      const rx = Math.round((railStart + i) * railStep - camX);
      ctx.fillStyle = '#dfd5c8';
      ctx.fillRect(rx, groundY - 26, 6, 26);
      ctx.fillStyle = '#f5c542';
      ctx.fillRect(rx - 1, groundY - 29, 8, 4);
    }

    // 1. Imperial Stone Courtyard Tiles + Crimson & Gold Lacquer Trim + Swaying Silk Lantern Posts
    ctx.fillStyle = isNight ? '#594e56' : '#b8aca2';
    ctx.fillRect(0, groundY, w, 20);
    ctx.fillStyle = '#f5c542';
    ctx.fillRect(0, groundY, w, 2);
    ctx.fillStyle = '#8f131a';
    ctx.fillRect(0, groundY + 18, w, 4);
    ctx.fillStyle = isNight ? '#241418' : '#4a3538';
    ctx.fillRect(0, groundY + 22, w, h - groundY - 22);

    const tileW = 40;
    const startTile = Math.floor(camX / tileW) - 1;
    for (let i = 0; i < Math.ceil(w / tileW) + 3; i += 1) {
      const tIdx = startTile + i;
      const sx = Math.round(tIdx * tileW - camX);
      ctx.fillStyle = isNight ? '#382f36' : '#7d726b';
      ctx.fillRect(sx, groundY + 2, 2, 16);
      if (Math.abs(tIdx) % 8 === 4) {
        ctx.fillStyle = '#2c0b0e';
        ctx.fillRect(sx + 8, groundY - 68, 6, 68);
        ctx.fillStyle = '#a8161d';
        ctx.fillRect(sx + 9, groundY - 66, 4, 66);
        ctx.fillStyle = '#f5c542';
        ctx.fillRect(sx + 7, groundY - 68, 18, 4);
        const sway = Math.round(Math.sin(game.time * 2.4 + tIdx) * 1.5);
        ctx.fillStyle = 'rgba(255, 118, 52, 0.25)';
        ctx.fillRect(sx + 13 + sway, groundY - 62, 24, 22);
        ctx.fillStyle = '#d92626';
        ctx.fillRect(sx + 17 + sway, groundY - 60, 16, 14);
        ctx.fillStyle = '#ff9838';
        ctx.fillRect(sx + 20 + sway, groundY - 58, 10, 10);
        ctx.fillStyle = '#fff0a8';
        ctx.fillRect(sx + 23 + sway, groundY - 56, 4, 6);
        ctx.fillStyle = '#f5c542';
        ctx.fillRect(sx + 20 + sway, groundY - 62, 10, 2);
        ctx.fillRect(sx + 20 + sway, groundY - 46, 10, 2);
        ctx.fillRect(sx + 24 + sway, groundY - 44, 2, 7);
      }
    }

    // 2. Imperial NPCs & Cute Bamboo-Munching Panda Cubs
    game.npcsList.forEach((npc) => {
      const sx = Math.round(npc.u * stageStride - camX);
      if (sx < -50 || sx > w + 50) return;
      drawImperialNpc(ctx, sx, groundY, npc);
    });

    // 3. Floating Golden Yuanbao Ingots (Auspicious Gold Boats)
    game.goldList.forEach((gd) => {
      if (gd.collected) return;
      const sx = Math.round(gd.u * stageStride - camX);
      if (sx < -30 || sx > w + 30) return;
      const gy = Math.round(groundY - gd.height - Math.sin(game.time * 4.5 + gd.u * 4) * 4);
      ctx.fillStyle = 'rgba(245, 197, 66, 0.26)';
      ctx.fillRect(sx - 10, gy - 8, 20, 16);
      ctx.fillStyle = '#5c3306';
      ctx.fillRect(sx - 9, gy - 4, 18, 9);
      ctx.fillRect(sx - 5, gy - 8, 10, 5);
      ctx.fillStyle = '#f5c542';
      ctx.fillRect(sx - 8, gy - 3, 16, 6);
      ctx.fillRect(sx - 4, gy - 7, 8, 5);
      ctx.fillStyle = '#fff5b8';
      ctx.fillRect(sx - 3, gy - 6, 4, 2);
    });

    // 4. Bab 10 Grand Imperial Paifang Wedding Arch + Double Happiness (囍) Plaque + Partner!
    const finaleSx = Math.round((stageCount - 1) * stageStride - camX);
    if (finaleSx > -180 && finaleSx < w + 260) {
      const px = finaleSx + 78;
      // Marble pedestals & tall crimson Paifang pillars
      ctx.fillStyle = '#d9cfc5';
      ctx.fillRect(px - 48, groundY - 12, 16, 12);
      ctx.fillRect(px + 32, groundY - 12, 16, 12);
      ctx.fillStyle = '#a8161d';
      ctx.fillRect(px - 45, groundY - 90, 10, 78);
      ctx.fillRect(px + 35, groundY - 90, 10, 78);
      ctx.fillStyle = '#e0363e';
      ctx.fillRect(px - 43, groundY - 88, 3, 74);
      ctx.fillRect(px + 37, groundY - 88, 3, 74);
      // Curved upturned Golden Imperial Pagoda Roof Eaves
      ctx.fillStyle = '#2c0b0e';
      ctx.fillRect(px - 60, groundY - 102, 120, 14);
      ctx.fillStyle = '#f5c542';
      ctx.fillRect(px - 58, groundY - 100, 116, 9);
      ctx.fillRect(px - 64, groundY - 104, 10, 6);
      ctx.fillRect(px + 54, groundY - 104, 10, 6);
      // Center Red & Gold Double Happiness (囍) Medallion Plaque
      ctx.fillStyle = '#a8161d';
      ctx.fillRect(px - 16, groundY - 92, 32, 20);
      ctx.fillStyle = '#f5c542';
      ctx.strokeStyle = '#f5c542';
      ctx.fillRect(px - 16, groundY - 92, 32, 2);
      ctx.fillRect(px - 16, groundY - 74, 32, 2);
      ctx.font = 'bold 12px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('囍', px, groundY - 78);
      // Hanging Red Lanterns under Paifang eaves
      ctx.fillStyle = '#ff4d3d';
      ctx.fillRect(px - 34, groundY - 86, 8, 10);
      ctx.fillRect(px + 26, groundY - 86, 8, 10);
      ctx.fillStyle = '#f5c542';
      ctx.fillRect(px - 31, groundY - 76, 2, 5);
      ctx.fillRect(px + 29, groundY - 76, 2, 5);

      // Partner NPC + Celebrating Panda Cub!
      const partnerIsBride = game.player.character === 'groom';
      const hop = game.cleared ? Math.abs(Math.sin(game.time * 7)) * 10 : Math.abs(Math.sin(game.time * 2.2)) * 3;
      drawHanfuCharacter(ctx, finaleSx + 36, groundY - hop, partnerIsBride, 0, -1);
      drawPandaCub(ctx, px + 58, groundY, game.cleared ? Math.abs(Math.sin(game.time * 6)) * 5 : 0);

      if (game.cleared) {
        const hy = groundY - 68 - Math.sin(game.time * 5) * 5;
        ctx.fillStyle = '#f5c542';
        ctx.font = 'bold 14px sans-serif';
        ctx.fillText('囍', Math.round(finaleSx + 20), Math.round(hy + 10));
      }
    }

    // 5. Playable Hanfu Character
    const shadowScale = Math.max(0.45, 1 - game.player.y / 140);
    ctx.fillStyle = 'rgba(28, 5, 7, 0.32)';
    ctx.fillRect(Math.round(playerScreenX - 13 * shadowScale), groundY - 2, Math.round(26 * shadowScale), 5);
    drawHanfuCharacter(
      ctx,
      playerScreenX,
      groundY - game.player.y,
      game.player.character === 'bride',
      game.player.walkCycle,
      game.player.facing
    );

    // 6. Particles & Score Popups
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
      ctx.fillStyle = '#2c0b0e';
      ctx.fillText(pop.text, Math.round(pop.x + 1), Math.round(pop.y + 1));
      ctx.fillStyle = '#f5c542';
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

      game.goldList.forEach((gd) => {
        if (gd.collected) return;
        const gx = gd.u * stageStride;
        if (Math.abs(gx - game.player.worldX) < 26 && Math.abs(gd.height - (game.player.y + 22)) < 34) {
          gd.collected = true;
          sfx.gold();
          addGold(playerScreenX, groundY - gd.height - 16);
          spawnParticles(playerScreenX, groundY - gd.height, '#f5c542', 6);
        }
      });

      game.npcsList.forEach((npc) => {
        if (npc.bounce > 0) npc.bounce = Math.max(0, npc.bounce - 70 * dt);
        const nx = npc.u * stageStride;
        if (!npc.talked && game.player.vy > 0 && Math.abs(nx - game.player.worldX) < 42 && game.player.y > 10) {
          npc.talked = true;
          npc.bounce = 12;
          sfx.talk();
          addScore(250, playerScreenX, groundY - 64, '+250 囍');
          spawnParticles(playerScreenX, groundY - 46, '#f5c542', 8);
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
    document.body.classList.remove('cn-locked');
    game.started = true;
    setMusicState(true);
    sfx.start();
    updateStageSizing();
    showToast('Tahan ▶ atau tekan → untuk menyusuri pelataran lampion!', 3200);
  }

  openBtn?.addEventListener('click', openInvitation);
  window.addEventListener('resize', updateStageSizing);
  updateStageSizing();
  navLinks[0]?.classList.add('is-current');
  requestAnimationFrame(tick);
})();
