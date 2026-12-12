const { test } = require('node:test');
const assert = require('node:assert/strict');
const load = () => import('../src/frontend/utils/pixelColor.mjs');

test('pixel picker round-trips palette and artwork colors without RGB drift', async () => {
  const { paletteColor, paletteHex } = await load();
  for (const color of ['#7b8cf6', '#ff9aba', '#273e61', '#ffffff', '#000000', '#808080', '#56bfe8']) {
    assert.equal(paletteHex(paletteColor(color)), color);
  }
});
test('pixel picker hue wraps and pointer saturation/value clamp at edges', async () => {
  const { paletteHex } = await load();
  assert.equal(paletteHex({ h: 360, s: 100, b: 100 }), '#ff0000');
  assert.equal(paletteHex({ h: -120, s: 100, b: 100 }), '#0000ff');
  assert.equal(paletteHex({ h: 60, s: 200, b: 200 }), '#ffff00');
  assert.equal(paletteHex({ h: 120, s: -100, b: 100 }), '#ffffff');
  assert.equal(paletteHex({ h: 120, s: 100, b: -100 }), '#000000');
});
test('pixel picker rejects malformed saved colors', async () => {
  const { normalizeHexColor, paletteColor } = await load();
  assert.equal(normalizeHexColor(' #F0A0CC '), '#f0a0cc');
  for (const color of ['', '#xyzxyz', 'red', '#fff', '#ffffff00', null, ['#ffffff']]) {
    assert.equal(normalizeHexColor(color), null);
    assert.deepEqual(paletteColor(color), { space: 'hsb', h: 0, s: 0, b: 0, alpha: 1 });
  }
});

test('an achromatic swatch retains the last hue and preview updates do not quantize pointer values', async () => {
  const { paletteColor, paletteHex } = await load();
  const blue = paletteColor('#0000ff');
  const gray = paletteColor('#808080', blue);
  assert.equal(gray.h, 240);
  assert.equal(paletteHex(gray), '#808080');
  const black = paletteColor('#000000', gray);
  assert.equal(black.h, 240);
  const pointer = { ...black, s: 73.251, b: 64.419 };
  assert.equal(paletteColor(paletteHex(pointer), pointer), pointer);
  assert.equal(paletteHex({ ...black, s: 100, b: 100 }), '#0000ff');
});
