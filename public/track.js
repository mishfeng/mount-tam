// Cookie-free page analytics for the ring's own pages. Nothing is stored in the browser.
// Reports go to /api/collect: a view on load, a "panel" event when the page switches panel,
// and the time the tab was actually visible when the visitor leaves.
(() => {
  'use strict';
  if (navigator.webdriver) return;
  const send = (message) => {
    const body = JSON.stringify(message);
    try {
      if (navigator.sendBeacon && navigator.sendBeacon('/api/collect', body)) return;
    } catch (e) { /* fall through to fetch */ }
    fetch('/api/collect', { method: 'POST', body, keepalive: true }).catch(() => {});
  };

  // Only referrers from other sites say where a visitor came from.
  let referrer = '';
  try {
    if (document.referrer && new URL(document.referrer).host !== location.host) referrer = document.referrer;
  } catch (e) { /* not a URL */ }
  const query = new URLSearchParams(location.search);
  let zone = '';
  try { zone = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { /* unsupported */ }

  send({
    t: 'view',
    p: location.pathname,
    r: referrer,
    g: query.get('ref') || query.get('utm_source') || '',
    w: window.innerWidth,
    l: navigator.language || '',
    z: zone,
  });

  // The page switches panels without always changing the hash, so watch the panel itself.
  // Starts after the page's own startup, which picks the first panel.
  document.addEventListener('DOMContentLoaded', () => {
    let panel = document.body.dataset.p;
    new MutationObserver(() => {
      if (document.body.dataset.p === panel) return;
      panel = document.body.dataset.p;
      send({ t: 'event', n: 'panel:' + (location.hash.slice(1) || 'home'), p: location.pathname });
    }).observe(document.body, { attributes: true, attributeFilter: ['data-p'] });
  });

  // Time counts only while the tab is visible.
  // A view can report more than once (each time the tab is hidden); the id lets the totals keep the longest.
  const view = Math.random().toString(36).slice(2, 10);
  let active = 0;
  let since = document.visibilityState === 'visible' ? Date.now() : 0;
  let reported = false;
  const pause = () => { if (since) { active += Date.now() - since; since = 0; } };
  const leave = () => {
    pause();
    if (reported || active < 1000) return;
    reported = true;
    send({ t: 'leave', n: view, p: location.pathname, a: active });
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') { since = Date.now(); reported = false; } else leave();
  });
  window.addEventListener('pagehide', leave);
})();
