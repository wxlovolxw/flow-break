const dt = 1 / 60;
const radius = 6;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const geometry = { pillar: { half: 0, radius: 20 }, wall: { half: 34, radius: 7 }, arrow: { half: 17, radius: 8 } };
const wallLength = { min: 30, max: 150 };
const pillarRadius = { min: 12, max: 36, step: 4 };

function segment(object) {
  const shape = geometry[object.type];
  const half = object.type === 'wall' ? (object.length ?? shape.half * 2) / 2 : shape.half;
  const dx = Math.cos(object.angle) * half;
  const dy = Math.sin(object.angle) * half;
  const thickness = object.type === 'pillar' ? (object.radius ?? shape.radius) : shape.radius;
  return { ax: object.x - dx, ay: object.y - dy, bx: object.x + dx, by: object.y + dy, radius: thickness };
}

function nearest(x, y, line) {
  const dx = line.bx - line.ax;
  const dy = line.by - line.ay;
  const lengthSquared = dx * dx + dy * dy;
  const t = lengthSquared ? clamp(((x - line.ax) * dx + (y - line.ay) * dy) / lengthSquared, 0, 1) : 0;
  return { x: line.ax + t * dx, y: line.ay + t * dy };
}

function arrowPoints(object) {
  const cosine = Math.cos(object.angle);
  const sine = Math.sin(object.angle);
  return [[-17, -3], [3, -3], [3, -9], [18, 0], [3, 9], [3, 3], [-17, 3]]
    .map(([x, y]) => [object.x + cosine * x - sine * y, object.y + sine * x + cosine * y]);
}

function mapEdges(level) {
  const { wall, width, height, map } = level;
  const walls = [], gates = [];
  for (const [side, position, end, vertical] of [
    ['top', wall, width - wall, false], ['bottom', height - wall, width - wall, false],
    ['left', wall, height - wall, true], ['right', width - wall, height - wall, true],
  ]) {
    const line = (from, to) => vertical ? [position, from, position, to] : [from, position, to, position];
    const exits = map.exits.filter(exit => exit.side === side).sort((a, b) => a.from - b.from);
    const spans = map.outline ? map.outline.flatMap((a, i) => {
      const b = map.outline[(i + 1) % map.outline.length];
      const axis = vertical ? 0 : 1;
      if (a[axis] !== position || b[axis] !== position) return [];
      return [[Math.min(a[1 - axis], b[1 - axis]), Math.max(a[1 - axis], b[1 - axis])]];
    }) : [[wall, end]];
    for (const [start, end] of spans) {
      let edge = start;
      for (const exit of exits) {
        if (exit.to <= start || exit.from >= end) continue;
        if (edge < exit.from) walls.push(line(edge, exit.from));
        edge = Math.min(end, exit.to);
      }
      if (edge < end) walls.push(line(edge, end));
    }
    for (const exit of exits) {
      gates.push({ line: line(exit.from, exit.to), label: exit.label });
    }
  }
  return { walls, gates };
}

function onFloor(x, y, outline) {
  let inside = false;
  for (let i = 0, j = outline.length - 1; i < outline.length; j = i++) {
    const [ax, ay] = outline[i], [bx, by] = outline[j];
    if ((ay > y) !== (by > y) && x < ax + (bx - ax) * (y - ay) / (by - ay)) inside = !inside;
  }
  return inside;
}

const spawnSpacing = 16;

