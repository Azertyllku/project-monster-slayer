import Phaser from "phaser";
import { loadWeaponSfx, releaseSfx, sfx } from "@/game/audio";
import { ambience } from "@/game/ambience";
import { TILE, manorMap, type Cell } from "@/game/map";
import type { ControlsProbe } from "@/game/probe";

type Weapon = "sword" | "bow";
type Mode = "play" | "dead" | "won" | "paused";

type Foe = {
  sprite: Phaser.Physics.Arcade.Sprite;
  kind: "ghost" | "wolf";
  hp: number;
  facing: number;
  wander: number;
  vx: number;
  vy: number;
  hurt: number;
  attack: "idle" | "windup" | "strike" | "recover";
  attackT: number;
  cooldown: number;
};

const DIRS = [
  { x: 0, y: 1 },
  { x: -1, y: 0 },
  { x: 1, y: 0 },
  { x: 0, y: -1 },
] as const;

const DIR_NAME = ["down", "left", "right", "up"] as const;

const MAX_Q = 12;
const SAVE_KEY = "manoir-du-chasseur-v1";

export class ManoirScene extends Phaser.Scene {
  private player!: Phaser.Physics.Arcade.Sprite;
  private walls!: Phaser.Physics.Arcade.StaticGroup;
  private foes: Foe[] = [];
  private bolts!: Phaser.Physics.Arcade.Group;
  private slashes!: Phaser.GameObjects.Group;
  private pressed = new Set<string>();
  private forced: Set<string> | null = null;
  private attackHeld = false;
  private cycleHeld = false;
  private facing = 0;
  private attacking = false;
  private swingCd = 0;
  private didHit = false;
  private vx = 0;
  private vy = 0;
  private shadow!: Phaser.GameObjects.Ellipse;
  private quarters = MAX_Q;
  private iframes = 0;
  private weapon: Weapon = "sword";
  private hasBow = false;
  private ammo = 0;
  private mode: Mode = "play";
  private hearts: Phaser.GameObjects.Image[] = [];
  private weaponIcon!: Phaser.GameObjects.Image;
  private hudText!: Phaser.GameObjects.Text;
  private hudKey = "";
  private toast!: Phaser.GameObjects.Text;
  private overlay!: Phaser.GameObjects.Container;
  private startedAt = 0;
  private exitBodies: Phaser.Physics.Arcade.Sprite[] = [];
  private exitOpen = false;
  private exitZones: Phaser.GameObjects.Zone[] = [];
  private pickups: Phaser.Physics.Arcade.Sprite[] = [];
  private stickPointer = -1;
  private stick = { ox: 0, oy: 0, x: 0, y: 0 };
  private showTouch = false;
  private attackBtn!: Phaser.GameObjects.Arc;
  private weaponBtn!: Phaser.GameObjects.Arc;
  private monstersLeft = 0;
  private monstersTotal = 0;
  private edge = new Set<string>();
  private sealAt = 0;

  constructor() {
    super("manoir");
  }

  init() {
    this.foes = [];
    this.exitBodies = [];
    this.exitZones = [];
    this.pickups = [];
    this.hearts = [];
    this.facing = 0;
    this.attacking = false;
    this.didHit = false;
    this.quarters = MAX_Q;
    this.iframes = 0;
    this.weapon = "sword";
    this.hasBow = false;
    this.ammo = 0;
    this.mode = "play";
    this.exitOpen = false;
    this.attackHeld = false;
    this.cycleHeld = false;
    this.forced = null;
    this.edge.clear();
    this.sealAt = 0;
    this.stickPointer = -1;
    this.stick = { ox: 0, oy: 0, x: 0, y: 0 };
    this.startedAt = 0;
  }

