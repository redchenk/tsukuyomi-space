// The face of Yachiyo's umbrella is a single rose spiral on red paper.
// Work in bamboo lengths, then project each panel onto the screen. No
// texture files or independent animation clock are needed by this scene.
export const RIB_COUNT = 24;
const RIB = 480;
const HANDLE = 830;
const JOINT = 146;
const STEP = 2 * Math.PI / RIB_COUNT;
const RAD = Math.PI / 180;
const mix = (a, b, t) => a + (b - a) * t;

function ramp(t, a, b) {
  const u = Math.max(0, Math.min(1, (t - a) / (b - a)));
  return u * u * (3 - 2 * u);
}

const directions = Array.from({ length: RIB_COUNT }, (_, i) => {
  const angle = i * STEP - 0.37;
  return { x: Math.cos(angle), y: Math.sin(angle) };
});

// In the local frame +y goes down the shaft and +z points at the viewer.
// The runner and a fixed joint on each rib form an isosceles triangle.
export function parasolPose(progress) {
  const open = ramp(progress, .16, .49);
  // Let the canopy settle before the camera moves along the shaft.
  // Rotate the material around the shaft without moving the grip with it.
  const turn = ramp(progress, .52, .975);
  const spin = 146 * RAD * turn;
  const tilt = (84 - 51 * ramp(progress, .20, .505) - 29 * turn) * RAD;
  const angle = mix(4.4, 79, open) * RAD;
  const roll = (13 + 11 * ramp(progress, .115, .52) - 5 * turn) * RAD;
  const radius = RIB * Math.sin(angle);
  const depth = RIB * Math.cos(angle);
  const sin = Math.sin(tilt), cos = Math.cos(tilt);
  const c = Math.cos(spin), s = Math.sin(spin);
  const tips = directions.map(dir => {
    const x = radius * (dir.x * c - dir.y * s);
    const y = radius * (dir.y * c + dir.x * s);
    return { x, y: depth * sin + y * cos, z: depth * cos - y * sin };
  });
  return { open, roll, tips, sin, turn, runner: 2 * JOINT * Math.cos(angle) };
}

