(() => {
  const params = new URLSearchParams(location.search);
  const isEditMode = params.get('edit') === '1';
  const publicSlug = (params.get('publicSlug') || params.get('slug') || '').trim();
  const cover = document.querySelector('#bu-cover');
  const openBtn = document.querySelector('#open-invitation');
  const toastEl = document.querySelector('#bu-toast');
  const audio = document.querySelector('#bu-bgm');
  const musicBtn = document.querySelector('#bu-music-btn');

  function showToast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add('is-show');
    clearTimeout(toastEl._timer);
    toastEl._timer = setTimeout(() => toastEl.classList.remove('is-show'), 2500);
  }

  function setMusicState(playing) {
    if (!musicBtn) return;
    musicBtn.classList.toggle('is-playing', playing);
    musicBtn.setAttribute('aria-pressed', playing ? 'true' : 'false');
    musicBtn.textContent = playing ? '♫' : '♪';
  }

  function toggleMusic() {
    if (!audio) return;
    if (audio.paused) {
      audio.play().then(() => setMusicState(true)).catch(() => {});
    } else {
      audio.pause();
      setMusicState(false);
    }
  }

  musicBtn?.addEventListener('click', toggleMusic);

  const guestTo = (params.get('to') || params.get('guest') || params.get('nama') || '').trim();
  if (guestTo) {
    document.querySelectorAll('#guestNameSlot, [data-guest-name]').forEach((el) => {
      el.textContent = guestTo;
    });
    const rsvpName = document.querySelector('#bu-rsvp-name');
    if (rsvpName && !rsvpName.value) rsvpName.value = guestTo;
  }

  function openInvitation() {
    cover?.classList.add('is-opened');
    document.body.classList.remove('bu-locked');
    if (!isEditMode && audio && audio.paused) {
      audio.play().then(() => setMusicState(true)).catch(() => {});
    }
  }

  if (isEditMode) {
    openInvitation();
  } else {
    openBtn?.addEventListener('click', openInvitation);
  }

  // Spawn floating Ulos threads & gold Gorga sparks
  const threadLayer = document.querySelector('#bu-threads');
  if (threadLayer && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    for (let i = 0; i < 18; i += 1) {
      const p = document.createElement('span');
      p.className = `bu-thread${i % 2 === 0 ? ' is-ulos' : ''}`;
      p.style.left = `${(i * 6.1 + (i % 3) * 2.2) % 97}%`;
      p.style.setProperty('--size', `${6 + (i % 4) * 2}px`);
      p.style.setProperty('--dur', `${10 + (i % 6) * 2.2}s`);
      p.style.setProperty('--delay', `${-(i * 1.4)}s`);
      p.style.setProperty('--drift', `${(i % 2 === 0 ? 1 : -1) * (18 + (i % 4) * 12)}px`);
      threadLayer.appendChild(p);
    }
  }

  // Real-time countdown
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

  // Scroll reveal
  const reveals = [...document.querySelectorAll('.bu-reveal')];
  if ('IntersectionObserver' in window && !isEditMode) {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          io.unobserve(entry.target);
        }
      });
    }, { threshold: 0.12 });
    reveals.forEach((el) => io.observe(el));
  } else {
    reveals.forEach((el) => el.classList.add('is-visible'));
  }

  // Copy bank account
  document.querySelectorAll('[data-copy-account]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const code = btn.closest('.bu-gift-card')?.querySelector('[data-copy-target]')?.textContent?.replace(/\s+/g, '') || '';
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

  // Gallery Lightbox
  const lightbox = document.querySelector('#bu-lightbox');
  const lightboxImg = document.querySelector('#bu-lightbox-img');
  const lightboxClose = document.querySelector('#bu-lightbox-close');
  if (!isEditMode && lightbox && lightboxImg) {
    document.querySelectorAll('img.lightbox').forEach((img) => {
      img.addEventListener('click', () => {
        lightboxImg.src = img.src;
        lightbox.showModal();
      });
    });
    lightboxClose?.addEventListener('click', () => lightbox.close());
    lightbox.addEventListener('click', (e) => {
      if (e.target === lightbox) lightbox.close();
    });
  }

  // RSVP & Guestbook (localStorage fallback + Orvia public API compatible)
  const storageKey = 'orvia_wishes_batak-ulos';
  const rsvpForm = document.querySelector('#bu-rsvp-form');
  const wishesList = document.querySelector('#bu-wishes-list');
  const labels = { hadir: 'Hadir', ragu: 'Ragu', tidak_hadir: 'Tidak Hadir' };
  const seedWishes = [
    { guestName: 'Keluarga Besar Sirait', attendance: 'hadir', message: 'Horas! Semoga Tuhan memberkati pernikahan Togar dan Tiara hingga akhir hayat.' }
  ];

  function loadLocalWishes() {
    try {
      const parsed = JSON.parse(localStorage.getItem(storageKey) || '[]');
      return Array.isArray(parsed) && parsed.length ? parsed : seedWishes;
    } catch {
      return seedWishes;
    }
  }

  function renderWishes(items) {
    if (!wishesList) return;
    wishesList.innerHTML = '';
    items.forEach((item) => {
      const card = document.createElement('div');
      card.className = 'bu-wish-item';
      const head = document.createElement('div');
      head.className = 'bu-wish-head';
      const nameEl = document.createElement('strong');
      nameEl.textContent = item.guestName || item.guest_name || 'Tamu';
      const badge = document.createElement('span');
      badge.className = 'bu-wish-badge';
      badge.textContent = labels[item.attendance] || item.attendance || 'Hadir';
      head.append(nameEl, badge);
      const msg = document.createElement('p');
      msg.textContent = item.message || 'Turut berbahagia dan mendoakan yang terbaik.';
      card.append(head, msg);
      wishesList.appendChild(card);
    });
  }

  renderWishes(loadLocalWishes());

  rsvpForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const guestName = document.querySelector('#bu-rsvp-name')?.value?.trim() || '';
    const attendance = document.querySelector('#bu-rsvp-att')?.value || 'hadir';
    const guestCount = Number(document.querySelector('#bu-rsvp-pax')?.value || 1);
    const message = document.querySelector('#bu-rsvp-msg')?.value?.trim() || '';
    if (!guestName) {
      showToast('Mohon isi nama Anda terlebih dahulu.');
      return;
    }
    const entry = { guestName, attendance, guestCount, message, createdAt: new Date().toISOString() };
    const next = [entry, ...loadLocalWishes()].slice(0, 50);
    try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* ignore */ }
    renderWishes(next);

    if (publicSlug) {
      try {
        await fetch(`${location.protocol}//${location.hostname}:4000/api/public/invitations/${encodeURIComponent(publicSlug)}/rsvps`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ guestName, attendance, guestCount, message })
        });
      } catch { /* fallback local only */ }
    }
    rsvpForm.reset();
    if (guestTo) {
      const rsvpName = document.querySelector('#bu-rsvp-name');
      if (rsvpName) rsvpName.value = guestTo;
    }
    showToast('Mauliate! Konfirmasi & ucapan Anda telah tersimpan.');
  });
})();