  create() {
    const map = manorMap();
    const worldW = map.cols * TILE;
    const worldH = map.rows * TILE;
    this.physics.world.setBounds(0, 0, worldW, worldH);
    this.walls = this.physics.add.staticGroup();
    this.bolts = this.physics.add.group({ maxSize: 16 });
    this.slashes = this.add.group({ maxSize: 8 });

    let spawnX = TILE * 2;
    let spawnY = TILE * 2;
    const foeCells: Cell[] = [];

    const blocked = new Set(
      map.cells.filter((c) => c.kind === "wall" || c.kind === "exit").map((c) => `${c.x},${c.y}`),
    );
    const shade = this.add.graphics();
    shade.fillStyle(0x050308, 0.42);
    shade.setDepth(1);

    for (const cell of map.cells) {
      const cx = cell.x * TILE + TILE / 2;
      const cy = cell.y * TILE + TILE / 2;
      if (cell.kind === "wall") {
        const wall = this.walls.create(cx, cy, "tiles", cell.floor) as Phaser.Physics.Arcade.Sprite;
        wall.setDepth(cy - 8);
        wall.refreshBody();
        continue;
      }
      this.add.image(cx, cy, "tiles", cell.floor).setDepth(0);
      if (blocked.has(`${cell.x},${cell.y - 1}`)) {
        shade.fillRect(cell.x * TILE, cell.y * TILE, TILE, 10);
      }
      if (cell.kind === "door") {
        this.add.image(cx, cy, "tiles", 6).setDepth(cy - 8);
      }
      if (cell.kind === "exit") {
        const door = this.walls.create(cx, cy, "tiles", 6) as Phaser.Physics.Arcade.Sprite;
        door.setVisible(false);
        door.refreshBody();
        const face = this.add.image(cx, cy, "tiles", 6).setDepth(cy - 8);
        door.setData("face", face);
        this.exitBodies.push(door);
        const zone = this.add.zone(cx, cy, TILE, TILE);
        this.exitZones.push(zone);
      }
      if (cell.kind === "player") {
        spawnX = cx;
        spawnY = cy;
      }
      if (cell.kind === "ghost" || cell.kind === "wolf") foeCells.push(cell);
      if (cell.kind === "heart") this.spawnPickup(cx, cy, "heart");
      if (cell.kind === "ammo") this.spawnPickup(cx, cy, "ammo");
      if (cell.kind === "bow") this.spawnPickup(cx, cy, "bow");
    }

    this.placeCandles(map.cells, blocked);
    this.addVignette();

    this.player = this.physics.add.sprite(spawnX, spawnY, "hero-walk", 0);
    this.player.setScale(0.76);
    this.player.setOrigin(0.5, 0.84);
    this.fitBody(this.player, 96, 26, 16);
    this.player.setCollideWorldBounds(true);
    this.player.setDepth(spawnY);
    this.shadow = this.add.ellipse(spawnX, spawnY + 4, 26, 9, 0x000000, 0.5);
    this.shadow.setDepth(spawnY - 1);

    for (const sprite of this.pickups) {
      this.physics.add.overlap(this.player, sprite, () => this.takePickup(sprite));
    }

    for (const cell of foeCells) {
      this.spawnFoe(cell);
    }
    this.monstersTotal = this.foes.length;
    this.monstersLeft = this.foes.length;

    this.physics.add.collider(this.player, this.walls);
    const foes = this.physics.add.group(this.foes.map((f) => f.sprite));
    this.physics.add.collider(foes, this.walls);
    this.physics.add.collider(this.bolts, this.walls, (bolt) => {
      this.killBolt(bolt as Phaser.Physics.Arcade.Sprite);
    });
    this.physics.add.overlap(this.player, foes, (_p, obj) => {
      const foe = this.foes.find((f) => f.sprite === obj);
      if (foe) this.touchFoe(foe);
    });

    const cam = this.cameras.main;
    cam.startFollow(this.player, true, 0.28, 0.28);
    cam.setBounds(0, 0, worldW, worldH);
    cam.setDeadzone(48, 28);
    cam.roundPixels = true;

    this.bindKeys();
    this.buildHud();
    this.buildTouch();
    this.startedAt = this.time.now;
    this.installProbe();
    const canvas = this.game.canvas;
    canvas.tabIndex = 0;
    canvas.focus();
    this.say("Éliminez les monstres. La porte de l'est s'ouvrira.");
    ambience.start();
    void loadWeaponSfx();
    this.events.once("shutdown", () => {
      ambience.stop();
      releaseSfx();
      this.foes.length = 0;
      this.pickups.length = 0;
      this.exitBodies.length = 0;
      this.exitZones.length = 0;
      this.tweens.killAll();
    });
  }

  update(_time: number, delta: number) {
    const dt = Math.min(delta, 50);
    ambience.setPaused(this.mode !== "play");
    if (this.mode === "paused") return;
    if (this.mode === "play") {
      this.readMove(dt);
      this.readTouch();
      this.tickFoes(dt);
      this.tickBolts(dt);
      this.tickSword();
      sfx.body(Math.hypot(this.vx, this.vy), this.quarters <= 4);
    }
    this.iframes = Math.max(0, this.iframes - dt);
    this.swingCd = Math.max(0, this.swingCd - dt);
    if (this.iframes > 0) this.player.setAlpha(Math.sin(this.iframes / 40) > 0 ? 1 : 0.45);
    else if (this.player.alpha !== 1 && this.mode === "play") this.player.setAlpha(1);
    const py = this.player.y;
    if (Math.abs(this.player.x - this.shadow.x) > 0.4 || Math.abs(py + 2 - this.shadow.y) > 0.4) {
      this.player.setDepth(py);
      this.shadow.setPosition(this.player.x, py + 2);
      this.shadow.setDepth(py - 1);
    }
    this.refreshHud();
  }

