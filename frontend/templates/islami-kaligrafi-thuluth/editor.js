(() => {
  window.__CANVA_STUDIO_ACTIVE__ = true;
  window.CANVA_STUDIO_CONFIG = { slug: 'islami-kaligrafi-thuluth', name: 'Islami Kaligrafi Thuluth' };
  if (document.querySelector('script[data-canva-studio]')) return;
  const script = document.createElement('script');
  script.src = '../canva-studio.js?v=20261223-02';
  script.dataset.canvaStudio = 'true';
  document.head.appendChild(script);
})();
