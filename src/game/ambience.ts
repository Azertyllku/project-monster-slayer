import { allowAmbience, applyVolume, audioContext, musicBus, onAudioYield, readVolume } from "@/game/audio";

type Role = "bed" | "clock" | "layer" | "stinger";

type Clip = {
  id: string;
  file: string;
  role: Role;
  gain: number;
  weight: number;
};

/** Twenty unique clips. The three identical glass takes and the duplicate clock were dropped. */
const CLIPS: Clip[] = [
  { id: "bed", file: "dark-room.mp3", role: "bed", gain: 0.16, weight: 1 },
  { id: "clock", file: "clock.mp3", role: "clock", gain: 0.05, weight: 1 },
  { id: "wind", file: "wind.mp3", role: "layer", gain: 0.1, weight: 1 },
  { id: "drip", file: "drip.mp3", role: "layer", gain: 0.09, weight: 1 },
  { id: "fire", file: "fire.mp3", role: "layer", gain: 0.08, weight: 1 },
  { id: "rats", file: "rats.mp3", role: "layer", gain: 0.07, weight: 1 },
  { id: "whisper", file: "whisper.mp3", role: "stinger", gain: 0.07, weight: 2 },
  { id: "eerie", file: "eerie.mp3", role: "layer", gain: 0.07, weight: 1 },
  { id: "window", file: "window.mp3", role: "stinger", gain: 0.11, weight: 3 },
  { id: "brass", file: "brass.mp3", role: "stinger", gain: 0.1, weight: 2 },
  { id: "heavy-wood", file: "heavy-wood.mp3", role: "stinger", gain: 0.12, weight: 3 },
  { id: "wooden-door", file: "wooden-door.mp3", role: "stinger", gain: 0.12, weight: 3 },
  { id: "chain", file: "chain.mp3", role: "stinger", gain: 0.11, weight: 2 },
  { id: "furniture", file: "furniture.mp3", role: "stinger", gain: 0.1, weight: 2 },
  { id: "object-fall", file: "object-fall.mp3", role: "stinger", gain: 0.1, weight: 2 },
  { id: "glass", file: "glass.mp3", role: "stinger", gain: 0.07, weight: 1 },
  { id: "thunder", file: "thunder.mp3", role: "stinger", gain: 0.08, weight: 1 },
];

type Voice = { src: AudioBufferSourceNode; gain: GainNode };

let token = 0;
let cache: Map<string, AudioBuffer> | null = null;
let ctx: AudioContext | null = null;
let bus: GainNode | null = null;
let paused = false;
let lastStinger = "";
let lastLayer = "";
const timers = new Set<number>();
const loops: Loop[] = [];

class Loop {
  private generation = 0;
  private voices: Voice[] = [];
  private out: GainNode;

  constructor(context: AudioContext, destination: AudioNode, level: number) {
    this.out = context.createGain();
    this.out.gain.value = level;
    this.out.connect(destination);
  }

  play(buffer: AudioBuffer, level: number) {
    const now = ctx?.currentTime ?? 0;
    this.out.gain.cancelScheduledValues(now);
    this.out.gain.setTargetAtTime(level, now, 0.25);
    this.fadeVoices();
    const generation = ++this.generation;
    this.schedule(buffer, now, generation, true);
  }

  stop() {
    this.generation += 1;
    this.fadeVoices();
  }

  private fadeVoices() {
    if (!ctx) return;
    const now = ctx.currentTime;
    const cut = 0.16;
    for (const voice of this.voices) {
      const param = voice.gain.gain;
      param.cancelScheduledValues(now);
      param.setValueAtTime(1, now);
      param.linearRampToValueAtTime(0, now + cut);
      try {
        voice.src.stop(now + cut);
      } catch {
        /* already ended */
      }
    }
    this.voices = [];
  }