  private bindKeys() {
    const block = new Set([
      "ArrowUp",
      "ArrowDown",
      "ArrowLeft",
      "ArrowRight",
      "Space",
    ]);
    const onDown = (event: KeyboardEvent) => {
      this.pressed.add(event.code);
      if (block.has(event.code)) event.preventDefault();
      if (event.code === "Escape") {
        if (this.mode === "play") this.mode = "paused";
        else if (this.mode === "paused") this.mode = "play";
        this.drawOverlay();
      }
    };
    const onUp = (event: KeyboardEvent) => {
      this.pressed.delete(event.code);
    };
    const onBlur = () => this.pressed.clear();
    window.addEventListener("keydown", onDown);
    window.addEventListener("keyup", onUp);
    window.addEventListener("blur", onBlur);
    this.events.once("shutdown", () => {
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", onUp);
      window.removeEventListener("blur", onBlur);
      this.pressed.clear();
    });
    this.input.on("pointerdown", () => {
      this.game.canvas.focus();
      if (this.mode === "dead" || this.mode === "won") this.scene.restart();
    });
  }

  private held(code: string) {
    if (this.forced) return this.forced.has(code);
    return this.pressed.has(code);
  }

  private readMove(dt: number) {
    let x = 0;
    let y = 0;
    if (this.held("KeyW") || this.held("KeyZ") || this.held("ArrowUp")) y -= 1;
    if (this.held("KeyS") || this.held("ArrowDown")) y += 1;
    if (this.held("KeyA") || this.held("KeyQ") || this.held("ArrowLeft")) x -= 1;
    if (this.held("KeyD") || this.held("ArrowRight")) x += 1;
    x += this.stick.x;
    y += this.stick.y;
    const mag = Math.hypot(x, y);
    const nx = mag > 1 ? x / mag : x;
    const ny = mag > 1 ? y / mag : y;
    const speed = this.attacking ? 62 : 104;
    const tx = nx * speed;
    const ty = ny * speed;
    const blend = 1 - Math.exp(-dt / (mag > 0.15 ? 56 : 40));
    if (this.iframes < 520) {
      this.vx += (tx - this.vx) * blend;
      this.vy += (ty - this.vy) * blend;
      if (mag < 0.15 && Math.hypot(this.vx, this.vy) < 8) {
        this.vx = 0;
        this.vy = 0;
      }
      this.player.setVelocity(this.vx, this.vy);
    }
    if (Math.hypot(this.vx, this.vy) > 16) this.facing = dominantDir(this.vx, this.vy, this.facing);

    const attackDown = this.held("Space");
    if (attackDown && !this.attackHeld) this.tryAttack();
    this.attackHeld = attackDown;

    const cycle = this.held("KeyE");
    if (cycle && !this.cycleHeld) this.cycleWeapon();
    this.cycleHeld = cycle;
    if (this.pressedEdge("Digit1")) this.selectWeapon("sword");
    if (this.pressedEdge("Digit2")) this.selectWeapon("bow");

    if (!this.attacking) {
      const moving = Math.hypot(this.vx, this.vy) > 16;
      const name = DIR_NAME[this.facing] ?? "down";
      if (moving) {
        const key = `walk-${name}`;
        if (this.player.anims.currentAnim?.key !== key) this.player.play(key);
      } else if (this.player.anims.isPlaying) {
        this.player.anims.stop();
        this.player.setTexture("hero-walk", this.facing * 6);
      }
    }
  }

  private pressedEdge(code: string) {
    const down = this.held(code);
    const was = this.edge.has(code);
    if (down) this.edge.add(code);
    else this.edge.delete(code);
    return down && !was;
  }

  private tryAttack() {
    if (this.mode !== "play" || this.attacking || this.swingCd > 0) return;
    if (this.weapon === "bow") {
      if (!this.hasBow) {
        this.say("Pas d'arbalète. Cherchez-la dans la bibliothèque.");
        return;
      }
      if (this.ammo <= 0) {
        sfx.dry();
        this.say("Plus de carreaux.");
        return;
      }
      this.ammo -= 1;
      this.fireBolt();
      sfx.bow();
      this.swingCd = 340;
    } else {
      sfx.swing();
      this.swingCd = 480;
      this.cameras.main.shake(40, 0.0025);
    }
    this.spawnAfterimage();
    this.attacking = true;
    this.didHit = false;
    const name = DIR_NAME[this.facing] ?? "down";
    this.player.play(`atk-${name}`);
    this.player.once(`animationcomplete-atk-${name}`, () => {
      this.attacking = false;
    });
  }