function validObject(level, object, others) {
  if (object.type === 'wall' && object.length !== undefined &&
      (!Number.isFinite(object.length) || object.length < wallLength.min || object.length > wallLength.max)) return false;
  if (object.type === 'pillar' && object.radius !== undefined &&
      (!Number.isFinite(object.radius) || object.radius < pillarRadius.min || object.radius > pillarRadius.max)) return false;
  const line = segment(object);
  const pad = line.radius + 2;
  const corridor = level.corridor;
  const left = corridor?.buildLeft ?? level.wall;
  const right = corridor?.buildRight ?? (level.width - level.wall);
  const top = corridor ? corridor.top + 2 : level.wall + 2;
  const bottom = corridor ? corridor.bottom - 2 : level.buildBottom;
  if (Math.min(line.ax, line.bx) - pad < left || Math.max(line.ax, line.bx) + pad > right ||
      Math.min(line.ay, line.by) - pad < top || Math.max(line.ay, line.by) + pad > bottom) return false;
  const obstacles = [...(level.map?.fixed ?? []), ...others.map(segment)];
  const intervals = Math.max(1, Math.ceil(Math.hypot(line.bx - line.ax, line.by - line.ay) / 2));
  if (level.map?.outline) {
    for (let i = 0; i <= intervals; i++) {
      const x = line.ax + (line.bx - line.ax) * i / intervals;
      const y = line.ay + (line.by - line.ay) * i / intervals;
      if (!onFloor(x, y, level.map.outline)) return false;
    }
  }
  for (const group of level.map?.groups ?? []) {
    const right = group.x + (group.columns - 1) * spawnSpacing + 3;
    const bottom = group.y + (Math.ceil(group.count / group.columns) - 1) * spawnSpacing + 3;
    for (let i = 0; i <= intervals; i++) {
      const x = line.ax + (line.bx - line.ax) * i / intervals;
      const y = line.ay + (line.by - line.ay) * i / intervals;
      if (Math.hypot(x - clamp(x, group.x, right), y - clamp(y, group.y, bottom)) < pad + radius) return false;
    }
  }
  for (const obstacle of obstacles) {
    // Sample each axis at intervals smaller than either structure's thickness.
    for (let i = 0; i <= intervals; i++) {
      const x = line.ax + (line.bx - line.ax) * i / intervals;
      const y = line.ay + (line.by - line.ay) * i / intervals;
      const foot = nearest(x, y, obstacle);
      if (Math.hypot(x - foot.x, y - foot.y) < line.radius + obstacle.radius + 1) return false;
    }
  }
  return true;
}

function startCrowd(level, objects = []) {
  let seed = level.seed;
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  }
  const people = Array.from({ length: level.people }, (_, id) => ({
    id, x: 123 + id % 10 * 57 + random() * 15,
    y: 290 + Math.floor(id / 10) * 14 + random() * 2,
    vx: 0, vy: 0, speed: 68 + random() * 38,
    space: 12 + random() * 8, preference: random() * 2 - 1, pressure: 0, blockedFor: 0,
  }));
  if (level.corridor) {
    for (const person of people) {
      const offset = Math.floor(person.id / 2);
      person.direction = person.id % 2 ? -1 : 1;
      const entranceX = 82 + Math.floor(offset / 7) * 17 + (person.x % 4);
      person.x = person.direction > 0 ? entranceX : level.width - entranceX;
      person.y = level.corridor.top + 20 + offset % 7 * 22 + person.y % 3;
    }
  }
  const run = {
    level, people, obstacles: [...(level.map?.fixed ?? []), ...objects.filter(object => object.type !== 'arrow').map(segment)],
    signs: objects.filter(object => object.type === 'arrow').map(object => ({
      x: object.x, y: object.y, dx: Math.cos(object.angle), dy: Math.sin(object.angle),
    })),
    ticks: 0, count: 0, rightbound: 0, leftbound: 0, lastExitTick: 0, atDeadline: null, finished: null,
  };
  if (level.map) {
    run.groupArrivals = level.map.groups.map(() => 0);
    run.exitArrivals = level.map.exits.map(() => 0);
    run.fields = [];
    let id = 0;
    level.map.groups.forEach((group, index) => {
      for (let i = 0; i < group.count; i++) {
        const person = people[id++];
        person.x = group.x + i % group.columns * spawnSpacing + random() * 3;
        person.y = group.y + Math.floor(i / group.columns) * spawnSpacing + random() * 3;
        person.group = index;
        person.exit = group.exit ?? chooseExit(person, run);
      }
    });
  }
  return run;
}

