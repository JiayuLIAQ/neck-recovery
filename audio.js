// Relative to this module so both language routes use the same recordings.
const tracks = Object.fromEntries(['prime', 'prepare', 'hold', 'complete'].map(name =>
  [name, new URL('./audio/' + name + '.wav', import.meta.url).href]));
const notes = {
  prepare: [[0, 523, .15], [.215, 440, .17]],
  hold: [[0, 784, .44]],
  complete: [[0, 523, .15], [.19, 659, .15], [.38, 784, .26]]
};

let media, context, priming, mediaUnlocked = false, pendingCue = false, sequence = 0;
const tones = new Set();

function usePlaybackRoute() {
  // On supported iPhones, this requests the media channel and its volume.
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch {}
}

function settled(operation, timeout) {
  return new Promise(resolve => {
    const timer = setTimeout(() => resolve(false), timeout);
    Promise.resolve(operation).then(() => {
      clearTimeout(timer);
      resolve(true);
    }, () => {
      clearTimeout(timer);
      resolve(false);
    });
  });
}

function resumeContext(create = false) {
  try {
    if (create && (!context || context.state === 'closed')) {
      const AudioContextClass = globalThis.AudioContext ?? globalThis.webkitAudioContext;
      if (AudioContextClass) context = new AudioContextClass();
    }
    if (!context || context.state === 'closed') return Promise.resolve(false);
    if (context.state === 'running') return Promise.resolve(true);
    // Browsers can leave resume() pending when playback needs a fresh gesture.
    return settled(context.resume(), 500).then(ok => ok && context.state === 'running');
  } catch { return Promise.resolve(false); }
}

function startMedia(name) {
  try {
    // WebKit can grant autoplay per element. Keep this element across cues.
    media ??= new Audio();
    if (media.src !== tracks[name]) media.src = tracks[name];
    else media.currentTime = 0;
    // Invoke play synchronously when the caller is inside a click/tap.
    return settled(media.play(), 1300);
  } catch { return Promise.resolve(false); }
}

function stopTones() {
  for (const oscillator of tones) {
    try { oscillator.stop(); } catch {}
  }
  tones.clear();
}

function synthesize(kind) {
  if (context?.state !== 'running') return false;
  try {
    const t = context.currentTime + .008;
    for (const [offset, hz, length] of notes[kind]) {
      const oscillator = context.createOscillator(), volume = context.createGain();
      const start = t + offset, end = start + length;
      oscillator.frequency.value = hz;
      volume.gain.setValueAtTime(0, start);
      volume.gain.linearRampToValueAtTime(.42, start + .018);
      volume.gain.setValueAtTime(.38, end - .075);
      volume.gain.exponentialRampToValueAtTime(.0001, end);
      oscillator.connect(volume);
      volume.connect(context.destination);
      tones.add(oscillator);
      oscillator.onended = () => {
        tones.delete(oscillator);
        oscillator.disconnect();
        volume.disconnect();
      };
      oscillator.start(start);
      oscillator.stop(end);
    }
    return true;
  } catch { stopTones(); return false; }
}

function unlock() {
  usePlaybackRoute();
  void resumeContext(true);
  if (mediaUnlocked || priming || pendingCue) return;
  // Brief silent recording; it ends on its own. Actual cues reuse the element.
  priming = startMedia('prime').then(ok => {
    if (ok) mediaUnlocked = true;
    priming = null;
  });
}

async function play(kind, {gesture = false} = {}) {
  if (!Object.hasOwn(notes, kind)) return false;
  const request = ++sequence;
  pendingCue = true;
  stopTones();
  usePlaybackRoute();
  if (gesture) void resumeContext(true);
  try {
    // A direct sound test takes the current gesture immediately. A timer cue
    // can wait for a Start button's already-in-flight playback permission.
    if (!gesture && priming) await priming;
    if (request !== sequence) return false;
    if (await startMedia(kind)) {
      mediaUnlocked = true;
      return request === sequence;
    }
    if (request !== sequence) return false;
    // Prevent slow media from starting later on top of the fallback.
    media?.pause();
    mediaUnlocked = false;
    const ready = await resumeContext();
    return ready && request === sequence && synthesize(kind);
  } finally {
    if (request === sequence) pendingCue = false;
  }
}

function stop() {
  ++sequence;
  pendingCue = false;
  media?.pause();
  stopTones();
}

function foreground() {
  if (context || media) {
    usePlaybackRoute();
    void resumeContext();
  }
}

export const cuePlayer = {unlock, play, stop, foreground};
