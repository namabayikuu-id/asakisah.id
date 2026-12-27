(() => {
  const TEMPLATE_SLUG = 'game-2d-japanese-pixel';
  const STORAGE_KEY = `orvia_rsvp_${TEMPLATE_SLUG}`;
  const params = new URLSearchParams(window.location.search);
  const isEditMode = params.get('edit') === '1';

  const cover = document.getElementById('jp-cover');
  const openBtn = document.getElementById('open-invitation');
  const stageTrack = document.getElementById('app');
  const sections = Array.from(document.querySelectorAll('.jp-section'));
  const viewportEl = document.getElementById('jp-world-viewport');
  const skyCanvas = document.getElementById('jp-sky-canvas');
  const gameCanvas = document.getElementById('jp-game-canvas');

  const hudScore = document.getElementById('hud-score');
  const hudSakura = document.getElementById('hud-sakura');
  const hudTime = document.getElementById('hud-time');
  const hudChapter = document.getElementById('hud-chapter');
  const hudPercent = document.getElementById('hud-percent');
  const hudProgressFill = document.getElementById('hud-progress-fill');
  const finalScoreEl = document.getElementById('final-score');
  const finalSakuraEl = document.getElementById('final-sakura');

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
  const mapDrawer = document.getElementById('jp-nav');
  const navLinks = Array.from(document.querySelectorAll('.jp-map-item'));
  const replayBtn = document.getElementById('replay-quest');

  const toastEl = document.getElementById('jp-toast');
  const toastTextEl = document.getElementById('jp-toast-text');
  const toastCloseBtn = document.getElementById('jp-toast-close');
  const lightbox = document.getElementById('jp-lightbox');
  const lightboxImg = document.getElementById('jp-lightbox-img');
  const lightboxClose = document.getElementById('jp-lightbox-close');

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
  // JAPANESE KOTO PENTATONIC CHIPTUNE AUDIO ENGINE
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
    sakura() {
      playTone(587.33, 0.09, 'triangle', 0.07, 0);
      playTone(880.0, 0.16, 'sine', 0.06, 0.06);
    },
    jump() {
      playTone(440, 0.07, 'triangle', 0.05, 0);
      playTone(659.25, 0.1, 'triangle', 0.04, 0.05);
    },
    talk() {
      playTone(587.33, 0.07, 'triangle', 0.06, 0);
      playTone(659.25, 0.08, 'triangle', 0.06, 0.07);
      playTone(880.0, 0.14, 'sine', 0.06, 0.14);
    },
    start() {
      [587.33, 659.25, 783.99, 880.0, 1174.66].forEach((f, i) => playTone(f, 0.14, 'triangle', 0.06, i * 0.07));
    },
    clear() {
      [587.33, 783.99, 880.0, 1174.66, 1318.51, 1567.98].forEach((f, i) => playTone(f, 0.22, 'triangle', 0.07, i * 0.09));
    }
  };

  // Authentic Japanese Yo Pentatonic (D5, E5, G5, A5, B5, D6) koto pluck melody
  const KOTO_MELODY = [
    587.33, 659.25, 783.99, 0, 880.0, 783.99, 659.25, 0,
    587.33, 0, 880.0, 987.77, 1174.66, 987.77, 880.0, 0,
    783.99, 880.0, 987.77, 0, 880.0, 783.99, 659.25, 587.33,
    493.88, 587.33, 659.25, 783.99, 587.33, 0, 0, 0
  ];
  const KOTO_BASS = [
    293.66, 0, 0, 0, 392.0, 0, 0, 0,
    293.66, 0, 0, 0, 440.0, 0, 0, 0,
    392.0, 0, 0, 0, 329.63, 0, 0, 0,
    246.94, 0, 293.66, 0, 293.66, 0, 0, 0
  ];

  function startBgm() {
    if (bgmTimer || isEditMode) return;
    bgmTimer = setInterval(() => {
      if (!soundEnabled || document.hidden) return;
      const idx = bgmStep % KOTO_MELODY.length;
      if (KOTO_MELODY[idx] > 0) playTone(KOTO_MELODY[idx], 0.22, 'triangle', 0.036, 0);
      if (KOTO_BASS[idx] > 0) playTone(KOTO_BASS[idx], 0.34, 'sine', 0.028, 0);
      bgmStep += 1;
    }, 240);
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
    showToast(soundEnabled ? 'Alunan Koto Kyoto Aktif!' : 'Audio Dijeda');
  });

  // Countdown
  const countdownEl = document.querySelector('[data-countdown-date]');
  const targetTime = new Date(countdownEl?.getAttribute('data-countdown-date') || '2030-05-12T09:00:00+07:00').getTime();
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
      guest_name: 'Raka & Mei',
      attendance: 'hadir',
      guest_count: 2,
      message: 'Omedetou Kenji & Hana! Suka banget nuansa Kyoto sakura pixel-nya, semoga bahagia selalu!'
    },
    {
      guest_name: 'Keluarga Besar Dago',
      attendance: 'hadir',
      guest_count: 4,
      message: 'InsyaAllah hadir semuanya! Semoga menjadi keluarga yang sakinah, mawaddah, warahmah.'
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
      rsvpList.innerHTML = '<p class="jp-muted">Belum ada ucapan. Jadilah tamu pertama yang menulis doa restu!</p>';
      return;
    }
    rsvpList.innerHTML = list.map((item) => {
      const att = ['hadir', 'ragu', 'tidak_hadir'].includes(item.attendance) ? item.attendance : 'hadir';
      const pax = att === 'hadir' && item.guest_count ? ` (${Number(item.guest_count)} org)` : '';
      return `<article class="jp-wish-item">
        <div class="jp-wish-head">
          <strong>${escapeHtml(item.guest_name)}</strong>
          <span class="jp-wish-badge is-${att}">${attendanceLabel[att]}${escapeHtml(pax)}</span>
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
    document.body.classList.add('jp-edit-mode');
    document.body.classList.remove('jp-locked');
    cover?.classList.add('is-opened');
    rsvpForm?.addEventListener('submit', (e) => e.preventDefault());
    return;
  }

  // =========================================================
  // SAKURA KYOTO 16-BIT ENGINE (SHRINE STREET, CAT, TORII)
  // =========================================================
  const NPC_DIALOGUES = [
    'PENJAGA KUIL: "Irasshaimase! Selamat menempuh hidup baru untuk Kenji & Hana!"',
    'MANEKI NEKO: "Nyaa~ ✿ (Semoga rumah tangga kalian selalu penuh berkah & tawa!)"',
    'PEMILIK KEDAI TEH: "Dulu mereka bertemu di kedai matcha ini saat gerimis sore!"',
    'PERANGKAI SAKURA: "Kelopak sakura sedang mekar penuh menyambut gerbang pelaminan!"',
    'SAHABAT: "Jangan lupa tulis doa restu di papan Ema & RSVP Bab 09 ya!"',
    'TIPS KYOTO: "Kamu bisa ganti karakter P1 (Hakama) / P2 (Shiromuku) di kanan atas!"',
    'WARGA KYOTO: "Lentera chochin mulai menyala indah menjelang senja!"',
    'MANEKI NEKO: "Nyaa! Sebentar lagi sampai di Gerbang Torii Pelaminan!"',
    'MC ACARA: "Hanabi malam siap bersinar di Bab 10! Mari rayakan bersama!"'
  ];

  const stageCount = sections.length;
  let viewW = window.innerWidth;
  let stageStride = viewW;
  let worldMaxX = Math.max(1, (stageCount - 1) * stageStride);

  // Ambient falling 16-bit cherry blossom petals
  const petals = Array.from({ length: 34 }, (_, i) => ({
    x: (i * 97) % 1400,
    y: (i * 53) % 700,
    vx: -18 - (i % 5) * 6,
    vy: 20 + (i % 4) * 7,
    phase: i * 0.7,
    size: i % 3 === 0 ? 5 : 4,
    color: i % 3 === 0 ? '#ffd2e2' : (i % 2 === 0 ? '#f99cc0' : '#fff0f6')
  }));

  const game = {
    started: false,
    score: 0,
    sakura: 0,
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
    sakuraCoins: [],
    npcsList: [],
    particles: [],
    popups: [],
    fireworks: []
  };

  function buildKyotoWorld() {
    game.sakuraCoins = [];
    game.npcsList = [];
    const yukataColors = ['#3b5d99', '#c9382b', '#4d8259', '#7d4d8f', '#c96f32'];
    for (let i = 0; i < stageCount - 1; i += 1) {
      [0.2, 0.35, 0.5, 0.74].forEach((off, idx) => {
        game.sakuraCoins.push({
          u: i + off,
          height: idx === 1 || idx === 2 ? 44 : 20,
          collected: false
        });
      });
      game.npcsList.push({
        u: i + 0.62,
        isCat: i % 3 === 1,
        yukata: yukataColors[i % yukataColors.length],
        dialogue: NPC_DIALOGUES[i % NPC_DIALOGUES.length],
        talked: false,
        bounce: 0
      });
    }
  }
  buildKyotoWorld();

  function formatScore(val) {
    return String(Math.floor(val)).padStart(6, '0');
  }

  function updateHud() {
    if (hudScore) hudScore.textContent = formatScore(game.score);
    if (hudSakura) hudSakura.textContent = `✿×${String(game.sakura).padStart(2, '0')}`;
    if (finalScoreEl) finalScoreEl.textContent = formatScore(game.score);
    if (finalSakuraEl) finalSakuraEl.textContent = String(game.sakura).padStart(2, '0');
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
    const palette = ['#ff9ec0', '#f5c856', '#ff595e', '#7ee8fa', '#ffffff'];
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

  function addSakura(sx, sy) {
    game.sakura += 1;
    addScore(100, sx, sy, '+1 ✿');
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

    // Check nearby NPC first
    const nearbyNpc = game.npcsList.find((npc) => Math.abs(npc.u * stageStride - game.player.worldX) < 58);
    if (nearbyNpc) {
      nearbyNpc.talked = true;
      nearbyNpc.bounce = 14;
      sfx.talk();
      addScore(250, playerScreenX, groundY - 64, '+250 ✿');
      spawnParticles(playerScreenX, groundY - 46, '#f9b7cc', 10);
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
      addScore(1000, getPlayerScreenX(), getGroundY() - 78, 'CLEAR +1000!');
      showToast('Selamat! Kamu tiba di Gerbang Torii Pelaminan Kenji & Hana!', 4800);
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
    const hidden = document.body.classList.toggle('jp-hide-card');
    cardToggleBtn.setAttribute('aria-pressed', String(hidden));
    showToast(hidden ? 'Mode Pemandangan Kyoto Penuh Aktif (ketuk 👁 untuk tampilkan kartu)' : 'Kartu Undangan Ditampilkan');
  });

  charToggleBtn?.addEventListener('click', () => {
    game.player.character = game.player.character === 'groom' ? 'bride' : 'groom';
    if (charToggleLabel) charToggleLabel.textContent = game.player.character === 'groom' ? 'P1' : 'P2';
    showToast(game.player.character === 'groom' ? 'Karakter: Kenji (Montsuki Hakama)' : 'Karakter: Hana (Shiromuku Kimono)');
  });

  replayBtn?.addEventListener('click', () => {
    setAutoWalk(false);
    game.targetWorldX = null;
    game.player.worldX = 0;
    game.player.vx = 0;
    game.cleared = false;
    updateStageIndicators();
    showToast('Kembali ke Bab 01 · Jalanan Sakura Kyoto!');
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
      showToast('Mohon lengkapi nama dan doa restu terlebih dahulu.');
      return;
    }
    wishes = [entry, ...wishes];
    saveLocalWishes(wishes);
    renderWishes(wishes);
    rsvpForm.reset();
    sfx.sakura();
    addScore(300);
    showToast('Arigatou! Doa restu & RSVP Anda telah tercatat.');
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
    const card = e.target.closest('.jp-stage-card');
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
  // AUTHENTIC 16-BIT KYOTO SAKURA CANVAS RENDERER
  // =========================================================
  const kyotoBgImg = new Image();
  let kyotoBgReady = false;
  kyotoBgImg.onload = () => { kyotoBgReady = true; };
  kyotoBgImg.src = 'assets/world-bg.jpg?v=20261227-02';

  function drawKimonoCharacter(ctx, cx, bottomY, isBride, swing, facing) {
    ctx.save();
    ctx.translate(Math.round(cx), Math.round(bottomY));
    ctx.scale(facing, 1);

    const step = Math.sin(swing) * 4;
    const arm = -Math.sin(swing) * 4;
    const bob = Math.abs(Math.sin(swing)) * 1.5;
    ctx.translate(0, -bob);

    if (!isBride) {
      // Groom: Traditional Black Montsuki Haori Hakama + White Zori sandals
      ctx.fillStyle = '#241416';
      ctx.fillRect(-9, -15, 18, 15);
      // Striped grey Hakama pleated trousers
      ctx.fillStyle = '#474c5e';
      ctx.fillRect(-8, -14, 16, 11);
      ctx.fillStyle = '#62687d';
      ctx.fillRect(-6, -14, 2, 11);
      ctx.fillRect(-1, -14, 2, 11);
      ctx.fillRect(4, -14, 2, 11);
      // White Tabi socks & Zori sandals
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-6 - step * 0.4, -3, 5, 3);
      ctx.fillRect(2 + step * 0.4, -3, 5, 3);

      // Black Montsuki Haori coat + White Haori-Himo silk knot
      ctx.fillStyle = '#1b1114';
      ctx.fillRect(-11, -33, 22, 20);
      ctx.fillStyle = '#29242e';
      ctx.fillRect(-9, -31, 18, 17);
      // White kimono V-collar
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-3, -31, 6, 6);
      ctx.fillStyle = '#29242e';
      ctx.fillRect(-1, -31, 2, 3);
      // Iconic white fluffy Haori-Himo chest cord + gold mon crests
      ctx.fillStyle = '#fff5f8';
      ctx.fillRect(-3, -23, 6, 4);
      ctx.fillStyle = '#f5c856';
      ctx.fillRect(-7, -27, 2, 2);
      ctx.fillRect(5, -27, 2, 2);
      // Swinging kimono sleeve
      ctx.fillStyle = '#221d26';
      ctx.fillRect(-2 + arm * 0.45, -29, 6, 12);
      ctx.fillStyle = '#f9cfa6';
      ctx.fillRect(-1 + arm * 0.45, -18, 4, 3);

      // 16-bit Chibi Head + Neat Dark Hair
      ctx.fillStyle = '#2e1a18';
      ctx.fillRect(-11, -53, 22, 21);
      ctx.fillStyle = '#f9cfa6';
      ctx.fillRect(-9, -50, 18, 17);
      ctx.fillStyle = '#ffe5cc';
      ctx.fillRect(-8, -49, 5, 14);
      ctx.fillStyle = '#241a1d';
      ctx.fillRect(-11, -54, 22, 8);
      ctx.fillRect(-10, -49, 4, 6);
      ctx.fillRect(4, -49, 5, 3);
      // Sparkling pixel eye, blush & warm smile
      ctx.fillStyle = '#241618';
      ctx.fillRect(2, -44, 4, 5);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(2, -44, 2, 2);
      ctx.fillStyle = '#f79cb0';
      ctx.fillRect(-1, -39, 4, 2);
      ctx.fillStyle = '#b85c5c';
      ctx.fillRect(3, -37, 4, 2);
    } else {
      // Bride: White & Vermilion Shiromuku / Uchikake Bridal Kimono
      ctx.fillStyle = '#361c19';
      ctx.fillRect(-10, -17, 20, 17);
      ctx.fillStyle = '#fff9fb';
      ctx.fillRect(-9, -16, 18, 15);
      // Vermilion & gold hem embroidery
      ctx.fillStyle = '#c9382b';
      ctx.fillRect(-9, -6, 18, 5);
      ctx.fillStyle = '#f5c856';
      ctx.fillRect(-7, -5, 3, 2);
      ctx.fillRect(0, -5, 3, 2);
      ctx.fillRect(5, -5, 3, 2);

      // Upper Kimono + Red Obi sash
      ctx.fillStyle = '#361c19';
      ctx.fillRect(-11, -33, 22, 18);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-9, -31, 18, 15);
      ctx.fillStyle = '#ffe3ec';
      ctx.fillRect(3, -31, 6, 15);
      // Crimson Obi sash with gold knot
      ctx.fillStyle = '#c9382b';
      ctx.fillRect(-9, -23, 18, 6);
      ctx.fillStyle = '#f5c856';
      ctx.fillRect(-2, -22, 4, 4);
      // Flowing white kimono sleeve
      ctx.fillStyle = '#fff3f7';
      ctx.fillRect(-3 + arm * 0.4, -29, 6, 13);

      // Chibi Head + Traditional Hair Bun + Sakura Kanzashi Ornaments!
      ctx.fillStyle = '#361c19';
      ctx.fillRect(-12, -53, 24, 22);
      ctx.fillStyle = '#26181c';
      ctx.fillRect(-11, -52, 22, 18);
      ctx.fillStyle = '#fce0c5';
      ctx.fillRect(-8, -50, 17, 17);
      ctx.fillStyle = '#fff0df';
      ctx.fillRect(-7, -49, 5, 14);
      ctx.fillStyle = '#26181c';
      ctx.fillRect(-9, -52, 18, 5);
      // Pink Sakura Kanzashi flower pins + gold tassel!
      ctx.fillStyle = '#ff9ec0';
      ctx.fillRect(-11, -54, 6, 6);
      ctx.fillRect(5, -55, 6, 5);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(-9, -52, 2, 2);
      ctx.fillRect(7, -53, 2, 2);
      ctx.fillStyle = '#f5c856';
      ctx.fillRect(-11, -48, 3, 9);
      // Sparkling eyes, rosy cheeks & sweet smile
      ctx.fillStyle = '#241618';
      ctx.fillRect(2, -44, 4, 5);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(2, -44, 2, 2);
      ctx.fillStyle = '#f995b2';
      ctx.fillRect(-1, -39, 4, 2);
      ctx.fillStyle = '#c94c64';
      ctx.fillRect(3, -37, 4, 2);
    }
    ctx.restore();
  }

  function drawShrineCat(ctx, sx, groundY, bounce = 0) {
    // Calico Maneki-Neko Japanese Shrine Cat with red collar & gold bell!
    const y = Math.round(groundY - bounce);
    const tailWag = Math.round(Math.sin(game.time * 4.2 + sx * 0.05) * 3);
    const blink = Math.sin(game.time * 2.0 + sx) > 0.94;
    ctx.fillStyle = 'rgba(44, 21, 24, 0.25)';
    ctx.fillRect(sx - 11, groundY - 2, 22, 4);
    // Tail
    ctx.fillStyle = '#361c19';
    ctx.fillRect(sx + 8, y - 14 + tailWag, 5, 9);
    ctx.fillStyle = '#fff7f2';
    ctx.fillRect(sx + 9, y - 13 + tailWag, 3, 7);
    // Calico Body
    ctx.fillStyle = '#361c19';
    ctx.fillRect(sx - 10, y - 16, 20, 16);
    ctx.fillStyle = '#fff9f5';
    ctx.fillRect(sx - 8, y - 14, 16, 13);
    ctx.fillStyle = '#e87a35';
    ctx.fillRect(sx - 8, y - 13, 5, 6);
    ctx.fillStyle = '#2d2428';
    ctx.fillRect(sx + 3, y - 10, 5, 6);
    // Red shrine collar & gold suzu bell
    ctx.fillStyle = '#c9382b';
    ctx.fillRect(sx - 7, y - 15, 14, 3);
    ctx.fillStyle = '#f5c856';
    ctx.fillRect(sx - 2, y - 14, 4, 4);
    // Head & calico ears
    ctx.fillStyle = '#361c19';
    ctx.fillRect(sx - 8, y - 26, 16, 12);
    ctx.fillRect(sx - 8, y - 29, 5, 4);
    ctx.fillRect(sx + 3, y - 29, 5, 4);
    ctx.fillStyle = '#fff9f5';
    ctx.fillRect(sx - 7, y - 25, 14, 10);
    ctx.fillStyle = '#e87a35';
    ctx.fillRect(sx - 7, y - 28, 4, 5);
    ctx.fillStyle = '#2d2428';
    ctx.fillRect(sx + 3, y - 28, 4, 5);
    // Eyes
    ctx.fillStyle = '#241618';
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
    ctx.fillStyle = '#ff99b8';
    ctx.fillRect(sx - 1, y - 18, 2, 2);
  }

  function drawKyotoNpc(ctx, sx, groundY, npc) {
    const bounce = Math.round(npc.bounce);
    if (npc.isCat) {
      drawShrineCat(ctx, sx, groundY, bounce);
    } else {
      const y = groundY - bounce;
      ctx.fillStyle = 'rgba(44, 21, 24, 0.24)';
      ctx.fillRect(sx - 10, groundY - 2, 20, 4);
      // Yukata robe & obi
      ctx.fillStyle = '#361c19';
      ctx.fillRect(sx - 9, y - 31, 18, 31);
      ctx.fillStyle = npc.yukata;
      ctx.fillRect(sx - 8, y - 30, 16, 28);
      ctx.fillStyle = '#f5c856';
      ctx.fillRect(sx - 8, y - 18, 16, 4);
      // Head
      ctx.fillStyle = '#361c19';
      ctx.fillRect(sx - 9, y - 48, 18, 18);
      ctx.fillStyle = '#f9cfa6';
      ctx.fillRect(sx - 7, y - 46, 14, 15);
      ctx.fillStyle = '#241a1d';
      ctx.fillRect(sx - 8, y - 48, 16, 6);
      ctx.fillRect(sx - 5, y - 41, 3, 4);
      ctx.fillRect(sx + 2, y - 41, 3, 4);
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(sx - 5, y - 41, 1, 2);
      ctx.fillRect(sx + 2, y - 41, 1, 2);
    }

    const bob = Math.sin(game.time * 5 + npc.u * 4) * 3;
    const by = Math.round(groundY - (npc.isCat ? 52 : 72) - bounce + bob);
    ctx.fillStyle = '#361c19';
    ctx.fillRect(sx - 12, by, 24, 19);
    ctx.fillRect(sx - 3, by + 19, 6, 4);
    ctx.fillStyle = npc.talked ? '#e9f7ed' : '#fff0f5';
    ctx.fillRect(sx - 10, by + 2, 20, 15);
    ctx.fillStyle = npc.talked ? '#3b7d50' : '#c9382b';
    ctx.font = 'bold 10px "Press Start 2P", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(npc.talked ? '✿' : '!', sx + 1, by + 13);
  }

  function drawSakuraTree(ctx, sx, groundY, swayPhase) {
    const sway = Math.round(Math.sin(game.time * 1.9 + swayPhase) * 2);
    // Gnarled Kyoto cherry wood trunk & branches
    ctx.fillStyle = '#361c19';
    ctx.fillRect(sx - 9, groundY - 94, 18, 94);
    ctx.fillStyle = '#5e3429';
    ctx.fillRect(sx - 6, groundY - 92, 12, 92);
    ctx.fillStyle = '#7d493a';
    ctx.fillRect(sx - 4, groundY - 90, 4, 88);
    // Spreading branches
    ctx.fillStyle = '#47251d';
    ctx.fillRect(sx - 30, groundY - 102, 26, 7);
    ctx.fillRect(sx + 6, groundY - 98, 28, 7);
    // Lush layered 16-bit weeping pink sakura blossom canopy
    const puffs = [
      [sx - 38 + sway, groundY - 122, 34, 24],
      [sx + 8 + sway, groundY - 120, 36, 24],
      [sx - 20 + sway, groundY - 142, 46, 26],
      [sx - 48 + sway, groundY - 108, 22, 20],
      [sx + 28 + sway, groundY - 106, 24, 20]
    ];
    puffs.forEach(([px, py, pw, ph]) => {
      ctx.fillStyle = '#c9537b';
      ctx.fillRect(px, py + 4, pw, ph);
      ctx.fillStyle = '#f58db0';
      ctx.fillRect(px + 2, py + 2, pw - 4, ph - 4);
      ctx.fillStyle = '#ffd1e1';
      ctx.fillRect(px + 5, py, pw - 10, Math.max(6, ph - 10));
      ctx.fillStyle = '#fff3f7';
      ctx.fillRect(px + 9, py + 2, Math.max(6, pw - 20), 4);
    });
    // Hanging weeping sakura blossom tendrils
    ctx.fillStyle = '#ffb5cf';
    ctx.fillRect(sx - 42 + sway, groundY - 90, 4, 16);
    ctx.fillRect(sx - 24 + sway, groundY - 88, 4, 18);
    ctx.fillRect(sx + 22 + sway, groundY - 88, 4, 18);
    ctx.fillRect(sx + 40 + sway, groundY - 86, 4, 14);
  }

  function drawMidTorii(ctx, sx, groundY, isNight) {
    // Walk-through Vermilion Shinto Torii Arch along the Kyoto avenue!
    ctx.fillStyle = '#241416';
    ctx.fillRect(sx - 46, groundY - 14, 14, 14);
    ctx.fillRect(sx + 32, groundY - 14, 14, 14);
    ctx.fillStyle = '#b82d23';
    ctx.fillRect(sx - 44, groundY - 124, 10, 112);
    ctx.fillRect(sx + 34, groundY - 124, 10, 112);
    ctx.fillStyle = '#e64c3e';
    ctx.fillRect(sx - 42, groundY - 122, 3, 108);
    ctx.fillRect(sx + 36, groundY - 122, 3, 108);
    // Lower beam & curved Kasagi lintel
    ctx.fillStyle = '#c9382b';
    ctx.fillRect(sx - 54, groundY - 110, 108, 9);
    ctx.fillRect(sx - 60, groundY - 128, 120, 10);
    ctx.fillStyle = '#241416';
    ctx.fillRect(sx - 64, groundY - 134, 128, 6);
    ctx.fillStyle = '#f5c856';
    ctx.fillRect(sx - 7, groundY - 120, 14, 11);
    // Glowing hanging Chochin lanterns under the Torii eaves!
    const sway = Math.round(Math.sin(game.time * 2.2 + sx * 0.02) * 1.5);
    [-26, 26].forEach((ox) => {
      if (isNight) {
        ctx.fillStyle = 'rgba(255, 168, 92, 0.25)';
        ctx.fillRect(sx + ox - 11 + sway, groundY - 102, 22, 24);
      }
      ctx.fillStyle = '#d93226';
      ctx.fillRect(sx + ox - 5 + sway, groundY - 100, 10, 15);
      ctx.fillStyle = '#ffbf66';
      ctx.fillRect(sx + ox - 3 + sway, groundY - 98, 6, 11);
      ctx.fillStyle = '#241416';
      ctx.fillRect(sx + ox - 4 + sway, groundY - 101, 8, 2);
      ctx.fillRect(sx + ox - 4 + sway, groundY - 85, 8, 2);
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

    // Bright spring-to-evening sky backdrop behind panorama (fills extra height on tall phones!)
    const skyGrad = ctx.createLinearGradient(0, 0, 0, h);
    if (progress <= 0.4) {
      skyGrad.addColorStop(0, '#8cc4e8');
      skyGrad.addColorStop(0.55, '#f6dfd4');
      skyGrad.addColorStop(1, '#e8d0b8');
    } else if (progress <= 0.72) {
      skyGrad.addColorStop(0, '#7c538c');
      skyGrad.addColorStop(0.55, '#eb9982');
      skyGrad.addColorStop(1, '#f5cfa4');
    } else {
      skyGrad.addColorStop(0, '#1e204a');
      skyGrad.addColorStop(0.6, '#47305c');
      skyGrad.addColorStop(1, '#3d2842');
    }
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, w, h);

    // 1. Authentic 16-bit Kyoto Sakura Street Panorama — full-height edge-to-edge horizon-aligned!
    if (kyotoBgReady && kyotoBgImg.naturalWidth > 0) {
      const scale = Math.max(h / kyotoBgImg.naturalHeight, 0.9);
      const tileW = Math.ceil(kyotoBgImg.naturalWidth * scale);
      const tileH = Math.ceil(kyotoBgImg.naturalHeight * scale);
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
          ctx.drawImage(kyotoBgImg, 0, 0, tileW, tileH);
        } else {
          ctx.drawImage(kyotoBgImg, dx, drawY, tileW, tileH);
        }
        ctx.restore();
      }

      // Soft top feather so panorama merges invisibly into upper sky on tall mobile screens
      if (drawY > 4) {
        const feather = ctx.createLinearGradient(0, drawY, 0, drawY + 48);
        feather.addColorStop(0, progress > 0.72 ? 'rgba(30, 32, 74, 0.9)' : 'rgba(246, 223, 212, 0.85)');
        feather.addColorStop(1, 'rgba(246, 223, 212, 0)');
        ctx.fillStyle = feather;
        ctx.fillRect(0, drawY, w, 48);
      }

      // Gentle Time-of-Day atmosphere (never dark/muddy so Kyoto architecture ALWAYS pops!)
      if (progress > 0.4 && progress <= 0.72) {
        const t = (progress - 0.4) / 0.32;
        const duskGrad = ctx.createLinearGradient(0, 0, 0, h);
        duskGrad.addColorStop(0, `rgba(148, 62, 110, ${(t * 0.24).toFixed(3)})`);
        duskGrad.addColorStop(0.6, `rgba(242, 134, 96, ${(t * 0.22).toFixed(3)})`);
        duskGrad.addColorStop(1, `rgba(255, 206, 152, ${(t * 0.12).toFixed(3)})`);
        ctx.fillStyle = duskGrad;
        ctx.fillRect(0, 0, w, h);
      } else if (progress > 0.72) {
        const t = Math.min(1, (progress - 0.72) / 0.22);
        const nightGrad = ctx.createLinearGradient(0, 0, 0, h);
        nightGrad.addColorStop(0, `rgba(22, 20, 58, ${(0.24 + t * 0.24).toFixed(3)})`);
        nightGrad.addColorStop(0.65, `rgba(42, 26, 66, ${(0.18 + t * 0.18).toFixed(3)})`);
        nightGrad.addColorStop(1, `rgba(34, 18, 46, ${(0.14 + t * 0.16).toFixed(3)})`);
        ctx.fillStyle = nightGrad;
        ctx.fillRect(0, 0, w, h);
      }
    }

    ctx.imageSmoothingEnabled = false;

    // 2. Continuously Falling 16-bit Pink Sakura Petals!
    petals.forEach((p) => {
      const px = ((p.x + Math.sin(game.time * 1.8 + p.phase) * 18 - game.player.worldX * 0.16) % (w + 40) + (w + 40)) % (w + 40) - 20;
      const py = ((p.y + game.time * p.vy) % (h + 20)) - 10;
      ctx.fillStyle = p.color;
      ctx.fillRect(Math.round(px), Math.round(py), p.size, Math.max(2, p.size - 2));
      ctx.fillRect(Math.round(px + 2), Math.round(py + 2), p.size - 1, Math.max(2, p.size - 2));
    });

    // 3. Evening Stars
    if (progress > 0.65) {
      const alpha = Math.min(1, (progress - 0.65) / 0.25);
      ctx.fillStyle = `rgba(255, 245, 210, ${alpha.toFixed(2)})`;
      for (let i = 0; i < 32; i += 1) {
        const sx = ((i * 143 - game.player.worldX * 0.04) % (w + 40) + (w + 40)) % (w + 40) - 20;
        const sy = 14 + ((i * 53) % Math.max(70, Math.floor(h * 0.36)));
        ctx.fillRect(Math.round(sx), Math.round(sy), 3, 3);
      }
    }

    // 4. Festive Japanese Hanabi Fireworks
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

    // 0. Lush Foreground Blooming Sakura Trees & Walk-Through Vermilion Torii Gates along the Kyoto street!
    const landmarkSpacing = 310;
    const firstLandmark = Math.floor((camX - 120) / landmarkSpacing);
    const lastLandmark = Math.ceil((camX + w + 120) / landmarkSpacing);
    for (let idx = firstLandmark; idx <= lastLandmark; idx += 1) {
      const lx = Math.round(idx * landmarkSpacing - camX);
      if (Math.abs(idx) % 2 === 0) {
        drawSakuraTree(ctx, lx, groundY, idx * 1.1);
      } else {
        drawMidTorii(ctx, lx, groundY, isNight);
      }
    }

    // Traditional Vermilion Wooden Shrine Fence Railings behind walkway
    ctx.fillStyle = isNight ? '#7a2520' : '#b83227';
    ctx.fillRect(0, groundY - 22, w, 4);
    ctx.fillRect(0, groundY - 12, w, 3);
    const fenceStep = 38;
    const fenceStart = Math.floor(camX / fenceStep) - 1;
    for (let i = 0; i < Math.ceil(w / fenceStep) + 3; i += 1) {
      const fx = Math.round((fenceStart + i) * fenceStep - camX);
      ctx.fillStyle = isNight ? '#5c1a17' : '#8f2219';
      ctx.fillRect(fx, groundY - 26, 6, 26);
      ctx.fillStyle = '#241416';
      ctx.fillRect(fx - 1, groundY - 28, 8, 3);
    }

    // 1. Ishidatami Japanese Cobblestone Shrine Walkway + Mossy Border + Stone & Chochin Lanterns
    ctx.fillStyle = isNight ? '#585366' : '#cfc7b8';
    ctx.fillRect(0, groundY, w, 20);
    ctx.fillStyle = isNight ? '#726c82' : '#e6dfd1';
    ctx.fillRect(0, groundY, w, 3);
    ctx.fillStyle = isNight ? '#3a4a3d' : '#588255';
    ctx.fillRect(0, groundY + 17, w, 4);
    ctx.fillStyle = isNight ? '#2b2433' : '#635852';
    ctx.fillRect(0, groundY + 21, w, h - groundY - 21);

    const tileW = 36;
    const startTile = Math.floor(camX / tileW) - 1;
    for (let i = 0; i < Math.ceil(w / tileW) + 3; i += 1) {
      const tIdx = startTile + i;
      const sx = Math.round(tIdx * tileW - camX);
      ctx.fillStyle = isNight ? '#3e3a4a' : '#9e9688';
      ctx.fillRect(sx, groundY + 2, 2, 14);
      ctx.fillRect(sx + 18, groundY + 8, 2, 8);
      if (Math.abs(tIdx) % 3 === 0) {
        ctx.fillStyle = '#f9b7cc';
        ctx.fillRect(sx + 8, groundY + 5, 4, 2);
        ctx.fillRect(sx + 24, groundY + 11, 3, 2);
      }
      if (Math.abs(tIdx) % 9 === 4) {
        ctx.fillStyle = '#47424a';
        ctx.fillRect(sx + 6, groundY - 40, 16, 40);
        ctx.fillStyle = isNight ? '#7c7685' : '#aba499';
        ctx.fillRect(sx + 8, groundY - 38, 12, 38);
        ctx.fillStyle = '#47424a';
        ctx.fillRect(sx + 2, groundY - 48, 24, 9);
        ctx.fillStyle = isNight ? '#ffdf6b' : '#ffeaa8';
        ctx.fillRect(sx + 10, groundY - 36, 8, 9);
        if (isNight) {
          ctx.fillStyle = 'rgba(255, 223, 107, 0.24)';
          ctx.fillRect(sx + 1, groundY - 42, 26, 22);
        }
      }
    }

    // 2. Kyoto NPCs & Maneki-Neko Shrine Cats
    game.npcsList.forEach((npc) => {
      const sx = Math.round(npc.u * stageStride - camX);
      if (sx < -50 || sx > w + 50) return;
      drawKyotoNpc(ctx, sx, groundY, npc);
    });

    // 3. Floating Glowing Sakura Blossom Coins
    game.sakuraCoins.forEach((coin) => {
      if (coin.collected) return;
      const sx = Math.round(coin.u * stageStride - camX);
      if (sx < -30 || sx > w + 30) return;
      const cy = Math.round(groundY - coin.height - Math.sin(game.time * 4.5 + coin.u * 4) * 4);
      ctx.fillStyle = 'rgba(249, 183, 204, 0.28)';
      ctx.fillRect(sx - 9, cy - 9, 18, 18);
      ctx.fillStyle = '#8c203f';
      ctx.fillRect(sx - 7, cy - 7, 14, 14);
      ctx.fillStyle = '#ff9ec0';
      ctx.fillRect(sx - 6, cy - 5, 12, 10);
      ctx.fillRect(sx - 4, cy - 7, 8, 14);
      ctx.fillStyle = '#fff5f9';
      ctx.fillRect(sx - 3, cy - 3, 6, 6);
      ctx.fillStyle = '#f5c856';
      ctx.fillRect(sx - 1, cy - 1, 3, 3);
    });

    // 4. Bab 10 Grand Vermilion Shinto Torii Gate + Shimenawa Rope + Partner Reunion!
    const finaleSx = Math.round((stageCount - 1) * stageStride - camX);
    if (finaleSx > -180 && finaleSx < w + 260) {
      const tx = finaleSx + 78;
      // Black stone bases + tall vermilion Torii pillars
      ctx.fillStyle = '#241416';
      ctx.fillRect(tx - 46, groundY - 14, 16, 14);
      ctx.fillRect(tx + 30, groundY - 14, 16, 14);
      ctx.fillStyle = '#c9382b';
      ctx.fillRect(tx - 44, groundY - 94, 12, 82);
      ctx.fillRect(tx + 32, groundY - 94, 12, 82);
      ctx.fillStyle = '#e85546';
      ctx.fillRect(tx - 42, groundY - 92, 4, 78);
      ctx.fillRect(tx + 34, groundY - 92, 4, 78);
      // Lower tie beam (Nuki) & Upper curved lintel (Kasagi)
      ctx.fillStyle = '#c9382b';
      ctx.fillRect(tx - 54, groundY - 82, 108, 9);
      ctx.fillRect(tx - 60, groundY - 98, 120, 10);
      ctx.fillStyle = '#241416';
      ctx.fillRect(tx - 62, groundY - 102, 124, 6);
      // Gold plaque in center + Shimenawa sacred rope + white Shide paper streamers
      ctx.fillStyle = '#f5c856';
      ctx.fillRect(tx - 7, groundY - 91, 14, 12);
      ctx.fillStyle = '#d4a650';
      ctx.fillRect(tx - 32, groundY - 72, 64, 5);
      for (let sxOff = -24; sxOff <= 20; sxOff += 14) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(tx + sxOff, groundY - 67, 4, 9);
        ctx.fillRect(tx + sxOff + 2, groundY - 62, 4, 6);
      }

      // Partner NPC + Maneki-Neko celebrating!
      const partnerIsBride = game.player.character === 'groom';
      const hop = game.cleared ? Math.abs(Math.sin(game.time * 7)) * 10 : Math.abs(Math.sin(game.time * 2.2)) * 3;
      drawKimonoCharacter(ctx, finaleSx + 36, groundY - hop, partnerIsBride, 0, -1);
      drawShrineCat(ctx, tx + 58, groundY, game.cleared ? Math.abs(Math.sin(game.time * 6)) * 5 : 0);

      if (game.cleared) {
        const hy = groundY - 68 - Math.sin(game.time * 5) * 5;
        ctx.fillStyle = '#ff6b9d';
        ctx.fillRect(Math.round(finaleSx + 14), Math.round(hy), 12, 8);
        ctx.fillRect(Math.round(finaleSx + 17), Math.round(hy + 8), 6, 3);
      }
    }

    // 5. Playable Kimono Character
    const shadowScale = Math.max(0.45, 1 - game.player.y / 140);
    ctx.fillStyle = 'rgba(36, 15, 17, 0.28)';
    ctx.fillRect(Math.round(playerScreenX - 13 * shadowScale), groundY - 2, Math.round(26 * shadowScale), 5);
    drawKimonoCharacter(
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
      ctx.fillStyle = '#240f11';
      ctx.fillText(pop.text, Math.round(pop.x + 1), Math.round(pop.y + 1));
      ctx.fillStyle = '#f5c856';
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

      game.sakuraCoins.forEach((coin) => {
        if (coin.collected) return;
        const cx = coin.u * stageStride;
        if (Math.abs(cx - game.player.worldX) < 26 && Math.abs(coin.height - (game.player.y + 22)) < 34) {
          coin.collected = true;
          sfx.sakura();
          addSakura(playerScreenX, groundY - coin.height - 16);
          spawnParticles(playerScreenX, groundY - coin.height, '#ff9ec0', 6);
        }
      });

      game.npcsList.forEach((npc) => {
        if (npc.bounce > 0) npc.bounce = Math.max(0, npc.bounce - 70 * dt);
        const nx = npc.u * stageStride;
        if (!npc.talked && game.player.vy > 0 && Math.abs(nx - game.player.worldX) < 42 && game.player.y > 10) {
          npc.talked = true;
          npc.bounce = 12;
          sfx.talk();
          addScore(250, playerScreenX, groundY - 64, '+250 ✿');
          spawnParticles(playerScreenX, groundY - 46, '#f9b7cc', 8);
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
    document.body.classList.remove('jp-locked');
    game.started = true;
    setMusicState(true);
    sfx.start();
    updateStageSizing();
    showToast('Tahan ▶ atau tekan → untuk menyusuri jalanan sakura Kyoto!', 3200);
  }

  openBtn?.addEventListener('click', openInvitation);
  window.addEventListener('resize', updateStageSizing);
  updateStageSizing();
  navLinks[0]?.classList.add('is-current');
  requestAnimationFrame(tick);
})();
