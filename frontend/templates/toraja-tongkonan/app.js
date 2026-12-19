(() => {
  const params = new URLSearchParams(location.search);
  const isEditMode = params.get('edit') === '1';
  const cover = document.querySelector('#tt-cover');
  const openBtn = document.querySelector('#open-invitation');
  const toastEl = document.querySelector('#tt-toast');

  function showToast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add('is-show');
    clearTimeout(toastEl._timer);
    toastEl._timer = setTimeout(() => toastEl.classList.remove('is-show'), 2400);
  }

  const guestTo = (params.get('to') || '').trim();
  const guestSlot = document.querySelector('#guestNameSlot');
  if (guestTo && guestSlot) {
    guestSlot.textContent = guestTo;
  }

  function openInvitation() {
    cover?.classList.add('is-opened');
    document.body.classList.remove('tt-locked');
  }

  if (isEditMode) {
    openInvitation();
  } else {
    openBtn?.addEventListener('click', openInvitation);
  }

  // Rising Toraja highland golden embers
  const emberLayer = document.querySelector('#tt-embers');
  if (emberLayer && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    for (let i = 0; i < 18; i += 1) {
      const e = document.createElement('span');
      e.className = 'tt-ember';
      e.style.left = `${(i * 5.4 + (i % 4) * 2.3) % 98}%`;
      e.style.setProperty('--size', `${4 + (i % 4) * 2}px`);
      e.style.setProperty('--dur', `${9 + (i % 6) * 1.8}s`);
      e.style.setProperty('--delay', `${-(i * 1.15)}s`);
      e.style.setProperty('--drift', `${(i % 2 === 0 ? 1 : -1) * (20 + (i % 4) * 14)}px`);
      emberLayer.appendChild(e);
    }
  }

  // Live Wedding Countdown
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

  // Scroll Reveal
  const reveals = [...document.querySelectorAll('.tt-reveal')];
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

  // Copy Account Number
  document.querySelectorAll('[data-copy-account]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const code = btn.closest('.tt-gift-card')?.querySelector('[data-copy-target]')?.textContent?.replace(/\s+/g, '') || '';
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
  const lightbox = document.querySelector('#tt-lightbox');
  const lightboxImg = document.querySelector('#tt-lightbox-img');
  const lightboxClose = document.querySelector('#tt-lightbox-close');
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
