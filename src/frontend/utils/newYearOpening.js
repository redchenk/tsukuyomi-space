// The 2.3 s shrine pullback leaves a band of sky above the gate. Paint light
// into it with one clock for the rockets, reflections and gilded lettering.
import { animate } from 'animejs';

const clamp = t => Math.min(1, Math.max(0, t));
function ease(a, b, t) {
  const u = clamp((t - a) / (b - a));
  return u * u * (3 - 2 * u);
}
const gold = '#ffb34c', pearl = '#fff2b9', rose = '#ff506a', aqua = '#50dcff', iris = '#b180ff';
const duration = 4480;

function lights() {
  // Bake the soft part of the exposures just once, not per spark or per frame.
  const sprites = new Map();
  for (const color of [gold, pearl, rose, aqua, iris]) {
    const tile = document.createElement('canvas');
    tile.width = tile.height = 96;
    const ctx = tile.getContext('2d');
    const glow = ctx.createRadialGradient(48, 48, 0, 48, 48, 48);
    for (const [r, alpha] of [[0, 'ff'], [.09, 'bd'], [.26, '58'], [.59, '18'], [1, '00']]) {
      glow.addColorStop(r, color + alpha);
    }
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, 96, 96);
    sprites.set(color, tile);
  }
  return sprites;
}

// Burst time, landscape composition, shell/pistil colours, portrait composition.
// The two lenses share the same launch times, sphere samples and spark decay.
function score() {
  let seed = 20270101;
  const random = () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296);
  return [
    [1.27, .23, .32, .16, gold, rose, .16, .32],
    [1.52, .785, .25, .205, rose, gold, .82, .26],
    [1.93, .112, .45, .09, iris, pearl, .08, .435],
    [2.16, .87, .415, .10, aqua, pearl, .92, .42],
    [2.43, .175, .245, .23, gold, aqua, .11, .368],
    [2.89, .745, .435, .105, iris, rose, .81, .44],
    [3.08, .30, .43, .095, rose, pearl, .19, .457],
    [3.24, .837, .266, .232, gold, rose, .888, .385],
    [3.59, .078, .382, .142, rose, pearl, .072, .395],
    [3.83, .236, .207, .177, gold, iris, .148, .332],
    [3.97, .736, .375, .135, rose, pearl, .83, .427],
    [4.11, .91, .29, .094, aqua, pearl, .928, .32]
  ].map(([time, x, y, size, shell, heart, narrowX, narrowY]) => {
    const count = Math.round(680 * size);
    const stars = [];
    for (let i = 0; i < count; i++) {
      // Equal area spiral on a sphere with a second, denser ring at its waist.
      const ring = i % 4 === 0;
      const small = i % 4 === 1;
      const theta = (ring ? i * Math.PI * 2 / count : i * 2.39996) + random() * .038;
      const z = ring ? 0 : 1 - 2 * i / count;
      const speed = Math.sqrt(1 - z * z) * (.87 + .145 * random()) * (small ? .47 : 1);
      stars.push({
        x: Math.cos(theta) * speed, y: Math.sin(theta) * speed, z,
        life: (.86 + random() * .57) * (small ? .72 : 1), seed: random(),
        color: small ? heart : ring && shell !== gold ? pearl : shell
      });
    }
    return { time, x, y, narrowX, narrowY, size, shell, stars, flight: .46 + size * 1.6 };
  });
}

// Original pressure paths, in pen order. Sampling by arc length lets the
// writing star follow the nib exactly, including the turns in the two swashes.
function lettering() {
  const two = 'M19 44 C2 29 61 -7 79 14 C97 36 42 83 4 111 C29 94 55 122 86 99';
  return [
    [two, 0, [1, 3, 3, 10, 9, 5, 3, 2, 10, 9, 1]],
    ['M155 12 C126 3 77 104 109 111 C145 121 200 -8 146 13', 0, [1, 6, 11, 11, 5, 3, 6, 9, 7, 3, 1]],
    [two, 180, [1, 3, 3, 10, 9, 5, 3, 2, 10, 9, 1]],
    ['M281 34 C301 -1 332 30 366 7 C339 40 303 90 295 121', 0, [1, 7, 11, 8, 3, 2, 4, 8, 12, 11, 1]],
    ['M77 144 Q173 117 319 139 Q367 147 386 125', 0, [.2, 2, 4, 3, 1, 1, 1, 1, 2, 1, .2]]
  ].map(([d, offset, widths]) => {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', d);
    const length = path.getTotalLength();
    const points = [];
    for (let i = 0; i <= 160; i++) {
      const { x, y } = path.getPointAtLength(length * i / 160);
      const prev = points[i - 1];
      const angle = prev ? Math.atan2(y - prev.y, x + offset - prev.x) : 0;
      const j = Math.min(9, Math.floor(i / 16));
      const r = (widths[j] + (widths[j + 1] - widths[j]) * (i / 16 - j)) * .5;
      points.push({ x: x + offset, y, dx: Math.sin(angle) * r, dy: -Math.cos(angle) * r });
    }
    return points;
  });
}

