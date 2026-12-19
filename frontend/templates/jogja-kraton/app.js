(() => {
  const params = new URLSearchParams(location.search);
  const isEditMode = params.get('edit') === '1';
  const publicSlug = (params.get('publicSlug') || params.get('slug') || '').trim();
  const cover = document.querySelector('#jk-cover');
  const openBtn = document.querySelector('#open-invitation');
  const toastEl = document.querySelector('#jk-toast');
  const audio = document.querySelector('#jk-bgm');
  const musicBtn = document.querySelector('#jk-music-btn');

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

  musicBtn?.addEventListener('click', () => {
    if (!audio) return;
    if (audio.paused) audio.play().then(() => setMusicState(true)).catch(() => {});
    else { audio.pause(); setMusicState(false); }
  });

  const guestTo = (params.get('to') || params.get('guest') || params.get('nama') || '').trim();
  if (guestTo) {
    document.querySelectorAll('#guestNameSlot, [data-guest-name]').forEach((el) => { el.textContent = guestTo; });
    const rsvpName = document.querySelector('#jk-rsvp-name');
    if (rsvpName && !rsvpName.value) rsvpName.value = guestTo;
  }

  function openInvitation() {
    cover?.classList.add('is-opened');
    document.body.classList.remove('jk-locked');
    if (!isEditMode && audio && audio.paused) audio.play().then(() => setMusicState(true)).catch(() => {});
  }

  if (isEditMode) openInvitation();
  else openBtn?.addEventListener('click', openInvitation);

  const melatiLayer = document.querySelector('#jk-melati');
  if (melatiLayer && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    for (let i = 0; i < 18; i += 1) {
      const p = document.createElement('span');
      p.className = `jk-petal${i % 3 === 0 ? ' is-gold' : ''}`;
      p.style.left = `${(i * 5.9 + (i % 3) * 2.3) % 97}%`;
      p.style.setProperty('--size', `${8 + (i % 4) * 2}px`);
      p.style.setProperty('--dur', `${10.5 + (i % 6) * 2}s`);
      p.style.setProperty('--delay', `${-(i * 1.35)}s`);
      p.style.setProperty('--drift', `${(i % 2 === 0 ? 1 : -1) * (18 + (i % 4) * 12)}px`);
      melatiLayer.appendChild(p);
    }
  }

  const cdWrap = document.querySelector('[data-countdown-date]');
  if (cdWrap) {
    const targetTime = new Date(cdWrap.dataset.countdownDate).getTime();
    const tick = () => {
      const diff = Math.max(0, targetTime - Date.now());
      const set = (id, v) => { const el = document.querySelector(id); if (el) el.textContent = String(v).padStart(2, '0'); };
      set('#cd-days', Math.floor(diff / 86400000));
      set('#cd-hours', Math.floor((diff % 86400000) / 3600000));
      set('#cd-mins', Math.floor((diff % 3600000) / 60000));
      set('#cd-secs', Math.floor((diff % 60000) / 1000));
    };
    tick();
    setInterval(tick, 1000);
  }

  const reveals = [...document.querySelectorAll('.jk-reveal')];
  if ('IntersectionObserver' in window && !isEditMode) {
    const io = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) { entry.target.classList.add('is-visible'); io.unobserve(entry.target); }
      });
    }, { threshold: 0.12 });
    reveals.forEach((el) => io.observe(el));
  } else {
    reveals.forEach((el) => el.classList.add('is-visible'));
  }

  document.querySelectorAll('[data-copy-account]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const code = btn.closest('.jk-gift-card')?.querySelector('[data-copy-target]')?.textContent?.replace(/\s+/g, '') || '';
      if (!code) return;
      try { await navigator.clipboard.writeText(code); } catch {
        const ta = document.createElement('textarea'); ta.value = code; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
      }
      showToast(`Nomor rekening ${code} disalin!`);
    });
  });

  const lightbox = document.querySelector('#jk-lightbox');
  const lightboxImg = document.querySelector('#jk-lightbox-img');
  const lightboxClose = document.querySelector('#jk-lightbox-close');
  if (!isEditMode && lightbox && lightboxImg) {
    document.querySelectorAll('img.lightbox').forEach((img) => {
      img.addEventListener('click', () => { lightboxImg.src = img.src; lightbox.showModal(); });
    });
    lightboxClose?.addEventListener('click', () => lightbox.close());
    lightbox.addEventListener('click', (e) => { if (e.target === lightbox) lightbox.close(); });
  }

  const storageKey = 'orvia_wishes_jogja-kraton';
  const rsvpForm = document.querySelector('#jk-rsvp-form');
  const wishesList = document.querySelector('#jk-wishes-list');
  const labels = { hadir: 'Hadir', ragu: 'Ragu', tidak_hadir: 'Tidak Hadir' };
  const seedWishes = [
    { guestName: 'Keluarga Budi Santoso', attendance: 'hadir', message: 'Sugeng mangayubagya! Semoga Dimas dan Sekar menjadi keluarga sakinah mawaddah warahmah.' }
  ];

  const loadWishes = () => {
    try {
      const parsed = JSON.parse(localStorage.getItem(storageKey) || '[]');
      return Array.isArray(parsed) && parsed.length ? parsed : seedWishes;
    } catch { return seedWishes; }
  };

  const renderWishes = (items) => {
    if (!wishesList) return;
    wishesList.innerHTML = '';
    items.forEach((item) => {
      const card = document.createElement('div'); card.className = 'jk-wish-item';
      const head = document.createElement('div'); head.className = 'jk-wish-head';
      const nameEl = document.createElement('strong'); nameEl.textContent = item.guestName || item.guest_name || 'Tamu';
      const badge = document.createElement('span'); badge.className = 'jk-wish-badge'; badge.textContent = labels[item.attendance] || item.attendance || 'Hadir';
      head.append(nameEl, badge);
      const msg = document.createElement('p'); msg.textContent = item.message || 'Ndherek mangayubagya, semoga langgeng dan berkah.';
      card.append(head, msg);
      wishesList.appendChild(card);
    });
  };

  renderWishes(loadWishes());

  rsvpForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const guestName = document.querySelector('#jk-rsvp-name')?.value?.trim() || '';
    const attendance = document.querySelector('#jk-rsvp-att')?.value || 'hadir';
    const guestCount = Number(document.querySelector('#jk-rsvp-pax')?.value || 1);
    const message = document.querySelector('#jk-rsvp-msg')?.value?.trim() || '';
    if (!guestName) { showToast('Mohon isi nama Anda terlebih dahulu.'); return; }
    const next = [{ guestName, attendance, guestCount, message, createdAt: new Date().toISOString() }, ...loadWishes()].slice(0, 50);
    try { localStorage.setItem(storageKey, JSON.stringify(next)); } catch { /* ignore */ }
    renderWishes(next);
    if (publicSlug) {
      try {
        await fetch(`${location.protocol}//${location.hostname}:4000/api/public/invitations/${encodeURIComponent(publicSlug)}/rsvps`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ guestName, attendance, guestCount, message })
        });
      } catch { /* fallback local only */ }
    }
    rsvpForm.reset();
    if (guestTo) { const el = document.querySelector('#jk-rsvp-name'); if (el) el.value = guestTo; }
    showToast('Matur nuwun! Konfirmasi & ucapan Anda tersimpan.');
  });
})();
