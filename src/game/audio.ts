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

const WEAPON_FILES = {
  swing: "sword-swing.mp3",
  slash: "sword-slash.mp3",
  draw: "weapon-draw.mp3",
  bow: "crossbow-fire.mp3",
  cock: "crossbow-cock.mp3",
  empty: "empty.mp3",
  impactA: "impact-a.mp3",
  impactB: "impact-b.mp3",
  impactC: "impact-c.mp3",
  slain: "monster-death.mp3",
} as const;

type WeaponClip = keyof typeof WEAPON_FILES;

let weaponBank: Map<string, AudioBuffer> | null = null;
let weaponLoad: Promise<void> | null = null;
let impactCursor = 0;

export function loadWeaponSfx() {
  if (weaponBank || weaponLoad) return weaponLoad ?? Promise.resolve();
  weaponLoad = (async () => {
    const context = audioContext();
    const entries: [string, AudioBuffer][] = [];
    await Promise.all(
      Object.entries(WEAPON_FILES).map(async ([id, file]) => {
        try {
          const response = await fetch(`${import.meta.env.BASE_URL}assets/sfx/${file}`);
          if (!response.ok) return;
          const copy = (await response.arrayBuffer()).slice(0);
          entries.push([id, await context.decodeAudioData(copy)]);
        } catch {
          /* le bip de secours couvre un fichier manquant */
        }
      }),
    );
    weaponBank = new Map(entries);
  })();
  return weaponLoad;
}

function playSample(id: WeaponClip, level: number) {
  const scale = volumeScale();
  const buffer = weaponBank?.get(id);
  if (!ctx || scale === 0 || !buffer) return false;
  const amp = ctx.createGain();
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.connect(amp);
  amp.connect(ctx.destination);
  const now = ctx.currentTime;
  const end = now + buffer.duration;
  amp.gain.setValueAtTime(level * scale, now);
  amp.gain.setValueAtTime(level * scale, Math.max(now + 0.02, end - 0.04));
  amp.gain.exponentialRampToValueAtTime(0.0001, end);
  src.start(now);
  src.stop(end + 0.02);
  return true;
}
export const sfx = {
  ui() {
    beep(660, 0.04, "square", 0.03);
  },
  swing() {
    if (!playSample("swing", 0.55)) beep(220, 0.09, "square", 0.05, -80);
  },
  slash() {
    if (!playSample("slash", 0.5)) beep(140, 0.08, "sawtooth", 0.05, -60);
  },
  impact() {
    const ids = ["impactA", "impactB", "impactC"] as const;
    const id = ids[impactCursor % ids.length] ?? "impactA";
    impactCursor += 1;
    if (!playSample(id, 0.4)) beep(140, 0.08, "sawtooth", 0.05, -60);
  },
  slain() {
    if (!playSample("slain", 0.45)) beep(90, 0.2, "sawtooth", 0.05, -40);
  },
  draw() {
    if (!playSample("draw", 0.4)) beep(480, 0.05, "square", 0.03);
  },
  bow() {
    if (!playSample("bow", 0.5)) beep(640, 0.07, "square", 0.04, 200);
    window.setTimeout(() => {
      if (!playSample("cock", 0.32)) beep(420, 0.06, "square", 0.03);
    }, 220);
  },
  hit() {
    this.slash();
  },
  hurt() {
    beep(180, 0.16, "triangle", 0.06, -100);
  },
  pickup() {
    beep(520, 0.08, "square", 0.04);
    beep(780, 0.12, "square", 0.04);
  },
  dry() {
    if (!playSample("empty", 0.4)) beep(90, 0.04, "square", 0.03);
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