  private fireBolt() {
    const dir = DIRS[this.facing] ?? DIRS[0];
    const bolt = this.bolts.get(
      this.player.x + dir.x * 16,
      this.player.y + dir.y * 8,
      "bolt",
    ) as Phaser.Physics.Arcade.Sprite | null;
    if (!bolt) return;
    bolt.enableBody(true, this.player.x + dir.x * 16, this.player.y + dir.y * 8, true, true);
    bolt.setScale(0.28);
    bolt.play("bolt-spin");
    bolt.setRotation(Math.atan2(dir.y, dir.x));
    const body = bolt.body as Phaser.Physics.Arcade.Body;
    body.setAllowGravity(false);
    body.setSize(36, 16);
    bolt.setVelocity(dir.x * 250, dir.y * 250);
    bolt.setData("life", 700);
    bolt.setDepth(this.player.y + 1);
  }

  private tickSword() {
    if (!this.attacking || this.weapon !== "sword" || this.didHit) return;
    const progress = this.player.anims.getProgress();
    if (progress < 0.25 || progress > 0.7) return;
    this.didHit = true;
    const dir = DIRS[this.facing] ?? DIRS[0];
    const hx = this.player.x + dir.x * 26;
    const hy = this.player.y + dir.y * 18;
    const slash = this.slashes.get(hx, hy, "slash") as Phaser.GameObjects.Sprite | null;
    if (slash) {
      slash.setActive(true).setVisible(true);
      slash.setScale(0.4);
      slash.setRotation(Math.atan2(dir.y, dir.x));
      slash.play("slash-play");
      slash.setDepth(hy + 2);
      this.time.delayedCall(220, () => slash.setActive(false).setVisible(false));
    }
    for (const foe of this.foes) {
      if (!foe.sprite.active) continue;
      if (Phaser.Math.Distance.Between(hx, hy, foe.sprite.x, foe.sprite.y) < 30) {
        this.hurtFoe(foe, 2, dir.x, dir.y, "sword");
      }
    }
  }

  private tickBolts(dt: number) {
    for (const obj of this.bolts.getChildren()) {
      const bolt = obj as Phaser.Physics.Arcade.Sprite;
      if (!bolt.active) continue;
      const life = (bolt.getData("life") as number) - dt;
      bolt.setData("life", life);
      if (life <= 0) {
        this.killBolt(bolt);
        continue;
      }
      for (const foe of this.foes) {
        if (!foe.sprite.active) continue;
        if (Phaser.Math.Distance.Between(bolt.x, bolt.y, foe.sprite.x, foe.sprite.y) < 18) {
          const dir = DIRS[this.facing] ?? DIRS[0];
          this.hurtFoe(foe, 2, dir.x, dir.y, "bolt");
          this.killBolt(bolt);
          break;
        }
      }
    }
  }

  private killBolt(bolt: Phaser.Physics.Arcade.Sprite) {
    bolt.setVelocity(0, 0);
    bolt.setActive(false).setVisible(false);
  }

  private spawnFoe(cell: Cell) {
    const kind = cell.kind === "wolf" ? "wolf" : "ghost";
    const sprite = this.physics.add.sprite(
      cell.x * TILE + TILE / 2,
      cell.y * TILE + TILE / 2,
      kind,
      0,
    );
    sprite.setScale(kind === "wolf" ? 0.68 : 0.58);
    sprite.setOrigin(0.5, kind === "ghost" ? 0.68 : 0.84);
    this.fitBody(sprite, 96, kind === "wolf" ? 30 : 24, kind === "wolf" ? 18 : 16);
    sprite.setCollideWorldBounds(true);
    sprite.play(`${kind}-down`);
    this.foes.push({
      sprite,
      kind,
      hp: kind === "wolf" ? 12 : 8,
      facing: 0,
      wander: 200,
      vx: 0,
      vy: 0,
      hurt: 0,
      attack: "idle",
      attackT: 0,
      cooldown: 600,
    });
  }

