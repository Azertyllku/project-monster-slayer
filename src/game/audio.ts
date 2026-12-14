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

type SlotVoice = { src: AudioBufferSourceNode; gain: GainNode; level: number; priority: number };

let mix: Mix | null = null;
const slots = new Map<string, SlotVoice>();
let duckTimer = 0;
let floorPriority = 0;
let floorUntil = 0;
let yieldListener: (() => void) | null = null;
const MAX_VOICES = 3;

function highest() {
  let top = performance.now() < floorUntil ? floorPriority : 0;
  for (const voice of slots.values()) top = Math.max(top, voice.priority);
  return top;
}

function raiseFloor(priority: number, ms: number) {
  const now = performance.now();
  if (now > floorUntil || priority >= floorPriority) {
    floorPriority = priority;
    floorUntil = now + ms;
  }
}

function musicLevel(priority: number) {
  if (priority >= 84) return 0.38;
  if (priority >= 55) return 0.64;
  if (priority >= 30) return 0.82;
  return 1;
}

function retuneMusic() {
  if (!mix) return;
  mix.music.gain.setTargetAtTime(musicLevel(highest()), mix.ctx.currentTime, 0.1);
}

function duckFor(priority: number) {
  const bus = ensureMix();
  bus.music.gain.cancelScheduledValues(bus.ctx.currentTime);
  bus.music.gain.setTargetAtTime(musicLevel(priority), bus.ctx.currentTime, 0.02);
  window.clearTimeout(duckTimer);
  duckTimer = window.setTimeout(retuneMusic, 380);
}

function fadeVoice(voice: SlotVoice) {
  if (!mix) return;
  for (const [slot, current] of slots) {
    if (current === voice) slots.delete(slot);
  }
  const now = mix.ctx.currentTime;
  const cut = 0.04;
  const param = voice.gain.gain;
  param.cancelScheduledValues(now);
  param.setValueAtTime(voice.level, now);
  param.linearRampToValueAtTime(0, now + cut);
  try {
    voice.src.stop(now + cut);
  } catch {
    /* déjà terminé */
  }
}

function claim(slot: string, priority: number) {
  ensureMix();
  const prev = slots.get(slot);
  if (prev && prev.priority > priority) return false;
  for (const voice of [...slots.values()]) {
    if (voice !== prev && voice.priority <= priority - 20) fadeVoice(voice);
  }
  let others = [...slots.values()].filter((voice) => voice !== prev);
  while (others.length >= MAX_VOICES) {
    others.sort((a, b) => a.priority - b.priority);
    const victim = others[0];
    if (!victim || victim.priority > priority) return false;
    fadeVoice(victim);
    others = others.filter((voice) => voice !== victim);
  }
  if (prev) fadeVoice(prev);
  raiseFloor(priority, 320);
  if (priority >= 50) yieldListener?.();
  duckFor(priority);
  return true;
}

export function onAudioYield(fn: () => void) {
  yieldListener = fn;
}

export function allowAmbience(kind: "step" | "stinger") {
  const top = highest();
  return kind === "step" ? top < 35 : top < 30;
}

function preempt(priority: number, holdMs: number) {
  ensureMix();
  raiseFloor(priority, holdMs);
  for (const voice of [...slots.values()]) {
    if (voice.priority < priority) fadeVoice(voice);
  }
  if (priority >= 50) yieldListener?.();
  duckFor(priority);
}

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

function playSample(id: WeaponClip, level: number, slot: string, priority: number) {
  if (volumeScale() === 0) return true;
  const buffer = weaponBank?.get(id);
  if (!buffer) return false;
  if (!claim(slot, priority)) return true;
  const bus = ensureMix();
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
  const voice = { src, gain: amp, level, priority };
  slots.set(slot, voice);
  src.onended = () => {
    if (slots.get(slot) === voice) slots.delete(slot);
    retuneMusic();
  };
  return true;
}
export const sfx = {
  ui() {
    if (!allowAmbience("stinger")) return;
    beep(660, 0.04, "square", 0.03);
  },
  swing() {
    if (!playSample("swing", 0.46, "swing", 55)) beep(220, 0.09, "square", 0.05, -80);
  },
  slash() {
    if (!playSample("slash", 0.42, "melee", 62)) beep(140, 0.08, "sawtooth", 0.05, -60);
  },
  impact() {
    const ids = ["impactA", "impactB", "impactC"] as const;
    const id = ids[impactCursor % ids.length] ?? "impactA";
    impactCursor += 1;
    if (!playSample(id, 0.34, "hit", 62)) beep(140, 0.08, "sawtooth", 0.05, -60);
  },
  slain() {
    if (!playSample("slain", 0.4, "kill", 72)) beep(90, 0.2, "sawtooth", 0.05, -40);
  },
  draw() {
    if (!playSample("draw", 0.34, "draw", 35)) beep(480, 0.05, "square", 0.03);
  },
  bow() {
    if (!playSample("bow", 0.44, "shot", 55)) beep(640, 0.07, "square", 0.04, 200);
    window.clearTimeout(cockTimer);
    cockTimer = window.setTimeout(() => {
      if (!playSample("cock", 0.26, "cock", 40)) beep(420, 0.06, "square", 0.03);
    }, 260);
  },
  hit() {
    this.slash();
  },
  hurt() {
    preempt(84, 240);
    beep(180, 0.16, "triangle", 0.06, -100);
  },
  pickup() {
    preempt(30, 180);
    beep(520, 0.08, "square", 0.04);
    beep(780, 0.12, "square", 0.04);
  },
  dry() {
    if (!playSample("empty", 0.32, "dry", 50)) beep(90, 0.04, "square", 0.03);
  },
  die() {
    preempt(100, 500);
    beep(200, 0.35, "sawtooth", 0.05, -150);
  },
  win() {
    preempt(100, 700);
    beep(392, 0.12, "square", 0.04);
    setTimeout(() => beep(523, 0.12, "square", 0.04), 120);
    setTimeout(() => beep(659, 0.2, "square", 0.04), 240);
  },
};
