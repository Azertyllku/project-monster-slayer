import { unlockAudio } from "@/game/audio";
import { createGame } from "@/game/create-game";

const play = document.getElementById("play");
const title = document.getElementById("title");
const host = document.getElementById("game-root");

play?.addEventListener("click", () => {
  unlockAudio();
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  if (title) title.hidden = true;
  if (!host) return;
  host.hidden = false;
  createGame(host);
});
