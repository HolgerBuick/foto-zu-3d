// Lets the app speak, with the voices the phone brings along. Everything said is also
// shown, so nothing depends on it.
const MUTED = 'muted';
const speech = globalThis.speechSynthesis;

let muted = false;
try {
  muted = localStorage.getItem(MUTED) !== null;
} catch {
  // private browsing, for example
}

// A German voice, rather one that works without internet; null: none (yet).
function german() {
  const voices = (speech?.getVoices() ?? []).filter((v) => /^de/i.test(v.lang));
  return voices.find((v) => v.localService && v.default) ?? voices.find((v) => v.localService) ?? voices[0] ?? null;
}

export const voice = {
  possible: Boolean(speech),
  // Phones speak only after something was said directly after a tap.
  wake() {
    if (!speech) return;
    speech.cancel();
    speech.speak(new SpeechSynthesisUtterance(' '));
  },
  // urgent: do not wait until the sentence before is finished. Anything else is left out
  // while something is being said: it would come too late.
  say(text, urgent = false) {
    if (!speech || muted) return;
    if (urgent) speech.cancel();
    else if (speech.speaking || speech.pending) return;
    const voice = german();
    // Other voices would read German as if it was their own language.
    if (!voice && speech.getVoices().length) return;
    const sentence = new SpeechSynthesisUtterance(text);
    sentence.lang = 'de-DE';
    if (voice) sentence.voice = voice;
    sentence.rate = 1.08;
    speech.speak(sentence);
  },
  quiet() {
    speech?.cancel();
  },
  get speaking() {
    return Boolean(speech?.speaking);
  },
  get muted() {
    return muted;
  },
  set muted(on) {
    muted = on;
    if (on) speech?.cancel();
    try {
      if (on) localStorage.setItem(MUTED, '');
      else localStorage.removeItem(MUTED);
    } catch {
      // only for this time, then
    }
  },
};
