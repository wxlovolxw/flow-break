const stage = {
  width: 760, height: 460, wall: 24, buildBottom: 276,
  door: { left: 358, right: 402 },
  people: 100, seconds: 40, limit: 3, seed: 731,
};

const slopeStage = {
  ...stage,
  seconds: 45,
  terrain: { left: 245, right: 530, near: 95, far: 247, height: 32 },
};

if (typeof module !== 'undefined') module.exports = { stage, slopeStage };