  private schedule(buffer: AudioBuffer, when: number, generation: number, first: boolean) {
    if (!ctx || generation !== this.generation) return;
    const gain = ctx.createGain();
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(gain);
    gain.connect(this.out);
    const fade = Math.min(0.5, buffer.duration * 0.12);
    const start = Math.max(when, ctx.currentTime + 0.02);
    const end = start + buffer.duration;
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(1, start + (first ? 1.1 : fade));
    gain.gain.linearRampToValueAtTime(1, Math.max(start + fade + 0.05, end - fade));
    gain.gain.linearRampToValueAtTime(0, end);
    src.start(start);
    const voice = { src, gain };
    this.voices.push(voice);
    src.onended = () => {
      this.voices = this.voices.filter((item) => item !== voice);
      src.disconnect();
      gain.disconnect();
    };
    const wait = Math.max(90, (end - fade - ctx.currentTime) * 1000);
    later(() => this.schedule(buffer, end - fade, generation, false), wait);
  }
}

function later(fn: () => void, ms: number) {
  const id = window.setTimeout(() => {
    timers.delete(id);
    fn();
  }, ms);
  timers.add(id);
}

function clearTimers() {
  for (const id of timers) window.clearTimeout(id);
  timers.clear();
}

function fileUrl(file: string) {
  return `${import.meta.env.BASE_URL}assets/ambience/${file}`;
}

async function decodeClip(context: AudioContext, clip: Clip) {
  if (cache?.has(clip.id)) return;
  try {
    const response = await fetch(fileUrl(clip.file));
    if (!response.ok) return;
    const copy = (await response.arrayBuffer()).slice(0);
    cache?.set(clip.id, await context.decodeAudioData(copy));
  } catch {
    /* un clip manquant ne coupe pas le reste */
  }
}

async function loadEssential(context: AudioContext) {
  if (!cache) cache = new Map();
  const essential = CLIPS.filter((clip) => clip.id === "bed" || clip.id === "clock" || clip.id === "wind");
  await Promise.all(essential.map((clip) => decodeClip(context, clip)));
  return cache;
}

function loadRest(context: AudioContext, mine: number) {
  const rest = CLIPS.filter((clip) => !cache?.has(clip.id));
  void (async () => {
    for (let index = 0; index < rest.length; index += 3) {
      if (mine !== token) return;
      await Promise.all(rest.slice(index, index + 3).map((clip) => decodeClip(context, clip)));
      await new Promise((resolve) => window.setTimeout(resolve, 40));
    }
  })();
}

function ofRole(role: Role) {
  return CLIPS.filter((clip) => clip.role === role);
}

function pick(clips: Clip[], previous: string) {
  const pool = clips.filter((clip) => clip.id !== previous);
  const bag = pool.length > 0 ? pool : clips;
  const total = bag.reduce((sum, clip) => sum + clip.weight, 0);
  let roll = Math.random() * total;
  for (const clip of bag) {
    roll -= clip.weight;
    if (roll <= 0) return clip;
  }
  return bag[0]!;
}

let stepVoice: { src: AudioBufferSourceNode; gain: GainNode; level: number } | null = null;
let stingerVoice: { src: AudioBufferSourceNode; gain: GainNode; level: number } | null = null;
let stingerUntil = 0;

function cutVoice(voice: { src: AudioBufferSourceNode; gain: GainNode; level: number }, seconds: number) {
  if (!ctx) return;
  const now = ctx.currentTime;
  const param = voice.gain.gain;
  param.cancelScheduledValues(now);
  param.setValueAtTime(voice.level, now);
  param.linearRampToValueAtTime(0, now + seconds);
  try {
    voice.src.stop(now + seconds);
  } catch {
    /* déjà fini */
  }
}

function playOnce(buffer: AudioBuffer, level: number, kind: "step" | "stinger") {
  if (!ctx || !bus) return;
  if (!allowAmbience(kind)) return;
  const now = ctx.currentTime;
  if (kind === "stinger" && now < stingerUntil) return;
  if (kind === "step" && stepVoice) {
    cutVoice(stepVoice, 0.05);
    stepVoice = null;
  }
  const gain = ctx.createGain();
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.connect(gain);
  gain.connect(bus);
  const end = now + buffer.duration;
  const release = Math.min(0.08, buffer.duration * 0.15);
  gain.gain.setValueAtTime(0, now);
  gain.gain.linearRampToValueAtTime(level, now + 0.02);
  gain.gain.linearRampToValueAtTime(level, Math.max(now + 0.05, end - release));
  gain.gain.linearRampToValueAtTime(0, end);
  src.start(now);
  const voice = { src, gain, level };
  if (kind === "stinger") {
    if (stingerVoice) cutVoice(stingerVoice, 0.06);
    stingerVoice = voice;
    stingerUntil = end;
    src.onended = () => {
      if (stingerVoice === voice) stingerVoice = null;
      src.disconnect();
      gain.disconnect();
    };
  } else {
    stepVoice = voice;
    src.onended = () => {
      if (stepVoice === voice) stepVoice = null;
      src.disconnect();
      gain.disconnect();
    };
  }
}

