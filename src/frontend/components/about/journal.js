// Adapted from MmzMing/my-blog under MIT. See docs/licenses/firefly-mod.txt.
import { createTimeline, animate } from "animejs";
import { createParasol } from "./parasol";
import { useResizeObserver, useEventListener } from "@vueuse/core";
import { onMounted, onBeforeUnmount } from "vue";
const REVEAL_CATCH_UP_DURATION = 1.02;
const STAGE_MIN_DURATION = 0.14;
const STAGE_MAX_DURATION = 0.62;
// First screen enters from below. Five more carry the intro up to the first photograph.
const REVEAL_SCREENS = 6;
const PARASOL_END = 0.175;
const PARASOL_BLEND_START = 0.39;
const PARASOL_HANDOFF = 0.54;
const INTRO_START = 0.19;
const INTRO_END = 0.52;
const LINE_START = 0.545;
const LINE_END = 0.61;
const OPEN_START = 0.61;
const OPEN_END = 0.72;
const ROW_START = 0.645;
const ROW_END = 0.79;
const ASIDE_ENTER_START = 0.7;
const ASIDE_ENTER_END = 0.81;
const ASIDE_STAGGER = 0.12;
const EXIT_START = 0.845;
const EXIT_END = 0.9;
const ASIDE_EXIT_START = 0.835;
const ASIDE_EXIT_END = 0.905;
const SETTLE_START = 0.905;
const SETTLE_END = 0.997;
const PHOTO_HANDOFF = 1;
const IMAGE_STRIP_HEIGHT = 3;
const HERO_WIDTH_SHARE = 0.58;
const HERO_HEIGHT_SHARE = 0.86;
const ROW_EDGE_GAP = 20;
const TEXT_EXIT_DISTANCE = 84;
const INTRO_PUSH_GAP = 26;
const TRAVEL_START = 1.045;
const TRAVEL_END = 1.96;
const OUTRO_START = 2;
const OUTRO_END = 2.4;
const FOREGROUND_HALF_SPAN = 0.08;
const WHEEL_AXIS_IDLE = 150;
function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}
function smoothstep(value) {
  return value * value * (3 - 2 * value);
}
function easeOutBack(value) {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const x = clamp(value, 0, 1);
  return 1 + c3 * (x - 1) ** 3 + c1 * (x - 1) ** 2;
}
function progressBetween(value, start, end) {
  return clamp((value - start) / (end - start), 0, 1);
}
function setupParasol({ root, signal }) {
  const parasol = selectRequired(root, "[data-parasol]");
  const frame = selectRequired(parasol, "[data-parasol-frame]");
  const paint = createParasol(frame);
  const sky = selectRequired(parasol, "[data-parasol-sky]");
  const petals = selectRequired(parasol, "[data-parasol-petals]");
  let lastProgress;
  signal.addEventListener("abort", () => {
    delete root.dataset.parasolHold;
    delete parasol.dataset.moving;
    frame.width = frame.height = 0;
  }, { once: true });

  return (progress, sizes, force) => {
    if (lastProgress === progress && !force) return;
    lastProgress = progress;
    root.toggleAttribute("data-parasol-hold", progress < PARASOL_HANDOFF);
    const moving = progress > 0 && progress < 1;
    parasol.toggleAttribute("data-moving", moving);
    if (!moving) return;

    const enter = smoothstep(progressBetween(progress, 0, .23));
    const lift = smoothstep(progressBetween(progress, .71, .99));
    // Wash away the cards before the silhouette arrives and keep the
    // letter veiled until the departing rim has cleared the text.
    const paper = smoothstep(progressBetween(progress, 0, .16)) *
      (1 - smoothstep(progressBetween(progress, .85, .98)));
    const water = smoothstep(progressBetween(progress, .02, .235)) *
      (1 - smoothstep(progressBetween(progress, .755, 1)));
    parasol.style.setProperty("--paper", String(paper));
    sky.style.opacity = String(water);
    sky.style.transform = `translate3d(0, ${3.5 - progress * 7}%, 0)`;
    petals.style.opacity = String(water);
    petals.style.transform = `translate3d(${6 - 12 * progress}%, ${progress * 21 - 12}%, 0)`;
    const visibility = smoothstep(progressBetween(progress, .09, .215)) *
      (1 - smoothstep(progressBetween(progress, .735, .902)));
    frame.style.opacity = String(visibility);
    if (!visibility) return;
    frame.style.transform = `translate3d(${(1 - enter) * 7 - lift * 8}%, ${(1 - enter) * 16 - lift * 45}%, 0)`;
    paint(progress, Math.min(sizes.stageWidth, sizes.stageHeight), sizes.stageHeight);
  };
}
function selectRequired(root, selector) {
  const element = root.querySelector(selector);
  if (!element) throw new Error(`Missing About illustration node ${selector}`);
  return element;
}
function collectScene(scene) {
  const print = selectRequired(scene, "[data-scene-print]");
  const frame = selectRequired(print, "[data-scene-frame]");
  const layer = frame.querySelector("[data-scene-burn]");
  return {
    scene,
    print,
    frame,
    image: selectRequired(frame, "img"),
    burn: layer && {
      layer,
      cover: selectRequired(layer, "img")
    },
    copy: selectRequired(scene, "[data-scene-copy]"),
    mark: selectRequired(scene, "[data-scene-mark]"),
    sticker: scene.querySelector("[data-scene-sticker]"),
    left: 0,
    width: 0,
    overscan: 0,
    textLeft: 0,
    markLeft: 0
  };
}
function collectFlock(root) {
  const birds = Array.from(
    root.querySelectorAll("[data-journey-bird]"),
    (bird, index) => ({
      bird,
      wing: selectRequired(bird, "[data-journey-wing]"),
      lane: Math.sin(index * 2.4),
      depth: (1 + Math.cos(index * 3.7)) / 2
    })
  );
  return (progress, width, height, flight = 0) => {
    const glide = progress - 0.055 * smoothstep(progressBetween(progress, 0.76, 1));
    const gather = smoothstep(progressBetween(glide, 0.75, 1));
    for (const [index, { bird, wing, lane, depth }] of birds.entries()) {
      const order = index / birds.length;
      const delay = 0.59 * order ** 0.72;
      const t = (glide - delay) / (0.96 - 0.26 * order) + gather * order * 0.235;
      const advance = flight * (0.8 + depth * 0.35);
      const x = -0.045 + 1.11 * t + (depth - 0.5) * 0.095 * t + advance * (0.26 + order * 0.19);
      const isVisible = t > 0 && x < 1.08;
      bird.style.visibility = isVisible ? "visible" : "hidden";
      if (!isVisible) continue;
      const arc = Math.PI * t;
      const spread = lane * (Math.sin(arc) * 0.084 + t * 0.05);
      const y = 0.5 + 0.57 * Math.sin(arc) - 0.48 * t + spread - gather * 0.11 - advance * (0.13 + depth * 0.14);
      const slope = (0.57 * Math.PI * Math.cos(arc) - 0.48) * height / width;
      const angle = Math.atan(slope) * 44 + lane * 8 + flight * 12;
      const scale = (0.28 + 0.93 * t) * (0.48 + depth * 0.64) * (1 + advance * 0.36);
      const beat = Math.sin(arc * 17 + index * 3.1 + advance * 14);
      bird.style.transform = `translate3d(${x * width}px, ${y * height}px, 0) translate(-50%, -50%) rotate(${angle}deg) scale(${scale})`;
      wing.style.transform = `scaleY(${0.5 + beat * 0.56}) skewX(${beat * 13}deg)`;
    }
  };
}
// A single scroll range covers the parasol, the letter, the seven prints and the postcard.
function setupScenes(context, intro) {
  const { root, signal } = context;
  const section = selectRequired(
    root,
    "[data-home-blinds-scenes]"
  );
  const viewport = selectRequired(
    section,
    "[data-scenes-viewport]"
  );
  const stage = selectRequired(root, "[data-blinds-stage]");
  const portal = selectRequired(stage, "[data-scenes-portal]");
  const portalImage = selectRequired(
    portal,
    "[data-scenes-portal-image]"
  );
  const lead = selectRequired(root, "#parasol-start");
  const renderParasol = setupParasol(context);
  const backdrop = selectRequired(stage, "[data-blinds-backdrop]");
  const paper = selectRequired(viewport, "[data-scenes-window]");
  const track = selectRequired(paper, "[data-scenes-track]");
  const draft = selectRequired(paper, "[data-scenes-draft]");
  const foreground = selectRequired(
    paper,
    "[data-scenes-foreground]"
  );
  const passes = Array.from(
    foreground.querySelectorAll("[data-foreground-pass]"),
    (element) => ({ element, center: Number(element.dataset.foregroundPass) })
  );
  const board = selectRequired(paper, "[data-scenes-board]");
  const postcard = selectRequired(
    paper,
    "[data-journey-postcard]"
  );
  const author = selectRequired(postcard, "cite");
  const flock = selectRequired(track, "[data-scenes-flock]");
  const renderFlock = collectFlock(flock);
  const scenes = Array.from(
    track.querySelectorAll("[data-home-blinds-scene]"),
    collectScene
  );
  const first = scenes[0];
  const last = scenes[scenes.length - 1];
  const handwriting = createTimeline({ autoplay: false });
  signal.addEventListener("abort", () => handwriting.revert(), { once: true });
  for (const stroke of postcard.querySelectorAll("path")) {
    handwriting.add(stroke, { opacity: [1, 1], strokeDashoffset: [1, 0], duration: Math.max(70, stroke.getTotalLength() / 0.54), ease: "inOutSine" });
  }
  handwriting.add(author, { opacity: [0, 1], duration: 280, delay: 100 });
  let isWriting = false;
  const stageMotion = { progress: 0 };
  let stageTarget = 0;
  let isInView = false;
  let renderedProgress = Number.NaN;
  let wasInView = false;
  let galleryStart = 0;
  let galleryEnd = 0;
  let viewportTop = 0;
  let renderedViewportTop = Number.NaN;
  const sizes = {
    stageWidth: 0,
    stageHeight: 0,
    viewportHeight: 0,
    photoX: 0,
    photoY: 0,
    photoWidth: 0,
    photoHeight: 0,
    viewportScale: 0,
    gapY: 0,
    bandWidth: 0,
    heroWidth: 0,
    heroHeight: 0,
    windowWidth: 0,
    windowHeight: 0,
    travel: 0,
    outroDistance: 0
  };
  const restorePrint = () => {
    if (last.print.parentElement === postcard) {
      last.scene.prepend(last.print);
      last.scene.append(last.mark);
      track.append(flock);
      last.mark.style.removeProperty("--flight");
      last.mark.style.removeProperty("transform");
    }
    board.style.removeProperty("transform");
    board.style.removeProperty("opacity");
    postcard.style.removeProperty("visibility");
    paper.style.removeProperty("--gather");
  };
  const measure = () => {
    restorePrint();
    const stageBounds = stage.getBoundingClientRect();
    const viewportBounds = viewport.getBoundingClientRect();
    sizes.lead = lead.offsetHeight;
    sizes.stageWidth = stageBounds.width;
    sizes.stageHeight = stageBounds.height;
    sizes.viewportHeight = viewportBounds.height;
    const naturalW = portalImage.naturalWidth || 16;
    const naturalH = portalImage.naturalHeight || 9;
    const heroScale = Math.min(
      sizes.stageWidth * HERO_WIDTH_SHARE / naturalW,
      Math.min(sizes.stageHeight * HERO_HEIGHT_SHARE, Math.max(1, sizes.stageHeight - 148)) / naturalH
    );
    sizes.heroWidth = naturalW * heroScale;
    sizes.heroHeight = naturalH * heroScale;
    stage.style.setProperty(
      "--home-blinds-hero-half",
      `${sizes.heroHeight / 2}px`
    );
    const gapY = intro.measure(sizes.heroWidth, sizes.heroHeight);
    sizes.gapY = gapY;
    sizes.bandWidth = sizes.heroWidth;
    stage.style.setProperty(
      "--home-blinds-band-half",
      `${sizes.bandWidth / 2}px`
    );
    stage.style.setProperty("--home-blinds-gap-y", `${sizes.gapY}px`);
    const bounds = paper.getBoundingClientRect();
    const origin = track.getBoundingClientRect();
    sizes.windowWidth = bounds.width;
    sizes.windowHeight = bounds.height;
    for (const scene of scenes) {
      const frame = scene.print.getBoundingClientRect();
      scene.left = frame.left - origin.left;
      scene.width = frame.width;
      scene.overscan = Number.parseFloat(getComputedStyle(scene.image).width) - frame.width;
      scene.textLeft = scene.copy.getBoundingClientRect().left - origin.left;
      scene.markLeft = scene.mark.getBoundingClientRect().left - origin.left;
    }
    const end = last.scene.getBoundingClientRect();
    sizes.travel = Math.max(0, end.right - origin.left - bounds.width);
    sizes.outroDistance = sizes.viewportHeight * Number(
      getComputedStyle(section).getPropertyValue(
        "--home-blinds-outro-screens"
      )
    );
    const launchY = last.mark.getBoundingClientRect().top - origin.top;
    flock.style.setProperty(
      "--mark",
      `${launchY}px auto auto ${last.markLeft - sizes.travel}px`
    );
    const card = postcard.getBoundingClientRect();
    const print = last.print.getBoundingClientRect();
    const fromX = bounds.left + last.left - sizes.travel - card.left;
    const fromY = bounds.top + print.top - origin.top - card.top;
    postcard.style.setProperty("--from-x", `${fromX}px`);
    postcard.style.setProperty("--from-y", `${fromY}px`);
    postcard.style.setProperty("--from-width", `${print.width}px`);
    postcard.style.setProperty("--from-height", `${print.height}px`);
    const photo = first.frame.getBoundingClientRect();
    sizes.photoWidth = photo.width;
    sizes.photoHeight = photo.height;
    sizes.photoX = bounds.left - stageBounds.left + first.left + photo.width / 2;
    sizes.photoY = bounds.top - viewportBounds.top + photo.top - origin.top + photo.height / 2;
    const { naturalWidth, naturalHeight } = portalImage;
    if (!naturalWidth || !naturalHeight) return;
    sizes.viewportScale = Math.max(
      sizes.stageWidth / naturalWidth,
      sizes.stageHeight / naturalHeight
    );
    portalImage.style.width = `${naturalWidth * sizes.viewportScale}px`;
    portalImage.style.height = `${naturalHeight * sizes.viewportScale}px`;
  };
  const renderPortal = (width, height, centerX, centerY, overscan) => {
    const visible = width > 1 && height > 0.5;
    portal.style.visibility = visible ? "visible" : "hidden";
    if (!visible) return;
    const left = clamp(centerX - width / 2, 0, sizes.stageWidth);
    const right = clamp(centerX + width / 2, 0, sizes.stageWidth);
    const top = clamp(centerY - height / 2, 0, sizes.stageHeight);
    const bottom = clamp(centerY + height / 2, 0, sizes.stageHeight);
    portal.style.clipPath = `inset(${top}px ${sizes.stageWidth - right}px ${sizes.stageHeight - bottom}px ${left}px)`;
    const { naturalWidth, naturalHeight } = portalImage;
    if (!naturalWidth || !naturalHeight || sizes.viewportScale <= 0) {
      portalImage.style.transform = "translate(-50%, -50%)";
      return;
    }
    const scale = Math.max(
      (width + overscan) / (naturalWidth * sizes.viewportScale),
      height / (naturalHeight * sizes.viewportScale)
    );
    portalImage.style.transform = `translate(-50%, -50%) translate(${centerX - sizes.stageWidth / 2}px, ${centerY - sizes.stageHeight / 2}px) scale(${scale})`;
  };
  const renderBackdrop = (progress) => {
    const backdropOpacity = 1 - smoothstep(progressBetween(progress, EXIT_START, SETTLE_END));
    backdrop.style.opacity = String(backdropOpacity);
    backdrop.style.visibility = backdropOpacity > 0 ? "visible" : "hidden";
    const horizontal = smoothstep(
      progressBetween(progress, LINE_START, LINE_END)
    );
    const open = smoothstep(progressBetween(progress, OPEN_START, OPEN_END));
    const settle = smoothstep(
      progressBetween(progress, SETTLE_START, SETTLE_END)
    );
    let width = sizes.heroWidth * horizontal;
    let height = IMAGE_STRIP_HEIGHT * horizontal;
    let centerX = sizes.stageWidth / 2;
    let centerY = sizes.gapY;
    if (open > 0) {
      height += (sizes.heroHeight - height) * open;
      centerY += (sizes.stageHeight / 2 - centerY) * open;
    }
    if (settle > 0) {
      width += (sizes.photoWidth - width) * settle;
      height += (sizes.photoHeight - height) * settle;
      centerX += (sizes.photoX - centerX) * settle;
      centerY += (sizes.photoY + viewportTop - centerY) * settle;
    }
    renderPortal(width, height, centerX, centerY, first.overscan * settle);
    stage.style.setProperty("--home-blinds-image-half", `${width / 2}px`);
    stage.style.setProperty("--home-blinds-image-height", `${height}px`);
    stage.style.setProperty("--home-blinds-image-center", `${centerY}px`);
    intro.render(progress, centerY, height);
  };
  const renderForeground = (progress) => {
    for (const { element, center } of passes) {
      const distance = (center - progress) / FOREGROUND_HALF_SPAN;
      const visible = Math.abs(distance) < 1;
      element.style.visibility = visible ? "visible" : "hidden";
      if (visible) {
        const x = distance * sizes.windowWidth * 0.63;
        foreground.style.transform = `translate3d(${x}px, 0, 0)`;
      }
    }
  };
  // Move the original last print and flock to avoid an image swap at the fold.
  const renderPostcard = (outro) => {
    if (outro === 0) {
      if (last.print.parentElement === postcard) restorePrint();
      if (isWriting) {
        handwriting.pause().seek(0);
        isWriting = false;
      }
      return;
    }
    if (last.print.parentElement !== postcard) {
      postcard.append(last.print);
      flock.style.removeProperty("transform");
      flock.append(last.mark);
      paper.append(flock);
    }
    const tilt = smoothstep(progressBetween(outro, 0, 0.34));
    const gather = smoothstep(progressBetween(outro, 0.34, 0.62));
    const center = smoothstep(progressBetween(outro, 0.04, 0.58));
    board.style.transform = `perspective(${sizes.windowHeight * 1.6}px) rotateX(${90 * tilt}deg)`;
    board.style.opacity = String(
      1 - smoothstep(progressBetween(tilt, 0.68, 1))
    );
    postcard.style.visibility = "visible";
    postcard.style.setProperty("--center", String(center));
    postcard.style.setProperty("--rest", String(1 - center));
    paper.style.setProperty("--gather", String(gather));
    if (gather === 1 && !isWriting) {
      handwriting.restart();
      isWriting = true;
    } else if (gather === 0 && isWriting) {
      handwriting.pause().seek(0);
      isWriting = false;
    }
  };
  const renderJourney = (position) => {
    const outro = progressBetween(position, OUTRO_START, OUTRO_END);
    renderPostcard(outro);
    const appear = smoothstep(
      progressBetween(position, SETTLE_START, PHOTO_HANDOFF)
    );
    paper.style.opacity = String(appear);
    if (!appear) {
      if (first.scene.classList.contains("is-reading")) {
        for (const { scene } of scenes) scene.classList.remove("is-reading");
      }
      return;
    }
    const progress = progressBetween(position, TRAVEL_START, TRAVEL_END);
    const offset = progress * sizes.travel;
    const width = sizes.windowWidth;
    track.style.transform = `translate3d(${-offset}px, 0, 0)`;
    draft.style.transform = `translate3d(${-progress * width}px, 0, 0)`;
    const flight = progressBetween(outro, 0, 0.36);
    if (outro > 0) {
      const lift = Math.sin(flight * Math.PI);
      const x = width * 0.68 * flight;
      const y = -sizes.windowHeight * (0.54 * flight + 0.04 * lift);
      last.mark.style.setProperty("--flight", String(flight));
      last.mark.style.transform = `translate3d(${x}px, ${y}px, 0) rotate(${lift * 12}deg) scale(${1 + 2.5 * smoothstep(flight)})`;
    } else {
      flock.style.transform = `translate3d(${offset}px, 0, 0)`;
    }
    renderFlock(
      Math.min(position, OUTRO_START) - PHOTO_HANDOFF,
      width,
      sizes.windowHeight,
      flight
    );
    first.image.style.visibility = position < PHOTO_HANDOFF ? "hidden" : "visible";
    const secondEntry = progressBetween(
      position,
      PHOTO_HANDOFF,
      TRAVEL_START + 0.07
    );
    for (const shot of scenes) {
      const left = shot.left - offset;
      const right = left + shot.width;
      const textX = shot.textLeft - offset;
      if (textX > width) {
        shot.scene.classList.remove("is-reading");
      } else if (textX < width * 0.86 && position >= (shot === first ? 0.965 : PHOTO_HANDOFF)) {
        shot.scene.classList.add("is-reading");
      }
      if (right < -width * 0.4 || left > width * 1.28) continue;
      const markEntry = shot === first ? appear : Math.min(
        secondEntry,
        progressBetween(
          width - shot.markLeft + offset,
          width * 0.08,
          width * 0.43
        )
      );
      shot.mark.style.setProperty("--mark-entry", String(markEntry));
      const scan = shot === first ? 0.5 * clamp(right / (shot.left + shot.width), 0, 1) : clamp(right / (width + shot.width), 0, 1);
      const pan = shot === last && outro > 0 ? `calc(${-shot.overscan * scan}px * var(--rest))` : `${-shot.overscan * scan}px`;
      shot.image.style.transform = `translate3d(${pan}, 0, 0)`;
      if (shot.burn) {
        const { layer, cover } = shot.burn;
        const center = (left + shot.width / 2) / width;
        const burn = shot.image.naturalWidth ? progressBetween(0.66 - center, 0, 0.27) : 0;
        layer.hidden = burn === 1;
        layer.classList.toggle("is-burning", burn > 0 && burn < 1);
        layer.style.setProperty("--burn", String(burn));
        cover.style.transform = shot.image.style.transform;
      }
      if (shot !== first) {
        const entry = smoothstep(
          progressBetween(width - left, 0, width * 0.29)
        );
        shot.print.style.setProperty("--reveal", String(entry * appear));
      }
      if (shot.sticker) {
        const drift = (0.5 - scan) * width * 0.072;
        shot.sticker.style.translate = `${drift}px 0`;
      }
    }
  };
  function renderStage(force = false) {
    if (signal.aborted) return;
    const position = stageMotion.progress;
    if (!force && position === renderedProgress && isInView === wasInView && (position >= PHOTO_HANDOFF || viewportTop === renderedViewportTop))
      return;
    const parasol = progressBetween(position, 0, PARASOL_END);
    root.toggleAttribute("data-reading", isInView && position > 0 && position < OUTRO_END);
    renderParasol(parasol, sizes, force);
    const opacity = isInView && position < PHOTO_HANDOFF ? smoothstep(progressBetween(parasol, PARASOL_BLEND_START, PARASOL_HANDOFF)) : 0;
    if (opacity > 0 && (force || !wasInView || renderedProgress < PARASOL_END * PARASOL_BLEND_START || position > INTRO_START || renderedProgress > INTRO_START)) {
      renderBackdrop(position);
    }
    renderedProgress = position;
    renderedViewportTop = viewportTop;
    stage.style.opacity = String(opacity);
    stage.style.visibility = opacity > 0 ? "visible" : "hidden";
    if (!isInView && !wasInView && !force) return;
    wasInView = isInView;
    if (isInView) renderJourney(position);
  }
  let tween;
  // Coordinates are local to the viewport below the persistent site header.
  const syncScroll = (trigger, settle = false) => {
    if (signal.aborted) return;
    const scroll = window.scrollY;
    // Fractional viewport heights can leave scrollY just shy of the
    // handoff. Use a reachable pixel for both the fade and gallery input.
    galleryStart = Math.round(trigger.start + (REVEAL_SCREENS - 1) * sizes.stageHeight + sizes.viewportHeight);
    galleryEnd = trigger.end - sizes.viewportHeight;
    viewportTop = Math.max(0, galleryStart - sizes.viewportHeight - scroll) + Math.min(0, galleryEnd - scroll);
    stage.style.clipPath = viewportTop < 0 ? `inset(0 0 ${-viewportTop}px 0)` : "";
    isInView = scroll > trigger.start - sizes.lead && scroll < trigger.end;
    const outroStart = galleryEnd - sizes.outroDistance;
    const gallery = progressBetween(scroll, galleryStart, outroStart);
    // Give the folded umbrella its own scroll space without retiming the
    // letter, the gallery, or the original #journey deep link.
    const endOfParasol = trigger.start + (galleryStart - trigger.start) * PARASOL_END;
    const reveal = scroll < endOfParasol
      ? PARASOL_END * progressBetween(scroll, trigger.start - sizes.lead, endOfParasol)
      : progressBetween(scroll, trigger.start, galleryStart);
    const outro = progressBetween(scroll, outroStart, galleryEnd);
    renderForeground(
      progressBetween(PHOTO_HANDOFF + gallery, TRAVEL_START, TRAVEL_END)
    );
    let target = reveal + gallery + (OUTRO_END - OUTRO_START) * outro;
    if (!settle && !isInView && !wasInView && target === stageTarget) return;
    if (target !== stageTarget || settle || !isInView) {
      stageTarget = target;
      tween?.cancel();
      if (settle || !isInView) stageMotion.progress = target;
      else tween = animate(stageMotion, {
        progress: target,
        duration: clamp(Math.abs(target - stageMotion.progress) * REVEAL_CATCH_UP_DURATION, STAGE_MIN_DURATION, STAGE_MAX_DURATION) * 1e3,
        ease: "outQuart",
        onUpdate: () => renderStage()
      });
    }
    renderStage(settle);
  };
  const range = { start: 0, end: 0 };
  function refresh() {
    if (signal.aborted) return;
    measure();
    const bounds = section.getBoundingClientRect();
    range.start = bounds.top + window.scrollY - window.innerHeight;
    range.end = bounds.bottom + window.scrollY - (window.innerHeight - sizes.viewportHeight);
    syncScroll(range, true);
  }
  refresh();
  document.fonts.ready.then(refresh);
  useResizeObserver([section, viewport], refresh);
  useEventListener(window, "scroll", () => syncScroll(range), { passive: true });
  useEventListener(window, "resize", refresh, { passive: true });
  for (const image of [portalImage, ...scenes.map((s) => s.image)]) {
    image.addEventListener("load", refresh, { signal, once: true });
  }
  let lastWheelTime = Number.NEGATIVE_INFINITY;
  let horizontalGesture = false;
  viewport.addEventListener(
    "wheel",
    (event) => {
      if (event.ctrlKey || !event.cancelable)
        return;
      const scroll = window.scrollY;
      if (event.timeStamp - lastWheelTime > WHEEL_AXIS_IDLE) {
        horizontalGesture = scroll >= galleryStart && scroll <= galleryEnd && Math.abs(event.deltaX) > 1.2 * Math.abs(event.deltaY);
      }
      lastWheelTime = event.timeStamp;
      if (!horizontalGesture || scroll < galleryStart || scroll > galleryEnd)
        return;
      const unit = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? sizes.stageHeight : 1;
      event.preventDefault();
      window.scrollTo({
        top: clamp(
          scroll + event.deltaX * unit * 1.8,
          Math.ceil(galleryStart),
          Math.floor(galleryEnd)
        ),
        behavior: "instant"
      });
    },
    { passive: false, signal }
  );
  signal.addEventListener("abort", () => {
    tween?.cancel();
    restorePrint();
  }, { once: true });
}
function setupIntro(context) {
  const { root } = context;
  const intro = selectRequired(root, "[data-home-blinds-intro]");
  const normalWords = Array.from(
    intro.querySelectorAll("[data-intro-word]")
  );
  const keyWords = Array.from(
    intro.querySelectorAll("[data-intro-key]")
  );
  const list = selectRequired(intro, "[data-intro-list]");
  const halves = Array.from(
    intro.querySelectorAll("[data-intro-half]")
  );
  const items = Array.from(
    intro.querySelectorAll("[data-intro-item]")
  );
  const rowWords = Array.from(
    intro.querySelectorAll("[data-intro-row-word]")
  );
  const timeline = selectRequired(intro, "[data-intro-timeline]");
  const timelineTrack = selectRequired(
    timeline,
    "[data-intro-timeline-track]"
  );
  const timelineItems = Array.from(
    timeline.querySelectorAll("[data-intro-timeline-item]")
  );
  const alsoLabels = Array.from(
    root.querySelectorAll("[data-intro-also]")
  );
  const asides = Array.from(
    intro.querySelectorAll("[data-intro-aside]"),
    (label) => ({ label, line: selectRequired(label, "path") })
  );
  let keyPlans = [];
  let rowPlans = [];
  let rowGap = 0;
  let trackHeight = 0;
  let renderedIntro = Number.NaN;
  const alsoBlur = [];
  intro.style.opacity = "1";
  intro.style.visibility = "visible";
  function renderWords(text) {
    const t = text * 0.95;
    normalWords.forEach((word, i) => {
      const p = progressBetween(t, 0.02 + i * 0.38 / Math.max(1, normalWords.length - 1), 0.16 + i * 0.38 / Math.max(1, normalWords.length - 1));
      word.style.opacity = String(1 - p * p);
      word.style.transform = "scale(" + (1 - 0.42 * p * p) + ")";
    });
    keyWords.forEach((word, i) => {
      const plan = keyPlans[i];
      const p = progressBetween(t, 0.58 + i * 0.018, 0.82 + i * 0.018);
      const u = p < 0.5 ? 4 * p ** 3 : 1 - 4 * (1 - p) ** 3;
      word.style.transform = plan ? "translate3d(" + plan.dx * u + "px," + plan.dy * u + "px,0) scale(" + (1 + (plan.scale - 1) * u) + ")" : "";
      word.style.opacity = text < 1 ? "1" : "0";
    });
    list.style.opacity = text < 1 ? "0" : "1";
    list.style.visibility = text < 1 ? "hidden" : "visible";
  }
  const measure = (imageWidth, imageHeight) => {
    renderWords(0);
    for (const el of [...halves, ...items]) {
      el.style.transform = "";
      el.style.opacity = "1";
    }
    const introRect = intro.getBoundingClientRect();
    trackHeight = introRect.height;
    const gutter = (introRect.width - imageWidth) / 2;
    const margin = introRect.width * 0.018;
    const elbow = gutter * 0.76;
    for (const { label, line } of asides) {
      const isRight = label.dataset.side === "right";
      const isTop = label.dataset.side === "top-left";
      const x = (fromEdge) => isRight ? introRect.width - fromEdge : fromEdge;
      const pinX = x(gutter + imageWidth * (isTop ? 0.23 : 0.29));
      const pinY = trackHeight / 2 + imageHeight * (isTop ? -0.37 : isRight ? -0.19 : 0.17);
      const labelY = pinY + imageHeight * (isTop ? 0.09 : isRight ? 0.22 : 0.14);
      label.style.setProperty("--pin-x", `${pinX}px`);
      label.style.setProperty("--pin-y", `${pinY}px`);
      label.style.setProperty("--label-x", `${x(isRight ? elbow : margin)}px`);
      label.style.setProperty("--label-y", `${labelY}px`);
      label.style.setProperty("--label-width", `${elbow - margin}px`);
      line.setAttribute(
        "d",
        `M${pinX} ${pinY}H${x(gutter * 0.91)}L${x(elbow)} ${labelY}H${x(margin)}`
      );
    }
    const firstRow = timelineItems[0];
    const secondRow = timelineItems[1];
    rowGap = firstRow && secondRow ? secondRow.offsetTop - firstRow.offsetTop : 0;
    const above = halves[0]?.getBoundingClientRect();
    const below = halves[1]?.getBoundingClientRect();
    const gapY = above && below ? (above.bottom + below.top) / 2 - introRect.top : introRect.height / 2;
    keyPlans = keyWords.map((key, index) => {
      const target = items[index];
      if (!target) return { dx: 0, dy: 0, scale: 1 };
      const sourceRect = key.getBoundingClientRect();
      const targetRect = target.getBoundingClientRect();
      const sourceSize = Number.parseFloat(getComputedStyle(key).fontSize);
      const targetSize = Number.parseFloat(getComputedStyle(target).fontSize);
      return {
        dx: targetRect.left + targetRect.width / 2 - (sourceRect.left + sourceRect.width / 2),
        dy: targetRect.top + targetRect.height / 2 - (sourceRect.top + sourceRect.height / 2),
        scale: sourceSize > 0 ? targetSize / sourceSize : 1
      };
    });
    rowPlans = items.map((item, index) => {
      const target = rowWords[index];
      if (!target)
        return {
          targetX: 0,
          restX: 0,
          restY: 0,
          wordCenterInRow: 0,
          rowHeight: 0,
          scale: 1,
          direction: 1
        };
      const sourceRect = item.getBoundingClientRect();
      const targetRect = target.getBoundingClientRect();
      const sourceSize = Number.parseFloat(getComputedStyle(item).fontSize);
      const targetSize = Number.parseFloat(getComputedStyle(target).fontSize);
      const half = item.closest("[data-intro-half]");
      const row = target.parentElement;
      return {
        targetX: targetRect.left + targetRect.width / 2,
        restX: sourceRect.left + sourceRect.width / 2,
        restY: sourceRect.top - introRect.top + sourceRect.height / 2,
        wordCenterInRow: target.offsetTop + target.offsetHeight / 2,
        rowHeight: row?.offsetHeight ?? target.offsetHeight,
        scale: sourceSize > 0 ? targetSize / sourceSize : 1,
        direction: half?.dataset.introHalf === "above" ? -1 : 1
      };
    });
    renderedIntro = Number.NaN;
    return gapY;
  };
  const render = (progress, imageCenter, imageHeight) => {
    const text = progressBetween(progress, INTRO_START, INTRO_END);
    if (text !== renderedIntro) {
      renderedIntro = text;
      renderWords(text);
    }
    const timelineFade = 1 - smoothstep(progressBetween(progress, LINE_START, LINE_START + 0.03));
    timeline.style.opacity = String(timelineFade);
    const slots = Math.max(0, timelineItems.length - 1);
    const travel = trackHeight + slots * rowGap;
    timelineTrack.style.transform = `translate3d(0, ${-text * travel}px, 0)`;
    for (const [index, item] of timelineItems.entries()) {
      const itemCenter = trackHeight + index * rowGap - text * travel + item.offsetHeight / 2;
      const edge = Math.max(24, trackHeight * 0.1);
      const fade = clamp(
        Math.min(itemCenter, trackHeight - itemCenter) / edge,
        0,
        1
      );
      item.style.opacity = String(fade);
    }
    const open = smoothstep(progressBetween(progress, OPEN_START, OPEN_END));
    const half = Math.max(0, imageHeight / 2);
    const imageTop = imageCenter - half;
    const imageBottom = imageCenter + half;
    const push = half + INTRO_PUSH_GAP * open;
    for (const half2 of halves) {
      const direction = half2.dataset.introHalf === "below" ? 1 : -1;
      half2.style.transform = `translate3d(0, ${direction * push}px, 0)`;
    }
    const alsoIn = smoothstep(progressBetween(open, 0.28, 0.48));
    const alsoOut = smoothstep(
      progressBetween(progress, ASIDE_ENTER_START, ASIDE_ENTER_START + 0.06)
    );
    for (const [index, label] of alsoLabels.entries()) {
      const isTopLeft = label.dataset.side === "top-left";
      const slide = (isTopLeft ? -1 : 1) * 48 * alsoOut;
      label.style.opacity = String(alsoIn * (1 - alsoOut));
      const blur = Math.round(((1 - alsoIn) * 16 + alsoOut * 16) * 2) / 2;
      if (alsoBlur[index] !== blur) {
        alsoBlur[index] = blur;
        label.style.filter = blur > 0 ? `blur(${blur}px)` : "";
      }
      label.style.transform = `translate(${slide}px, ${slide}px) translateY(-50%)`;
    }
    const row = smoothstep(progressBetween(progress, ROW_START, ROW_END));
    const exit = progressBetween(progress, EXIT_START, EXIT_END);
    for (const [index, item] of items.entries()) {
      const plan = rowPlans[index];
      if (!plan) continue;
      const rowTop = plan.direction === -1 ? imageTop - ROW_EDGE_GAP - plan.rowHeight : imageBottom + ROW_EDGE_GAP;
      const targetY = rowTop + plan.wordCenterInRow;
      const sourceY = plan.restY + plan.direction * push;
      const delay = index % 3 * 0.16;
      const itemExit = smoothstep(
        progressBetween(exit, delay, Math.min(1, delay + 0.55))
      );
      const dx = (plan.targetX - plan.restX) * row;
      const dy = (targetY - sourceY) * row;
      const exitY = -plan.direction * TEXT_EXIT_DISTANCE * itemExit;
      const scale = 1 + (plan.scale - 1) * row;
      item.style.transform = `translate3d(${dx}px, ${dy + exitY}px, 0) scale(${scale})`;
      item.style.opacity = String(1 - itemExit);
      item.style.setProperty("--row-capsule", String(row));
    }
    const asideIn = progressBetween(
      progress,
      ASIDE_ENTER_START,
      ASIDE_ENTER_END
    );
    const asideOut = progressBetween(
      progress,
      ASIDE_EXIT_START,
      ASIDE_EXIT_END
    );
    for (const [index, { label }] of asides.entries()) {
      const delay = index * ASIDE_STAGGER;
      const local = progressBetween(
        asideIn,
        delay,
        1 - (asides.length - 1) * ASIDE_STAGGER + delay
      );
      const pin = easeOutBack(progressBetween(local, 0, 0.25)) * (1 - smoothstep(progressBetween(asideOut, 0.84, 1)));
      const trace = smoothstep(progressBetween(local, 0.19, 0.74)) * (1 - smoothstep(progressBetween(asideOut, 0.32, 0.87)));
      const caption = smoothstep(progressBetween(local, 0.74, 1)) * (1 - smoothstep(progressBetween(asideOut, 0, 0.32)));
      label.style.setProperty("--pin", String(pin));
      label.style.setProperty("--trace", String(trace));
      label.style.setProperty("--caption", String(caption));
    }
  };
  return { measure, render };
}
export function useTravelJournal(element) {
  const controller = new AbortController();
  onMounted(() => {
    const context = { root: element.value, signal: controller.signal };
    setupScenes(context, setupIntro(context));
  });
  onBeforeUnmount(() => controller.abort());
}
