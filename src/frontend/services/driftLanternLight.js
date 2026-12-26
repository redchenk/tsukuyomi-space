import { FILM, lakeIgnition, lakeLightPoint, lakeWaterPoint } from './driftLanternMotion';

const TAU = Math.PI * 2;
const unit = n => Math.min(1, Math.max(0, n));
const progress = (time, start, end) => unit((time - start) / (end - start));
const noise = i => Math.abs(Math.sin(i * 427.17 + 13.57) * 7931.13 % 1);
const paper = '#fff2bc';
const ember = '#ffac54';
const sky = '#99eefc';

function bloom(c, x, y, radius, color, alpha) {
  if (radius < .4 || alpha < .005) return;
  const light = c.createRadialGradient(x, y, 0, x, y, radius);
  light.addColorStop(0, color);
  light.addColorStop(.24, color + '83');
  light.addColorStop(.58, color + '2f');
  light.addColorStop(1, color + '00');
  c.save();
  c.fillStyle = light;
  c.globalAlpha *= alpha;
  c.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  c.restore();
}

function plane(c, corners, fill, edge, weight = 0) {
  c.beginPath();
  for (const [x, y] of corners) c.lineTo(x, y);
  c.closePath();
  c.fillStyle = fill;
  c.fill();
  if (!weight) return;
  c.strokeStyle = edge;
  c.lineWidth = weight;
  c.stroke();
}

// A floating box with a hollow top. Project the wooden runners and the paper
// screens from the same vertices, so they occlude each other as the hull yaws.
function lantern(c, yaw, pitch, light) {
  const cos = Math.cos(yaw), sin = Math.sin(yaw);
  const point = (x, y, z) => {
    const depth = z * cos - x * sin;
    const k = 1 / (1 - .09 * depth);
    return [(x * cos + z * sin) * k, (y + depth * pitch) * k];
  };
  const corners = [[-1,-1],[1,-1],[1,1],[-1,1]];
  const slice = (y, size) => corners.map(([x,z]) => point(x * size, y, z * size));
  const top = slice(-.94, .405), foot = slice(-.1, .366);
  const wood = '#512b24';
  plane(c, slice(-.037, .439), wood, wood, .034);
  plane(c, slice(-.09, .45), '#a6532f', '#ef9745', .014);
  plane(c, top, '#ffbf5c', wood, .041);
  plane(c, slice(-.946, .35), '#ffeb97');
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    const [x, y] = top[j], [tx, ty] = top[i];
    if (tx <= x) continue;
    const width = tx - x;
    const face = c.createRadialGradient((x + tx) / 2, -.41, .018, (x + tx) / 2, -.43, .64);
    face.addColorStop(0, '#ffffdf');
    face.addColorStop(.35, '#ffe886');
    face.addColorStop(.73, '#ffac4e');
    face.addColorStop(1, '#cf5e29');
    c.save();
    plane(c, [top[j],top[i],foot[i],foot[j]], face, wood, .042);
    c.clip();
    c.translate(x, y);
    c.transform(width, ty - y, foot[j][0] - x, foot[j][1] - y, 0, 0);
    c.fillStyle = '#7b3623';
    c.globalAlpha = (.31 - light * .17) * (1 - width);
    c.fillRect(0, 0, 1, 1);
    c.globalAlpha = .75;
    // Maple cut-outs match the lantern beside Yachiyo on the pier.
    for (const [u,v,r] of [[.28,.23,.23],[.72,.66,.17],[.15,.72,.2]]) {
      c.save();
      c.translate(u,v);
      c.rotate(u * 4);
      c.scale(r,r);
      const leaf = [];
      for (let k = 0; k < 14; k++) {
        const phi = k * Math.PI / 7;
        const len = k % 2 ? .24 : .79 + .23 * Math.cos(phi);
        leaf.push([Math.sin(phi) * len, -Math.cos(phi) * len]);
      }
      plane(c, leaf, '#bc421a');
      c.restore();
    }
    c.restore();
    plane(c, [top[j],top[i]], ember, '#ffbf72', .009);
  }
  c.globalCompositeOperation = 'lighter';
  bloom(c, 0, -.4, .77, '#ffd889', .19 + light * .42);
}

// Reflect a small render target in separate wave bands. Their displacement
// increases away from the contact line and depends on the local wave phase.
function paintHull(c, buffer, g, time, p, ignition) {
  const size = g.lanternWidth * p.size;
  const tile = buffer.canvas;
  const unitSize = tile.width / 1.8;
  buffer.setTransform(1, 0, 0, 1, 0, 0);
  buffer.clearRect(0, 0, tile.width, tile.height);
  buffer.setTransform(unitSize, 0, 0, unitSize, tile.width / 2, unitSize * 1.3);
  buffer.rotate(p.rotation);
  lantern(buffer, p.yaw, .128 * p.size, ignition + .055 * Math.cos(time / 61));
  c.save();
  c.translate(p.x, p.y);
  bloom(c, 0, -size * .47, size * (1.32 + .41 * ignition), ember, .48 + ignition * .42);
  c.drawImage(tile, -size * .9, -size * 1.3, size * 1.8, size * 1.8);
  for (let i = 0; i < 30; i++) {
    const d = i / 30;
    const wave = Math.sin(i * .68 + time * .0032) + Math.cos(i * 3 + time * .005);
    c.globalAlpha = (.56 + .18 * wave) * (1 - d) * (1 - d);
    c.drawImage(tile, 0, (1.3 - d * 1.12) * unitSize, tile.width, unitSize * .05,
      (-.9 + wave * d * .26) * size, d * size * .99, 1.8 * size, size * .035);
  }
  c.restore();
}

