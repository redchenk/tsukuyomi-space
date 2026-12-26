const assert = require('node:assert/strict');
const { test } = require('node:test');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const vm = require('node:vm');
const esbuild = require('esbuild');

const root = path.resolve(__dirname, '..');
const rendering = import(pathToFileURL(path.join(root, 'src/live2d/room-rendering.mjs')).href);

test('phone canvas bounds GPU pixel work without changing desktop density or model proportions', async () => {
  const { roomRenderPixelRatio } = await import(pathToFileURL(path.join(root, 'src/live2d/room-render-resolution.mjs')).href);
  const phone = { width: 585, height: 940, devicePixelRatio: 3, mobile: true };
  const ratio = roomRenderPixelRatio(phone);
  assert.ok(ratio > 1.8 && ratio <= 2);
  assert.ok(phone.width * ratio * phone.height * ratio <= 2_000_001);
  assert.ok(ratio ** 2 / phone.devicePixelRatio ** 2 < .41);
  assert.equal(roomRenderPixelRatio({ ...phone, mobile: false }), 3);
  assert.equal(roomRenderPixelRatio({ ...phone, devicePixelRatio: 1 }), 1);
  assert.equal(roomRenderPixelRatio({ width: 390, height: 500, mobile: true, devicePixelRatio: 3 }), 2);
  for (const screen of [phone, { width: 1780, height: 1072, devicePixelRatio: 2 }]) {
    const recovered = roomRenderPixelRatio({ ...screen, recovering: true });
    assert.ok(recovered > 0 && recovered <= 1.5);
    assert.ok(screen.width * screen.height * recovered ** 2 <= 900001);
  }
});

test('GPU buffers preserve deformed vertices while reusing UVs and indices across frames and mask passes', () => {
  const code = esbuild.buildSync({
    entryPoints: [path.join(root, 'lib/Framework/src/rendering/cubismdrawablebuffers.ts')],
    bundle: true, write: false, platform: 'node', format: 'cjs'
  }).outputFiles[0].text;
  const context = { module: { exports: {} } };
  vm.runInNewContext(code, context);
  let nextBuffer = 0;
  let bound = null;
  const gpuData = new Map();
  const writes = [];
  const deleted = [];
  const gl = {
    ARRAY_BUFFER: 1, ELEMENT_ARRAY_BUFFER: 2, DYNAMIC_DRAW: 3, STATIC_DRAW: 4,
    createBuffer: () => ++nextBuffer,
    bindBuffer: (_target, buffer) => { bound = buffer; },
    bufferData: (_target, data) => { gpuData.set(bound, [...data]); writes.push(bound); },
    bufferSubData: (_target, _offset, data) => { gpuData.set(bound, [...data]); writes.push(bound); },
    deleteBuffer: buffer => deleted.push(buffer)
  };
  const cache = new context.module.exports.CubismDrawableBuffers(gl);
  const vertices = new Float32Array([1, 2, 3, 4]);
  const uv = new Float32Array([0, 0, 1, 1]);
  const indices = new Uint16Array([0, 1, 0]);
  const bindMesh = () => {
    cache.bind(0, 'vertex', vertices);
    cache.bind(0, 'uv', uv);
    cache.bind(0, 'index', indices);
  };
  cache.beginFrame();
  bindMesh();
  bindMesh(); // Mask and color passes use identical geometry this frame.
  assert.equal(writes.length, 3);
  vertices[0] = 9; // Cubism changes the values in the same typed array.
  cache.beginFrame();
  bindMesh();
  assert.equal(writes.length, 4);
  assert.deepEqual(gpuData.get(1), [9, 2, 3, 4]);
  assert.deepEqual(gpuData.get(2), [...uv]);
  assert.deepEqual(gpuData.get(3), [...indices]);
  cache.bind(1, 'vertex', new Float32Array([7, 8]));
  assert.equal(gpuData.size, 4);
  cache.release();
  cache.release();
  assert.deepEqual(deleted, [1, 2, 3, 4]);
  cache.bind(0, 'vertex', vertices);
  assert.equal(nextBuffer, 5); // Re-entry cannot reuse deleted GPU resources.
});