function painter(root) {
  const canvas = root.querySelector('canvas');
  const ctx = canvas.getContext('2d', { alpha: true });
  if (!ctx) throw new Error('Canvas unavailable');
  const echo = document.createElement('canvas');
  const water = echo.getContext('2d');
  const sprites = lights(), shells = score(), letters = lettering();
  const glow = (color, x, y, radius, alpha) => {
    ctx.globalAlpha = clamp(alpha);
    ctx.drawImage(sprites.get(color), x - radius, y - radius, radius * 2, radius * 2);
  };
  function glint(x, y, size, alpha) {
    glow(gold, x, y, size * 1.8, alpha);
    ctx.globalAlpha = clamp(alpha);
    ctx.fillStyle = '#fff9dd';
    ctx.beginPath();
    ctx.moveTo(x, y - size);
    for (let i = 1; i < 8; i++) {
      const angle = i * Math.PI / 4;
      const r = i % 2 === 0 ? size : size * .13;
      ctx.lineTo(x + Math.sin(angle) * r * .8, y - Math.cos(angle) * r);
    }
    ctx.fill();
  }

  function burst(s, age, x, y, radius, horizon, unit) {
    const launch = (horizon - y);
    const bend = (x < canvas.clientWidth / 2 ? 1 : -1) * radius * .46;
    if (age < .19) {
      const u = clamp(1 + age / s.flight);
      // Several hot fragments break away from the rising comet and cool.
      for (let i = 28; i >= 0; i--) {
        const a = u - i / 48;
        if (a < 0) continue;
        const px = x + bend * (1 - a) + Math.sin(i * 8) * i * .12 * unit;
        const py = y + launch * (1 - a) * (1 - .46 * a) + Math.max(age, 0) * i;
        const alpha = (1 - i / 29) ** 2 * (1 - ease(0, .19, age));
        glow(gold, px, py, (i ? 5 : 24) * unit, alpha);
        ctx.fillStyle = pearl;
        ctx.fillRect(px - unit, py, 1.5 * unit, 3 * unit);
        if (!i) glint(px, py, 12 * unit, alpha);
      }
      if (age < 0) return;
    }
    const flash = 1 - ease(.01, .32, age);
    glow(s.shell, x, y, radius * 1.85, .26 * (1 - ease(.12, 1.25, age)) + .58 * flash);
    if (flash > 0) glint(x, y, radius * .39, flash);
    // Linear drag on the expanding sphere. Integrate gravity with the same
    // drag coefficient, so trails retain a curved history of each star.
    const drag = 2.65, spread = a => (1 - Math.exp(-a * drag));
    const extent = spread(age);
    const drop = (age - extent / drag) * .38;
    const wind = age * age * .068;
    for (const p of s.stars) {
      if (age >= p.life) continue;
      const fade = 1 - ease(p.life * .46, p.life, age);
      const front = extent / (1 - p.z * extent * .16);
      const px = x + (p.x * front + wind) * radius;
      const py = y + (p.y * front + drop) * radius;
      const sparkle = Math.sin(p.seed * 99 + age * 22) ** 2;
      const alpha = fade * (.62 + .38 * sparkle);
      const trail = Math.min(age, (.18 + .39 * p.seed) * (s.shell === gold ? 1.18 : .72));
      ctx.strokeStyle = p.color;
      ctx.lineWidth = (.58 + p.seed * .7) * unit;
      let lastX = px, lastY = py;
      for (let k = 1; k <= 4; k++) {
        const a = age - k * trail / 4;
        const dist = spread(a);
        const scale = dist / (1 - p.z * dist * .16);
        const tx = x + (p.x * scale + a * a * .068) * radius;
        const ty = y + (p.y * scale + (a - dist / drag) * .38) * radius;
        ctx.globalAlpha = alpha * (.9 - k * .2);
        ctx.beginPath();
        ctx.moveTo(lastX, lastY);
        ctx.lineTo(tx, ty);
        ctx.stroke();
        if (k === 2 && sparkle > .64) {
          ctx.fillStyle = pearl;
          ctx.fillRect(tx, ty, unit, unit);
        }
        lastX = tx; lastY = ty;
      }
      glow(p.color, px, py, unit * (4.1 + p.seed * 5), alpha);
      ctx.fillStyle = '#fffeed';
      const tip = unit * (1 + p.seed * 1.6);
      ctx.fillRect(px - tip * .5, py - tip * .5, tip, tip);
      if (p.seed > .945 && sparkle > .34) glint(px, py, unit * 9, alpha * sparkle);
    }
  }

  function write(t, w, h, still) {
    const scale = Math.min(w * .61, h * (still ? .39 : .47)) / 366;
    const narrow = w < h * .75;
    const centre = still && !narrow ? .145 : narrow ? .183 : .197;
    const top = Math.max(narrow ? 66 : 0, h * centre - scale * 61);
    const wish = ease(2.90, 3.42, t);
    root.style.setProperty('--wish-y', (top + 146 * scale + Math.max(18, h * .043) + 9 * (1 - wish)) + 'px');
    root.style.setProperty('--wish-opacity', String(wish));
    ctx.save();
    ctx.translate(w / 2 - 183 * scale, top);
    ctx.scale(scale, scale);
    const gilt = ctx.createLinearGradient(0, 0, 0, 143);
    for (const [y, col] of [[0, '#ffe499'], [.32, '#fffde5'], [.6, '#ffca67'], [.77, '#fff5ce'], [1, '#f9ac54']]) {
      gilt.addColorStop(y, col);
    }
    letters.forEach((points, i) => {
      const u = clamp((t - 1.61 - i * .286) / .45);
      if (!u) return;
      const end = Math.floor((1 - (1 - u) ** 1.37) * 160);
      ctx.beginPath();
      for (let j = 0; j <= end; j++) {
        const p = points[j];
        ctx.lineTo(p.x + p.dx, p.y + p.dy);
      }
      for (let j = end; j >= 0; j--) {
        const p = points[j];
        ctx.lineTo(p.x - p.dx, p.y - p.dy);
      }
      ctx.fillStyle = gilt;
      ctx.shadowColor = '#ff8d28';
      ctx.shadowBlur = 11 * scale;
      ctx.globalAlpha = 1;
      ctx.fill();
      ctx.shadowBlur = 0;
      if (u < 1) {
        const tip = points[end];
        glint(tip.x, tip.y, 18, 1);
      }
      for (let j = 0; j < end; j += 4) {
        const age = t - 1.61 - i * .286 - j / 400;
        if (age < 0 || age > 1.1) continue;
        const p = points[j];
        const x = p.x + Math.sin(j * 2) * 34 * age;
        const y = p.y - Math.cos(j) * 44 * age + 29 * age * age;
        glow(pearl, x, y, 2.7, .8 * (1 - age / 1.1));
      }
    });
    if (t > 3.05) glint(366, 7, 16, Math.sin(clamp((t - 3.05) / .77) * Math.PI));
    ctx.restore();
  }

  return t => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h) return;
    const ratio = Math.min(devicePixelRatio || 1, 2, Math.sqrt(1600000 / (w * h)));
    const width = Math.round(w * ratio), height = Math.round(h * ratio);
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width; canvas.height = height;
    }
    const still = root.classList.contains('still-lake');
    const narrow = 1 - ease(.72, 1.42, w / h);
    const unit = Math.max(.72, Math.min(h, w) / 740);
    const pull = ease(.76, 1.91, t);
    const horizon = h * (.5 + (.061 + (still ? 0 : .12 * pull)) * ease(.25, 1.32, w / h) + .044 * narrow);
    root.style.setProperty('--night-ink', String(ease(.77, 1.62, t)));
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'lighter';
    for (const s of shells) {
      const age = t - s.time;
      if (age < -s.flight || age >= 1.45) continue;
      const x = w * (s.x + (s.narrowX - s.x) * narrow);
      const y = h * (s.y + (s.narrowY - s.y) * narrow);
      const radius = s.size * Math.min(h, w * .76, h * (1 - .57 * narrow));
      burst(s, age, x, y, radius, horizon, unit);
    }
    // Snapshot the sky once at water resolution. Drawing from the active
    // canvas in the loop forces WebKit to copy the entire frame per ripple.
    if (t < .46) return;
    if (echo.width !== Math.round(width / 2) || echo.height !== Math.round(height / 2)) {
      echo.width = Math.round(width / 2);
      echo.height = Math.round(height / 2);
    }
    water.globalCompositeOperation = 'copy';
    water.drawImage(canvas, 0, 0, echo.width, echo.height);
    ctx.save();
    ctx.translate(0, horizon);
    ctx.scale(1, -1);
    for (let i = 0; i < 76; i++) {
      const depth = i / 76;
      const dist = depth * (h - horizon);
      const wave = Math.sin(i * 14.7 + t * 3.6) + Math.cos(i * 4.42 - t * 1.9);
      const from = horizon - dist * (1.55 - narrow * .78) + wave * 3;
      if (from < 0) break;
      ctx.globalAlpha = (.46 + wave * .15) * (1 - depth * .42);
      ctx.drawImage(echo, 0, from * ratio / 2, echo.width, (h - horizon) * ratio / 94,
        wave * (1 + 9 * unit * depth), -dist, w, (h - horizon) / 83);
    }
    ctx.restore();
    if (t > 1.61) write(t, w, h, still);
  };
}

export function playNewYearOpening(root, signal, finish) {
  const draw = painter(root);
  const clock = { seconds: 0 };
  const film = animate(clock, {
    seconds: duration / 1000, duration, ease: 'linear',
    onUpdate: () => {
      try { draw(clock.seconds); }
      catch (_) { film.cancel(); finish(false); }
    },
    onComplete: () => finish(true)
  });
  signal.addEventListener('abort', () => film.cancel(), { once: true });
}
