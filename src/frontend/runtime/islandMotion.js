// Top-docked adaptation of MmzMing/my-blog's island-physics and
// dynamic-island-controller. MIT, see docs/licenses/firefly-mod.txt.
import { onBeforeUnmount, onMounted } from 'vue';
import { useEventListener, useMutationObserver, useRafFn, useResizeObserver } from '@vueuse/core';

const islands = new WeakMap();
export const islandFor = trigger => islands.get(trigger);
const expand = [.5, .7], collapse = [.42, .88];
const grow = [.5, .72], shrink = [.32, .95];
const press = [.16, 1], release = [.42, .45];
const clamp = (n, low, high) => Math.max(low, Math.min(high, n));
const opacity = spring => (1 - (1 - clamp(spring.x, 0, 1)) ** 3).toFixed(3);
const quiet = () => matchMedia('(prefers-reduced-motion: reduce), (forced-colors: active)').matches;

class Spring {
  constructor(x, eps) {
    this.x = this.target = x;
    this.eps = eps;
    this.v = 0;
  }
  to(target, [response, ratio]) {
    this.target = target;
    const omega = 2 * Math.PI / response;
    this.k = omega * omega;
    this.c = 2 * ratio * omega;
    this.floor = false;
  }
  settle() {
    this.x = this.target;
    this.v = 0;
  }
  step(dt, limit) {
    if (Math.abs(this.x - this.target) < this.eps && Math.abs(this.v) < this.eps * 8) {
      this.settle();
      return;
    }
    const n = Math.ceil(dt * 240), h = dt / n;
    for (let i = 0; i < n; i++) {
      this.v -= (this.k * (this.x - this.target) + this.c * this.v) * h;
      this.x += this.v * h;
    }
    // Once the panel fills, keep the overshoot but never squeeze its contents.
    if (limit && this.x >= this.target) this.floor = true;
    if (limit && this.floor && this.x < this.target) this.settle();
  }
}

// A single closed path covers the glass, inset light, outline and shadow.
// Keep the upper seam just outside the viewport, even at fractional zoom.
function outline(x, w, h, f) {
  const r = Math.min(w / 2, h / 2, 30), y = Math.min(f, h - r - .5);
  const b = x + w, k = 1 - .5523;
  return `M${x-f} -1.5 H${b+f} V0 C${b+f*k} 0 ${b} ${y*k} ${b} ${y} V${h-r} A${r} ${r} 0 0 1 ${b-r} ${h} H${x+r} A${r} ${r} 0 0 1 ${x} ${h-r} V${y} C${x} ${y*k} ${x-f*k} 0 ${x-f} 0 Z`;
}

// Paint the two gradient edges and the same inward shadow as the SVG original.
// Only grow the drawing buffer in chunks, never reallocate it on every frame.
function rim(canvas) {
  const ctx = canvas.getContext('2d');
  let scale = 0, last, colors;
  const gradient = (start, end, height) => {
    const value = ctx.createLinearGradient(0, 0, 0, height);
    value.addColorStop(0, start);
    value.addColorStop(1, end);
    return value;
  };
  return (path, w, h) => {
    if (!ctx) return;
    const dark = document.documentElement.dataset.theme === 'dark';
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    if (ratio === scale && path === last && dark === colors?.dark) return;
    last = path;
    if (dark !== colors?.dark) {
      const style = getComputedStyle(canvas);
      const color = key => style.getPropertyValue('--glass-' + key).trim();
      colors = { dark, tint: color('tint'), outline: color('outline'), shadow: color('shadow'),
        top: color('rim-top'), bottom: color('rim-bottom') };
    }
    if (scale !== ratio || canvas.width < (w + 60) * ratio || canvas.height < (h + 30) * ratio) {
      scale = ratio;
      canvas.width = Math.max(canvas.width, Math.ceil((w + 60) * ratio / 256) * 256);
      canvas.height = Math.max(canvas.height, Math.ceil((h + 30) * ratio / 256) * 256);
      canvas.style.width = canvas.width / scale + 'px';
      canvas.style.height = canvas.height / scale + 'px';
      ctx.scale(scale, scale);
    }
    ctx.clearRect(0, 0, canvas.width / scale, canvas.height / scale);
    const edge = new Path2D(path);
    // Offset the stroke so only its soft shadow lands inside the canvas.
    ctx.save();
    ctx.translate(-1024, 0);
    ctx.shadowOffsetX = 1024 * scale;
    ctx.shadowOffsetY = (dark ? 2 : 1.5) * scale;
    ctx.shadowBlur = (dark ? 12 : 6) * scale;
    ctx.shadowColor = colors.shadow;
    ctx.lineWidth = dark ? 16 : 12;
    ctx.stroke(edge);
    ctx.restore();
    ctx.fillStyle = gradient(colors.tint, 'rgb(255 255 255 / 0%)', h);
    ctx.fill(edge);
    ctx.strokeStyle = colors.outline;
    ctx.lineWidth = 1.6;
    ctx.stroke(edge);
    ctx.strokeStyle = gradient(colors.top, colors.bottom, h);
    ctx.lineWidth = 1.1;
    ctx.stroke(edge);
  };
}

