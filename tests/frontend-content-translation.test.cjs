const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const vue = require('vue');

const source = file => fs.readFileSync(`src/frontend/${file}`, 'utf8')
  .replace(/^import .*;\n/gm, '').replace(/^export /gm, '');
const deferred = () => {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
};

function fixture({ english = true, saved, storageFails = false } = {}) {
  const storage = new Map(saved === undefined ? [] : [['tsukuyomi_content_translation', saved]]);
  const listeners = new Map();
  const requests = [];
  const context = vm.createContext({ ...vue, URLSearchParams, URL, Headers, Date, AbortController, setTimeout, clearTimeout,
    localStorage: {
      getItem: key => { if (storageFails) throw new Error('Storage denied'); return storage.get(key) || null; },
      setItem: (key, value) => { if (storageFails) throw new Error('Storage denied'); storage.set(key, value); },
      removeItem: key => storage.delete(key)
    },
    window: { location: { hostname: english ? 'tsukuyomi-space.com' : 'yachiyo.hk' },
      addEventListener: (key, fn) => listeners.set(key, fn) },
    isEnglishSite: () => english,
    translateFeedback: value => value, uiText: value => value,
    fetch: async (url, options) => {
      requests.push({ url, options });
      return { text: async () => JSON.stringify({ success: true, data: { url } }) };
    }
  });
  vm.runInContext(source('services/preferences.mjs'), context);
  vm.runInContext(source('services/pageCache.mjs'), context);
  vm.runInContext(source('services/contentTranslation.js') + '\nthis.preference = { contentTranslationEnabled, contentTranslationMode, setContentTranslationEnabled };', context);
  vm.runInContext(source('api/client.js') + '\nthis.client = { apiFetch, authFetch, loadPublicSettings, readPublicJson };', context);
  return { context, requests, storage, listeners, ...context.preference, ...context.client };
}