  private tickFoes(dt: number) {
    for (const foe of this.foes) {
      if (!foe.sprite.active) continue;
      foe.hurt = Math.max(0, foe.hurt - dt);
      foe.cooldown = Math.max(0, foe.cooldown - dt);
      if (Math.abs(foe.sprite.depth - foe.sprite.y) > 0.5) foe.sprite.setDepth(foe.sprite.y);
      const base = foe.kind === "wolf" ? 0.68 : 0.58;
      const bob = foe.kind === "ghost" ? 1 + Math.sin(this.time.now / 240 + foe.sprite.x) * 0.045 : 1;
      const tint = foe.hurt > 0 ? 0xffb4b4 : foe.attack === "windup" ? 0xffe2b0 : 0;
      if (foe.sprite.getData("tint") !== tint) {
        foe.sprite.setData("tint", tint);
        if (tint) foe.sprite.setTint(tint);
        else foe.sprite.clearTint();
      }
      const paint = (sx: number, sy: number) => {
        if (Math.abs(foe.sprite.scaleX - sx) > 0.012 || Math.abs(foe.sprite.scaleY - sy) > 0.012) {
          foe.sprite.setScale(sx, sy);
        }
      };
      if (foe.hurt > 0) {
        paint(base, base * bob);
        continue;
      }
      const dx = this.player.x - foe.sprite.x;
      const dy = this.player.y - foe.sprite.y;
      const dist = Math.hypot(dx, dy) || 1;

      if (foe.attack === "windup") {
        foe.attackT -= dt;
        foe.sprite.setVelocity(0, 0);
        paint(base * 1.08, base * bob * 0.94);
        foe.facing = dominantDir(dx, dy, foe.facing);
        const key = `${foe.kind}-atk-${DIR_NAME[foe.facing]}`;
        if (foe.sprite.anims.currentAnim?.key !== key) foe.sprite.play(key);
        if (foe.attackT <= 0) {
          foe.attack = "strike";
          foe.attackT = foe.kind === "wolf" ? 170 : 220;
          const dash = foe.kind === "wolf" ? 210 : 150;
          foe.vx = (dx / dist) * dash;
          foe.vy = (dy / dist) * dash;
          foe.sprite.setVelocity(foe.vx, foe.vy);
        }
        continue;
      }

      if (foe.attack === "strike") {
        foe.attackT -= dt;
        paint(base * 1.04, base * bob);
        if (foe.attackT <= 0) {
          foe.attack = "recover";
          foe.attackT = foe.kind === "wolf" ? 280 : 360;
          foe.sprite.setVelocity(foe.vx * 0.15, foe.vy * 0.15);
        }
        continue;
      }

      if (foe.attack === "recover") {
        foe.attackT -= dt;
        foe.sprite.setVelocity(foe.vx * 0.2, foe.vy * 0.2);
        const walk = `${foe.kind}-${DIR_NAME[foe.facing]}`;
        if (foe.sprite.anims.currentAnim?.key !== walk) foe.sprite.play(walk);
        paint(base, base * bob);
        if (foe.attackT <= 0) {
          foe.attack = "idle";
          foe.cooldown = foe.kind === "wolf" ? 520 : 740;
        }
        continue;
      }

      foe.wander -= dt;
      const chase = foe.kind === "wolf" ? 230 : 168;
      const speed = foe.kind === "wolf" ? 86 : 52;
      let tx = 0;
      let ty = 0;
      if (dist < chase && this.mode === "play") {
        if (foe.kind === "wolf" && dist > 64 && dist < 160) {
          const sign = Math.sin(this.time.now / 680 + foe.sprite.x) > 0 ? 1 : -1;
          tx = (-dy / dist) * sign * speed;
          ty = (dx / dist) * sign * speed;
        } else {
          tx = (dx / dist) * speed;
          ty = (dy / dist) * speed;
        }
      } else if (foe.wander <= 0) {
        const ang = Math.random() * Math.PI * 2;
        foe.vx = Math.cos(ang) * speed * 0.45;
        foe.vy = Math.sin(ang) * speed * 0.45;
        foe.wander = 700 + Math.random() * 900;
        tx = foe.vx;
        ty = foe.vy;
      } else {
        tx = foe.vx * 0.4;
        ty = foe.vy * 0.4;
      }
      const blend = 1 - Math.exp(-dt / 120);
      foe.vx += (tx - foe.vx) * blend;
      foe.vy += (ty - foe.vy) * blend;
      foe.sprite.setVelocity(foe.vx, foe.vy);
      paint(base, base * bob);
      if (Math.hypot(foe.vx, foe.vy) > 10) foe.facing = dominantDir(foe.vx, foe.vy, foe.facing);
      const anim = `${foe.kind}-${DIR_NAME[foe.facing]}`;
      if (foe.sprite.anims.currentAnim?.key !== anim) foe.sprite.play(anim);
      const reach = foe.kind === "wolf" ? 74 : 56;
      if (dist < reach && foe.cooldown <= 0 && this.mode === "play") {
        foe.attack = "windup";
        foe.attackT = foe.kind === "wolf" ? 300 : 440;
        foe.facing = dominantDir(dx, dy, foe.facing);
        foe.vx = 0;
        foe.vy = 0;
        foe.sprite.setVelocity(0, 0);
        foe.sprite.play(`${foe.kind}-atk-${DIR_NAME[foe.facing]}`);
      }
    }
  }

  private touchFoe(foe: Foe) {
    if (this.mode !== "play" || this.iframes > 0 || !foe.sprite.active) return;
    if (foe.attack !== "strike") return;
    const dmg = foe.kind === "wolf" ? 3 : 2;
    this.quarters = Math.max(0, this.quarters - dmg);
    this.iframes = 760;
    sfx.hurt();
    this.cameras.main.shake(120, 0.01);
    const dx = this.player.x - foe.sprite.x;
    const dy = this.player.y - foe.sprite.y;
    const dist = Math.hypot(dx, dy) || 1;
    this.vx = (dx / dist) * 200;
    this.vy = (dy / dist) * 200;
    this.player.setVelocity(this.vx, this.vy);
    if (this.quarters <= 0) this.die();
  }

