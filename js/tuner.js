// Sounds that lead to the next picture: soft single notes, like a wooden chime. The nearer
// the phone comes to it, the higher they are and the closer they follow each other.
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
const NOTES = [392, 440, 523, 587, 659, 784, 880]; // five tones per octave: none clashes

// off: degrees to the place of the next picture. The note to play, how loud, and after
// how many seconds the next one.
export function station(off) {
  const near = 1 - Math.min(1, off / FAR);
  return { pitch: NOTES[Math.round(near * (NOTES.length - 1))], volume: 0.04 + 0.04 * near, every: 2.4 - 1.8 * near };
}

export function createTuner() {
  let next = 0; // when the next note is due, on the clock of the sound
  // A note that begins softly and dies away quickly.
  function note(audio, pitch, volume, at) {
    const tone = audio.createOscillator();
    const gain = audio.createGain();
    tone.frequency.value = pitch;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(volume, at + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.3);
    tone.connect(gain).connect(audio.destination);
    tone.start(at);
    tone.stop(at + 0.32);
  }
  return {
    // Called all the time. off: see station(), null: nothing to look for; reach: 1 too
    // close, -1 too far; speaking: then it is quiet.
    tune({ off, reach = 0, speaking = false }) {
      if (silent || speaking || off === null) return;
      try {
        const audio = sound();
        if (!audio) return;
        const at = audio.currentTime;
        const s = station(off);
        // Nearer now: do not wait out the long gap from before.
        next = Math.min(next, at + s.every);
        if (at < next) return;
        next = at + s.every;
        note(audio, s.pitch, s.volume, at);
        // Too close: a second note that steps down, away; too far: one that steps up.
        if (reach) note(audio, s.pitch * (reach > 0 ? 0.75 : 1.33), s.volume, at + 0.14);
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
      next = 0;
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
