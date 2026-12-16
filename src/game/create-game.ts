import Phaser from "phaser";
import { releaseAudioMemory } from "@/game/audio";
import { ambience } from "@/game/ambience";
import { BootScene } from "@/game/scenes/BootScene";
import { ManoirScene } from "@/game/scenes/ManoirScene";

export function createGame(parent: HTMLElement) {
  const game = new Phaser.Game({
    type: Phaser.AUTO,
    parent,
    backgroundColor: "#10080c",
    pixelArt: true,
    roundPixels: true,
    banner: false,
    scale: {
      mode: Phaser.Scale.FIT,
      autoCenter: Phaser.Scale.CENTER_BOTH,
      width: 480,
      height: 270,
    },
    physics: {
      default: "arcade",
      arcade: { gravity: { x: 0, y: 0 }, debug: false },
    },
    input: { keyboard: true, mouse: true, touch: true, activePointers: 3 },
    scene: [BootScene, ManoirScene],
  });
  game.events.once("destroy", () => {
    ambience.releaseMemory();
    releaseAudioMemory();
  });
  return game;
}
