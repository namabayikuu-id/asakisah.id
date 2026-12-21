(() => {
  const TEMPLATE_SLUG = 'birthday-kids-safari';
  const STORAGE_KEY = `orvia_rsvp_${TEMPLATE_SLUG}`;
  const params = new URLSearchParams(location.search);
  const isEditMode = params.get('edit') === '1';

  const cover = document.querySelector('#bks-cover');
  const openBtn = document.querySelector('#open-invitation');
  const toastEl = document.querySelector('#bks-toast');
  const audioEl = document.querySelector('#bg-music');
  const musicBtn = document.querySelector('#music-toggle');

  function escapeHtml(value) {
    return String(value || '').replace(/[&<>'"]/g, (ch) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      "'": '&#39;',
      '"': '&quot;'
    })[ch]);
  }

  function showToast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add('is-show');
    clearTimeout(toastEl._timer);
    toastEl._timer = setTimeout(() => toastEl.classList.remove('is-show'), 2500);
  }

  const particlesWrap = document.querySelector('#bks-particles');
  if (particlesWrap && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    for (let i = 0; i < 10; i += 1) {
      const piece = document.createElement('span');
      piece.className = i % 2 === 0 ? 'bks-confetti' : 'bks-confetti is-green';
      piece.style.left = `${(i * 10 + 4) % 95}%`;
      piece.style.animationDelay = `${(i * 1.0).toFixed(1)}s`;
      piece.style.animationDuration = `${9 + (i % 4) * 1.6}s`;
      particlesWrap.appendChild(piece);
    }
  }

  const rawGuest = (params.get('to') || params.get('guest') || params.get('nama') || '').trim();
  if (rawGuest) {
    document.querySelectorAll('[data-guest-name]').forEach((el) => { el.textContent = rawGuest; });
    const guestInput = document.querySelector('#bks-guest-input');
    if (guestInput && !guestInput.value) guestInput.value = rawGuest;
  }

  function setMusicState(isPlaying) {
    if (!musicBtn) return;
    musicBtn.classList.toggle('is-playing', isPlaying);
    musicBtn.setAttribute('aria-pressed', String(isPlaying));
  }

  async function tryPlayMusic() {
    if (!audioEl || isEditMode) return;
    try {
      await audioEl.play();
      setMusicState(true);
    } catch {
      setMusicState(false);
    }
  }

  function openInvitation() {
    cover?.classList.add('is-opened');
    document.body.classList.remove('bks-locked');
    tryPlayMusic();
  }

  if (isEditMode) {
    cover?.classList.add('is-opened');
    document.body.classList.remove('bks-locked');
  } else {
    openBtn?.addEventListener('click', openInvitation);
  }

  musicBtn?.addEventListener('click', async () => {
    if (!audioEl) return;
    if (audioEl.paused) {
      try {
        await audioEl.play();
        setMusicState(true);
      } catch {
        showToast('Musik siap diputar setelah interaksi halaman.');
      }
    } else {
      audioEl.pause();
      setMusicState(false);
    }
  });

  const cdWrap = document.querySelector('[data-countdown-date]');
  if (cdWrap) {
    const targetTime = new Date(cdWrap.dataset.countdownDate).getTime();
    const updateCountdown = () => {
      const diff = Math.max(0, targetTime - Date.now());
      const set = (id, val) => {
        const el = document.querySelector(id);
        if (el) el.textContent = String(val).padStart(2, '0');
      };
      set('#cd-days', Math.floor(diff / 86400000));
      set('#cd-hours', Math.floor((diff % 86400000) / 3600000));
      set('#cd-mins', Math.floor((diff % 3600000) / 60000));
      set('#cd-secs', Math.floor((diff % 60000) / 1000));
    };
    updateCountdown();
    setInterval(updateCountdown, 1000);
  }

  const reveals = [...document.querySelectorAll('.bks-reveal')];
  if ('IntersectionObserver' in window && !isEditMode) {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          io.unobserve(entry.target);
        }
      });
    }, { threshold: 0.1 });
    reveals.forEach((el) => io.observe(el));
  } else {
    reveals.forEach((el) => el.classList.add('is-visible'));
  }

  document.querySelectorAll('[data-copy-account]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const code = btn.closest('.bks-gift-card')?.querySelector('[data-copy-target]')?.textContent?.replace(/\s+/g, '') || '';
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
      showToast(`Nomor rekening ${code} disalin!`);
    });
  });

  const lightbox = document.querySelector('#bks-lightbox');
  const lightboxImg = document.querySelector('#bks-lightbox-img');
  const lightboxClose = document.querySelector('#bks-lightbox-close');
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

  const rsvpForm = document.querySelector('#bks-rsvp-form');
  const rsvpList = document.querySelector('#bks-rsvp-list');
  const rsvpSummary = document.querySelector('#bks-rsvp-summary');
  const seedWishes = [
    { guest_name: 'Mama Kenzo & Adik', attendance: 'hadir', guest_count: 2, message: 'Selamat ulang tahun ke-5 Arkan! Kenzo sudah tidak sabar main treasure hunt!' },
    { guest_name: 'Om Adi & Tante Lina', attendance: 'hadir', guest_count: 3, message: 'Semoga Arkan jadi anak sehat, pintar, dan pemberani!' }
  ];

  const publicSlug = (params.get('publicSlug') || params.get('slug') || window.__ORVIA_PUBLIC_SLUG__ || '').trim().toLowerCase();
  const apiBase = publicSlug ? `${location.protocol}//${location.hostname === 'localhost' || location.hostname === '127.0.0.1' ? `${location.hostname}:4000` : location.host}/api/public/invitations/${encodeURIComponent(publicSlug)}/rsvps` : '';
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
      rsvpList.innerHTML = '<p class="bks-muted">Belum ada ucapan. Yuk tulis ucapan seru!</p>';
      return;
    }
    rsvpList.innerHTML = list.map((item) => {
      const att = ['hadir', 'ragu', 'tidak_hadir'].includes(item.attendance) ? item.attendance : 'hadir';
      const pax = att === 'hadir' && item.guest_count ? ` (${Number(item.guest_count)} orang)` : '';
      return `<article class="bks-wish-item">
        <div class="bks-wish-head">
          <strong>${escapeHtml(item.guest_name)}</strong>
          <span class="bks-wish-badge is-${att}">${attendanceLabel[att]}${escapeHtml(pax)}</span>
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
    let savedEntry = { guest_name: guestName, attendance, guest_count: guestCount, message, created_at: new Date().toISOString() };
    if (apiBase && !isEditMode) {
      try {
        const res = await fetch(apiBase, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ guestName, attendance, guestCount, message })
        });
        if (res.ok) {
          const data = await res.json();
          if (data?.rsvp) savedEntry = data.rsvp;
        }
      } catch {}
    }
    wishes = [savedEntry, ...wishes];
    saveLocalWishes(wishes);
    renderWishes(wishes);
    rsvpForm.message.value = '';
    showToast('Hore! Ucapan & RSVP sudah tersimpan.');
  });
})();
