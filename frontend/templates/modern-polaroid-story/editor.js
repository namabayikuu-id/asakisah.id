(() => {
  window.__CANVA_STUDIO_ACTIVE__ = true;
  window.CANVA_STUDIO_CONFIG = { slug: 'modern-polaroid-story', name: 'Modern Polaroid Story' };
  if (document.querySelector('script[data-canva-studio]')) return;
  const script = document.createElement('script');
  script.src = '../canva-studio.js?v=20261204-01';
  script.dataset.canvaStudio = 'true';
  document.head.appendChild(script);
})();