function exitPoint(level, exit, along, depth = 0) {
  const { wall, width, height } = level;
  if (exit.side === 'right') return { x: width - wall - depth, y: along };
  if (exit.side === 'left') return { x: wall + depth, y: along };
  if (exit.side === 'bottom') return { x: along, y: height - wall - depth };
  return { x: along, y: wall + depth };
}

const verticalExit = exit => exit.side === 'left' || exit.side === 'right';
const acrossExit = (person, exit) => verticalExit(exit) ? person.y : person.x;
const withinExit = (person, exit) => acrossExit(person, exit) >= exit.from + radius &&
  acrossExit(person, exit) <= exit.to - radius;

function constrain(person, run) {
  const { level, obstacles } = run;
  for (const line of obstacles) {
    const foot = nearest(person.x, person.y, line);
    const dx = person.x - foot.x;
    const dy = person.y - foot.y;
    const distance = Math.hypot(dx, dy);
    const clearance = radius + line.radius;
    if (distance < clearance) {
      person.x = foot.x + (distance ? dx / distance : Math.sign(person.preference)) * clearance;
      person.y = foot.y + (distance ? dy / distance : 0) * clearance;
    }
  }
  if (level.map) {
    const exit = level.map.exits[person.exit];
    const open = withinExit(person, exit);
    const edge = level.wall + radius;
    person.x = clamp(person.x, open && exit.side === 'left' ? -radius : edge,
      open && exit.side === 'right' ? level.width + radius : level.width - edge);
    person.y = clamp(person.y, open && exit.side === 'top' ? -radius : edge,
      open && exit.side === 'bottom' ? level.height + radius : level.height - edge);
    return;
  }
  if (level.corridor) {
    person.y = clamp(person.y, level.corridor.top + radius, level.corridor.bottom - radius);
    return;
  }
  person.x = clamp(person.x, level.wall + radius, level.width - level.wall - radius);
  person.y = Math.min(person.y, level.height - level.wall - radius);
  if (person.y < level.wall + radius) {
    if (person.x < level.door.left + radius || person.x > level.door.right - radius) person.y = level.wall + radius;
  }
}

function openPoint(x, y, run, padding = 0) {
  const { level } = run;
  if (x < level.wall + radius || x > level.width - level.wall - radius ||
      y < level.wall + radius || y > level.height - level.wall - radius) return false;
  if (level.map?.outline && !onFloor(x, y, level.map.outline)) return false;
  return run.obstacles.every(line => {
    const foot = nearest(x, y, line);
    return Math.hypot(x - foot.x, y - foot.y) >= line.radius + radius + padding;
  });
}

function clearPath(a, b, run) {
  const steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 3);
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    if (!openPoint(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, run, -.02)) return false;
  }
  return true;
}

function escapeField(run, exit) {
  const { level } = run;
  const step = 8;
  const edge = level.wall + radius;
  const width = 1 + Math.floor((level.width - edge * 2) / step);
  const height = 1 + Math.floor((level.height - edge * 2) / step);
  const points = Array.from({ length: width * height }, (_, i) => ({
    x: edge + (i % width) * step, y: edge + Math.floor(i / width) * step,
  }));
  const next = new Int32Array(points.length).fill(-1);
  const distance = new Uint16Array(points.length);
  const free = points.map(p => openPoint(p.x, p.y, run, .8));
  const queue = [];
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const atBoundary = exit?.side === 'right' ? i % width === width - 1
      : exit?.side === 'left' ? i % width === 0
      : exit?.side === 'bottom' ? i >= width * (height - 1) : i < width;
    const inMouth = exit ? withinExit(p, exit) : p.x >= level.door.left + radius && p.x <= level.door.right - radius;
    if (free[i] && atBoundary && inMouth) {
      next[i] = i;
      queue.push(i);
    }
  }
  for (let i = 0; i < queue.length; i++) {
    const cell = queue[i];
    for (const offset of [-width, width, -1, 1]) {
      const neighbor = cell + offset;
      if (!free[neighbor] || next[neighbor] !== -1 ||
          Math.hypot(points[cell].x - points[neighbor].x, points[cell].y - points[neighbor].y) > step ||
          !clearPath(points[cell], points[neighbor], run)) continue;
      next[neighbor] = cell;
      distance[neighbor] = distance[cell] + step;
      queue.push(neighbor);
    }
  }
  return { points, next, distance, width, height, step, edge };
}

