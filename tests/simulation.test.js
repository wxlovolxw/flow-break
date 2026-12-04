const assert = require('node:assert/strict');
const test = require('node:test');
const { plaza } = require('../src/levels.js');
const { buildField, createRun, fenceCells, indexOf, step, validFence } = require('../src/simulation.js');

const placement = { x: 16, y: 9 };

function play(fence) {
  const run = createRun(plaza, fence);
  while (run.tick < run.limit) step(run);
  return run;
}

test('the same seed and layout reproduce arrivals and heatmap', () => {
  const a = play(null);
  const b = play(null);
  assert.equal(a.arrived, b.arrived);
  assert.deepEqual(a.exits, b.exits);
  assert.deepEqual(a.density, b.density);
  assert.equal(a.exits[1].arrived, 0);
});

test('the divider placement splits both exits and reaches the target', () => {
  const baseline = play(null);
  const adjusted = play(placement);
  assert.ok(validFence(plaza, placement));
  assert.ok(baseline.arrived < plaza.target);
  assert.ok(adjusted.arrived >= plaza.target);
  assert.ok(adjusted.exits.every(exit => exit.arrived > 0));
});

test('walls, the fence and already occupied cells stay impassable', () => {
  const run = createRun(plaza, placement);
  const barrier = new Set(fenceCells(plaza, placement));
  while (run.tick < run.limit) {
    step(run);
    const occupied = run.people.map(person => person.cell);
    assert.equal(new Set(occupied).size, occupied.length);
    for (const person of run.people) {
      assert.ok(!plaza.walls[person.cell] && !barrier.has(person.cell));
      assert.ok([0, 1, plaza.width].includes(Math.abs(person.cell - person.previous)));
    }
    const spawned = run.queues.reduce((count, queue) => count + queue.spawned, 0);
    assert.equal(run.arrived + occupied.length, spawned);
    assert.equal(run.arrived, run.exits[0].arrived + run.exits[1].arrived);
  }
  const arrivals = run.arrived;
  step(run);
  assert.equal(run.arrived, arrivals);
  assert.equal(run.tick, run.limit);
});

test('fences cannot cover walls or cut off an entrance from all exits', () => {
  assert.equal(validFence(plaza, { x: 15, y: 9 }), false);
  assert.equal(validFence(plaza, { x: 2, y: 4 }), false);
  const isolated = { ...plaza, exits: [plaza.exits[0]] };
  const { distance } = buildField(isolated, placement);
  const lower = isolated.entrances[1];
  assert.equal(distance[indexOf(isolated, lower.x, lower.y)], -1);
  assert.equal(validFence(isolated, placement), false);
});
