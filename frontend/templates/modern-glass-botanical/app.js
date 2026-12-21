(() => {
  const TEMPLATE_SLUG = 'modern-glass-botanical';
  const STORAGE_KEY = `orvia_rsvp_${TEMPLATE_SLUG}`;
  const params = new URLSearchParams(location.search);
  const isEditMode = params.get('edit') === '1';

  const cover = document.querySelector('#mgb-cover');
  const openBtn = document.querySelector('#open-invitation');
  const toastEl = document.querySelector('#mgb-toast');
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

  // Ambient soft dew bokeh
  const particlesWrap = document.querySelector('#mgb-particles');
  if (particlesWrap && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    for (let i = 0; i < 12; i += 1) {
      const dot = document.createElement('span');
      dot.className = 'mgb-petal';
      const size = 10 + (i % 4) * 14;
      dot.style.width = `${size}px`;
      dot.style.height = `${size}px`;
      dot.style.left = `${(i * 9 + 4) % 96}%`;
      dot.style.top = `${(i * 13 + 7) % 92}%`;
      dot.style.animationDelay = `${(i * 0.7).toFixed(1)}s`;
      dot.style.animationDuration = `${8 + (i % 5) * 1.6}s`;
      particlesWrap.appendChild(dot);
    }
  }

  const rawGuest = (params.get('to') || params.get('guest') || params.get('nama') || '').trim();
  if (rawGuest) {
    document.querySelectorAll('[data-guest-name]').forEach((el) => { el.textContent = rawGuest; });
    const guestInput = document.querySelector('#mgb-guest-input');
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
    document.body.classList.remove('mgb-locked');
    tryPlayMusic();
  }

  if (isEditMode) {
    cover?.classList.add('is-opened');
    document.body.classList.remove('mgb-locked');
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

  const reveals = [...document.querySelectorAll('.mgb-reveal')];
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
      const code = btn.closest('.mgb-gift-card')?.querySelector('[data-copy-target]')?.textContent?.replace(/\s+/g, '') || '';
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

  const lightbox = document.querySelector('#mgb-lightbox');
  const lightboxImg = document.querySelector('#mgb-lightbox-img');
  const lightboxClose = document.querySelector('#mgb-lightbox-close');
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

  const rsvpForm = document.querySelector('#mgb-rsvp-form');
  const rsvpList = document.querySelector('#mgb-rsvp-list');
  const rsvpSummary = document.querySelector('#mgb-rsvp-summary');
  const seedWishes = [
    { guest_name: 'Fikri & Clarissa', attendance: 'hadir', guest_count: 2, message: 'Tampilan kaca dan nuansa botaninya sejuk sekali. Selamat berbahagia Raka & Alisa!' },
    { guest_name: 'Ibu Maya Puspita', attendance: 'hadir', guest_count: 2, message: 'Semoga selalu diliputi keberkahan, ketenteraman, dan kebahagiaan sampai akhir hayat.' }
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
      rsvpList.innerHTML = '<p class="mgb-muted">Belum ada ucapan. Jadilah yang pertama mengirim doa restu!</p>';
      return;
    }
    rsvpList.innerHTML = list.map((item) => {
      const att = ['hadir', 'ragu', 'tidak_hadir'].includes(item.attendance) ? item.attendance : 'hadir';
      const pax = att === 'hadir' && item.guest_count ? ` (${Number(item.guest_count)} orang)` : '';
      return `<article class="mgb-wish-item">
        <div class="mgb-wish-head">
          <strong>${escapeHtml(item.guest_name)}</strong>
          <span class="mgb-wish-badge is-${att}">${attendanceLabel[att]}${escapeHtml(pax)}</span>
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
      showToast('Mohon isi nama lengkap dan ucapan terlebih dahulu.');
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
    showToast('Terima kasih! Ucapan & RSVP Anda tersimpan.');
  });
})();
