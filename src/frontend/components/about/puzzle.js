// Adapted from MmzMing/my-blog under MIT. See docs/licenses/firefly-mod.txt.
const round = (value) => Number(value.toFixed(2));
function createSeededRandom(seed) {
  let value = seed >>> 0;
  return () => {
    value += 1831565813;
    let result = value;
    result = Math.imul(result ^ result >>> 15, result | 1);
    result ^= result + Math.imul(result ^ result >>> 7, result | 61);
    return ((result ^ result >>> 14) >>> 0) / 4294967296;
  };
}
const UNFOLDED_LAYOUT = [
  // 向上展开
  [6.6, 26.8, 0.79, 6, 1],
  [18.5, 15.6, 0.58, 7],
  [42.5, 19.8, 0.31, 8, 7],
  [55.7, 11.4, 0.83, 9, 2],
  [80.9, 18.1, 0.49, 10, 5],
  [93.4, 26, 0.9, 11],
  // 最先拉开的横条
  [12.8, 47.3, 0.39, -1],
  [27.3, 37.4, 0.14, 6],
  [44.9, 48.5, 0, 7],
  [60.9, 34, 0.25, 8],
  [76.8, 50.3, 0.13, 9],
  [90.7, 42.4, 0.5, 10],
  // 向下展开
  [15.5, 71.1, 0.56, 6, 13],
  [30.1, 69.5, 0.26, 7, 8],
  [50, 81.6, 0.68, 8, 15],
  [61.7, 69.3, 0.14, 9, 10],
  [77.4, 77.8, 0.68, 10, 15],
  [91.1, 67.6, 0.82, 11, 16],
  // 从上下两排继续分叉
  [5.4, 62.9, 0.95, 12, 6],
  [22.7, 86.6, 0.78, 13, 12],
  [31, 12.2, 0.88, 1, 2],
  [41, 72.5, 0.95, 13, 14],
  [70.4, 20, 0.97, 4, 9],
  [86.4, 85.7, 0.92, 16, 17]
];
export function createHeroTileLayout({
  rows: rows2,
  columns: columns2,
  seed
}) {
  const random = createSeededRandom(seed);
  const stripRow = Math.floor((rows2 - 1) / 2);
  const order = Array.from({ length: rows2 * columns2 }, (_, index) => index);
  for (let index = order.length - 1; index > 0; index--) {
    const swapIndex = Math.floor(random() * (index + 1));
    [order[index], order[swapIndex]] = [order[swapIndex], order[index]];
  }
  return order.map((rank, slot) => {
    const row = Math.floor(slot / columns2);
    const lane = slot % columns2;
    const shift = row === stripRow ? 0 : row % 2 === 0 ? 1 : -1;
    const neighbor = lane + (lane % 2 === 0 ? shift : -shift);
    const column = neighbor < 0 || neighbor >= columns2 ? lane : neighbor;
    const point = rows2 === 4 && columns2 === 6 ? UNFOLDED_LAYOUT[slot] : null;
    const direction = Math.sign(row - stripRow);
    const origin = direction ? slot - direction * columns2 : slot - 1;
    return {
      row,
      column,
      isStrip: row === stripRow,
      order: rank,
      x: point?.[0] ?? (lane + 0.5) * 100 / columns2,
      y: point?.[1] ?? (row + 0.5) * 100 / rows2,
      depth: point?.[2] ?? round(random()),
      origin: point?.[3] ?? (direction || lane ? origin : -1),
      link: point?.[4]
    };
  });
}
export const HERO_DOLL_END_SHARE = 0.85;
const GUIDE_REVEAL_TIME = 0.75;
const GUIDE_REVEAL_DURATION = 0.16;
const PHOTO_SETTLE_DURATION = 0.36;
const PHOTO_SETTLE_END = GUIDE_REVEAL_TIME + PHOTO_SETTLE_DURATION;
const INTRO_REVEAL_TIME = PHOTO_SETTLE_END - 0.045;
const DIALOGUE_REVEAL_TIME = PHOTO_SETTLE_END;
const DIALOGUE_REVEAL_DURATION = 0.11;
const GREETING_REVEAL_TIME = DIALOGUE_REVEAL_TIME + 0.03;
const INTERACTION_HOLD_START = DIALOGUE_REVEAL_TIME + DIALOGUE_REVEAL_DURATION;
const STRIP_READY = 0.09;
const STRIP_OPEN = 0.2;
const ROWS_OPEN = 0.38;
const ASSEMBLE_START = 0.4;
const ASSEMBLE_END = 0.72;
const GROUP_SIZE = 4;
const GROUP_STAGGER = 0.055;
const GROUP_DURATION = 1.2;
const HERO_SCROLL_BUDGET = [
  [0, 0],
  [STRIP_READY, 0.08],
  [STRIP_OPEN, 0.17],
  [ROWS_OPEN, 0.32],
  [ASSEMBLE_START, 0.34],
  [ASSEMBLE_END, 0.58],
  [GUIDE_REVEAL_TIME, 0.6],
  // 纸面开始显现
  [0.91, 0.686],
  // 整图铺满纸面
  [PHOTO_SETTLE_END, 0.794],
  [INTERACTION_HOLD_START, HERO_DOLL_END_SHARE]
];
const clamp = (value) => Math.max(0, Math.min(1, value));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (value) => {
  const t = clamp(value);
  return t * t * (3 - 2 * t);
};
const rows = 4, columns = 6;
export const layout = createHeroTileLayout({ rows, columns, seed: 20260814 });
export function puzzleTime(distance, head) {
  const share = clamp(distance / head);
  for (let i = 1; i < HERO_SCROLL_BUDGET.length; i++) {
    const [end, b] = HERO_SCROLL_BUDGET[i];
    if (share > b) continue;
    const [start, a] = HERO_SCROLL_BUDGET[i - 1];
    return lerp(start, end, (share - a) / (b - a));
  }
  return INTERACTION_HOLD_START;
}
export function mountPuzzle(hero, scene) {
  const find = (name) => hero.querySelector(".home-hero__" + name);
  const mosaic = find("mosaic-frame"), links = find("mosaic-links").querySelector("path");
  const grid = find("mosaic-grid"), complete = find("mosaic-complete"), paper = find("paper");
  const line = find("mosaic-line"), backdrop = find("backdrop"), guides = hero.querySelector(".home-guide__guides");
  const album = find("album"), credit = find("credit");
  const tiles = Array.from(grid.querySelectorAll(".home-hero__mosaic-tile"), (element, index) => {
    const tile = layout[index];
    return {
      ...tile,
      element,
      lane: index % columns,
      strip: tile.isStrip ? element.firstElementChild : null,
      connections: [tile.origin, tile.link].filter((i) => i >= 0),
      openX: tile.x / 100,
      openY: tile.y / 100,
      scale: 0,
      x: 0,
      y: 0
    };
  });
  const mosaicGeometry = {
    heroWidth: 0,
    heroHeight: 0,
    width: 1,
    height: 1,
    scale: 1,
    x: 0
  };
  const measureMosaic = () => {
    if (!mosaic) return false;
    const style = getComputedStyle(mosaic);
    const heroWidth = hero.clientWidth;
    const heroHeight = hero.clientHeight;
    const width = Math.max(1, Number.parseFloat(style.width));
    const height = Math.max(1, Number.parseFloat(style.height));
    const printHeight = Number(style.getPropertyValue("--hero-print-height"));
    const scale = Math.max(
      heroWidth / width,
      heroHeight * printHeight / height
    );
    const hasChanged = heroWidth !== mosaicGeometry.heroWidth || heroHeight !== mosaicGeometry.heroHeight || width !== mosaicGeometry.width || height !== mosaicGeometry.height || scale !== mosaicGeometry.scale;
    Object.assign(mosaicGeometry, {
      heroWidth,
      heroHeight,
      width,
      height,
      scale,
      // 画面中心略向右取景，窄屏也能看到撑伞的人。
      x: (heroWidth - width * scale) * (0.06 + 0.15 * clamp((1.1 - heroWidth / heroHeight) * 2))
    });
    return hasChanged;
  };
  const stripRow = Math.floor((rows - 1) / 2);
  const groupCount = Math.ceil(tiles.length / GROUP_SIZE);
  const groupSpan = groupCount - 1 + GROUP_DURATION + (GROUP_SIZE - 1) * GROUP_STAGGER;
  const drawLinks = (opacity) => {
    if (!links) return;
    links.style.opacity = String(opacity);
    if (!opacity) return;
    let path = "";
    for (const tile of tiles) {
      if (!tile.scale) continue;
      for (const index of tile.connections) {
        const neighbor = tiles[index];
        if (!neighbor?.scale) continue;
        path += `M${tile.x.toFixed(1)} ${tile.y.toFixed(1)}L${neighbor.x.toFixed(1)} ${neighbor.y.toFixed(1)}`;
      }
    }
    links.setAttribute("d", path);
  };
  const unfoldOrder = [...tiles].sort(
    (a, b) => Math.abs(a.row - stripRow) - Math.abs(b.row - stripRow)
  );
  let lastTileTime = -1;
  const renderTiles = (time) => {
    const t = Math.min(time, ASSEMBLE_END);
    if (t === lastTileTime) return;
    lastTileTime = t;
    const { heroWidth, heroHeight, width, height } = mosaicGeometry;
    const tileWidth = width / columns;
    const tileHeight = height / rows;
    const stripWidth = heroWidth * 0.442 / columns;
    const stripHeight = Math.max(
      stripWidth * tileHeight / tileWidth,
      Math.min(heroHeight * 0.186, stripWidth * 1.42)
    );
    const reveal = smooth((t - 0.035) / (STRIP_READY - 0.035));
    const spread = smooth((t - STRIP_READY) / (STRIP_OPEN - STRIP_READY));
    const unfold = (t - STRIP_OPEN) / (ROWS_OPEN - STRIP_OPEN);
    const assemble = (t - ASSEMBLE_START) / (ASSEMBLE_END - ASSEMBLE_START);
    const fit = Math.min(1, heroHeight * 0.2 / tileHeight);
    const step = lerp(
      stripWidth,
      heroWidth * 0.535 / Math.max(1, columns - 1),
      spread
    );
    const wideScale = Math.min(fit, step * 0.79 / tileWidth);
    const wideHeight = Math.max(
      wideScale * tileHeight,
      Math.min(stripHeight, wideScale * tileWidth)
    );
    const sx = lerp(stripWidth / tileWidth, wideScale, spread);
    const sy = lerp(stripHeight / tileHeight, wideHeight / tileHeight, spread);
    for (const tile of unfoldOrder) {
      const { element, lane, row, depth, strip, order } = tile;
      const band = row - stripRow;
      const delay = Math.abs(lane - (columns - 1) / 2) * 0.035;
      const start = band === 0 ? 0 : band < 0 ? 0.27 : band * 0.2;
      const open = smooth((unfold - start - delay) / 0.5);
      const group = Math.floor(order / GROUP_SIZE);
      const lag = order % GROUP_SIZE * GROUP_STAGGER;
      const join = smooth(
        (assemble * groupSpan - group - lag) / GROUP_DURATION
      );
      const targetX = (tile.column + 0.5) * tileWidth;
      const targetY = (row + 0.5) * tileHeight;
      const openX = width / 2 + (tile.openX - 0.5) * heroWidth;
      const openY = height / 2 + (tile.openY - 0.5) * heroHeight;
      const openScale = fit * (1.12 - depth * 0.825);
      let scaleY;
      if (strip) {
        const offset = lane - (columns - 1) / 2;
        const x = width / 2 + offset * step;
        const y = height / 2 + (tile.openY - 0.44) * heroHeight * spread * 0.12;
        tile.x = lerp(lerp(x, openX, open), targetX, join);
        tile.y = lerp(lerp(y, openY, open), targetY, join);
        tile.scale = lerp(lerp(sx, openScale, open), 1, join);
        scaleY = lerp(lerp(sy, openScale, open), 1, join);
        strip.style.transform = scaleY !== tile.scale ? `scaleX(${scaleY / tile.scale})` : "";
        element.style.clipPath = reveal < 1 ? `inset(${(1 - reveal) * 50}% 0)` : "";
        element.style.opacity = String(Math.min(1, reveal * 5));
      } else {
        const parent = tiles[tile.origin];
        tile.x = lerp(lerp(parent.x, openX, open), targetX, join);
        tile.y = lerp(lerp(parent.y, openY, open), targetY, join);
        tile.scale = lerp(openScale * open, 1, join);
        scaleY = tile.scale;
        element.style.opacity = String(smooth(open * 3));
      }
      const distance = depth * open * (1 - join);
      element.style.transform = join === 1 ? "" : `translate3d(${tile.x - targetX}px,${tile.y - targetY}px,0) scale(${tile.scale},${scaleY})`;
      element.style.filter = distance > 0 ? `blur(${distance ** 2 * 3}px) brightness(${1 - distance * 0.32})` : "";
    }
    drawLinks(
      smooth((unfold - 0.06) / 0.32) * (1 - smooth(assemble * groupCount))
    );
  };
  function show(element, value) {
    element.style.opacity = String(value);
    element.style.visibility = value > 0 ? "visible" : "hidden";
  }
  function render(time, resize = false) {
    if (resize || !mosaicGeometry.heroWidth) {
      measureMosaic();
      lastTileTime = -1;
    }
    const progress = (start, duration) => clamp((time - start) / duration);
    const easeInOut = (t2, n) => t2 < 0.5 ? Math.pow(2 * t2, n) / 2 : 1 - Math.pow(2 - 2 * t2, n) / 2;
    const squeeze = easeInOut(progress(6e-3, 0.047), 2);
    line.style.transform = "translate(-50%, -50%) scale(" + (1 - 0.12 * squeeze) + "," + (1 - 0.96 * squeeze) + ")";
    show(line, 1 - progress(0.035, 0.018));
    renderTiles(time);
    show(grid, Number(time < GUIDE_REVEAL_TIME));
    show(complete, progress(ASSEMBLE_END, GUIDE_REVEAL_TIME - ASSEMBLE_END));
    const zoom = progress(GUIDE_REVEAL_TIME, PHOTO_SETTLE_DURATION);
    const t = easeInOut(zoom, 3);
    mosaic.style.transform = "translate3d(" + mosaicGeometry.x * t + "px,0,0) scale(" + lerp(1, mosaicGeometry.scale, t) + ")";
    paper.style.opacity = String(zoom * zoom);
    const ink = progress(GUIDE_REVEAL_TIME, GUIDE_REVEAL_DURATION);
    backdrop.style.opacity = guides.style.opacity = String(1 - (1 - ink) ** 3);
    guides.style.setProperty("--corner-draw", String(easeInOut(ink, 2)));
    guides.style.setProperty("--rule-growth", String(1 - (1 - zoom) ** 3));
    const reveal = 1 - (1 - progress(INTRO_REVEAL_TIME, 0.045)) ** 3;
    show(album, reveal);
    show(credit, reveal);
    scene(time >= INTRO_REVEAL_TIME, 1 - (1 - progress(DIALOGUE_REVEAL_TIME, DIALOGUE_REVEAL_DURATION)) ** 4, time >= GREETING_REVEAL_TIME);
  }
  return render;
}
