(() => {
  window.__CANVA_STUDIO_ACTIVE__ = true;
  window.CANVA_STUDIO_CONFIG = { slug: 'floral-bluebell-spring', name: 'Floral Bluebell Spring' };
  if (document.querySelector('script[data-canva-studio]')) return;
  const script = document.createElement('script');
  script.src = '../canva-studio.js?v=20261204-01';
  script.dataset.canvaStudio = 'true';
  document.head.appendChild(script);
})();
