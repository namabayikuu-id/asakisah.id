(() => {
  const params = new URLSearchParams(location.search);
  const isEditMode = params.get('edit') === '1';
  const cover = document.querySelector('#cn-cover');
  const openBtn = document.querySelector('#open-invitation');
  const toastEl = document.querySelector('#cn-toast');

  function showToast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add('is-show');
    clearTimeout(toastEl._timer);
    toastEl._timer = setTimeout(() => toastEl.classList.remove('is-show'), 2400);
  }

  // Personalize cover guest name when ?to=... is passed
  const guestTo = (params.get('to') || '').trim();
  const guestSlot = document.querySelector('#guestNameSlot');
  if (guestTo && guestSlot) {
    guestSlot.textContent = guestTo;
  }

  // Open cover gate immediately in Design Studio edit mode
  function openInvitation() {
    cover?.classList.add('is-opened');
    document.body.classList.remove('cn-locked');
  }

  if (isEditMode) {
    openInvitation();
  } else {
    openBtn?.addEventListener('click', openInvitation);
  }

  // Spawn lightweight falling plum blossom petals & gold dust
  const petalLayer = document.querySelector('#cn-petals');
  if (petalLayer && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const count = 18;
    for (let i = 0; i < count; i += 1) {
      const p = document.createElement('span');
      p.className = `cn-petal${i % 3 === 0 ? ' is-gold' : ''}`;
      p.style.left = `${(i * 5.7 + (i % 4) * 2.1) % 98}%`;
      p.style.setProperty('--size', `${9 + (i % 5) * 2.5}px`);
      p.style.setProperty('--dur', `${10 + (i % 7) * 2.1}s`);
      p.style.setProperty('--delay', `${-(i * 1.3)}s`);
      p.style.setProperty('--drift', `${(i % 2 === 0 ? 1 : -1) * (25 + (i % 4) * 18)}px`);
      petalLayer.appendChild(p);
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
      const set = (id, val) => { const el = document.querySelector(id); if (el) el.textContent = String(val).padStart(2, '0'); };
      set('#cd-days', days);
      set('#cd-hours', hours);
      set('#cd-mins', mins);
      set('#cd-secs', secs);
    };
    updateCountdown();
    setInterval(updateCountdown, 1000);
  }

  // Scroll reveal animations
  const reveals = [...document.querySelectorAll('.cn-reveal')];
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

  // Copy Angpao / Bank Account Number
  document.querySelectorAll('[data-copy-account]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const code = btn.closest('.cn-angpao')?.querySelector('[data-copy-target]')?.textContent?.replace(/\s+/g, '') || '';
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

  // Gallery Lightbox (preview & public mode only)
  const lightbox = document.querySelector('#cn-lightbox');
  const lightboxImg = document.querySelector('#cn-lightbox-img');
  const lightboxClose = document.querySelector('#cn-lightbox-close');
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
})();
