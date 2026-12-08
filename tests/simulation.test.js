const assert = require('node:assert/strict');
const test = require('node:test');
const { stage, corridorStage, mergeStage, plazaStage, lobbyStage } = require('../src/levels.js');
const { advance, radius, segment, startCrowd, validObject } = require('../src/simulation.js');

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

test('corridor groups cross in opposite directions and each clears at its own exit', () => {
  const level = corridorStage;
  const run = startCrowd(level);
  assert.equal(run.people.filter(person => person.direction === 1).length, 50);
  assert.equal(run.people.filter(person => person.direction === -1).length, 50);
  while (run.finished === null && run.ticks < 3600) {
    const previous = run.people;
    advance(run);
    const remaining = new Set(run.people);
    for (const person of previous) {
      assert.ok(person.y >= level.corridor.top + radius && person.y <= level.corridor.bottom - radius);
      if (!remaining.has(person)) {
        assert.ok(person.direction > 0 ? person.x >= level.width - level.wall + radius : person.x <= level.wall - radius);
      }
    }
  }
  assert.equal(run.rightbound, 50);
  assert.equal(run.leftbound, 50);
  assert.equal(run.atDeadline, 100);
  assert.ok(level.seconds >= run.finished * 1.15);
});

test('a central divider improves the corridor and cannot be placed in spawn or beyond walls', () => {
  const divider = { type: 'wall', x: 380, y: 230, angle: 0, length: 146 };
  const base = play([], corridorStage);
  const improved = play([divider], corridorStage);
  assert.ok(validObject(corridorStage, divider, []));
  assert.equal(validObject(corridorStage, { ...divider, x: 180 }, []), false);
  assert.equal(validObject(corridorStage, { ...divider, y: 320 }, []), false);
  assert.equal(improved.deadline, 100);
  assert.ok(improved.elapsed > 0 && improved.elapsed < base.elapsed);
});

test('floor arrows guide only matching traffic and do not become collision obstacles', () => {
  const guide = { type: 'arrow', x: 300, y: 255, angle: 0 };
  function stepWith(arrow) {
    const run = startCrowd(corridorStage, arrow ? [arrow] : []);
    run.people = run.people.filter(person => person.direction === 1).slice(0, 1);
    Object.assign(run.people[0], { x: 270, y: 230 });
    assert.equal(run.obstacles.length, 0);
    advance(run);
    return run.people[0].vy;
  }
  assert.equal(stepWith({ ...guide, angle: Math.PI }), stepWith());
  assert.ok(stepWith(guide) > stepWith());

  const stickers = [
    { ...guide, x: 280, y: 262 }, { ...guide, x: 420, y: 262 },
    { ...guide, x: 480, y: 198, angle: Math.PI }, { ...guide, x: 340, y: 198, angle: Math.PI },
  ];
  stickers.forEach((arrow, i) => assert.ok(validObject(corridorStage, arrow, stickers.slice(0, i))));
  const guided = play(stickers, corridorStage);
  assert.equal(guided.deadline, 100);
  assert.ok(guided.elapsed > 0 && guided.elapsed < play([], corridorStage).elapsed);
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

test('each new stage has a generous empty-map deadline and uses its assigned exits', () => {
  for (const level of [mergeStage, plazaStage, lobbyStage]) {
    const run = startCrowd(level);
    while (run.finished === null && run.ticks < 3600) {
      const previous = run.people;
      advance(run);
      if (run.people.length === previous.length) continue;
      const remaining = new Set(run.people);
      for (const person of previous) {
        if (remaining.has(person)) continue;
        const exit = level.map.exits[person.exit];
        const vertical = exit.side === 'right';
        const across = vertical ? person.y : person.x;
        assert.ok(across >= exit.from + radius && across <= exit.to - radius);
        assert.ok(vertical ? person.x >= level.width - level.wall + radius : person.y <= level.wall - radius);
        if (!level.map.chooseExit) assert.equal(person.exit, level.map.groups[person.group].exit);
      }
    }
    assert.deepEqual(run.groupArrivals, level.map.groups.map(group => group.count));
    assert.equal(run.atDeadline, level.people);
    assert.equal(level.seconds, Math.ceil(run.finished * 1.15 / 5) * 5);
  }
});

test('mapped stages reject placement over fixed walls and starting crowds', () => {
  assert.equal(validObject(mergeStage, pillar(320, 106), []), false);
  assert.equal(validObject(plazaStage, pillar(260, 111), []), false);
  assert.equal(validObject(lobbyStage, { type: 'arrow', x: 405, y: 328, angle: 0 }, []), false);
});

test('layout changes can ease the merge, separate crossing flows, and use both lobby exits', () => {
  const layouts = [
    [mergeStage, { type: 'arrow', x: 434, y: 283, angle: 0 }],
    [plazaStage, { type: 'wall', x: 242, y: 224, angle: Math.PI * 3 / 8 }],
    [lobbyStage, { type: 'arrow', x: 449, y: 265, angle: -.85 }],
  ];
  for (const [level, piece] of layouts) {
    assert.ok(validObject(level, piece, []));
    const baseline = play([], level);
    const run = startCrowd(level, [piece]);
    while (run.finished === null && run.ticks < 3600) advance(run);
    assert.equal(run.atDeadline, level.people);
    assert.ok(run.finished > 0 && run.finished < baseline.elapsed);
    if (level === lobbyStage) assert.ok(run.exitArrivals.every(count => count > 0));
  }
});