test('English public reads default to translation; original mode preserves paths, queries and interface language', async () => {
  const f = fixture();
  await f.apiFetch('/api/articles/42?tag=%E6%9C%88');
  assert.match(f.requests.at(-1).url, /^\/en-api\/live\/[^/]+\/articles\/42\?tag=%E6%9C%88$/);
  f.setContentTranslationEnabled(false);
  await f.apiFetch('/api/articles/42?tag=%E6%9C%88');
  assert.match(f.requests.at(-1).url, /^\/api\/live\/[^/]+\/articles\/42\?tag=%E6%9C%88$/);
  assert.equal(f.storage.get('tsukuyomi_content_translation'), 'off');
  assert.equal(f.storage.has('lang'), false);
  for (const path of ['/api/messages', '/api/assets/gallery/public', '/api/pixel-art/gallery', '/api/friend-links', '/api/hub-preview']) {
    await f.apiFetch(path);
    assert.match(f.requests.at(-1).url, /^\/api\//);
  }
  f.setContentTranslationEnabled(true);
  await f.apiFetch('/api/messages');
  assert.match(f.requests.at(-1).url, /^\/en-api\//);
});

test('writes, private APIs and external URLs never enter the translator in either mode', async () => {
  const f = fixture();
  for (const enabled of [true, false]) {
    f.setContentTranslationEnabled(enabled);
    await f.authFetch('/api/messages', { method: 'POST', body: 'draft' });
    assert.equal(f.requests.at(-1).url, '/api/messages');
    assert.equal(f.requests.at(-1).options.body, 'draft');
    assert.equal(f.requests.at(-1).options.credentials, 'include');
    for (const path of ['/api/auth/me', '/api/user/bookmarks/42/status', '/api/room/memory', 'https://example.test/api/articles']) {
      await f.authFetch(path);
      assert.equal(f.requests.at(-1).url, path);
    }
  }
});

test('saved preferences, denied storage, domestic sites and changes in another tab behave consistently', async () => {
  assert.equal(fixture({ saved: 'off' }).contentTranslationEnabled.value, false);
  const denied = fixture({ storageFails: true });
  assert.equal(denied.contentTranslationEnabled.value, true);
  assert.doesNotThrow(() => denied.setContentTranslationEnabled(false));
  assert.equal(denied.contentTranslationEnabled.value, false);
  const domestic = fixture({ english: false });
  domestic.setContentTranslationEnabled(true);
  assert.equal(domestic.contentTranslationEnabled.value, false);
  await domestic.apiFetch('/api/messages');
  assert.match(domestic.requests.at(-1).url, /^\/api\//);
  const f = fixture();
  f.storage.set('tsukuyomi_content_translation', 'off');
  f.listeners.get('storage')({ key: 'tsukuyomi_content_translation' });
  assert.equal(f.contentTranslationEnabled.value, false);
  f.storage.clear();
  f.listeners.get('storage')({ key: null });
  assert.equal(f.contentTranslationEnabled.value, true);
});

test('settings and concurrent list responses cannot mix English and original caches', async () => {
  const f = fixture();
  assert.match((await f.loadPublicSettings()).url, /^\/en-api\//);
  f.setContentTranslationEnabled(false);
  assert.match((await f.loadPublicSettings()).url, /^\/api\//);
  f.setContentTranslationEnabled(true);
  const count = f.requests.length;
  assert.match((await f.loadPublicSettings()).url, /^\/en-api\//);
  assert.equal(f.requests.length, count);

  const pending = new Map();
  f.context.apiFetch = () => {
    const mode = f.contentTranslationMode();
    const task = deferred();
    pending.set(mode, task);
    return task.promise;
  };
  f.context.parseResponse = value => value;
  vm.runInContext(source('services/stageArticles.js') + '\nthis.loadStage = loadStageArticles;', f.context);
  const english = f.context.loadStage();
  f.setContentTranslationEnabled(false);
  const original = f.context.loadStage();
  pending.get('original').resolve({ success: true, data: [{ id: 42, title: '原文' }] });
  assert.equal((await original).articles[0].title, '原文');
  pending.get('en').resolve({ success: true, data: [{ id: 42, title: 'English' }] });
  await english;
  assert.equal((await f.context.loadStage()).articles[0].title, '原文');
  f.setContentTranslationEnabled(true);
  assert.equal((await f.context.loadStage()).articles[0].title, 'English');
});

test('Plaza caches remain partitioned and personal filters keep the authenticated API', async () => {
  const f = fixture();
  f.context.parseResponse = value => value;
  f.context.apiFetch = async () => ({ success: true, data: { messages: [{ content: f.contentTranslationMode() }] } });
  f.context.fetch = async (url, options) => ({ success: true, data: { messages: [{ content: url, credentials: options.credentials }] } });
  vm.runInContext(source('services/plazaMessages.js') + '\nthis.loadPlaza = loadPlazaPage;', f.context);
  assert.equal((await f.context.loadPlaza()).messages[0].content, 'en');
  f.setContentTranslationEnabled(false);
  assert.equal((await f.context.loadPlaza()).messages[0].content, 'original');
  f.setContentTranslationEnabled(true);
  assert.equal((await f.context.loadPlaza()).messages[0].content, 'en');
  const mine = (await f.context.loadPlaza({ sort: 'mine' })).messages[0];
  assert.match(mine.content, /^\/api\/messages\?/);
  assert.equal(mine.credentials, 'include');
});

test('cached pages defer inactive refreshes and coalesce changes before activation', () => {
  const state = vue.ref(true);
  let activate, deactivate, refreshes = 0;
  const scope = vue.effectScope();
  scope.run(() => {
    const context = { watch: vue.watch, contentTranslationEnabled: state,
      onActivated: fn => { activate = fn; }, onDeactivated: fn => { deactivate = fn; } };
    vm.runInNewContext(source('composables/useContentTranslationRefresh.js') + '\nthis.useRefresh = useContentTranslationRefresh;', context);
    context.useRefresh(() => { refreshes++; });
    state.value = false;
    assert.equal(refreshes, 1);
    deactivate();
    state.value = true;
    state.value = false;
    assert.equal(refreshes, 1);
    activate();
    assert.equal(refreshes, 2);
  });
  scope.stop();
  state.value = true;
  assert.equal(refreshes, 2);
});

test('the public-read deadline covers the body and leaves no stuck cache entry', async () => {
  const f = fixture();
  vm.runInContext(source('services/stageArticles.js') + '\nthis.loadStage = loadStageArticles;', f.context);
  let timeout;
  f.context.setTimeout = (fn, ms) => { timeout = fn; assert.equal(ms, 15000); return 3; };
  let cleared = 0;
  f.context.clearTimeout = timerId => { assert.equal(timerId, 3); cleared++; };
  const bodyReady = deferred();
  const request = f.context.apiFetch;
  f.context.apiFetch = async (_, { signal }) => ({
    text: () => new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason));
      bodyReady.resolve();
    })
  });
  const pending = f.context.loadStage();
  await bodyReady.promise;
  timeout();
  await assert.rejects(pending, { name: 'AbortError' });
  assert.equal(cleared, 1);
  f.context.apiFetch = request;
  await f.context.loadStage();
  assert.equal(f.requests.length, 1);
  assert.equal(cleared, 2);
});

test('only one initial gallery read is handed off and no result crosses language, account or moderation changes', async () => {
  const f = fixture();
  const timers = [];
  f.context.setTimeout = fn => { timers.push(fn); return timers.length; };
  vm.runInContext(source('services/galleryRevision.js'), f.context);
  vm.runInContext(source('services/galleryEntry.js') +
    '\nthis.gallery = { firstPage, warmGalleryEntry, readGalleryListing, galleryChanged, clearSession };', f.context);
  const { firstPage, warmGalleryEntry, readGalleryListing, galleryChanged, clearSession } = f.context.gallery;
  warmGalleryEntry();
  warmGalleryEntry();
  const read = await readGalleryListing(firstPage);
  assert.match(read.data.url, /^\/en-api\/live\/[^/]+\/assets\/gallery\?/);
  assert.equal(f.requests.length, 1);
  await readGalleryListing(firstPage);
  assert.equal(f.requests.length, 2);
  warmGalleryEntry();
  f.setContentTranslationEnabled(false);
  assert.match((await readGalleryListing(firstPage)).data.url, /^\/api\/live\//);
  assert.equal(f.requests.length, 4);
  warmGalleryEntry();
  galleryChanged();
  await readGalleryListing(firstPage);
  assert.equal(f.requests.length, 6);
  warmGalleryEntry();
  clearSession();
  await readGalleryListing(firstPage);
  assert.equal(f.requests.length, 7);
  assert.equal(f.requests.at(-1).options.credentials, 'omit');
  warmGalleryEntry();
  vm.runInContext("saveUserSession('', {id:'signed-in'})", f.context);
  await readGalleryListing(firstPage, true);
  assert.equal(f.requests.at(-1).options.credentials, undefined);
  assert.equal(f.requests.length, 9);
  warmGalleryEntry();
  assert.equal(f.requests.length, 9);
  clearSession();
  galleryChanged();
  warmGalleryEntry();
  await readGalleryListing(firstPage + '&category=still');
  await readGalleryListing(firstPage);
  assert.equal(f.requests.length, 11);
  warmGalleryEntry();
  timers.at(-1)();
  await readGalleryListing(firstPage);
  assert.equal(f.requests.length, 13);
});

test('a consumed gallery read fails once, leaving retry to the visitor', async () => {
  const f = fixture({english:false});
  let reads = 0;
  f.context.setTimeout = () => 1;
  f.context.readPublicJson = async () => { reads++; throw new Error('Temporary error'); };
  vm.runInContext(source('services/galleryRevision.js'), f.context);
  vm.runInContext(source('services/galleryEntry.js') +
    '\nthis.gallery = { firstPage, warmGalleryEntry, readGalleryListing };', f.context);
  const { firstPage, warmGalleryEntry, readGalleryListing } = f.context.gallery;
  warmGalleryEntry();
  await assert.rejects(readGalleryListing(firstPage), /Temporary error/);
  assert.equal(reads, 1);
  await assert.rejects(readGalleryListing(firstPage), /Temporary error/);
  assert.equal(reads, 2);
});