  private hurtFoe(foe: Foe, amount: number, kx: number, ky: number, source: "sword" | "bolt") {
    if (!foe.sprite.active || foe.hurt > 0) return;
    foe.hp -= amount;
    foe.hurt = 280;
    foe.attack = "idle";
    foe.attackT = 0;
    foe.cooldown = 420;
    if (foe.hp <= 0) sfx.slain();
    else if (source === "bolt") sfx.impact();
    else sfx.slash();
    this.cameras.main.shake(36, 0.003);
    foe.vx = kx * 160;
    foe.vy = ky * 160;
    foe.sprite.setVelocity(foe.vx, foe.vy);
    if (foe.hp <= 0) {
      foe.sprite.disableBody(true, true);
      this.monstersLeft = this.foes.filter((f) => f.sprite.active).length;
      if (this.monstersLeft <= 0) this.openExit();
    }
  }

  private openExit() {
    if (this.exitOpen) return;
    this.exitOpen = true;
    for (const door of this.exitBodies) {
      door.disableBody(true, false);
      const face = door.getData("face") as Phaser.GameObjects.Image | undefined;
      face?.setFrame(7);
    }
    sfx.pickup("door");
    this.say("La porte de l'est est ouverte.");
  }

  private spawnPickup(x: number, y: number, kind: "heart" | "ammo" | "bow") {
    const key = kind === "heart" ? "hearts" : kind === "ammo" ? "bolt" : "props";
    const frame = kind === "bow" ? 3 : 0;
    const sprite = this.physics.add.sprite(x, y - 4, key, frame);
    sprite.setScale(kind === "heart" ? 0.2 : kind === "ammo" ? 0.26 : 0.34);
    sprite.setImmovable(true);
    const body = sprite.body as Phaser.Physics.Arcade.Body;
    body.setAllowGravity(false);
    body.moves = false;
    sprite.setData("kind", kind);
    sprite.setDepth(y);
    this.tweens.add({
      targets: sprite,
      y: y - 10,
      duration: 700,
      yoyo: true,
      repeat: -1,
      ease: "Sine.easeInOut",
    });
    this.pickups.push(sprite);
  }

  private takePickup(sprite: Phaser.Physics.Arcade.Sprite) {
    if (!sprite.active) return;
    sprite.disableBody(true, true);
    const kind = sprite.getData("kind") as string;
    sfx.pickup(kind === "heart" ? "heart" : kind === "bow" ? "bow" : "item");
    if (kind === "heart") {
      this.quarters = Math.min(MAX_Q, this.quarters + 4);
      this.say("Un cœur se reforme.");
    } else if (kind === "ammo") {
      this.ammo = Math.min(30, this.ammo + 6);
      this.say("Carreaux +6.");
    } else if (kind === "bow") {
      this.hasBow = true;
      this.ammo = Math.min(30, this.ammo + 12);
      this.weapon = "bow";
      this.say("Arbalète ramassée. E pour revenir à l'épée.");
    }
  }

  private placeCandles(cells: Cell[], blocked: Set<string>) {
    let n = 0;
    for (const cell of cells) {
      if (cell.kind === "wall" || cell.kind === "exit" || n >= 11) continue;
      const beside =
        blocked.has(`${cell.x},${cell.y - 1}`) ||
        blocked.has(`${cell.x - 1},${cell.y}`) ||
        blocked.has(`${cell.x + 1},${cell.y}`);
      if (!beside || (cell.x * 5 + cell.y * 3) % 9 !== 0) continue;
      const cx = cell.x * TILE + TILE / 2;
      const cy = cell.y * TILE + TILE / 2;
      const candle = this.add.image(cx, cy - 2, "props", 0);
      candle.setScale(0.42);
      candle.setOrigin(0.5, 0.92);
      candle.setDepth(cy);
      const light = this.add.circle(cx, cy, 42, 0xffb15a, 0.16);
      light.setBlendMode(Phaser.BlendModes.ADD);
      light.setDepth(2);
      this.tweens.add({
        targets: light,
        alpha: 0.05,
        scale: 0.86,
        duration: 620 + n * 70,
        yoyo: true,
        repeat: -1,
        ease: "Sine.easeInOut",
      });
      n += 1;
    }
  }

  private addVignette() {
    const g = this.add.graphics().setScrollFactor(0).setDepth(4300);
    g.fillStyle(0x050308, 0.62);
    g.fillRect(0, 0, 480, 18);
    g.fillRect(0, 252, 480, 18);
    g.fillRect(0, 0, 14, 270);
    g.fillRect(466, 0, 14, 270);
    g.fillStyle(0x050308, 0.3);
    g.fillRect(0, 18, 480, 14);
    g.fillRect(0, 238, 480, 14);
  }