function wake(c, g, time) {
  for (let i = 0; i < 9; i++) {
    const age = (time - i * 202) / 1160;
    if (age < 0 || age > 1) continue;
    const p = lakeWaterPoint(i * 202, g);
    const r = (.38 + Math.sqrt(age) * 1.46) * g.lanternWidth * p.size;
    c.lineWidth = .68 + p.size * .7;
    c.globalAlpha = (1 - age) * .71;
    for (let k = 0; k < 5; k++) {
      const start = TAU * (k + .23 * noise(k * i)) / 5;
      c.strokeStyle = k % 2 ? paper : ember;
      c.beginPath();
      c.ellipse(p.x, p.y, r, r * .138, 0, start, start + .33 + noise(i + k) * .8);
      c.stroke();
    }
  }
  c.globalAlpha = 1;
}

function flotilla(c, g, time, lean) {
  const { image, shore, start, moon, lanternWidth } = g;
  const count = lean ? 32 : g.portrait ? 46 : 88;
  c.save();
  c.globalCompositeOperation = 'lighter';
  for (let i = 0; i < count; i++) {
    const depth = noise(i) ** 2;
    const left = g.portrait ? .47 : .396;
    const x = image.left + image.width * (left + (.99 - left) * noise(i + 340))
      + Math.cos(i + time / 857) * depth * 7;
    const y = shore.y + (start.y - shore.y) * depth * 1.75;
    const fade = progress(time, 310 + depth * 600 + noise(i + 1) * 500, 1280 + depth * 600);
    const size = Math.max(1.2, lanternWidth * (.019 + .089 * depth));
    const intensity = fade * (.64 + .18 * Math.sin(i * 9 + time / 301));
    if (fade < .005 || Math.abs(x - moon.x) < size * 3) continue;
    c.globalAlpha = intensity;
    bloom(c, x, y - size * .4, size * 2.39, ember, .84);
    c.fillStyle = i % 6 ? paper : '#ffc8b8';
    c.fillRect(x - size * .38, y - size, size * .76, size);
    for (let j = 0; j < 7; j++) {
      c.globalAlpha = intensity * .59 * (1 - j / 7);
      c.fillRect(x + size * (Math.sin(i + time / 316 + j) * .39 - .5), y + j * size * .29, size, size * .16);
    }
  }
  c.restore();
}

function starPath(c, g, time, lean) {
  const { moon } = g;
  const rise = progress(time, FILM.shore - 220, FILM.shore + 90);
  if (!rise) return;
  const arrival = progress(time, FILM.arrival - 135, FILM.zoom + 212);
  const head = lakeLightPoint(time, g);
  c.save();
  c.globalCompositeOperation = 'lighter';
  for (let line = -1; line <= 1; line++) {
    c.beginPath();
    const tail = 565 + 140 * line;
    const grad = c.createLinearGradient(head.x, head.y, head.x, lakeLightPoint(time - tail, g).y + 1);
    const hue = line < 0 ? sky : line > 0 ? '#ffacca' : paper;
    grad.addColorStop(0, hue);
    grad.addColorStop(1, hue + '00');
    c.lineWidth = line === 0 ? 2 : 1;
    c.strokeStyle = grad;
    c.globalAlpha = rise * (1 - arrival) * .92;
    for (let i = 0; i <= 22; i++) {
      const f = i / 22;
      const point = lakeLightPoint(time - tail * f, g);
      const spread = Math.sin(f * Math.PI) * g.sway * .32;
      c.lineTo(point.x + line * spread, point.y);
    }
    c.stroke();
  }
  for (let i = 0; i < (lean ? 25 : 66); i++) {
    const lag = noise(i) * 738, p = lakeLightPoint(time - lag, g);
    const offset = lag * g.sway / 650;
    if (time - lag < FILM.shore - 100) continue;
    const x = p.x + offset * (noise(i + 8) - .5) * 1.45;
    const y = p.y + offset * (noise(i + 3) - .6);
    c.globalAlpha = rise * (1 - lag / 790) * (1 - arrival);
    c.fillStyle = i % 3 ? paper : sky;
    c.fillRect(x, y, 1.2 + noise(i), 1.2 + noise(i));
  }
  c.globalAlpha = rise * (1 - arrival);
  bloom(c, head.x, head.y, 37, ember, .85);
  bloom(c, head.x, head.y, 12, paper, 1);
  c.fillStyle = paper;
  c.beginPath();
  c.arc(head.x, head.y, 4.2, 0, TAU);
  c.fill();
  const pulse = Math.sin(arrival * Math.PI);
  c.globalAlpha = pulse;
  bloom(c, moon.x, moon.y, moon.radius * (2 + arrival * 3), sky, .49);
  c.strokeStyle = paper;
  c.beginPath();
  c.ellipse(moon.x, moon.y, moon.radius * (1 + arrival * 2.9), moon.radius * (.27 + arrival * .7), -.26, 0, TAU);
  c.stroke();
  c.restore();
}

export function createLakeLight(c, g, lean) {
  const tile = document.createElement('canvas');
  tile.width = tile.height = lean ? 188 : 326;
  const buffer = tile.getContext('2d');
  if (!buffer) return null;
  return time => {
    c.clearRect(0, 0, g.viewport.width, g.viewport.height);
    const visibility = 1 - progress(time, FILM.zoom, FILM.zoom + 135);
    if (!visibility) return;
    const p = lakeWaterPoint(time, g);
    flotilla(c, g, time, lean);
    wake(c, g, time);
    paintHull(c, buffer, g, time, p, lakeIgnition(time));
    starPath(c, g, time, lean);
  };
}