function line(ctx, a, b, width, color) {
  ctx.beginPath();
  ctx.moveTo(a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  ctx.stroke();
}

function bamboo(ctx, a, b, width, lit) {
  line(ctx, a, b, width + 2.2, '#54222b');
  line(ctx, a, b, width, lit ? '#cc8c4c' : '#995233');
  line(ctx, a, b, width * .34, lit ? '#efb76f' : '#c78349');
}

function wood(ctx, y, width, length) {
  const x = -width / 2;
  const paint = ctx.createLinearGradient(x, 0, -x, 0);
  paint.addColorStop(0, '#814028');
  paint.addColorStop(.25, '#e1a259');
  paint.addColorStop(.44, '#f8ca83');
  paint.addColorStop(.8, '#d58b45');
  paint.addColorStop(1, '#92432b');
  ctx.beginPath();
  ctx.roundRect(x, y, width, length, Math.min(4, length / 2));
  ctx.fillStyle = paint;
  ctx.fill();
  ctx.strokeStyle = '#663027';
  ctx.lineWidth = 1.6;
  ctx.stroke();
}

function shaft(ctx, pose) {
  const length = HANDLE * pose.sin;
  wood(ctx, 0, 14, length);
  for (const joint of [.38, .72, .987]) wood(ctx, joint * length - 2, 15, 5);
  wood(ctx, -13, 33, 27);
  const runner = pose.runner * pose.sin;
  for (const tip of pose.tips) {
    const joint = { x: tip.x * JOINT / RIB, y: tip.y * JOINT / RIB };
    bamboo(ctx, { x: Math.sign(tip.x) * 7, y: runner }, joint, 3, false);
  }
  wood(ctx, runner - 6, 22, 33);
  wood(ctx, runner - 7, 27, 10);
  wood(ctx, runner + 20, 24, 6);
}

// A folded bundle is wider than the grip. Let the paper bow away from
// the bamboo at the collar until the pleats are pulled taut.
function fold(tip, dir, gather) {
  return {
    x: dir.x * gather,
    cx: tip.x * .5 + dir.x * gather * 1.7,
    cy: tip.y * .5
  };
}

// Map the flat paper design into a triangle bounded by two projected ribs.
// The ink follows its own panel even as it turns edge-on or folds over.
function paper(ctx, panel, spiral, color, open) {
  const { a, b, u, v, start, end, outside } = panel;
  const det = (u.x * v.y - u.y * v.x) * RIB;
  const ax = (a.x * v.y - b.x * u.y) / det;
  const ay = (a.y * v.y - b.y * u.y) / det;
  const bx = (b.x * u.x - a.x * v.x) / det;
  const by = (b.y * u.x - a.y * v.x) / det;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(start.x, 0);
  ctx.quadraticCurveTo(start.cx, start.cy, a.x, a.y);
  ctx.lineTo(b.x, b.y);
  ctx.quadraticCurveTo(end.cx, end.cy, end.x, 0);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.clip();
  ctx.transform(ax, ay, bx, by, 0, 0);
  ctx.fillStyle = outside ? '#ffb3ac88' : '#fbb8bd69';
  ctx.fill(spiral);
  // Shade across the width of the unfolded panel, so the shadows stay
  // aligned with the bamboo even when the rim is almost edge-on.
  const ridge = ctx.createLinearGradient(u.x * RIB, u.y * RIB, v.x * RIB, v.y * RIB);
  ridge.addColorStop(0, '#7d152c');
  ridge.addColorStop(.48, '#4c0b27');
  ridge.addColorStop(.54, '#ff9995');
  ridge.addColorStop(1, '#df5147');
  ctx.globalAlpha = .02 + .39 * (1 - open);
  ctx.fillStyle = ridge;
  ctx.fillRect(-RIB, -RIB, RIB * 2, RIB * 2);
  ctx.restore();
  line(ctx, a, b, 1.65, outside ? '#84152d' : '#7c2537');
}

const origin = { x: 0, y: 0 };
function draw(ctx, pose, spiral) {
  const { open, tips } = pose;
  const gather = 14 * (1 - ramp(open, 0, .34));
  const folds = tips.map((point, i) => fold(point, directions[i], gather));
  const panels = tips.map((a, i) => {
    const j = (i + 1) % RIB_COUNT;
    const b = tips[j];
    return {
      a, b, u: directions[i], v: directions[j], start: folds[i], end: folds[j],
      outside: a.x * b.y < b.x * a.y
    };
  });
  // The rear half is seen through the opening. Near-facing folds occlude
  // both the stretcher and the handle until the rim has swung past them.
  const red = ctx.createLinearGradient(-80, -190, 285, 424);
  red.addColorStop(0, '#942e48');
  red.addColorStop(.52, '#a82343');
  red.addColorStop(1, '#d01c42');
  for (const panel of panels) {
    if (!panel.outside) paper(ctx, panel, spiral, red, open);
  }
  for (const { a, outside } of panels) {
    if (!outside) bamboo(ctx, origin, a, 4.3, a.x > 100 || a.y < -110);
  }
  shaft(ctx, pose);
  for (const panel of panels) {
    if (panel.outside) paper(ctx, panel, spiral, red, open);
  }
  for (const { a, start, outside } of panels) {
    if (outside) {
      ctx.beginPath();
      ctx.moveTo(start.x, 0);
      ctx.quadraticCurveTo(start.cx, start.cy, a.x, a.y);
      ctx.strokeStyle = '#ff9a9680';
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }
    const end = { x: a.x * 1.018, y: a.y * 1.018 };
    bamboo(ctx, a, end, 5.4, a.z > 0);
    line(ctx, end, end, 4, '#ffda94');
  }
  if (open < .8) {
    ctx.globalAlpha = 1 - ramp(open, .36, .8);
    wood(ctx, -24, 23, 25);
    wood(ctx, -10, 32, 12);
    ctx.globalAlpha = 1;
  }
}

export function createParasol(canvas) {
  const ctx = canvas.getContext('2d');
  const spiral = new Path2D('M-180 -14 C-226 -86 -173 -208 -44 -260 C165 -331 356 -175 364 57 C369 181 354 253 312 335 C114 556 -271 591 -516 64 C-260 362 89 257 184 83 C254 -84 101 -244 -39 -172 C-152 -115 -188 -62 -180 -14Z');
  return (progress, width, height) => {
    if (!ctx || !width || !height) return;
    const pose = parasolPose(progress);
    const { open, roll, sin, turn } = pose;
    const dpr = Math.min(devicePixelRatio, 2.5, Math.sqrt(2700000 / (width * height)));
    const w = Math.round(width * dpr), h = Math.round(height * dpr);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);
    // Zoom in projected space. A diagonal-sized canopy covers the corners
    // on both tall phones and wide displays without enlarging the canvas.
    const diameter = mix(Math.min(w * 1.25, h * .71), Math.min(w * .93, h * .89), open);
    const zoom = (1.19 * Math.hypot(w, h) / diameter) ** ramp(progress, .52, .865);
    const scale = diameter * zoom / (2 * RIB);
    // Follow the centre of the silhouette, not the crown. The top of the
    // shaft naturally sinks toward the middle as the far edge rises.
    const rim = Math.min(...pose.tips.map(tip => tip.x * Math.sin(roll) + tip.y * Math.cos(roll)));
    const far = Math.min(-24, rim) - Math.max(0, 120 - Math.abs(rim + 24)) ** 2 / 480;
    const grip = HANDLE * sin * Math.cos(roll);
    const axis = mix(HANDLE * sin * .47, 48, open);
    // Settle on the hub before it becomes the centre of the circular wipe.
    const focus = 1 - ramp(progress, .52, .77);
    ctx.translate(w / 2 + axis * Math.sin(roll) * scale * focus,
      h * (.519 - .019 * turn) - (grip + far) * scale * focus / 2);
    ctx.rotate(roll);
    ctx.scale(scale, scale);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    draw(ctx, pose, spiral);
  };
}
