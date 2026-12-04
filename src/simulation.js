const indexOf = (level, x, y) => y * level.width + x;

function fenceCells(level, fence) {
  return fence ? [0, 1, 2].map(offset => indexOf(level, fence.x, fence.y + offset)) : [];
}

function buildField(level, fence = null) {
  const blocked = [...level.walls];
  for (const cell of fenceCells(level, fence)) blocked[cell] = true;
  const distance = new Int16Array(blocked.length).fill(-1);
  const queue = level.exits.map(({ x, y }) => indexOf(level, x, y));
  for (const cell of queue) distance[cell] = 0;
  const adjacent = cell => [cell + 1, cell - level.width, cell + level.width, cell - 1];
  for (let i = 0; i < queue.length; i++) {
    const cell = queue[i];
    for (const next of adjacent(cell)) {
      if (blocked[next] || distance[next] !== -1) continue;
      distance[next] = distance[cell] + 1;
      queue.push(next);
    }
  }
  const routes = Array.from(distance, (steps, cell) => steps > 0
    ? adjacent(cell).filter(next => distance[next] === steps - 1)
    : []);
  return { distance, blocked, routes };
}

function validFence(level, fence) {
  if (!Number.isInteger(fence.x) || !Number.isInteger(fence.y) || fence.x < 3 ||
      fence.x >= level.width - 5 || fence.y < 1 || fence.y + 2 >= level.height - 1) return false;
  if (fenceCells(level, fence).some(cell => level.walls[cell])) return false;
  const { distance } = buildField(level, fence);
  return level.entrances.every(({ x, y }) => distance[indexOf(level, x, y)] >= 0);
}

function createRun(level, fence = null) {
  let randomState = level.seed;
  const random = () => {
    randomState = (Math.imul(randomState, 1664525) + 1013904223) >>> 0;
    return randomState / 4294967296;
  };
  const queues = level.entrances.map(({ x, y }, entrance) => ({
    cell: indexOf(level, x, y),
    spawned: 0,
    people: Array.from({ length: level.peoplePerEntrance }, (_, i) => ({
      entrance,
      due: i * 3 + Math.floor(random() * 2),
      stride: random() < 0.23 ? 2 : 1,
    })),
  }));
  return {
    level,
    fence: fence && { ...fence },
    ...buildField(level, fence),
    queues,
    exits: level.exits.map(({ x, y, interval }) => ({
      cell: indexOf(level, x, y), interval, available: 0, arrived: 0,
    })),
    tick: 0, arrived: 0, people: [], density: new Uint16Array(level.walls.length),
    limit: level.seconds * level.ticksPerSecond,
  };
}

function step(run) {
  if (run.tick >= run.limit) return;
  run.tick++;
  const occupied = new Set(run.people.map(person => person.cell));
  for (const queue of run.queues) {
    const next = queue.people[queue.spawned];
    if (!next || next.due >= run.tick || occupied.has(queue.cell)) continue;
    queue.spawned++;
    occupied.add(queue.cell);
    run.people.push({ ...next, cell: queue.cell, previous: queue.cell, ready: run.tick + 1 });
  }

  run.people.sort((a, b) => run.distance[a.cell] - run.distance[b.cell]);
  const remaining = [];
  for (const person of run.people) {
    person.previous = person.cell;
    const exit = run.exits.find(gate => gate.cell === person.cell);
    if (exit && exit.available <= run.tick) {
      exit.arrived++;
      run.arrived++;
      exit.available = run.tick + exit.interval;
      occupied.delete(person.cell);
      continue;
    }
    if (person.ready <= run.tick) {
      const next = run.routes[person.cell].find(cell => !occupied.has(cell));
      if (next !== undefined) {
        occupied.delete(person.cell);
        person.cell = next;
        occupied.add(next);
        person.ready = run.tick + person.stride;
      }
    }
    run.density[person.cell]++;
    remaining.push(person);
  }
  run.people = remaining;
}

if (typeof module !== 'undefined') module.exports = { buildField, createRun, fenceCells, indexOf, step, validFence };
