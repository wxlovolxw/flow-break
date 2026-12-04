const width = 34;
const height = 23;

const plaza = {
  width,
  height,
  walls: Array.from({ length: height }, (_, y) => Array.from({ length: width }, (_, x) => {
    const boundary = x === 0 || y === 0 || x === width - 1 || y === height - 1;
    const divider = y === 10 && x !== 16;
    const doors = x === 30 && ![5, 18, 19, 20].includes(y);
    return boundary || divider || doors;
  })).flat(),
  entrances: [{ x: 2, y: 5 }, { x: 2, y: 11 }],
  exits: [{ x: 31, y: 5, interval: 4 }, { x: 31, y: 19, interval: 2 }],
  ticksPerSecond: 8,
  seconds: 16,
  peoplePerEntrance: 24,
  target: 35,
  seed: 731,
};

if (typeof module !== 'undefined') module.exports = { plaza };
