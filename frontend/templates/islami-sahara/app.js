(() => {
  const TEMPLATE_SLUG = 'islami-sahara';
  const STORAGE_KEY = `orvia_rsvp_${TEMPLATE_SLUG}`;
  const params = new URLSearchParams(location.search);
  const isEditMode = params.get('edit') === '1';

  const cover = document.querySelector('#ss-cover');
  const openBtn = document.querySelector('#open-invitation');
  const toastEl = document.querySelector('#ss-toast');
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

  // Personalize guest name from ?to= / ?guest= / ?nama=
  const rawGuest = (params.get('to') || params.get('guest') || params.get('nama') || '').trim();
  if (rawGuest) {
    document.querySelectorAll('[data-guest-name]').forEach((el) => {
      el.textContent = rawGuest;
    });
    const guestInput = document.querySelector('#ss-guest-input');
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
    document.body.classList.remove('ss-locked');
    tryPlayMusic();
  }

  if (isEditMode) {
    cover?.classList.add('is-opened');
    document.body.classList.remove('ss-locked');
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

  // Lightweight cultural particles
  const particleLayer = document.querySelector('#ss-particles');
  if (particleLayer && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const count = 14;
    for (let i = 0; i < count; i += 1) {
      const el = document.createElement('span');
      el.className = `ss-particle${i % 2 === 0 ? ' is-alt' : ''}`;
      el.style.left = `${(i * 6.3 + (i % 3) * 2.1) % 96}%`;
      el.style.setProperty('--size', `${6 + (i % 5) * 2}px`);
      el.style.setProperty('--dur', `${11 + (i % 6) * 2.2}s`);
      el.style.setProperty('--delay', `${-(i * 1.4)}s`);
      el.style.setProperty('--drift', `${(i % 2 === 0 ? 1 : -1) * (16 + (i % 4) * 14)}px`);
      particleLayer.appendChild(el);
    }
  }

  // Live Wedding Countdown
  const cdWrap = document.querySelector('[data-countdown-date]');
  if (cdWrap) {
    const targetTime = new Date(cdWrap.dataset.countdownDate).getTime();
    const updateCountdown = () => {
      const diff = Math.max(0, targetTime - Date.now());
      const days = Math.floor(diff / 86400000);
      const hours = Math.floor((diff % 86400000) / 3600000);
      const mins = Math.floor((diff % 3600000) / 60000);
      const secs = Math.floor((diff % 60000) / 1000);
      const set = (id, val) => {
        const el = document.querySelector(id);
        if (el) el.textContent = String(val).padStart(2, '0');
      };
      set('#cd-days', days);
      set('#cd-hours', hours);
      set('#cd-mins', mins);
      set('#cd-secs', secs);
    };
    updateCountdown();
    setInterval(updateCountdown, 1000);
  }

  // Scroll reveal
  const reveals = [...document.querySelectorAll('.ss-reveal')];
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

  // Copy bank account number
  document.querySelectorAll('[data-copy-account]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const code = btn.closest('.ss-gift-card')?.querySelector('[data-copy-target]')?.textContent?.replace(/\s+/g, '') || '';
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

  // Syari Art Card Preview Lightbox
  const lightbox = document.querySelector('#ss-lightbox');
  const lightboxBody = document.querySelector('#ss-lightbox-body');
  const lightboxClose = document.querySelector('#ss-lightbox-close');
  if (!isEditMode && lightbox && lightboxBody) {
    document.querySelectorAll('img.lightbox').forEach((img) => {
      img.addEventListener('click', () => {
        if (!lightbox) return;
        let imgEl = lightbox.querySelector('#ss-lightbox-img-photo');
        if (!imgEl) {
          imgEl = document.createElement('img');
          imgEl.id = 'ss-lightbox-img-photo';
          imgEl.style.cssText = 'max-width:92vw;max-height:82vh;border-radius:14px;display:block;margin:0 auto;';
          lightbox.appendChild(imgEl);
        }
        const artBody = lightbox.querySelector('#ss-lightbox-content, .ss-lightbox-body');
        if (artBody) artBody.style.display = 'none';
        imgEl.style.display = 'block';
        imgEl.src = img.src;
        lightbox.showModal();
      });
    });
    document.querySelectorAll('.ss-art-card').forEach((card) => {
      card.addEventListener('click', () => {
        lightboxBody.innerHTML = card.innerHTML;
        lightbox.showModal();
      });
    });
    lightboxClose?.addEventListener('click', () => lightbox.close());
    lightbox.addEventListener('click', (e) => {
      if (e.target === lightbox) lightbox.close();
    });
  }

  // RSVP & Guestbook (Orvia Public API + localStorage fallback)
  const rsvpForm = document.querySelector('#ss-rsvp-form');
  const rsvpList = document.querySelector('#ss-rsvp-list');
  const rsvpSummary = document.querySelector('#ss-rsvp-summary');
  const seedWishes = [{"guest_name": "Ustadz Hasan & Keluarga", "attendance": "hadir", "guest_count": 2, "message": "Barakallahu lakuma Umar & Hafshah. MasyaAllah teduh sekali konsep syari tanpa foto."}, {"guest_name": "Aisyah Nurul", "attendance": "hadir", "guest_count": 1, "message": "Semoga menjadi keluarga sakinah mawaddah warahmah hingga jannah-Nya. Aamiin."}];

  const publicSlug = (params.get('publicSlug') || params.get('slug') || window.__ORVIA_PUBLIC_SLUG__ || '').trim().toLowerCase();
  const apiBase = publicSlug ? `${location.protocol}//${location.hostname === 'localhost' || location.hostname === '127.0.0.1' ? `${location.hostname}:4000` : location.host}/api/public/invitations/${encodeURIComponent(publicSlug)}/rsvps` : '';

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
      rsvpList.innerHTML = '<p class="ss-muted">Belum ada ucapan. Jadilah yang pertama mengirim doa restu!</p>';
      return;
    }
    rsvpList.innerHTML = list.map((item) => {
      const att = ['hadir', 'ragu', 'tidak_hadir'].includes(item.attendance) ? item.attendance : 'hadir';
      const pax = att === 'hadir' && item.guest_count ? ` (${Number(item.guest_count)} orang)` : '';
      return `<article class="ss-wish-item">
        <div class="ss-wish-head">
          <strong>${escapeHtml(item.guest_name)}</strong>
          <span class="ss-wish-badge is-${att}">${attendanceLabel[att]}${escapeHtml(pax)}</span>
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

    const payload = { guestName, attendance, guestCount, message };
    let savedEntry = {
      guest_name: guestName,
      attendance,
      guest_count: guestCount,
      message,
      created_at: new Date().toISOString()
    };

    if (apiBase && !isEditMode) {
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
    showToast('Terima kasih! Ucapan & RSVP Anda tersimpan.');
  });
})();
