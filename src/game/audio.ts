let ctx: AudioContext | null = null;

export type Volume = "off" | "low" | "normal";

const LEVEL: Record<Volume, number> = { off: 0, low: 0.35, normal: 1 };

export function readVolume(): Volume {
  try {
    const value = localStorage.getItem("manoir-volume");
    if (value === "off" || value === "low" || value === "normal") return value;
  } catch {
    /* private mode */
  }
  return "normal";
}

export function writeVolume(value: Volume) {
  try {
    localStorage.setItem("manoir-volume", value);
  } catch {
    /* private mode */
  }
}

export function volumeScale(): number {
  return LEVEL[readVolume()];
}

export function cycleVolume(value: Volume): Volume {
  if (value === "normal") return "low";
  if (value === "low") return "off";
  return "normal";
}

export function unlockAudio() {
  if (typeof window === "undefined") return;
  if (!ctx) ctx = new AudioContext();
  if (ctx.state === "suspended") void ctx.resume();
}

export function audioContext(): AudioContext {
  unlockAudio();
  if (!ctx) throw new Error("Audio indisponible");
  return ctx;
}

function beep(freq: number, dur: number, type: OscillatorType, gain: number, slide = 0) {
  const scale = LEVEL[readVolume()];
  if (!ctx || scale === 0) return;
  const t = ctx.currentTime;
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), t + dur);
  amp.gain.setValueAtTime(gain * scale, t);
  amp.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(amp);
  amp.connect(ctx.destination);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

export const sfx = {
  ui() {
    beep(660, 0.04, "square", 0.03);
  },
  swing() {
    beep(220, 0.09, "square", 0.05, -80);
  },
  bow() {
    beep(640, 0.07, "square", 0.04, 200);
  },
  hit() {
    beep(140, 0.08, "sawtooth", 0.05, -60);
  },
  hurt() {
    beep(180, 0.16, "triangle", 0.06, -100);
  },
  pickup() {
    beep(520, 0.08, "square", 0.04);
    beep(780, 0.12, "square", 0.04);
  },
  dry() {
    beep(90, 0.04, "square", 0.03);
  },
  die() {
    beep(200, 0.35, "sawtooth", 0.05, -150);
  },
  win() {
    beep(392, 0.12, "square", 0.04);
    setTimeout(() => beep(523, 0.12, "square", 0.04), 120);
    setTimeout(() => beep(659, 0.2, "square", 0.04), 240);
  },
};
