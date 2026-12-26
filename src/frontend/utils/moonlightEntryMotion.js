import { animate, createTimeline } from 'animejs';

// One interruptible clock, independent of the Live2D stream. Both wooden
// doors move in local coordinates, with the second leaf mirrored in CSS.
export function playMoonlightEntry(gate) {
  const root = gate.querySelector('.moonlight-entry');
  const one = name => root.querySelector('.moon-entry-' + name);
  const all = name => [...root.querySelectorAll('.moon-entry-' + name)];
  const handLight = one('hand-light');
  let resolve;
  const finished = new Promise(done => { resolve = done; });
  const film = createTimeline({
    autoplay: false,
    defaults: { ease: 'outQuad' },
    onComplete: resolve
  });

  film.add(one('seam'), {
    scaleY: [.08, 1],
    opacity: [{ from: 0, to: 1, duration: 240 }, { to: 0, duration: 240 }],
    duration: 480
  }, 0)
    .add(one('direct-copy'), { translateY: [0, 9], opacity: [1, 0], duration: 285 }, 170)
    .add(all('door'), {
      translateX: ['0%', '-103%'], translateZ: [0, 75], duration: 940, ease: 'inOutCubic'
    }, 245)
    .add(one('vignette'), { opacity: [0, 1], duration: 1050 }, 320)
    .add(one('lightwell'), { opacity: [0, .9], duration: 810, ease: 'inOutSine' }, 310)
    .add(one('portrait'), { opacity: [0, 1], duration: 440 }, 485)
    .add(one('slogan'), { opacity: [0, 1], translateY: [8, 0], duration: 440 }, 893)
    .add(handLight, { opacity: [0, 1], scale: [.7, 1], duration: 330 }, 1110)
    .add(one('lantern'), { translateY: [4, -11], rotateZ: [-6, 4], duration: 950, ease: 'inOutSine' }, 1130)
    .add(one('hand-ring'), { opacity: [.76, 0], scale: [.78, 2.45], duration: 770 }, 1310)
    .add(handLight, { scale: [1, 1.08], duration: 750, ease: 'inOutSine' }, 1610);

  // Petals farther down the corridor have less apparent travel. The paper
  // lantern, rather than the portrait, is the moving focal point.
  const petals = all('petals i');
  petals.forEach((petal, i) => {
    const depth = (i % 4) / 3;
    const start = 440 + (i * 89) % 520;
    const duration = 2320 - start;
    film.add(petal, {
      translateY: [-36, 46 + depth * 148],
      translateX: [0, -42 - depth * 76],
      translateZ: [-420 + depth * 700, -400 + depth * 740],
      rotateZ: [i * 65, i * 65 + 210],
      rotateX: [i * 8, i * 8 + 286],
      rotateY: [-50, 160],
      opacity: [{ from: 0, to: .43 + depth * .46, duration: 380 }, { to: 0, delay: duration - 860, duration: 480 }],
      ease: 'linear', duration
    }, start);
  });
  film.play();

  const centre = () => ({ x: gate.clientWidth / 2, y: gate.clientHeight / 2 });
  return {
    finished,
    origin() {
      const lamp = one('lantern').getBoundingClientRect();
      if (!lamp.width) return centre();
      return { x: lamp.left + lamp.width / 2, y: lamp.top + lamp.height / 2 };
    },
    reveal({ x, y }) {
      const glare = one('glare');
      glare.style.setProperty('--moonlight-x', x + 'px');
      glare.style.setProperty('--moonlight-y', y + 'px');
      return animate(glare, {
        opacity: [{ from: 0, to: .62, duration: 158 }, { to: 0, duration: 420 }],
        ease: 'outSine'
      });
    },
    dispose() { film.revert(); resolve(); }
  };
}