test('exclusive Room draws keep the same render target and mesh path without querying shared state', async () => {
  const { drawRoomModel } = await rendering;
  const calls = [];
  const renderer = {
    setRenderState: (...args) => calls.push(['target', ...args]),
    doDrawModel: () => calls.push(['meshes']),
    drawModel: () => calls.push(['save', 'meshes', 'restore'])
  };
  const viewport = [0, 0, 1170, 2532];
  drawRoomModel(renderer, null, viewport, true);
  assert.deepEqual(calls, [['target', null, viewport], ['meshes']]);
  calls.length = 0;
  drawRoomModel(renderer, 'shared-framebuffer', viewport, false);
  assert.deepEqual(calls, [['target', 'shared-framebuffer', viewport], ['save', 'meshes', 'restore']]);
});

test('render subscriptions update before drawing and release on unmount', async () => {
  const { createRoomRenderSubscribers } = await rendering;
  const driver = createRoomRenderSubscribers();
  const calls = [];
  const release = driver.subscribe(now => calls.push(['parameters', now]));
  driver.run(100);
  calls.push(['draw', 100]);
  release();
  driver.run(120);
  assert.deepEqual(calls, [['parameters', 100], ['draw', 100]]);
  driver.subscribe(now => calls.push(now));
  driver.clear();
  driver.run(140);
  assert.equal(calls.length, 2);
});

const behaviorCode = esbuild.buildSync({
  entryPoints: [path.join(root, 'src/frontend/services/room/live2dCubismBehaviorBridge.js')],
  bundle: true, write: false, platform: 'node', format: 'cjs'
}).outputFiles[0].text;

function mountBehavior(runtimeBridge) {
  let nextId = 0;
  const raf = new Map();
  const window = new EventTarget();
  Object.assign(window, {
    TSUKUYOMI_LOCAL_CUBISM_BRIDGE: runtimeBridge,
    requestAnimationFrame: callback => { raf.set(++nextId, callback); return nextId; },
    cancelAnimationFrame: id => raf.delete(id)
  });
  const document = { visibilityState: 'visible' };
  const context = { module: { exports: {} }, window, document, console, performance, CustomEvent, Date, setTimeout, clearTimeout };
  vm.runInNewContext(behaviorCode, context);
  const frames = [];
  const cleanup = context.module.exports.mountCubismBehaviorBridge({
    onFrame: parameters => frames.push(parameters)
  });
  return { cleanup, frames, raf, document };
}

test('behavior uses each actual render, including rapid consecutive renders, without a second RAF', async () => {
  const { createRoomRenderSubscribers } = await rendering;
  const driver = createRoomRenderSubscribers();
  const mounted = mountBehavior({ subscribeBeforeRender: driver.subscribe });
  assert.equal(mounted.raf.size, 0);
  driver.run(1000);
  driver.run(1008);
  assert.equal(mounted.frames.length, 2);
  assert.ok(mounted.frames.every(frame => frame.length > 0 && frame.every(p => Number.isFinite(p.value))));
  mounted.document.visibilityState = 'hidden';
  driver.run(1020);
  assert.equal(mounted.frames.length, 2);
  mounted.document.visibilityState = 'visible';
  driver.run(2000);
  assert.equal(mounted.frames.length, 3);
  mounted.cleanup();
  driver.run(2020);
  assert.equal(mounted.frames.length, 3);
  assert.equal(mounted.raf.size, 0);
});

test('legacy runtimes still receive animation frames and cancel their RAF on unmount', () => {
  const mounted = mountBehavior({});
  assert.equal(mounted.raf.size, 1);
  const [id, callback] = [...mounted.raf][0];
  mounted.raf.delete(id);
  callback(1000);
  assert.equal(mounted.frames.length, 1);
  assert.equal(mounted.raf.size, 1);
  mounted.cleanup();
  assert.equal(mounted.raf.size, 0);
});

