import { cycleVolume, readVolume, sfx, unlockAudio, writeVolume, type Volume } from "@/game/audio";
import { createGame } from "@/game/create-game";
import { FONT_H, FONT_W, GLYPHS } from "@/game/pixel-font";

const VOLUME_LABEL: Record<Volume, string> = { off: "Muet", low: "Bas", normal: "Normal" };
type Screen = "main" | "options" | "controls";

const title = document.getElementById("title");
const host = document.getElementById("game-root");
const list = document.getElementById("menu-list");
const hint = document.getElementById("menu-hint");
const label = document.getElementById("screen-label");
const pad = document.getElementById("pad");

let screen: Screen = "main";
let index = 0;
let volume: Volume = readVolume();
let started = false;

function count() {
  if (screen === "options") return 3;
  if (screen === "controls") return 1;
  return 2;
}

function hintText() {
  if (screen === "controls") return "Retour aux options";
  if (screen === "options") {
    return ["Haut, bas, muet. Entrée pour changer.", "Les touches du manoir.", "Revenir au menu."][index];
  }
  return ["Pénétrer dans le manoir.", "Son et commandes."][index];
}

function pixelLine(text: string, scale: number, color: string) {
  const span = document.createElement("span");
  span.className = "pixel-line";
  const src = `${import.meta.env.BASE_URL}assets/font.png`;
  for (const ch of text) {
    const glyph = GLYPHS[ch] ?? GLYPHS[" "] ?? { x: 0, y: 0, w: 4 };
    const mark = document.createElement("i");
    mark.style.width = `${glyph.w * scale}px`;
    mark.style.height = `${16 * scale}px`;
    mark.style.backgroundColor = color;
    const pos = `-${glyph.x * scale}px -${glyph.y * scale}px`;
    const size = `${FONT_W * scale}px ${FONT_H * scale}px`;
    mark.style.webkitMaskImage = `url("${src}")`;
    mark.style.maskImage = `url("${src}")`;
    mark.style.webkitMaskPosition = pos;
    mark.style.maskPosition = pos;
    mark.style.webkitMaskSize = size;
    mark.style.maskSize = size;
    mark.style.webkitMaskRepeat = "no-repeat";
    mark.style.maskRepeat = "no-repeat";
    span.append(mark);
  }
  return span;
}

function fillPixel(node: Element | null, text: string, scale: number, color: string) {
  if (!node) return;
  node.replaceChildren(pixelLine(text, scale, color));
}

function paint() {
  if (!list || !hint) return;
  list.querySelectorAll("button").forEach((button, i) => {
    button.className = i === index ? "row on" : "row";
    const name = button.querySelector("span");
    const text = button.dataset.label ?? "";
    if (name && text) name.replaceChildren(pixelLine(text, 2, i === index ? "#f4e7cf" : "#6e6258"));
  });
  fillPixel(hint, hintText(), 2, "#b7a48a");
}

function render() {
  if (!list || !hint) return;
  if (label) {
    label.hidden = screen === "main";
    fillPixel(label, screen === "options" ? "OPTIONS" : "COMMANDES", 2, "#e2b15a");
  }
  if (pad) pad.hidden = screen !== "controls";
  const rows =
    screen === "main"
      ? [{ label: "Entrer" }]
      : screen === "options"
        ? [
            { label: "Son", value: VOLUME_LABEL[volume] },
            { label: "Commandes" },
            { label: "Retour" },
          ]
        : [{ label: "Retour" }];
  if (screen === "main") rows.push({ label: "Options" });
  list.replaceChildren();
  rows.forEach((row, i) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "row";
    button.dataset.label = row.label;
    const name = document.createElement("span");
    name.append(pixelLine(row.label, 2, i === index ? "#f4e7cf" : "#6e6258"));
    button.append(name);
    if ("value" in row && row.value) {
      button.append(pixelLine(row.value, 2, "#e2b15a"));
    }
    button.addEventListener("mouseenter", () => {
      index = i;
      paint();
    });
    button.addEventListener("click", () => confirm(i));
    list.append(button);
  });
  paint();
}

function startGame() {
  if (started || !host) return;
  started = true;
  unlockAudio();
  sfx.ui();
  if (title) title.hidden = true;
  host.hidden = false;
  window.removeEventListener("keydown", onKey);
  createGame(host);
}

function leave() {
  sfx.ui();
  if (screen === "controls") {
    screen = "options";
    index = 1;
  } else if (screen === "options") {
    screen = "main";
    index = 1;
  }
  render();
}

function confirm(at: number) {
  unlockAudio();
  index = at;
  if (screen === "main") {
    if (at === 0) {
      startGame();
      return;
    }
    sfx.ui();
    screen = "options";
    index = 0;
    render();
    return;
  }
  if (screen === "options") {
    if (at === 0) {
      volume = cycleVolume(volume);
      writeVolume(volume);
      sfx.ui();
      render();
      return;
    }
    if (at === 1) {
      sfx.ui();
      screen = "controls";
      index = 0;
      render();
      return;
    }
    leave();
    return;
  }
  leave();
}

function onKey(event: KeyboardEvent) {
  if (started || event.repeat) return;
  const down = event.code === "ArrowDown" || event.code === "KeyS";
  const up = event.code === "ArrowUp" || event.code === "KeyZ" || event.code === "KeyW";
  const ok = event.code === "Enter" || event.code === "Space";
  const back = event.code === "Escape" || event.code === "Backspace";
  if (!down && !up && !ok && !back) return;
  event.preventDefault();
  unlockAudio();
  if (down || up) {
    sfx.ui();
    const n = count();
    index = (index + (down ? 1 : -1) + n) % n;
    paint();
    return;
  }
  if (back) {
    leave();
    return;
  }
  confirm(index);
}

window.addEventListener("keydown", onKey);
fillPixel(document.querySelector(".kicker"), "ACTION   VUE DU DESSUS", 2, "#a68448");
fillPixel(document.getElementById("title-a"), "MANOIR", 4, "#f0dfb8");
fillPixel(document.getElementById("title-b"), "DU CHASSEUR", 2, "#e2b15a");
fillPixel(document.querySelector(".keys"), "HAUT BAS CHOISIR   ENTREE VALIDER", 2, "#6e6258");
document.querySelectorAll<HTMLElement>("[data-px]").forEach((node) => {
  fillPixel(node, node.dataset.px ?? "", 2, node.dataset.c ?? "#f3e6d0");
});
render();
