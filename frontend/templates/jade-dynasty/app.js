(() => {
  const params = new URLSearchParams(location.search);
  const isEditMode = params.get('edit') === '1';
  const cover = document.querySelector('#jd-cover');
  const openBtn = document.querySelector('#open-invitation');
  const toastEl = document.querySelector('#jd-toast');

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
    document.body.classList.remove('jd-locked');
  }

  if (isEditMode) {
    openInvitation();
  } else {
    openBtn?.addEventListener('click', openInvitation);
  }

  const leafLayer = document.querySelector('#jd-leaves');
  if (leafLayer && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    for (let i = 0; i < 18; i += 1) {
      const l = document.createElement('span');
      l.className = `jd-leaf${i % 3 === 0 ? ' is-gold' : ''}`;
      l.style.left = `${(i * 5.8 + (i % 4) * 2) % 98}%`;
      l.style.setProperty('--size', `${12 + (i % 4) * 3}px`);
      l.style.setProperty('--dur', `${10 + (i % 7) * 2}s`);
      l.style.setProperty('--delay', `${-(i * 1.3)}s`);
      l.style.setProperty('--drift', `${(i % 2 === 0 ? 1 : -1) * (28 + (i % 4) * 16)}px`);
      leafLayer.appendChild(l);
    }
  }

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

  const reveals = [...document.querySelectorAll('.jd-reveal')];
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

  document.querySelectorAll('[data-copy-account]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const code = btn.closest('.jd-angpao')?.querySelector('[data-copy-target]')?.textContent?.replace(/\s+/g, '') || '';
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

  const lightbox = document.querySelector('#jd-lightbox');
  const lightboxImg = document.querySelector('#jd-lightbox-img');
  const lightboxClose = document.querySelector('#jd-lightbox-close');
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
