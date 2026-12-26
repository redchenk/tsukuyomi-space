import { waapi } from 'animejs';

export function decodeMoonlightEntry(gate) {
  const images = gate.querySelectorAll('.moon-entry-set img');
  return Promise.all([...images].map(image => image.decode()));
}

// Use compositor-friendly transform and opacity keyframes. The room can be
// compiling shaders or decoding the model when the two panels slide apart.
export function playMoonlightEntry(gate) {
  const root = gate.querySelector('.moonlight-entry');
  const one = name => root.querySelector('.moon-entry-' + name);
  const all = name => [...root.querySelectorAll('.moon-entry-' + name)];
  const tracks = [];
  let finished;
  const add = (element, delay, duration, properties) => {
    // Keep each finished pose until the scene is dismissed. WebKit may drop
    // the final styles when a completed Web Animation is committed and cancelled.
    const track = waapi.animate(element, {
      delay, duration, ease: 'cubic-bezier(.2,.6,.35,1)', persist: true, ...properties
    });
    tracks.push(track);
    return track;
  };
  const dispose = () => {
    for (const track of tracks.splice(0)) track.revert();
  };

  try {
    add(one('seam'), 0, 480, {
      transform: ['scaleY(.08)', 'scaleY(1)'], opacity: [0, 1, 0], ease: 'ease-in-out'
    });
    add(one('direct-copy'), 170, 285, { transform: ['translateY(0)', 'translateY(9px)'], opacity: [1, 0] });
    add(all('door'), 245, 940, {
      transform: ['translate3d(0,0,0)', 'translate3d(-103%,0,75px)'],
      ease: 'cubic-bezier(.65,0,.27,1)'
    });
    add(one('vignette'), 320, 1050, { opacity: [0, 1] });
    add(one('lightwell'), 310, 810, { opacity: [0, .9], ease: 'ease-in-out' });
    add(one('portrait'), 485, 440, { opacity: [0, 1] });
    add(one('slogan'), 893, 440, { opacity: [0, 1], transform: ['translateY(8px)', 'translateY(0)'] });
    add(one('lantern'), 1130, 950, {
      transform: ['translateY(4px) rotate(-6deg)', 'translateY(-11px) rotate(4deg)'], ease: 'ease-in-out'
    });
    add(one('hand-ring'), 1310, 770, { opacity: [.76, 0], transform: ['scale(.78)', 'scale(2.45)'] });
    const light = add(one('hand-light'), 1110, 1250, {
      opacity: { from: 0, to: 1, duration: 330 },
      transform: ['scale(.7)', 'scale(.96)', 'scale(1)', 'scale(1.08)']
    });
    // Persistent tracks keep their fill. Follow the last keyframe directly,
    // and let a skip or route change cancel it without a rejected promise.
    finished = light.controlAnimation.finished.catch(error => {
      if (error.name !== 'AbortError') throw error;
    });

    // The nearer petals travel farther, each turning around its own axis.
    all('petals i').forEach((petal, i) => {
      const depth = (i % 4) / 3;
      const start = 440 + (i * 89) % 520;
      const alpha = .43 + depth * .46;
      const pose = t => 'translate3d(' + ((-42 - depth * 76) * t) + 'px,'
        + (-36 + (82 + depth * 148) * t) + 'px,' + (-420 + depth * 700 + (20 + depth * 40) * t)
        + 'px) rotateZ(' + (i * 65 + 210 * t) + 'deg) rotateX(' + (i * 8 + 286 * t)
        + 'deg) rotateY(' + (-50 + 210 * t) + 'deg)';
      add(petal, start, 2320 - start, {
        transform: [pose(0), pose(1)], opacity: [0, alpha, alpha, alpha, 0], ease: 'linear'
      });
    });
  } catch (error) {
    dispose();
    throw error;
  }

  return {
    finished,
    origin() {
      const lamp = one('lantern').getBoundingClientRect();
      if (!lamp.width) return { x: gate.clientWidth / 2, y: gate.clientHeight / 2 };
      return { x: lamp.left + lamp.width / 2, y: lamp.top + lamp.height / 2 };
    },
    reveal({ x, y }) {
      const glare = one('glare');
      glare.style.setProperty('--moonlight-x', x + 'px');
      glare.style.setProperty('--moonlight-y', y + 'px');
      return waapi.animate(glare, {
        opacity: [0, .62, .37, .11, 0], duration: 578, ease: 'ease-out'
      });
    },
    dispose
  };
}
