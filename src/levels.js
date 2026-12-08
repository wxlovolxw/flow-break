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
    exits: [{ side: 'right', from: 201, to: 279, label: '환승 출구' }],
    groups: [
      { x: 78, y: 174, columns: 6, count: 42, exit: 0, label: '왼쪽 통로' },
      { x: 359, y: 45, columns: 7, count: 42, exit: 0, label: '위쪽 통로' },
    ],
    fixed: [
      { ax: 320, ay: 24, bx: 320, by: 123, radius: 9 },
      { ax: 320, ay: 123, bx: 411, by: 191, radius: 9 },
      { ax: 528, ay: 24, bx: 528, by: 113, radius: 9 },
      { ax: 528, ay: 113, bx: 615, by: 190, radius: 9 },
      { ax: 566, ay: 306, bx: 736, by: 287, radius: 9 },
    ],
  },
};

const plazaStage = {
  ...room, people: 96, seconds: 25, seed: 616,
  map: {
    exits: [
      { side: 'right', from: 173, to: 289, label: '동쪽 출구' },
      { side: 'top', from: 323, to: 437, label: '북쪽 출구' },
    ],
    groups: [
      { x: 73, y: 172, columns: 8, count: 48, exit: 0, label: '동쪽행' },
      { x: 320, y: 322, columns: 8, count: 48, exit: 1, label: '북쪽행' },
    ],
    fixed: [
      { ax: 222, ay: 111, bx: 291, by: 111, radius: 13 },
      { ax: 479, ay: 312, bx: 548, by: 312, radius: 13 },
    ],
  },
};

const lobbyStage = {
  ...room, people: 100, seconds: 35, seed: 325,
  map: {
    exits: [
      { side: 'top', from: 330, to: 382, label: '출구 A' },
      { side: 'top', from: 532, to: 616, label: '출구 B' },
    ],
    groups: [
      { x: 153, y: 302, columns: 10, count: 50, label: '왼쪽 대기 구역' },
      { x: 365, y: 302, columns: 10, count: 50, label: '오른쪽 대기 구역' },
    ],
    fixed: [],
    chooseExit: true,
  },
};

if (typeof module !== 'undefined') module.exports = { stage, corridorStage, mergeStage, plazaStage, lobbyStage };
