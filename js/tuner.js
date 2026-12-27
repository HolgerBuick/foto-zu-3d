// Sounds that lead to the next picture, like tuning in to a radio station: hiss while the
// phone is far off, and a tone that gets higher, clearer and louder the nearer it comes.
// Also short signals for whether the thing may be moved. Works without the voice.
import { sound } from './capture.js';

const SILENT = 'silent';
let silent = false;
try {
  silent = localStorage.getItem(SILENT) !== null;
} catch {
  // private browsing, for example
}

const FAR = 90; // degrees; further away all sounds the same

// off: degrees to the place of the next picture. How well it is tuned in, 0..1, pitch in
// Hz, and how loud tone and hiss are.
export function station(off) {
  const near = 1 - Math.min(1, off / FAR);
  const clear = 1 / (1 + (off / 9) ** 2);
  return { clear, pitch: 330 * 2 ** (1.6 * near), tone: 0.025 + 0.085 * clear, hiss: 0.07 * (1 - clear) };
}

export function createTuner() {
  let parts = null;
  function start() {
    const audio = sound();
    if (!audio) return null;
    const noise = audio.createBuffer(1, audio.sampleRate * 2, audio.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const source = audio.createBufferSource();
    source.buffer = noise;
    source.loop = true;
    const band = audio.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 1800;
    band.Q.value = 0.6;
    const tone = audio.createOscillator();
    tone.type = 'triangle';
    const [loud, hiss, all] = [0, 0, 0].map(() => {
      const gain = audio.createGain();
      gain.gain.value = 0;
      return gain;
    });
    // Too close or too far away: the tone trembles.
    const shake = audio.createOscillator();
    const depth = audio.createGain();
    depth.gain.value = 0;
    shake.connect(depth).connect(tone.frequency);
    source.connect(band).connect(hiss).connect(all);
    tone.connect(loud).connect(all);
    all.connect(audio.destination);
    for (const one of [source, tone, shake]) one.start();
    return { audio, source, tone, loud, hiss, all, shake, depth };
  }
  return {
    // off: see station(), null: nothing to look for; reach: 1 too close, -1 too far;
    // speaking: the voice comes first.
    tune({ off, reach = 0, speaking = false }) {
      try {
        if (!parts && (silent || off === null)) return;
        parts ??= start();
        if (!parts) return;
        const { audio, tone, loud, hiss, all, shake, depth } = parts;
        const to = (value, target, time = 0.06) => value.setTargetAtTime(target, audio.currentTime, time);
        to(all.gain, silent || off === null ? 0 : speaking ? 0.25 : 1);
        if (off === null) return;
        const s = station(off);
        to(tone.frequency, s.pitch);
        to(loud.gain, s.tone);
        to(hiss.gain, s.hiss);
        to(shake.frequency, reach > 0 ? 9 : 4);
        to(depth.gain, reach ? s.pitch * 0.08 : 0);
      } catch (error) {
        console.warn(error); // only an extra
      }
    },
    // 'free': it may be moved now, 'still': no longer, 'moved': it was, but should not,
    // 'rest': nothing to do for a while, 'on': it goes on.
    signal(kind) {
      if (silent) return;
      try {
        const audio = sound();
        const tones = { free: [523, 659, 784], still: [440, 294], moved: [196, 0, 196, 0, 196], rest: [392, 330], on: [330, 392, 523] }[kind];
        tones.forEach((pitch, k) => {
          if (!pitch) return;
          const at = audio.currentTime + k * 0.13;
          const tone = audio.createOscillator();
          const volume = audio.createGain();
          tone.type = kind === 'moved' ? 'square' : 'sine';
          tone.frequency.value = pitch;
          volume.gain.setValueAtTime(0.0001, at);
          volume.gain.exponentialRampToValueAtTime(kind === 'moved' ? 0.08 : 0.16, at + 0.02);
          volume.gain.exponentialRampToValueAtTime(0.0001, at + 0.2);
          tone.connect(volume).connect(audio.destination);
          tone.start(at);
          tone.stop(at + 0.22);
        });
      } catch {
        // no sound, no problem
      }
      if (kind === 'moved') navigator.vibrate?.([80, 60, 80, 60, 80]);
    },
    stop() {
      if (!parts) return;
      const { source, tone, shake, all } = parts;
      for (const one of [source, tone, shake]) one.stop();
      all.disconnect();
      parts = null;
    },
    get silent() {
      return silent;
    },
    set silent(on) {
      silent = on;
      try {
        if (on) localStorage.setItem(SILENT, '');
        else localStorage.removeItem(SILENT);
      } catch {
        // only for this time, then
      }
    },
  };
}
