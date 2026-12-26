// FFMPEG=/path/to/ffmpeg node scripts/render-arrival.mjs
// Bake the exact no-WebGL fallback from the live camera and shader uniforms.
// The longer, optional prologue has a separate source in render-access-shrine.
import { execFileSync } from 'node:child_process';
import { copyFile, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const dir = await mkdtemp(path.join(tmpdir(), 'tsukuyomi-gate-'));
const server = await createServer({
  configFile: false, root: path.resolve('src/frontend'), publicDir: false, logLevel: 'error',
  optimizeDeps: { noDiscovery: true, include: ['three'] },
  server: { host: '127.0.0.1', port: 0, hmr: false, open: false }
});
const output = path.resolve('src/frontend/assets/access/shrine');
const files = [];
let browser;
try {
  await server.listen();
  browser = await chromium.launch({ channel: process.env.PW_CHANNEL || undefined });
  for (const [suffix, width, height] of [['', 1440, 810], ['-mobile', 576, 1024], ['-tablet', 864, 1080]]) {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await page.route('**/gate', route => route.fulfill({ contentType: 'text/html',
      body: '<style>*{margin:0}canvas{display:block;width:100vw;height:100vh}</style><canvas></canvas>' }));
    await page.goto(server.resolvedUrls.local[0] + 'gate');
    await page.evaluate(async () => {
      const { createShrineRenderer } = await import('/services/shrine/renderer.js');
      const canvas = document.querySelector('canvas');
      const scene = await createShrineRenderer(canvas, new AbortController().signal);
      const quality = Math.max(1, Math.sqrt(innerWidth * innerHeight / 1100000));
      window.render = ([time, night, poster]) => {
        scene.draw(0, time, time, quality, {}, night);
        if (canvas.width !== innerWidth || canvas.height !== innerHeight) throw Error('Unexpected surface size');
        return canvas.toDataURL(poster ? 'image/webp' : 'image/png', .91).split(',')[1];
      };
    });
    const draw = async (params, name) => {
      const data = await page.evaluate(args => window.render(args), params);
      if (errors.length) throw new Error(errors.join('\n'));
      await writeFile(path.join(dir, name), Buffer.from(data, 'base64'));
    };
    for (const [lighting, night] of [['poster', 0], ['moon', 1]]) {
      const name = 'shrine-' + lighting + suffix + '.webp';
      await draw([0, night, true], name);
      files.push(name);
    }
    if (suffix !== '-tablet') {
      for (let i = 0; i < 69; i++) {
        await draw([i / 30, 0, false], String(i).padStart(3, '0') + '.png');
      }
      const name = 'shrine-nightfall' + suffix + '.mp4';
      execFileSync(process.env.FFMPEG || 'ffmpeg', [
        '-v', 'error', '-y', '-framerate', '30', '-i', path.join(dir, '%03d.png'),
        '-vf', 'scale=out_color_matrix=bt709:out_range=tv', '-an', '-c:v', 'libx264', '-threads', '4',
        '-preset', 'slow', '-tune', 'animation', '-crf', '24', '-level:v', suffix ? '3.1' : '3.2',
        '-refs', '4', '-pix_fmt', 'yuv420p', '-color_range', 'tv', '-color_primaries', 'bt709',
        '-color_trc', 'iec61966-2-1', '-colorspace', 'bt709',
        '-bsf:v', 'h264_metadata=colour_primaries=1:transfer_characteristics=13:matrix_coefficients=1:video_full_range_flag=0',
        '-movflags', '+faststart+write_colr', path.join(dir, name)
      ]);
      files.push(name);
    }
    await page.close();
    console.log('Rendered', width, height);
  }
  for (const name of files) await copyFile(path.join(dir, name), path.join(output, name));
} finally {
  await browser?.close();
  await server.close();
  await rm(dir, { recursive: true, force: true });
}
