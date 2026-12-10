export const TILE = 32;

/** 32×18 manor. # wall, S stone, C carpet, D arch, X sealed exit, P start, E ghost, M wolf, H heart, B bow, A bolts. */
const RAW = [
  "################################",
  "#SSSSSSSS######..CCCCCC........#",
  "#SSSSSSSS#....#..CCCCCC....E...#",
  "#SSSSSMSS#....D..CCCCCC........#",
  "#SSSSSSSS#....#..CCC........H..#",
  "#SSSSSSSS######..............X.#",
  "#..........#...................#",
  "#..E.......#..P................#",
  "#..........#...................#",
  "#..........D...................#",
  "#..............................#",
  "#..CCCCC..........E............#",
  "#..CCCCC.......................#",
  "#..B...........................#",
  "#.............####.............#",
  "#......H......#..#......A......#",
  "#..E..........#..#.............#",
  "################################",
];

export type CellKind =
  | "wall"
  | "floor"
  | "door"
  | "exit"
  | "player"
  | "ghost"
  | "wolf"
  | "heart"
  | "bow"
  | "ammo";

export type Cell = { x: number; y: number; kind: CellKind; floor: number };

export function manorMap(): { cols: number; rows: number; cells: Cell[] } {
  const width = RAW[0]?.length ?? 0;
  if (width === 0 || RAW.some((row) => row.length !== width)) {
    throw new Error("Carte du manoir irrégulière");
  }
  const cells: Cell[] = [];
  RAW.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const ch = row[x] ?? ".";
      const wood = (x * 3 + y * 5) % 5 === 0 ? 8 : (x + y) % 2 === 0 ? 0 : 1;
      let kind: CellKind = "floor";
      let floor = wood;
      if (ch === "#") {
        kind = "wall";
        floor = (x + y) % 2 === 0 ? 4 : 5;
      } else if (ch === "S" || ch === "M") {
        floor = (x + y) % 3 === 0 ? 10 : 3;
        if (ch === "M") kind = "wolf";
      } else if (ch === "C") {
        floor = (x * 2 + y) % 4 === 0 ? 9 : 2;
      } else if (ch === "D") {
        kind = "door";
      } else if (ch === "X") {
        kind = "exit";
      } else if (ch === "P") kind = "player";
      else if (ch === "E") kind = "ghost";
      else if (ch === "H") kind = "heart";
      else if (ch === "B") kind = "bow";
      else if (ch === "A") kind = "ammo";
      cells.push({ x, y, kind, floor });
    }
  });
  return { cols: width, rows: RAW.length, cells };
}
