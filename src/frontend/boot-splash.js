// Runs before the app, independently of the module graph and layered CSS.
(() => {
  const root = document.documentElement;
  // Set the initial palette before Vue, the seasonal artwork and the router load.
  // Never persist a resolved system colour as a manual choice.
  let mode;
  try { mode = localStorage.getItem('tsukuyomi_theme'); } catch { /* Private browsing. */ }
  const dark = mode === 'dark' || (mode !== 'light' && window.matchMedia?.('(prefers-color-scheme: dark)').matches);
  root.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', root.dataset.theme);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#11151f' : '#fafafb');
  const nativeViewport = CSS.supports('height', '1dvh');
  let small = innerHeight, large = innerHeight, width = innerWidth, frame;
  function viewport() {
    frame = 0;
    if (nativeViewport) return;
    const editable = document.activeElement?.matches('input, textarea, [contenteditable="true"]');
    if (width !== innerWidth) { small = large = innerHeight; width = innerWidth; }
    if (!editable) { small = Math.min(small, innerHeight); large = Math.max(large, innerHeight); }
    root.style.setProperty('--ts-dvh', `${innerHeight / 100}px`);
    root.style.setProperty('--ts-svh', `${small / 100}px`);
    root.style.setProperty('--ts-lvh', `${large / 100}px`);
  }
  if (!nativeViewport) {
    viewport();
    addEventListener('resize', () => { if (!frame) frame = requestAnimationFrame(viewport); }, { passive: true });
    addEventListener('pageshow', viewport);
  }
  // Old Chromium understands [inert] as an attribute but does not suppress input.
  // Preserve the native implementation where available. The fallback only gates
  // interaction while existing app transitions mark a subtree inert.
  if (!('inert' in HTMLElement.prototype)) {
    // Vue checks property existence. Without reflection, :inert="false"
    // becomes a present HTML attribute and leaves the entire app blocked.
    Object.defineProperty(HTMLElement.prototype, 'inert', {
      configurable: true,
      get() { return this.hasAttribute('inert'); },
      set(value) {
        this.toggleAttribute('inert', Boolean(value));
        if (value && this.contains(document.activeElement)) document.activeElement.blur();
      }
    });
    const focusable = 'a[href],button,input,textarea,select,summary,[tabindex]';
    const available = () => [...document.querySelectorAll(focusable)].filter(node => node.tabIndex >= 0 && !node.disabled && !node.closest('[inert]') && node.getClientRects().length);
    document.addEventListener('click', event => {
      if (event.target.closest('[inert]')) { event.preventDefault(); event.stopImmediatePropagation(); }
    }, true);
    document.addEventListener('focusin', event => {
      if (event.target.closest('[inert]')) { event.target.blur(); available()[0]?.focus({ preventScroll: true }); }
    }, true);
    document.addEventListener('keydown', event => {
      if (event.key !== 'Tab' || !document.querySelector('[inert]')) return;
      const targets = available();
      event.preventDefault();
      if (!targets.length) return;
      const current = targets.indexOf(document.activeElement);
      const next = current < 0 ? (event.shiftKey ? targets.length - 1 : 0) : (current + (event.shiftKey ? -1 : 1) + targets.length) % targets.length;
      targets[next].focus();
    }, true);
  }
  const test = document.createElement('style');
  test.textContent = '@layer compatibility-test {}';
  document.head.append(test);
  const layers = Boolean(test.sheet?.cssRules.length);
  test.remove();
  if (!layers) {
    const notice = document.getElementById('browser-compat-notice');
    if (notice) notice.hidden = false;
    const app = document.getElementById('app');
    if (app) app.hidden = true;
  }
})();

