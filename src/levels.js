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

if (typeof module !== 'undefined') module.exports = { stage, corridorStage };
