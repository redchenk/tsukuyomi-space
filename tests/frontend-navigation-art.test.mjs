import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';

const directory = new URL('../src/frontend/assets/navigation/seasons-v1/', import.meta.url);

test('each seasonal navigation ornament ships the WebP declared by the art manifest', () => {
  const { assets } = JSON.parse(readFileSync(new URL('manifest.json', directory)));
  assert.deepEqual(assets.map(asset => asset.season).sort(), ['autumn', 'spring', 'summer', 'winter']);
  assert.deepEqual(assets.map(asset => asset.file).sort(), readdirSync(directory).filter(name => name.endsWith('.webp')).sort());
  for (const { season, file, bytes, sha256 } of assets) {
    assert.equal(file, season + '-ornament.webp');
    const image = readFileSync(new URL(file, directory));
    assert.equal(image.toString('ascii', 8, 12), 'WEBP', file);
    assert.equal(image.length, bytes, file);
    assert.equal(createHash('sha256').update(image).digest('hex'), sha256, file);
  }
});