// A small independent entry point paints before the Vue/router bundle is ready.
const splash = document.getElementById('boot-splash');
const brandEntry = /^\/(?:access\/?)?$/.test(window.location.pathname);
const chatroomBoot = /^\/chatroom\/?$/.test(window.location.pathname);
if (chatroomBoot) {
  // Fetch the first snapshot while Vue and the route are downloading. Only the
  // matching channel can consume it, and it is never stored across visits.
  const query = new URLSearchParams(location.search).getAll('channel');
  const channel = query.length === 1 && /^[a-z][a-z0-9-]{0,23}$/.test(query[0]) ? query[0] : 'lobby';
  const url = '/api/chatroom/' + channel + '/sync';
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  const snapshot = fetch(url, {cache:'no-store', credentials:'include', signal:controller.signal})
    .then(response => response.ok ? response.json() : null)
    .catch(() => null)
    .finally(() => clearTimeout(timeout));
  window.tsukuyomiChatEntry = {url, snapshot, controller, started:performance.now()};

  for (const [kind, href] of Object.entries(document.currentScript?.dataset || {})) {
    if (kind !== 'chatModule' && kind !== 'chatStyle') continue;
    const link = document.createElement('link');
    link.href = href;
    link.rel = kind === 'chatModule' ? 'modulepreload' : 'preload';
    if (kind === 'chatStyle') link.as = 'style';
    document.head.append(link);
  }
}
// Count the readable brand moment from a painted frame, not script execution.
// Cached assets or a busy startup must not consume it before the user sees it.
const paintedAt = brandEntry && new Promise(resolve => {
  requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now())));
});
let dismissed = false;
let timer;
let watchdog;
// Every new document gets a splash; SPA navigation never recreates this entry.
document.getElementById('app')?.setAttribute('inert', '');
// WebKit may retain a failed module preload even across a normal reload.
// Revalidate only failed local build files, and only on a deliberate retry.
if (navigator.vendor?.startsWith('Apple')) {
  const failed = new Set();
  let refreshing;
  window.addEventListener('error', ({ target }) => {
    if (target?.tagName !== 'LINK' || !['modulepreload', 'stylesheet'].includes(target.rel)) return;
    if (!target.href.startsWith(location.origin + '/assets/')) return;
    const path = target.href.slice(location.origin.length);
    if (/^\/assets\/[\w.-]+-[\w-]{8}\.(js|css)$/.test(path)) failed.add(path);
  }, true);

  window.tsukuyomiRefreshFailedAssets = () => {
    if (!failed.size) return;
    if (refreshing) return refreshing;
    const controller = new AbortController();
    const limit = window.setTimeout(() => controller.abort(), 1600);
    const check = path => fetch(path, { method: 'HEAD', cache: 'reload', redirect: 'error', signal: controller.signal });
    refreshing = Promise.allSettled([...failed].slice(-6).map(check)).finally(() => {
      window.clearTimeout(limit);
      refreshing = null;
    });
    return refreshing;
  };
  splash?.querySelector('.boot-splash-retry')?.addEventListener('click', async event => {
    if (!failed.size || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    const action = event.currentTarget;
    if (action.hasAttribute('aria-busy')) return;
    action.setAttribute('aria-busy', 'true');
    await window.tsukuyomiRefreshFailedAssets();
    if (!dismissed && action.isConnected) window.location.reload();
  });
}

// If boot itself fails, expose a real reload action instead of an endless spinner.
function showBootRetry() {
  if (dismissed || !splash?.isConnected) return;
  window.clearTimeout(watchdog);
  splash.dataset.stalled = 'true';
  splash.querySelector('.boot-splash-retry').hidden = false;
}
watchdog = window.setTimeout(showBootRetry, 10000);
window.addEventListener('tsukuyomi:entry-error', showBootRetry, { once: true });

function removeBootCover() {
  window.removeEventListener('tsukuyomi:entry-error', showBootRetry);
  splash?.remove();
  window.dispatchEvent(new Event('tsukuyomi:boot-dismissed'));
}

function completeBootSplash(event) {
  if (dismissed) return;
  dismissed = true;
  window.clearTimeout(watchdog);
  if (!brandEntry || event?.detail?.handoff) {
    // Direct links already have a rendered route (or Room's own splash).
    // Reserve the timed brand moment for the immersive front door.
    removeBootCover();
    document.getElementById('app')?.removeAttribute('inert');
    return;
  }
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  paintedAt.then(startedAt => {
    // A BFCache restore may have removed the splash while waiting for paint.
    if (!splash?.isConnected) return;
    timer = window.setTimeout(() => {
      // If a long task spanned the deadline, the previous painted frame can
      // still be much earlier. Paint one opaque frame before starting the fade.
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (!splash?.isConnected) return;
        document.getElementById('app')?.removeAttribute('inert');
        splash.classList.add('is-ready');
        window.setTimeout(removeBootCover, reduced ? 0 : 320);
      }));
    }, Math.max(0, 900 - (performance.now() - startedAt)));
  });
}

window.addEventListener('pageshow', event => {
  if (!event.persisted) return;
  window.clearTimeout(timer);
  window.clearTimeout(watchdog);
  removeBootCover();
  document.getElementById('app')?.removeAttribute('inert');
  dismissed = true;
});

window.addEventListener('tsukuyomi:entry-ready', completeBootSplash, { once: true });
