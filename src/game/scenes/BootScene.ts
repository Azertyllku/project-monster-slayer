import Phaser from "phaser";

const sheet = (frameWidth: number, frameHeight: number) => ({ frameWidth, frameHeight });

export class BootScene extends Phaser.Scene {
  constructor() {
    super("boot");
  }

  preload() {
    const base = import.meta.env.BASE_URL;
    this.load.spritesheet("tiles", `${base}assets/tiles.png`, sheet(32, 32));
    this.load.spritesheet("hero-walk", `${base}assets/hero-walk.png`, sheet(96, 96));
    this.load.spritesheet("hero-attack", `${base}assets/hero-attack.png`, sheet(96, 96));
    this.load.spritesheet("ghost", `${base}assets/ghost.png`, sheet(96, 96));
    this.load.spritesheet("wolf", `${base}assets/wolf.png`, sheet(96, 96));
    this.load.spritesheet("ghost-attack", `${base}assets/ghost-attack.png`, sheet(96, 96));
    this.load.spritesheet("wolf-attack", `${base}assets/wolf-attack.png`, sheet(96, 96));
    this.load.spritesheet("hearts", `${base}assets/hearts.png`, sheet(128, 128));
    this.load.spritesheet("props", `${base}assets/props.png`, sheet(128, 128));
    this.load.spritesheet("bolt", `${base}assets/bolt.png`, sheet(128, 128));
    this.load.spritesheet("slash", `${base}assets/slash.png`, sheet(128, 128));
    this.load.image("sword", `${base}assets/sword.png`);
    this.load.image("shadow", `${base}assets/shadow.png`);
    this.load.image("glow", `${base}assets/glow.png`);
    this.load.bitmapFont("pixel", `${base}assets/font.png`, `${base}assets/font.xml`);
  }

  create() {
    const dirs = ["down", "left", "right", "up"] as const;
    dirs.forEach((dir, row) => {
      const heroStart = row * 6;
      const wolfStart = row * 6;
      const ghostStart = row * 4;
      if (!this.anims.exists(`walk-${dir}`)) {
        this.anims.create({
          key: `walk-${dir}`,
          frames: this.anims.generateFrameNumbers("hero-walk", { start: heroStart, end: heroStart + 5 }),
          frameRate: 12,
          repeat: -1,
        });
      }
      if (!this.anims.exists(`atk-${dir}`)) {
        this.anims.create({
          key: `atk-${dir}`,
          frames: this.anims.generateFrameNumbers("hero-attack", { start: row * 4, end: row * 4 + 3 }),
          frameRate: 14,
          repeat: 0,
        });
      }
      if (!this.anims.exists(`ghost-${dir}`)) {
        this.anims.create({
          key: `ghost-${dir}`,
          frames: this.anims.generateFrameNumbers("ghost", { start: ghostStart, end: ghostStart + 3 }),
          frameRate: 8,
          repeat: -1,
        });
      }
      if (!this.anims.exists(`wolf-${dir}`)) {
        this.anims.create({
          key: `wolf-${dir}`,
          frames: this.anims.generateFrameNumbers("wolf", { start: wolfStart, end: wolfStart + 5 }),
          frameRate: 12,
          repeat: -1,
        });
      }
      for (const who of ["ghost", "wolf"] as const) {
        const atk = `${who}-atk-${dir}`;
        const atkStart = row * 4;
        if (!this.anims.exists(atk)) {
          this.anims.create({
            key: atk,
            frames: this.anims.generateFrameNumbers(`${who}-attack`, { start: atkStart, end: atkStart + 3 }),
            frameRate: 10,
            repeat: 0,
          });
        }
      }
    });
    if (!this.anims.exists("bolt-spin")) {
      this.anims.create({
        key: "bolt-spin",
        frames: this.anims.generateFrameNumbers("bolt", { start: 0, end: 3 }),
        frameRate: 10,
        repeat: -1,
      });
    }
    if (!this.anims.exists("slash-play")) {
      this.anims.create({
        key: "slash-play",
        frames: this.anims.generateFrameNumbers("slash", { start: 0, end: 3 }),
        frameRate: 16,
        repeat: 0,
      });
    }
    this.scene.start("manoir");
  }
}
