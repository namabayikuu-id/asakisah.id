(() => {
  window.__CANVA_STUDIO_ACTIVE__ = true;
  window.CANVA_STUDIO_CONFIG = { slug: 'adat-jawa', name: 'Adat Jawa', textSelector: '.hero h2,.quote h2,.quote > p:last-child,.profile h3,.profile p,.event-card h3,.event-card p,.map-card h3,.map-card p,.section-heading h2,.section-heading p:not(.eyebrow),.gift-card h3,.gift-card code,.footer p,.footer strong', imageSelector: '.profile img,.gallery img' };
  if (document.querySelector('script[data-canva-studio]')) return;
  const script = document.createElement('script');
  script.src = '../canva-studio.js?v=20261204-01';
  script.dataset.canvaStudio = 'true';
  document.head.appendChild(script);
})();