onAudioYield(() => {
  if (stepVoice) cutVoice(stepVoice, 0.04);
  stepVoice = null;
  if (stingerVoice) cutVoice(stingerVoice, 0.05);
  stingerVoice = null;
});

function armLayer(buffers: Map<string, AudioBuffer>, loop: Loop, mine: number) {
  later(() => {
    if (mine !== token) return;
    if (!paused) {
      const clip = pick(ofRole("layer"), lastLayer);
      lastLayer = clip.id;
      const buffer = buffers.get(clip.id);
      if (buffer) loop.play(buffer, clip.gain);
    }
    armLayer(buffers, loop, mine);
  }, 24000 + Math.random() * 14000);
}

function armStingers(buffers: Map<string, AudioBuffer>, mine: number) {
  later(() => {
    if (mine !== token) return;
    if (!paused) {
      const clip = pick(ofRole("stinger"), lastStinger);
      lastStinger = clip.id;
      const buffer = buffers.get(clip.id);
      if (buffer) playOnce(buffer, clip.gain, "stinger");
    }
    armStingers(buffers, mine);
  }, 11000 + Math.random() * 11000);
}

function stopAll() {
  clearTimers();
  for (const loop of loops) loop.stop();
  loops.length = 0;
  if (ctx && bus) {
    bus.gain.cancelScheduledValues(ctx.currentTime);
    bus.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
  }
  bus = null;
  if (stepVoice) cutVoice(stepVoice, 0.05);
  stepVoice = null;
  if (stingerVoice) cutVoice(stingerVoice, 0.05);
  stingerVoice = null;
  stingerUntil = 0;
  paused = false;
}

export const ambience = {
  start() {
    const mine = ++token;
    stopAll();
    if (readVolume() === "off") return;
    void this.run(mine);
  },

  async run(mine: number) {
    const context = audioContext();
    void context.resume();
    const buffers = await loadEssential(context);
    if (mine !== token) return;
    ctx = context;
    bus = context.createGain();
    bus.connect(musicBus());
    applyVolume();
    const now = context.currentTime;
    bus.gain.setValueAtTime(0, now);
    bus.gain.linearRampToValueAtTime(1, now + 1.2);

    const bedClip = ofRole("bed")[0]!;
    const clockClip = ofRole("clock")[0]!;
    const firstLayer = CLIPS.find((clip) => clip.id === "wind")!;
    lastLayer = firstLayer.id;
    const bedBuffer = buffers.get(bedClip.id);
    const clockBuffer = buffers.get(clockClip.id);
    const layerBuffer = buffers.get(firstLayer.id);
    if (!bedBuffer || !clockBuffer || !layerBuffer) return;
    const bedLoop = new Loop(context, bus, bedClip.gain);
    const clockLoop = new Loop(context, bus, clockClip.gain);
    const layerLoop = new Loop(context, bus, firstLayer.gain);
    loops.push(bedLoop, clockLoop, layerLoop);
    bedLoop.play(bedBuffer, bedClip.gain);
    clockLoop.play(clockBuffer, clockClip.gain);
    layerLoop.play(layerBuffer, firstLayer.gain);
    loadRest(context, mine);
    armLayer(buffers, layerLoop, mine);
    armStingers(buffers, mine);
  },

  stop() {
    token += 1;
    stopAll();
  },

  releaseMemory() {
    this.stop();
    cache = null;
    ctx = null;
  },

  setPaused(next: boolean) {
    if (next === paused) return;
    paused = next;
    if (!ctx || !bus) return;
    bus.gain.setTargetAtTime(next ? 0.4 : 1, ctx.currentTime, 0.1);
  },
};
