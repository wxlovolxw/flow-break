const assert = require('node:assert/strict');
const test = require('node:test');
const { stage, slopeStage } = require('../src/levels.js');
const { advance, radius, segment, startCrowd, terrainHeight, validObject } = require('../src/simulation.js');

const pillar = (x, y) => ({ type: 'pillar', x, y, angle: 0 });

function play(objects = [], level = stage) {
  const run = startCrowd(level, objects);
  while (run.finished === null && run.ticks < 3600) advance(run);
  return { deadline: run.atDeadline, elapsed: run.finished };
}

test('a pillar can improve flow, while putting one at the mouth reduces it', () => {
  const baseline = play();
  const improved = play([pillar(365, 64)]);
  const congested = play([pillar(380, 48)]);
  assert.equal(baseline.deadline, 100);
  assert.ok(baseline.elapsed > 0 && baseline.elapsed < stage.seconds);
  assert.equal(improved.deadline, 100);
  assert.ok(improved.elapsed < baseline.elapsed);
  assert.ok(congested.deadline < baseline.deadline);
  assert.deepEqual(play([pillar(365, 64)]), improved);
});

test('pedestrians advance continuously and only leave through the doorway', () => {
  const run = startCrowd(stage);
  const before = { ...run.people[0] };
  advance(run);
  assert.ok(run.people[0].y < before.y && before.y - run.people[0].y < 1);
  while (run.ticks < 1800) {
    const previous = run.people;
    advance(run);
    for (const person of previous) {
      if (person.y <= stage.wall - radius) {
        assert.ok(person.x >= stage.door.left + radius && person.x <= stage.door.right - radius);
      }
    }
  }
  assert.equal(run.count + run.people.length, 100);
});

test('pedestrians get around a structure that traps them against the upper wall', () => {
  const layouts = [
    [pillar(430, 48)],
    [{ type: 'wall', x: 322, y: 48, angle: Math.PI * .12 }],
  ];
  for (const objects of layouts) {
    assert.ok(validObject(stage, objects[0], []));
    const result = play(objects);
    assert.ok(result.elapsed > 0 && result.elapsed < 60);
  }
});

test('each empty layout clears its own target, and uphill terrain affects travel time', () => {
  const flat = play([], stage);
  const slope = play([], slopeStage);
  assert.equal(slope.deadline, stage.people);
  assert.ok(slope.elapsed > flat.elapsed);
  assert.ok(slopeStage.seconds >= slope.elapsed * 1.15);
  assert.ok(stage.seconds >= flat.elapsed * 1.15);
  const { left, right, near, far, height } = slopeStage.terrain;
  assert.equal(terrainHeight(slopeStage, left, (near + far) / 2), 0);
  assert.equal(terrainHeight(slopeStage, (left + right) / 2, (near + far) / 2), height);
});

test('the rounded splitter uses a wider collision area than a divider', () => {
  const island = { type: 'island', x: 390, y: 125, angle: Math.PI / 2 };
  assert.ok(validObject(stage, island, []));
  assert.equal(validObject(stage, pillar(426, 125), [island]), false);
  assert.equal(validObject(stage, pillar(426, 125), [{ ...island, type: 'wall' }]), true);
  assert.ok(play([island], slopeStage).elapsed < play([], slopeStage).elapsed);
});

test('rotated walls affect shape and invalid placements are rejected', () => {
  const wall = { type: 'wall', x: 301.5, y: 110.2, angle: Math.PI / 2 };
  assert.ok(validObject(stage, wall, []));
  const line = segment(wall);
  assert.equal(line.ax, line.bx);
  assert.ok(line.ay < line.by);
  assert.equal(validObject(stage, pillar(301.5, 134), [wall]), false);
  assert.equal(validObject(stage, pillar(380, 290), []), false);
  assert.equal(validObject(stage, { ...wall, y: 42 }, []), false);
  const long = { ...wall, x: 300, y: 150, angle: 0, length: 126 };
  const short = { ...long, length: 30 };
  assert.equal(segment(long).bx - segment(long).ax, 126);
  assert.equal(validObject(stage, pillar(370, 150), [long]), false);
  assert.equal(validObject(stage, pillar(370, 150), [short]), true);
  assert.equal(validObject(stage, { ...long, length: 151 }, []), false);
});