function mapField(run, index) {
  return run.fields[index] ??= escapeField(run, run.level.map.exits[index]);
}

function chooseExit(person, run) {
  const { level } = run;
  let best = Infinity;
  let selected = 0;
  level.map.exits.forEach((exit, index) => {
    const mouth = exitPoint(level, exit, (exit.from + exit.to) / 2, radius);
    const dx = mouth.x - person.x, dy = mouth.y - person.y;
    const direct = Math.hypot(dx, dy) || 1;
    let cost = direct + (index === 0 ? 0 : 23);
    if (run.obstacles.length && !clearPath(person, mouth, run)) {
      const field = mapField(run, index);
      const column = clamp(Math.round((person.x - field.edge) / field.step), 0, field.width - 1);
      const row = clamp(Math.round((person.y - field.edge) / field.step), 0, field.height - 1);
      const cell = row * field.width + column;
      cost += field.next[cell] === -1 ? 300 : Math.max(45, field.distance[cell] - direct);
    }
    for (const sign of run.signs) {
      const nearby = Math.max(0, 1 - Math.hypot(sign.x - person.x, sign.y - person.y) / 125);
      const alignment = (dx * sign.dx + dy * sign.dy) / direct;
      if (alignment > .45) cost -= nearby * (alignment - .45) * 220;
    }
    if (index === person.exit) cost -= 22;
    if (cost < best) { best = cost; selected = index; }
  });
  return selected;
}

function escapeRoute(person, run, exit) {
  const { points, next } = exit ? mapField(run, person.exit) : (run.escapeField ??= escapeField(run));
  let start = -1;
  let best = Infinity;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (next[i] === -1 || Math.abs(p.x - person.x) > 24 || Math.abs(p.y - person.y) > 24) continue;
    const distance = Math.hypot(p.x - person.x, p.y - person.y);
    if (distance < best && clearPath(person, p, run)) { best = distance; start = i; }
  }
  if (start === -1) return null;
  const path = [];
  let cell = start;
  let from = person;
  while (cell !== next[cell]) {
    let look = cell;
    for (let i = 0; i < 8 && look !== next[look] && clearPath(from, points[next[look]], run); i++) look = next[look];
    path.push(points[look]);
    from = points[look];
    cell = next[look];
  }
  if (path.at(-1) !== points[cell]) path.push(points[cell]);
  path.push(exit ? exitPoint(run.level, exit, acrossExit(points[cell], exit), -14) : { x: points[cell].x, y: -14 });
  return path;
}

function mappedTarget(person, run) {
  const { level } = run;
  const stagger = run.ticks % 45 === person.id % 45;
  if (level.map.chooseExit && stagger && person.y > 128 && (run.signs.length || person.pressure > .48)) {
    const next = chooseExit(person, run);
    if (next !== person.exit) { person.exit = next; person.route = null; }
  }
  const exit = level.map.exits[person.exit];
  const along = (exit.from + exit.to) / 2 + person.preference * (exit.to - exit.from - 2 * radius) * .43;
  const mouth = exitPoint(level, exit, along, radius);
  const outside = exitPoint(level, exit, along, -14);
  if (stagger && run.obstacles.length && openPoint(person.x, person.y, run, -.02)) {
    const moved = person.lastPosition ? Math.hypot(person.x - person.lastPosition.x, person.y - person.lastPosition.y) : Infinity;
    if (moved < 20 && !clearPath(person, mouth, run)) person.route = escapeRoute(person, run, exit) ?? person.route;
    else if (person.route && clearPath(person, mouth, run)) person.route = null;
    person.lastPosition = { x: person.x, y: person.y };
  }
  if (person.route?.length > 1) {
    const [first, next] = person.route;
    const gap = Math.hypot(first.x - person.x, first.y - person.y);
    if (gap < 3 || (gap < 14 && clearPath(person, next, run))) person.route.shift();
  }
  return person.route?.[0] ?? outside;
}