  private spawnAfterimage() {
    const frame = this.player.frame.name;
    const echo = this.add.image(this.player.x, this.player.y, "hero-walk", frame);
    echo.setScale(this.player.scaleX);
    echo.setOrigin(this.player.originX, this.player.originY);
    echo.setAlpha(0.45);
    echo.setTint(0xffd8a0);
    echo.setDepth(this.player.y - 2);
    this.tweens.add({
      targets: echo,
      alpha: 0,
      duration: 160,
      onComplete: () => echo.destroy(),
    });
  }

  private cycleWeapon() {
    if (!this.hasBow) {
      this.say("Seule l'épée est à votre ceinture.");
      return;
    }
    this.weapon = this.weapon === "sword" ? "bow" : "sword";
    sfx.draw();
  }

  private selectWeapon(weapon: Weapon) {
    if (weapon === "bow" && !this.hasBow) {
      this.say("L'arbalète n'est pas encore à vous.");
      return;
    }
    this.weapon = weapon;
  }

  private buildHud() {
    for (let i = 0; i < 3; i++) {
      const heart = this.add.image(18 + i * 22, 16, "hearts", 0).setScrollFactor(0).setScale(0.16).setDepth(5000).setOrigin(0, 0);
      this.hearts.push(heart);
    }
    this.weaponIcon = this.add.image(16, 40, "sword").setScrollFactor(0).setScale(0.7).setDepth(5000).setOrigin(0, 0);
    this.hudText = this.add
      .text(40, 42, "", {
        fontFamily: "Courier New, monospace",
        fontSize: "11px",
        color: "#f3e6d0",
      })
      .setScrollFactor(0)
      .setDepth(5000);
    this.toast = this.add
      .text(240, 248, "", {
        fontFamily: "Courier New, monospace",
        fontSize: "11px",
        color: "#e2b15a",
        align: "center",
      })
      .setOrigin(0.5, 1)
      .setScrollFactor(0)
      .setDepth(5000);
    this.overlay = this.add.container(0, 0).setDepth(6000).setScrollFactor(0);
  }

  private refreshHud() {
    const key = `${this.quarters}|${this.weapon}|${this.ammo}|${this.monstersLeft}|${this.mode}`;
    if (key === this.hudKey) return;
    this.hudKey = key;
    for (let i = 0; i < 3; i++) {
      const fill = Math.min(4, Math.max(0, this.quarters - i * 4));
      const frame = fill === 4 ? 0 : fill === 3 ? 1 : fill === 2 ? 2 : fill === 1 ? 3 : 4;
      this.hearts[i]?.setFrame(frame);
    }
    if (this.weapon === "bow") {
      this.weaponIcon.setTexture("props", 3).setScale(0.16);
    } else {
      this.weaponIcon.setTexture("sword").setScale(0.7);
    }
    const label = this.weapon === "bow" ? `Arbalète ${this.ammo}` : "Épée";
    const pause = this.mode === "paused" ? "  · pause" : "";
    this.hudText.setText(`${label}   ${this.monstersLeft}/${this.monstersTotal}${pause}`);
  }

  private say(message: string) {
    this.toast.setText(message);
    this.tweens.killTweensOf(this.toast);
    this.toast.setAlpha(1);
    this.tweens.add({
      targets: this.toast,
      alpha: 0,
      delay: 2200,
      duration: 400,
    });
  }

  private buildTouch() {
    this.showTouch =
      window.matchMedia("(pointer: coarse)").matches || window.innerWidth < 760;
    if (!this.showTouch) return;
    this.attackBtn = this.add.circle(430, 210, 26, 0x6e1d2a, 0.85).setScrollFactor(0).setDepth(5500);
    this.add
      .text(430, 210, "ATK", {
        fontFamily: "Courier New, monospace",
        fontSize: "11px",
        color: "#f3e6d0",
      })
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setDepth(5501);
    this.weaponBtn = this.add.circle(360, 222, 22, 0x2a242c, 0.9).setScrollFactor(0).setDepth(5500);
    this.add
      .text(360, 222, "ARM", {
        fontFamily: "Courier New, monospace",
        fontSize: "10px",
        color: "#e2b15a",
      })
      .setOrigin(0.5)
      .setScrollFactor(0)
      .setDepth(5501);

    this.input.on("pointerdown", (p: Phaser.Input.Pointer) => {
      if (this.mode !== "play") return;
      if (Phaser.Math.Distance.Between(p.x, p.y, 430, 210) < 32) {
        this.tryAttack();
        return;
      }
      if (Phaser.Math.Distance.Between(p.x, p.y, 360, 222) < 28) {
        this.cycleWeapon();
        return;
      }
      if (p.x < 200 && this.stickPointer < 0) {
        this.stickPointer = p.id;
        this.stick.ox = p.x;
        this.stick.oy = p.y;
      }
    });
    this.input.on("pointermove", (p: Phaser.Input.Pointer) => {
      if (p.id !== this.stickPointer || !p.isDown) return;
      const dx = Phaser.Math.Clamp(p.x - this.stick.ox, -48, 48);
      const dy = Phaser.Math.Clamp(p.y - this.stick.oy, -48, 48);
      const mag = Math.hypot(dx, dy) || 1;
      this.stick.x = dx / mag;
      this.stick.y = dy / mag;
      if (mag < 8) {
        this.stick.x = 0;
        this.stick.y = 0;
      }
    });
    const release = (p: Phaser.Input.Pointer) => {
      if (p.id !== this.stickPointer) return;
      this.stickPointer = -1;
      this.stick.x = 0;
      this.stick.y = 0;
    };
    this.input.on("pointerup", release);
    this.input.on("pointerupoutside", release);
  }

