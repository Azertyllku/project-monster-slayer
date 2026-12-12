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

type Mix = {
  ctx: AudioContext;
  master: GainNode;
  music: GainNode;
  sfx: GainNode;
};

type SlotVoice = { src: AudioBufferSourceNode; gain: GainNode; level: number };

let mix: Mix | null = null;
const slots = new Map<string, SlotVoice>();
let duckTimer = 0;

function ensureMix(): Mix {
  unlockAudio();
  if (!ctx) throw new Error("Audio indisponible");
  if (mix) return mix;
  const master = ctx.createGain();
  const music = ctx.createGain();
  const sfx = ctx.createGain();
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -16;
  comp.knee.value = 18;
  comp.ratio.value = 2.4;
  comp.attack.value = 0.008;
  comp.release.value = 0.2;
  music.gain.value = 1;
  sfx.gain.value = 1;
  master.gain.value = volumeScale();
  music.connect(master);
  sfx.connect(master);
  master.connect(comp);
  comp.connect(ctx.destination);
  mix = { ctx, master, music, sfx };
  return mix;
}

export function audioContext(): AudioContext {
  return ensureMix().ctx;
}

export function musicBus(): GainNode {
  return ensureMix().music;
}

export function applyVolume() {
  if (!mix) return;
  mix.master.gain.setTargetAtTime(volumeScale(), mix.ctx.currentTime, 0.06);
}

function duckMusic() {
  const bus = ensureMix();
  bus.music.gain.cancelScheduledValues(bus.ctx.currentTime);
  bus.music.gain.setTargetAtTime(0.68, bus.ctx.currentTime, 0.02);
  window.clearTimeout(duckTimer);
  duckTimer = window.setTimeout(() => {
    if (!mix) return;
    mix.music.gain.setTargetAtTime(1, mix.ctx.currentTime, 0.14);
  }, 420);
}

function stopSlot(slot: string) {
  const prev = slots.get(slot);
  if (!prev || !mix) return;
  slots.delete(slot);
  const now = mix.ctx.currentTime;
  const cut = 0.04;
  const param = prev.gain.gain;
  param.cancelScheduledValues(now);
  param.setValueAtTime(prev.level, now);
  param.linearRampToValueAtTime(0, now + cut);
  try {
    prev.src.stop(now + cut);
  } catch {
    /* déjà terminé */
  }
}

function beep(freq: number, dur: number, type: OscillatorType, gain: number, slide = 0) {
  const scale = volumeScale();
  if (scale === 0) return;
  const bus = ensureMix();
  const t = bus.ctx.currentTime;
  const osc = bus.ctx.createOscillator();
  const amp = bus.ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), t + dur);
  amp.gain.setValueAtTime(0, t);
  amp.gain.linearRampToValueAtTime(gain, t + 0.008);
  amp.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(amp);
  amp.connect(bus.sfx);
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
let cockTimer = 0;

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

function playSample(id: WeaponClip, level: number, slot: string) {
  if (volumeScale() === 0) return false;
  const buffer = weaponBank?.get(id);
  if (!buffer) return false;
  const bus = ensureMix();
  stopSlot(slot);
  const amp = bus.ctx.createGain();
  const src = bus.ctx.createBufferSource();
  src.buffer = buffer;
  src.connect(amp);
  amp.connect(bus.sfx);
  const now = bus.ctx.currentTime;
  const release = Math.min(0.05, buffer.duration * 0.12);
  const end = now + buffer.duration;
  amp.gain.setValueAtTime(0, now);
  amp.gain.linearRampToValueAtTime(level, now + 0.012);
  amp.gain.linearRampToValueAtTime(level, Math.max(now + 0.03, end - release));
  amp.gain.linearRampToValueAtTime(0, end);
  src.start(now);
  slots.set(slot, { src, gain: amp, level });
  src.onended = () => {
    const current = slots.get(slot);
    if (current?.src === src) slots.delete(slot);
  };
  duckMusic();
  return true;
}
export const sfx = {
  ui() {
    beep(660, 0.04, "square", 0.03);
  },
  swing() {
    if (!playSample("swing", 0.46, "swing")) beep(220, 0.09, "square", 0.05, -80);
  },
  slash() {
    if (!playSample("slash", 0.42, "melee")) beep(140, 0.08, "sawtooth", 0.05, -60);
  },
  impact() {
    const ids = ["impactA", "impactB", "impactC"] as const;
    const id = ids[impactCursor % ids.length] ?? "impactA";
    impactCursor += 1;
    if (!playSample(id, 0.34, "hit")) beep(140, 0.08, "sawtooth", 0.05, -60);
  },
  slain() {
    if (!playSample("slain", 0.4, "kill")) beep(90, 0.2, "sawtooth", 0.05, -40);
  },
  draw() {
    if (!playSample("draw", 0.34, "draw")) beep(480, 0.05, "square", 0.03);
  },
  bow() {
    if (!playSample("bow", 0.44, "shot")) beep(640, 0.07, "square", 0.04, 200);
    window.clearTimeout(cockTimer);
    cockTimer = window.setTimeout(() => {
      if (!playSample("cock", 0.26, "cock")) beep(420, 0.06, "square", 0.03);
    }, 260);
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
    if (!playSample("empty", 0.32, "dry")) beep(90, 0.04, "square", 0.03);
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
