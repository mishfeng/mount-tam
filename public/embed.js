// Mount Tam Webring widget: ‹ mountain ›
//
//   <div data-webring="mount-tam" data-member="your-slug"></div>
//   <script src="https://THE-RING/embed.js" defer></script>
//
// At rest: Mount Tam between a previous and a next arrow. On hover or keyboard
// focus, three lines of fog roll in, settle, then burn off while a striped sun
// rises behind the ridge (6 s). Design: "H6 · Settle, then burn off, 6 s".
//
// Each page view is reported to the ring (member, page path, referring site, screen width,
// language, time zone) for the owner's visitor statistics; no cookies or browser storage.
//
// Style it from your own CSS with --webring-size (default 1rem; the mountain is
// 2.5x that tall), --webring-color, --webring-accent (arrow hover) and
// --webring-fog (defaults to the page background, detected each time it plays).
(() => {
  'use strict';
  const script = document.currentScript;
  if (!script || !script.src) return;
  const BASE = new URL(script.src).origin;

  /* widget-defaults:start (written by `npm run build` from content.json; change them there or in /admin/content) */
  const DEFAULTS = {"ringName":"Mount Tam Webring","size":"1rem","color":"","accent":"","fog":"","sequenceSeconds":6,"holdSeconds":1.2};
  /* widget-defaults:end */

  const RING_NAME = DEFAULTS.ringName;
  // The CSS timeline below is drawn for 6 s; SPEED stretches or shrinks it to the chosen length.
  const SPEED = DEFAULTS.sequenceSeconds / 6;
  const SEQUENCE_MS = DEFAULTS.sequenceSeconds * 1000; // fog + sunrise, start to finish
  const HOLD_MS = DEFAULTS.holdSeconds * 1000; // sun stays up this long after the sequence if the pointer already left
  const LEAVE_MS = 400;     // delay before sinking when the pointer leaves after the sequence
  const SINK_MS = 810;      // .65 s sink + .16 s stagger

  // ---- Artwork (viewBox 2 14 116 82.5; the empty sky above the mountain is where the sun rises) ----
  const MOUNTAIN = 'M11.21 90.87L10.94 91.16L10.63 91.66L10.48 92.02L10.37 92.4L10.31 92.99L10.34 93.38L10.41 93.77L10.54 94.14L10.71 94.49L11.05 94.97L11.33 95.25L11.64 95.49L11.98 95.69L12.35 95.84L12.92 95.97L13.31 96L108.32 96L108.91 95.94L109.47 95.77L109.99 95.49L110.45 95.11L110.82 94.66L111.1 94.13L111.26 93.57L111.32 92.98L111.26 92.39L111.15 92.01L111 91.65L110.8 91.31L98.79 73.74L90.81 61.83L87.28 56.63L85.37 53.88L83.69 51.61L82.73 50.46L82.2 49.89L81.72 49.54L81.17 49.3L80.59 49.17L80.2 49.14L79.6 49.21L79.22 49.32L78.86 49.47L78.35 49.8L77.77 50.33L76.95 51.18L75.92 52.35L72.42 56.55L70.41 59.03L69.15 60.47L67.98 61.62L66.83 62.62L65.93 63.25L65.19 63.6L64.82 63.71L64.53 63.75L63.91 63.72L63.23 63.51L62.41 63.08L61.51 62.5L61.1 62.15L60.57 61.61L59.38 60.28L58.77 59.7L58.21 59.3L57.36 58.84L56.43 58.46L55.57 58.21L54.63 58.05L53.58 57.99L52.92 58.01L52.29 58.08L50.94 58.33L49.1 58.85L47.23 59.5L45.56 60.17L44.08 60.85L41.1 62.35L39.22 63.42L37.59 64.49L36.26 65.49L34.87 66.67L33.18 68.26L31.41 70.04L26.35 75.26L17.25 84.81Z';
  const STRIPES = ["M16.95 50.51L16.92 50.74L16.94 51.05L17.05 51.34L17.17 51.54L17.39 51.76L17.59 51.88L17.81 51.96L18.12 52L73.88 52L74.11 51.98L74.34 51.91L74.54 51.8L74.72 51.65L74.87 51.48L74.99 51.27L75.06 51.05L75.08 50.82L75.06 50.58L74.97 50.22L74.41 48.38L74.07 47.41L73.33 45.64L72.45 43.84L71.49 42.17L70.95 41.35L69.79 39.72L68.57 38.23L67.91 37.51L66.49 36.09L65.77 35.43L64.28 34.21L62.65 33.05L61.83 32.51L60.16 31.55L58.36 30.67L57.46 30.28L55.66 29.6L53.75 29.02L52.79 28.78L50.91 28.4L48.92 28.14L47 28.02L46.02 28L44.02 28.07L43.04 28.15L41.13 28.4L39.17 28.79L38.22 29.03L36.38 29.59L35.41 29.93L33.64 30.67L31.84 31.55L30.17 32.51L29.35 33.05L27.72 34.21L26.95 34.82L25.51 36.09L24.09 37.51L22.82 38.95L22.21 39.72L21.05 41.35L20.03 42.98L19.55 43.84L18.67 45.64L18.28 46.54L17.6 48.34L17.29 49.31Z", "M16.01 58.82L16.04 59.05L16.11 59.27L16.22 59.48L16.37 59.66L16.55 59.8L16.76 59.91L16.98 59.98L17.21 60L74.79 60L75.09 59.96L75.45 59.8L75.68 59.6L75.89 59.27L75.96 59.05L75.99 58.82L75.98 57.04L75.9 55.6L75.86 55.37L75.77 55.16L75.6 54.9L75.36 54.7L75.09 54.56L74.78 54.5L17.3 54.5L16.91 54.56L16.57 54.74L16.31 55.02L16.14 55.37L16.07 56.02L16.02 57Z", "M17.92 63.2L17.61 63.24L17.39 63.33L17.19 63.45L17.01 63.62L16.88 63.81L16.76 64.1L16.72 64.34L16.74 64.58L17.03 65.78L17.29 66.7L17.39 66.91L17.58 67.16L17.83 67.34L18.12 67.46L18.42 67.5L73.65 67.5L73.96 67.44L74.24 67.3L74.47 67.1L74.65 66.85L74.98 65.75L75.22 64.79L75.28 64.42L75.26 64.18L75.19 63.95L75.08 63.74L74.93 63.56L74.75 63.41L74.54 63.29L74.31 63.22L74.08 63.2Z", "M21.24 71.5L20.93 71.54L20.7 71.63L20.5 71.75L20.28 71.98L20.16 72.18L20.08 72.4L20.04 72.64L20.06 72.95L20.21 73.32L21.01 74.58L21.25 74.79L21.46 74.91L21.69 74.98L21.92 75L70.16 75L70.39 74.96L70.61 74.87L70.82 74.74L71.04 74.52L71.83 73.25L71.94 72.95L71.96 72.71L71.94 72.48L71.87 72.25L71.76 72.04L71.62 71.86L71.43 71.71L71.22 71.59L71 71.52L70.76 71.5Z", "M28.94 80L28.55 80.06L28.27 80.2L28.04 80.41L27.86 80.68L27.76 80.98L27.75 81.37L27.84 81.67L28 81.94L28.17 82.11L28.54 82.4L30.14 83.47L31.02 83.99L32.71 84.9L33.64 85.33L35.41 86.07L37.27 86.7L38.25 86.98L40.17 87.43L42.06 87.74L43.08 87.86L45 87.98L46.02 88L47.94 87.94L48.96 87.85L50.87 87.6L52.83 87.21L54.69 86.71L55.66 86.4L57.46 85.72L59.25 84.91L60.16 84.45L61.83 83.49L62.68 82.93L63.89 82.06L64.05 81.88L64.16 81.67L64.23 81.45L64.26 81.21L64.24 80.98L64.17 80.75L64.06 80.54L63.91 80.36L63.59 80.13L63.37 80.04L63.14 80Z"];
  const STRIPE_COLORS = ['#F6C344', '#F29A3A', '#E86A36', '#D24B33', '#A93A31'];
  const FOG = [['fa', 'M4 69H60'], ['fb', 'M34 78.5H116'], ['fc', 'M12 88H86']];
  const PREV = 'M14.5 5.5 8 12l6.5 6.5';
  const NEXT = 'M9.5 5.5 16 12l-6.5 6.5';

  const CSS = `
:host{display:block;line-height:0;color:var(--webring-color,${DEFAULTS.color || 'currentColor'});--s:calc(var(--webring-size,${DEFAULTS.size})*2.5);--k:${SPEED}}
:host([hidden]){display:none}
nav{display:flex;align-items:center;justify-content:center;gap:calc(var(--s)*.1)}
a{display:inline-flex;align-items:center;justify-content:center;color:inherit;border-radius:calc(var(--s)*.18);-webkit-tap-highlight-color:transparent}
a:focus{outline:none}
a:focus-visible{outline:2px solid currentColor;outline-offset:2px}
.arrow{transition:color .2s ease}
.arrow:hover{color:var(--webring-accent,${DEFAULTS.accent || 'inherit'})}
.arrow{width:calc(var(--s)*.9);height:calc(var(--s)*.9);transform:translateY(calc(var(--s)*.17))}
.arrow svg{width:60%;height:60%;fill:none;stroke:currentColor;stroke-width:2.4;stroke-linecap:round;stroke-linejoin:round}
.mark{display:block;height:var(--s);width:calc(var(--s)*1.406)}
.mtn{fill:currentColor}
.fog path{fill:none;stroke:var(--webring-fog,${DEFAULTS.fog || 'var(--fog-auto,#fff)'});stroke-width:4.2px;stroke-linecap:round;opacity:0}
.p{transform:translateY(72px)}
[data-state=up] .p{transform:none}
@keyframes mt-fa{0.00%{transform:translateX(-74px);opacity:0;stroke-width:4.2px;animation-timing-function:cubic-bezier(.2,.7,.3,1)}9.13%{opacity:1}30.43%{transform:translateX(0);animation-timing-function:linear}63.04%{transform:translateX(4px);opacity:1;stroke-width:4.2px;animation-timing-function:cubic-bezier(.45,0,.6,1)}100.00%{transform:translateX(18px);opacity:0;stroke-width:1.4px}}
@keyframes mt-fc{0.00%{transform:translateX(-84px);opacity:0;stroke-width:4.2px;animation-timing-function:cubic-bezier(.2,.7,.3,1)}8.49%{opacity:1}28.29%{transform:translateX(0);animation-timing-function:linear}66.14%{transform:translateX(4px);opacity:1;stroke-width:4.2px;animation-timing-function:cubic-bezier(.45,0,.6,1)}100.00%{transform:translateX(14px);opacity:0;stroke-width:1.4px}}
@keyframes mt-fb{0.00%{transform:translateX(86px);opacity:0;stroke-width:4.2px;animation-timing-function:cubic-bezier(.2,.7,.3,1)}9.55%{opacity:1}31.82%{transform:translateX(0);animation-timing-function:linear}61.36%{transform:translateX(-4px);opacity:1;stroke-width:4.2px;animation-timing-function:cubic-bezier(.45,0,.6,1)}100.00%{transform:translateX(-18px);opacity:0;stroke-width:1.4px}}
@keyframes mt-rise{from{transform:translateY(72px)}to{transform:translateY(0)}}
@keyframes mt-sink{from{transform:translateY(0)}to{transform:translateY(72px)}}
[data-state=play] .fa{animation:mt-fa calc(4.6s*var(--k)) linear calc(0s*var(--k)) both}
[data-state=play] .fc{animation:mt-fc calc(5.02s*var(--k)) linear calc(0.18s*var(--k)) both}
[data-state=play] .fb{animation:mt-fb calc(4.4s*var(--k)) linear calc(0.5s*var(--k)) both}
[data-state=play] .p0{animation:mt-rise calc(2.2s*var(--k)) cubic-bezier(.22,1.12,.38,1) calc(3.00s*var(--k)) both}
[data-state=play] .p1{animation:mt-rise calc(2.2s*var(--k)) cubic-bezier(.22,1.12,.38,1) calc(3.20s*var(--k)) both}
[data-state=play] .p2{animation:mt-rise calc(2.2s*var(--k)) cubic-bezier(.22,1.12,.38,1) calc(3.40s*var(--k)) both}
[data-state=play] .p3{animation:mt-rise calc(2.2s*var(--k)) cubic-bezier(.22,1.12,.38,1) calc(3.60s*var(--k)) both}
[data-state=play] .p4{animation:mt-rise calc(2.2s*var(--k)) cubic-bezier(.22,1.12,.38,1) calc(3.80s*var(--k)) both}
[data-state=sink] .p0{animation:mt-sink .65s cubic-bezier(.55,0,.8,.35) 0.16s both}
[data-state=sink] .p1{animation:mt-sink .65s cubic-bezier(.55,0,.8,.35) 0.12s both}
[data-state=sink] .p2{animation:mt-sink .65s cubic-bezier(.55,0,.8,.35) 0.08s both}
[data-state=sink] .p3{animation:mt-sink .65s cubic-bezier(.55,0,.8,.35) 0.04s both}
[data-state=sink] .p4{animation:mt-sink .65s cubic-bezier(.55,0,.8,.35) 0.00s both}
@media (prefers-reduced-motion:reduce){
.fog{display:none}
.p{transform:none!important;animation:none!important;opacity:0;transition:opacity .4s}
[data-state=up] .p{opacity:1}
}`;

  const arrow = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="${d}"/></svg>`;
  const ICON = '<svg class="mark" viewBox="2 14 116 82.5" aria-hidden="true" focusable="false">'
    + STRIPES.map((d, i) => `<path class="p p${i}" d="${d}" fill="${STRIPE_COLORS[i]}"/>`).join('')
    + `<path class="mtn" d="${MOUNTAIN}"/>`
    + '<g class="fog">' + FOG.map(([c, d]) => `<path class="${c}" d="${d}"/>`).join('') + '</g></svg>';

  const reducedMotion = () => !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);

  // The fog is drawn in the page's background color so it reads as mist cutting
  // across the mountain. Found fresh each time it plays, so theme switches just work.
  function pageBackground(from) {
    let node = from;
    while (node) {
      const c = getComputedStyle(node).backgroundColor;
      if (c && c !== 'transparent' && !/rgba\([^)]*,\s*0\)$/.test(c)) return c;
      node = node.parentElement || (node.getRootNode && node.getRootNode().host) || null;
    }
    return '#fff';
  }

  function link(href, className, label, html) {
    const a = document.createElement('a');
    a.href = href;
    a.target = '_top';
    a.rel = 'noopener';
    a.className = className;
    a.setAttribute('aria-label', label);
    a.innerHTML = html;
    return a;
  }

  function mount(el) {
    const slug = el.getAttribute('data-member');
    const valid = slug && /^[a-z0-9-]+$/.test(slug);

    const root = el.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = CSS;
    root.appendChild(style);

    const nav = document.createElement('nav');
    nav.setAttribute('aria-label', RING_NAME);
    nav.dataset.state = 'idle';
    if (valid) nav.appendChild(link(`${BASE}/prev/${slug}`, 'arrow', `Previous site in the ${RING_NAME}`, arrow(PREV)));
    const tam = link(BASE, 'tam', RING_NAME, ICON);
    nav.appendChild(tam);
    if (valid) nav.appendChild(link(`${BASE}/next/${slug}`, 'arrow', `Next site in the ${RING_NAME}`, arrow(NEXT)));
    root.appendChild(nav);

    const mark = tam.querySelector('.mark');
    let state = 'idle';
    let hover = false;
    let focus = false;
    let timers = [];
    const over = () => hover || focus;
    const set = (s) => { state = s; nav.dataset.state = s; };
    const later = (fn, ms) => { timers.push(setTimeout(fn, ms)); };
    const clear = () => { timers.forEach(clearTimeout); timers = []; };

    function sinkSoon(ms) {
      clear();
      later(() => {
        if (over()) return;
        set('sink');
        later(() => {
          set('idle');
          if (over()) play();
        }, SINK_MS);
      }, ms);
    }

    function play() {
      clear();
      mark.style.setProperty('--fog-auto', pageBackground(el));
      set('play');
      later(() => {
        set('up');
        if (!over()) sinkSoon(HOLD_MS);
      }, SEQUENCE_MS);
    }

    function enter() {
      if (reducedMotion()) { clear(); set('up'); return; }
      if (state === 'idle') play();
      else if (state === 'up') clear(); // keep the sun up: cancel a pending sink
      // 'play' keeps going; 'sink' replays once the sink ends
    }

    function leave() {
      if (over()) return;
      if (reducedMotion()) { clear(); set('idle'); return; }
      if (state === 'up') sinkSoon(LEAVE_MS);
      // 'play' always finishes; it sinks afterwards if the pointer is gone
    }

    tam.addEventListener('pointerenter', () => { hover = true; enter(); });
    tam.addEventListener('pointerleave', () => { hover = false; leave(); });
    tam.addEventListener('focus', () => { focus = true; enter(); });
    tam.addEventListener('blur', () => { focus = false; leave(); });
  }

  // Tells the ring this page was viewed, so the ring can show its owner where visitors come from.
  // Nothing is stored in the visitor's browser. Sent once per page, for the first widget on it.
  function report(slug) {
    if (navigator.webdriver) return;
    let referrer = '';
    let zone = '';
    try {
      if (document.referrer && new URL(document.referrer).host !== location.host) referrer = document.referrer;
    } catch (e) { /* not a URL */ }
    try { zone = Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { /* unsupported */ }
    const body = JSON.stringify({ t: 'widget', m: slug, p: location.pathname, r: referrer, w: window.innerWidth, l: navigator.language || '', z: zone });
    try {
      if (navigator.sendBeacon && navigator.sendBeacon(`${BASE}/api/collect`, body)) return;
    } catch (e) { /* fall through to fetch */ }
    fetch(`${BASE}/api/collect`, { method: 'POST', body, keepalive: true, mode: 'no-cors' }).catch(() => {});
  }

  let reported = false;
  document.querySelectorAll('div[data-webring="mount-tam"]').forEach((el) => {
    if (el.shadowRoot) return;
    mount(el);
    const slug = el.getAttribute('data-member');
    if (!reported && slug && /^[a-z0-9-]+$/.test(slug)) {
      reported = true;
      report(slug);
    }
  });
})();