export function useIslandMotion(surface) {
  const width = new Spring(0, .2), height = new Spring(0, .2);
  const face = new Spring(1, .01), content = new Spring(0, .01), poke = new Spring(0, .004);
  const springs = [width, height, face, content, poke];
  let trigger, glass, draw, panel, observer, finish, small, large;
  let closing = false, pressed = false, frameInterval = 1000 / 60;
  const frames = useRafFn(({ delta }) => {
    // VueUse supplies zero for the first delta, including after a pause.
    // Start one display frame into the motion like the blog's always-running loop.
    if (delta > 0 && delta < 20) frameInterval = delta;
    const dt = clamp((delta || frameInterval) / 1000, 1 / 240, 1 / 30);
    if (panel && !closing && content.target === 0 &&
        Math.min(width.x / large.width, height.x / large.height) >= .86) {
      content.to(1, grow);
      panel.dataset.islandRevealed = '';
    }
    for (const spring of springs) spring.step(dt, panel && !closing && (spring === width || spring === height));
    paint();
    if (springs.every(s => s.x === s.target && !s.v)) done();
  }, { immediate: false });

  function paint() {
    const p = clamp(poke.x, -.5, 1.2);
    const w = width.x * (1 + .05 * p), h = height.x * (1 - .16 * p);
    const shoulder = 13 + Math.min(12, (Math.abs(width.v) + Math.abs(height.v)) * .012);
    const path = outline(30, w, h, shoulder);
    const layer = surface.value;
    layer.style.width = (w + 60) + 'px';
    layer.style.height = h + 'px';
    glass.style.clipPath = 'path("' + path + '")';
    draw(path, w, h);
    trigger.style.setProperty('--island-face', opacity(face));
    trigger.style.setProperty('--island-squash', (1 - p * .16).toFixed(3));
    if (!panel) return;
    panel.style.opacity = opacity(content);
    const dx = Math.max(0, (large.width - w) / 2);
    panel.style.clipPath = w >= large.width && h >= large.height ? '' :
      `inset(0px ${dx}px ${Math.max(0, large.height - h)}px round 0 0 30px 30px)`;
  }
  function done() {
    frames.pause();
    if (panel && !closing) delete panel.dataset.menuPhase;
    const complete = finish;
    finish = null;
    complete?.();
  }
  function run() {
    if (!quiet() && !document.hidden) return frames.resume();
    if (panel && !closing) content.to(1, grow);
    for (const s of springs) s.settle();
    paint();
    done();
  }
  function resize() {
    const rect = trigger?.getBoundingClientRect();
    if (!rect?.width || !rect.height) {
      if (closing) done();
      return;
    }
    small = rect;
    if (panel && !closing) {
      large = panel.getBoundingClientRect();
      if (width.target === large.width && height.target === large.height) return;
      width.to(large.width, expand);
      height.to(large.height, expand);
      // Keep the reveal mask aligned on the same frame as a layout change.
      paint();
    } else {
      width.to(small.width, collapse);
      height.to(small.height, collapse);
      if (!panel) {
        width.settle();
        height.settle();
        paint();
        return;
      }
    }
    run();
  }
  function attach(el, complete) {
    panel = el;
    closing = false;
    finish = complete;
    pressed = false;
    poke.to(0, release);
    face.to(0, shrink);
    content.to(0, shrink);
    el.dataset.island = '';
    el.style.opacity = '0';
    el.style.clipPath = 'inset(50%)';
    observer.observe(el);
    resize();
    return {
      pull(delta) {
        if (quiet() || closing || el.dataset.menuPhase) return true;
        if (delta === null) {
          height.to(large.height, expand);
          run();
        } else {
          height.x = clamp(large.height + delta * .65, small.height, large.height + 36);
          height.v = 0;
          paint();
        }
        return true;
      },
      close(callback) {
        closing = true;
        el.dataset.menuPhase = 'closing';
        finish = callback;
        face.to(1, grow);
        content.to(0, shrink);
        resize();
      },
      dispose() {
        observer.unobserve(el);
        panel = finish = null;
        closing = false;
        frames.pause();
        face.to(1, grow);
        content.to(0, shrink);
        for (const s of springs) s.settle();
        resize();
      }
    };
  }

  function pressure(value) {
    if (panel || quiet() || Math.abs(poke.target - value) < .01) return;
    poke.to(value, value ? press : release);
    run();
  }
  function releasePointer() { pressed = false; pressure(0); }
  const button = () => surface.value?.parentElement;
  useEventListener(button, 'pointermove', e => {
    if (!small || pressed || panel || e.pointerType !== 'mouse') return;
    const x = 2 * (e.clientX - small.left) / small.width - 1;
    const y = 2 * (e.clientY - small.top) / small.height - 1;
    pressure((1 - Math.min(1, Math.hypot(x, y))) ** 1.4);
  });
  useEventListener(button, 'pointerdown', e => {
    if (e.button === 0) { pressed = true; pressure(1); }
  });
  useEventListener(button, ['pointerleave', 'pointercancel', 'pointerup'], releasePointer);
  useEventListener(document, 'visibilitychange', () => { if (document.hidden && frames.isActive.value) run(); });
  useResizeObserver(button, resize);
  useMutationObserver(document.documentElement, () => { if (trigger) paint(); }, { attributes: true, attributeFilter: ['data-theme'] });
  onMounted(() => {
    trigger = button();
    glass = surface.value.firstElementChild;
    draw = rim(surface.value.querySelector('canvas'));
    observer = new ResizeObserver(resize);
    islands.set(trigger, attach);
    resize();
  });
  onBeforeUnmount(() => {
    // A route change or the software keyboard can remove the trigger first.
    if (panel) {
      panel.removeAttribute('data-island');
      panel.style.opacity = panel.style.clipPath = '';
      done();
    }
    islands.delete(trigger);
    observer?.disconnect();
    frames.pause();
    trigger = null;
  });
}