  private readTouch() {
    if (this.exitOpen) {
      const body = this.player.body as Phaser.Physics.Arcade.Body;
      for (const zone of this.exitZones) {
        if (
          Phaser.Math.Distance.Between(body.center.x, body.center.y, zone.x, zone.y) < 20
        ) {
          this.win();
          return;
        }
      }
    } else {
      for (const zone of this.exitZones) {
        if (Phaser.Math.Distance.Between(this.player.x, this.player.y, zone.x, zone.y) < 36) {
          if (this.time.now - this.sealAt > 1600) {
            this.sealAt = this.time.now;
            this.say("La porte est scellée tant que les monstres vivent.");
          }
        }
      }
    }
  }

  private die() {
    this.mode = "dead";
    this.player.setVelocity(0, 0);
    this.player.setTint(0x888888);
    sfx.die();
    this.drawOverlay();
  }

  private win() {
    if (this.mode === "won") return;
    this.mode = "won";
    this.player.setVelocity(0, 0);
    sfx.win();
    const ms = Math.max(0, this.time.now - this.startedAt);
    try {
      const prev = JSON.parse(localStorage.getItem(SAVE_KEY) ?? "{}") as { best?: number };
      const best = prev.best && prev.best < ms ? prev.best : ms;
      localStorage.setItem(SAVE_KEY, JSON.stringify({ v: 1, best }));
    } catch {
      /* ignore quota */
    }
    this.drawOverlay();
  }

  private drawOverlay() {
    this.overlay.removeAll(true);
    if (this.mode === "play") return;
    const g = this.add.rectangle(240, 135, 480, 270, 0x10080c, 0.72);
    const title =
      this.mode === "won"
        ? "Le manoir se tait"
        : this.mode === "dead"
          ? "Le chasseur tombe"
          : "Pause";
    const sub =
      this.mode === "paused"
        ? "Échap pour reprendre"
        : "Touchez ou cliquez pour recommencer";
    const t = this.add.text(240, 110, title, {
      fontFamily: "Palatino, Georgia, serif",
      fontSize: "28px",
      color: "#f3e6d0",
    }).setOrigin(0.5);
    const s = this.add.text(240, 150, sub, {
      fontFamily: "Courier New, monospace",
      fontSize: "12px",
      color: "#e2b15a",
    }).setOrigin(0.5);
    this.overlay.add([g, t, s]);
    this.overlay.setScrollFactor(0);
  }

  private fitBody(sprite: Phaser.Physics.Arcade.Sprite, frame: number, w: number, h: number) {
    const body = sprite.body as Phaser.Physics.Arcade.Body;
    body.setSize(w, h);
    body.setOffset(frame * sprite.originX - w / 2, frame * sprite.originY - h / 2);
  }

  private installProbe() {
    const scene = this;
    const probe: ControlsProbe = {
      getX: () => scene.player.x,
      getY: () => scene.player.y,
      getYaw: () => scene.facing,
      getSpeed: () => {
        const body = scene.player.body as Phaser.Physics.Arcade.Body | null;
        if (!body) return 0;
        return Math.hypot(body.velocity.x, body.velocity.y);
      },
      setKeys: (codes: string[]) => {
        scene.forced = codes.length ? new Set(codes) : null;
      },
      setSteer: () => {},
    };
    window.__controlsTest = probe;
    this.events.once("shutdown", () => {
      if (window.__controlsTest === probe) delete window.__controlsTest;
      this.pressed.clear();
    });
  }
}

function dominantDir(x: number, y: number, prev: number) {
  if (Math.abs(x) < 0.05 && Math.abs(y) < 0.05) return prev;
  if (Math.abs(x) > Math.abs(y)) return x < 0 ? 1 : 2;
  return y > 0 ? 0 : 3;
}