test('the recovery atlases keep the original mesh, expressions, physics and animation', () => {
  const fs = require('node:fs');
  const model = require('../models/tsukimi-yachiyo/tsukimi-yachiyo.model3.json');
  const recovery = require('../models/tsukimi-yachiyo/tsukimi-yachiyo-ios.model3.json');
  const adapted = structuredClone(model);
  adapted.FileReferences.Textures = model.FileReferences.Textures.map(file => file.replace('/desktop/', '/ios/'));
  assert.deepEqual(adapted, recovery);
  assert.equal(recovery.FileReferences.Textures.length, 2);
  for (const file of recovery.FileReferences.Textures) {
    assert.ok(fs.statSync(path.join(root, 'models/tsukimi-yachiyo', file)).size > 0);
  }
});

test('Room releases full-resolution texture bitmaps after upload or cancellation, with an image fallback', async t => {
  const code = esbuild.buildSync({
    entryPoints: [path.join(root, 'src/live2d/lapptexturemanager.ts')],
    alias: { '@framework': path.join(root, 'lib/Framework/src') },
    bundle: true, write: false, platform: 'node', format: 'cjs'
  }).outputFiles[0].text;
  const atlas = '/models-v4/example/textures/desktop/texture_00.webp';
  for (const mode of ['normal', 'left during decode', 'left during transfer', 'WebP fallback', 'no bitmap API']) {
    await t.test(mode, async () => {
      const events = [];
      const flags = [];
      const controller = {};
      let complete;
      const bytes = new Blob(['fixture'], { type: 'image/webp' });
      class FakeImage extends EventTarget {
        set src(url) { events.push(url); queueMicrotask(() => this.dispatchEvent(new Event('load'))); }
        removeAttribute() {}
      }
      const env = {
        module: { exports: {} }, AbortController, window: { setTimeout, clearTimeout }, Image: FakeImage,
        URL: {
          createObjectURL(blob) { assert.equal(blob, bytes); return 'blob:cached'; },
          revokeObjectURL(url) { events.push('released ' + url); }
        },
        fetch: async (url, { signal }) => {
          controller.signal = signal;
          events.push('fetch ' + url);
          if (mode === 'left during transfer') return new Promise(resolve => { complete = resolve; });
          return { ok: true, blob: async () => bytes };
        },
        createImageBitmap: mode === 'no bitmap API' ? undefined : async (blob, options) => {
          flags.push(blob === bytes, options.premultiplyAlpha);
          if (mode === 'WebP fallback') throw new Error('Unsupported format');
          if (mode === 'left during decode') await new Promise(resolve => { complete = resolve; });
          return { width: 4096, height: 4096, close() { events.push('closed'); } };
        }
      };
      vm.runInNewContext(code, env);
      const manager = new env.module.exports.LAppTextureManager();
      const gl = {
        createTexture: () => ({}), texParameteri() {}, bindTexture() {}, pixelStorei() {},
        texImage2D(...args) { events.push(args.at(-1) instanceof FakeImage ? 'image' : 'bitmap'); },
        generateMipmap() { events.push('mipmaps'); }, deleteTexture() { events.push('deleted'); }
      };
      manager.setGlManager({ getGl: () => gl });
      manager.createTextureFromPngFile(atlas, true, texture => {
        if (mode === 'normal') assert.deepEqual([texture.width, texture.height], [4096, 4096]);
        events.push('ready');
      });
      await new Promise(resolve => setImmediate(resolve));
      manager.release();
      if (complete) {
        assert.equal(controller.signal.aborted, true);
        complete({ ok: true, blob: async () => bytes });
        await new Promise(resolve => setImmediate(resolve));
      }
      const request = 'fetch ' + atlas;
      assert.deepEqual(flags, mode === 'no bitmap API' || mode === 'left during transfer' ? [] : [true, 'premultiply']);
      assert.deepEqual(events, {
        normal: [request, 'bitmap', 'mipmaps', 'ready', 'closed', 'deleted'],
        'left during decode': [request, 'closed'],
        'left during transfer': [request],
        'WebP fallback': [request, 'blob:cached', 'released blob:cached', 'image', 'mipmaps', 'ready', 'deleted'],
        'no bitmap API': [atlas, 'image', 'mipmaps', 'ready', 'deleted']
      }[mode]);
    });
  }
});
