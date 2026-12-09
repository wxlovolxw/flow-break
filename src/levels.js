const stage = {
  width: 760, height: 460, wall: 24, buildBottom: 276,
  door: { left: 358, right: 402 },
  people: 100, seconds: 40, limit: 3, seed: 731,
};

const corridorStage = {
  width: 760, height: 460, wall: 24,
  corridor: { top: 142, bottom: 318, buildLeft: 222, buildRight: 538 },
  people: 100, seconds: 30, limit: 3, seed: 912,
};

const room = { width: 760, height: 460, wall: 24, buildBottom: 436, limit: 3 };
const mergeStage = {
  ...room, people: 84, seconds: 25, seed: 123,
  map: {
    exits: [{ side: 'right', from: 196, to: 264, label: '환승 출구' }],
    groups: [
      { x: 108, y: 47, columns: 7, count: 42, exit: 0, label: '위쪽 통로' },
      { x: 108, y: 330, columns: 7, count: 42, exit: 0, label: '아래쪽 통로' },
    ],
    outline: [[24, 24], [292, 24], [525, 167], [736, 167], [736, 293],
      [525, 293], [292, 436], [24, 436], [24, 310], [420, 230], [24, 150]],
    fixed: [
      { ax: 24, ay: 150, bx: 420, by: 230, radius: 9 },
      { ax: 24, ay: 310, bx: 420, by: 230, radius: 9 },
      { ax: 292, ay: 24, bx: 525, by: 167, radius: 9 },
      { ax: 292, ay: 436, bx: 525, by: 293, radius: 9 },
      { ax: 525, ay: 167, bx: 736, by: 167, radius: 9 },
      { ax: 525, ay: 293, bx: 736, by: 293, radius: 9 },
    ],
  },
};

const lobbyStage = {
  ...room, people: 100, seconds: 40, seed: 325,
  map: {
    exits: [
      { side: 'top', from: 330, to: 382, label: '출구 A' },
      { side: 'top', from: 532, to: 616, label: '출구 B' },
    ],
    groups: [
      { x: 196, y: 302, columns: 20, count: 100, label: '공동 대기 구역' },
    ],
    fixed: [],
    chooseExit: true,
  },
};

if (typeof module !== 'undefined') module.exports = { stage, corridorStage, mergeStage, lobbyStage };