function advance(run) {
  if (run.finished !== null || run.ticks >= 3600) return;
  run.ticks++;
  const { people, level } = run;
  const center = level.door ? (level.door.left + level.door.right) / 2 : 0;
  for (const person of people) {
    const exitX = center + person.preference * 10;
    if (!level.map && !level.corridor && run.obstacles.length && run.ticks % 84 === person.id % 84) {
      const mouth = { x: exitX, y: level.wall + radius };
      const moved = person.lastPosition ? Math.hypot(person.x - person.lastPosition.x, person.y - person.lastPosition.y) : Infinity;
      const stalled = person.pressure < .26 || run.ticks - run.lastExitTick > 168;
      if (stalled && moved < (person.route ? 8 : 15) && person.y >= mouth.y && person.y < level.buildBottom + radius) {
        if (clearPath(person, mouth, run)) {
          person.route = [mouth, { x: exitX, y: -14 }];
        } else {
          person.route = escapeRoute(person, run) ?? person.route;
        }
      }
      person.lastPosition = { x: person.x, y: person.y };
    }
    if (!level.map && person.route?.length > 1) {
      const [first, second] = person.route;
      const gap = Math.hypot(first.x - person.x, first.y - person.y);
      if (gap < 3 || (second.y >= level.wall + radius && gap < 14 && clearPath(person, second, run))) person.route.shift();
    }
    const inDoor = person.y < level.wall + radius;
    const target = level.map ? mappedTarget(person, run) : level.corridor
      ? { x: person.x + person.direction * 140, y: (level.corridor.top + level.corridor.bottom) / 2 + 14 * person.direction + 42 * person.preference }
      : inDoor ? { x: person.x, y: -14 } : person.route?.[0] ?? { x: exitX, y: -14 };
    const dx = target.x - person.x;
    const dy = target.y - person.y;
    const distance = Math.hypot(dx, dy) || 1;
    let ax = dx / distance;
    let ay = dy / distance;
    if (!person.route && !inDoor && run.signs.length) {
      let best;
      let weight = 0;
      for (const sign of run.signs) {
        const alignment = ax * sign.dx + ay * sign.dy;
        if (alignment < .65) continue;
        const sx = sign.x - person.x;
        const sy = sign.y - person.y;
        const ahead = sx * sign.dx + sy * sign.dy;
        const closeness = 1 - Math.hypot(sx, sy) / 125;
        if (ahead >= -44 && closeness > weight) {
          best = sign;
          weight = closeness;
        }
      }
      if (best) {
        const offset = ((best.x - person.x) * -best.dy + (best.y - person.y) * best.dx);
        const correction = clamp(offset / 32, -1, 1) * weight * 1.8 / (1 + person.pressure * 2);
        ax += best.dx * weight * .27 - best.dy * correction;
        ay += best.dy * weight * .27 + best.dx * correction;
      }
    }
    let pressure = 0;
    for (const other of people) {
      if (other === person) continue;
      const ox = person.x - other.x;
      const oy = person.y - other.y;
      if (Math.abs(ox) > person.space || Math.abs(oy) > person.space) continue;
      const separation = Math.hypot(ox, oy);
      if (!separation || separation >= person.space) continue;
      const weight = (person.space - separation) / person.space;
      pressure += weight;
      ax += ox / separation * weight * 1.28;
      ay += oy / separation * weight * .8;
      if (level.corridor && person.direction !== other.direction && ox * person.direction < 0) {
        ay += person.direction * weight * 2.4;
      }
    }
    for (const obstacle of run.obstacles) {
      if (person.route) break;
      if (level.map) {
        const foot = nearest(person.x + ax * 15, person.y + ay * 15, obstacle);
        const ox = person.x - foot.x, oy = person.y - foot.y;
        const gap = Math.hypot(ox, oy);
        const range = obstacle.radius + 24;
        if (gap < range && ox * ax + oy * ay < 4) {
          const side = Math.sign(oy * ax - ox * ay) || Math.sign(person.preference);
          const weight = side * (1 - gap / range) * 3.2;
          const forwardX = ax;
          ax -= ay * weight;
          ay += forwardX * weight;
        }
        continue;
      }
      if (level.corridor) {
        const ahead = person.x + person.direction * 15;
        const foot = nearest(ahead, person.y, obstacle);
        const ox = person.x - foot.x;
        const oy = person.y - foot.y;
        const separation = Math.hypot(ox, oy);
        const range = obstacle.radius + 30;
        if (separation < range && ox * person.direction < 0) {
          const weight = (range - separation) / range;
          ay += (Math.abs(oy) > 1 ? Math.sign(oy) : person.direction) * weight * 3.9;
        }
        continue;
      }
      const foot = nearest(person.x, person.y - 12, obstacle);
      const ox = person.x - foot.x;
      const oy = person.y - foot.y;
      const separation = Math.hypot(ox, oy);
      const range = obstacle.radius + 21;
      if (separation >= range || person.y < foot.y - 3) continue;
      const side = Math.abs(ox) > 1 ? Math.sign(ox) : Math.sign(person.preference);
      const weight = (range - separation) / range;
      ax += side * weight * 4.1;
      ay += weight * .45;
    }
    person.pressure += (pressure - person.pressure) * .06;
    const norm = Math.max(1, Math.hypot(ax, ay));
    const speed = person.speed / (1 + person.pressure * person.pressure * 7);
    person.vx += (ax / norm * speed - person.vx) * .13;
    person.vy += (ay / norm * speed - person.vy) * .13;
  }
  for (const person of people) {
    person.beforeX = person.x;
    person.beforeY = person.y;
    person.x += person.vx * dt;
    person.y += person.vy * dt;
    constrain(person, run);
  }
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < people.length; i++) {
      const a = people[i];
      for (let j = i + 1; j < people.length; j++) {
        const b = people[j];
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        if (Math.abs(dx) >= radius * 2 || Math.abs(dy) >= radius * 2) continue;
        const distance = Math.hypot(dx, dy);
        if (!distance || distance >= radius * 2) continue;
        const move = (radius * 2 - distance) / (2 * distance);
        a.x += dx * move;
        a.y += dy * move;
        b.x -= dx * move;
        b.y -= dy * move;
      }
    }
    for (const person of people) constrain(person, run);
  }
  for (const person of people) {
    const dx = person.x - person.beforeX;
    const dy = person.y - person.beforeY;
    person.blockedFor = person.pressure > .5 && dx * dx + dy * dy < .28 ** 2
      ? Math.min(3, person.blockedFor + dt) : Math.max(0, person.blockedFor - dt * 4);
  }
  if (level.map) {
    run.people = people.filter(person => {
      const exit = level.map.exits[person.exit];
      const gate = exitPoint(level, exit, 0, -radius);
      const passed = exit.side === 'top' ? person.y <= gate.y : exit.side === 'bottom' ? person.y >= gate.y
        : exit.side === 'left' ? person.x <= gate.x : person.x >= gate.x;
      if (!passed || !withinExit(person, exit)) return true;
      run.groupArrivals[person.group]++;
      run.exitArrivals[person.exit]++;
      return false;
    });
  } else if (level.corridor) {
    run.people = people.filter(person => {
      if (person.direction > 0 && person.x >= level.width - level.wall + radius) { run.rightbound++; return false; }
      if (person.direction < 0 && person.x <= level.wall - radius) { run.leftbound++; return false; }
      return true;
    });
  } else run.people = people.filter(person => person.y > level.wall - radius);
  if (run.people.length !== people.length) run.lastExitTick = run.ticks;
  run.count = level.people - run.people.length;
  if (run.ticks === level.seconds * 60) run.atDeadline = run.count;
  if (run.count === level.people) {
    run.finished = run.ticks * dt;
    run.atDeadline ??= run.count;
  }
}

if (typeof module !== 'undefined') module.exports = { advance, arrowPoints, dt, geometry, mapEdges, pillarRadius, radius, segment, startCrowd, validObject };
