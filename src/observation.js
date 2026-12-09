function drawObservation(ctx, run, layouts, camera, heat) {
  const { width, height, wall, door, corridor, map } = run.level;
  const centerX = width / 2;
  const centerY = camera.focus && !corridor && !map ? wall + 76 : height / 2;
  const cosine = Math.cos(camera.yaw);
  const sine = Math.sin(camera.yaw);
  const tilt = Math.sin(camera.pitch);
  const rise = Math.cos(camera.pitch);
  const scale = .8 * camera.zoom * (camera.focus && map ? 1.15 : 1);
  const depth = (x, y) => (x - centerX) * sine + (y - centerY) * cosine;
  const project = (x, y, z = 0) => [
    width / 2 + ((x - centerX) * cosine - (y - centerY) * sine) * scale,
    height * .55 + (depth(x, y) * tilt - z * rise) * scale,
  ];

  function polygon(points, fill) {
    ctx.beginPath();
    points.forEach((point, i) => i ? ctx.lineTo(...point) : ctx.moveTo(...point));
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
  }
  function line(a, b, color, thickness) {
    ctx.beginPath();
    ctx.moveTo(...a);
    ctx.lineTo(...b);
    ctx.lineCap = 'round';
    ctx.strokeStyle = color;
    ctx.lineWidth = thickness * scale;
    ctx.stroke();
  }
  function circle(point, size, color, heightFactor = 1) {
    ctx.beginPath();
    ctx.ellipse(...point, size * scale, size * scale * heightFactor, 0, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
  }
  function beam(ax, ay, bx, by, thickness, h, color, side) {
    const length = Math.hypot(bx - ax, by - ay);
    const nx = (by - ay) * thickness / (2 * length);
    const ny = (ax - bx) * thickness / (2 * length);
    const corners = [[ax + nx, ay + ny], [bx + nx, by + ny], [bx - nx, by - ny], [ax - nx, ay - ny]];
    const faces = corners.map(([x, y], i) => {
      const [u, v] = corners[(i + 1) % 4];
      return { depth: depth((x + u) / 2, (y + v) / 2), points: [project(x, y), project(u, v), project(u, v, h), project(x, y, h)] };
    });
    for (const face of faces.sort((a, b) => a.depth - b.depth).slice(-2)) polygon(face.points, side);
    polygon(corners.map(([x, y]) => project(x, y, h)), color);
  }

  ctx.fillStyle = '#18232e';
  ctx.fillRect(0, 0, width, height);
  const top = corridor?.top ?? wall;
  const bottom = corridor?.bottom ?? (height - wall);
  const floor = map?.outline ?? [[wall, top], [width - wall, top], [width - wall, bottom], [wall, bottom]];
  polygon(floor.map(([x, y]) => project(x, y, -9)), '#111a24');
  polygon(floor.map(([x, y]) => project(x, y)), '#34495a');
  ctx.save();
  ctx.clip();
  for (let x = 48; x < width - wall; x += 36) line(project(x, top), project(x, bottom), '#405567', .8);
  for (let y = top + 24; y < bottom; y += 36) line(project(wall, y), project(width - wall, y), '#405567', .8);
  ctx.restore();
  const mapLayout = map && mapEdges(run.level);
  if (mapLayout) {
    map.groups.forEach((group, index) => {
      const { x, y } = group;
      const right = x + (group.columns - 1) * spawnSpacing + 13;
      const bottom = y + (Math.ceil(group.count / group.columns) - 1) * spawnSpacing + 13;
      const zone = [[x - 10, y - 10], [right, y - 10], [right, bottom], [x - 10, bottom]];
      polygon(zone.map(([a, b]) => project(a, b)), index ? '#624a4b' : '#365467');
    });
    for (const { line: [ax, ay, bx, by], label } of mapLayout.gates) {
      line(project(ax, ay), project(bx, by), '#7cd5aa', 8);
      ctx.font = 'bold 11px system-ui';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#a6e9cb';
      ctx.fillText(label, ...project((ax + bx) / 2, (ay + by) / 2, 14));
    }
  } else if (corridor) {
    for (const x of [wall, width - wall]) line(project(x, top + 6), project(x, bottom - 6), '#7cd5aa', 6);
  } else {
    polygon([[door.left, 5], [door.right, 5], [door.right, wall + 5], [door.left, wall + 5]].map(([x, y]) => project(x, y)), '#7cd5aa');
    const exitLabel = project((door.left + door.right) / 2, 12, 8);
    ctx.font = 'bold 11px system-ui';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#153a32';
    ctx.fillText('출구', ...exitLabel);
  }
  if (heat) for (const person of run.people) {
    if (person.pressure > .33) circle(project(person.x, person.y), 14, 'rgba(241,114,67,.15)', tilt);
  }

  const render = [];
  for (const object of layouts) {
    if (object.type === 'arrow') polygon(arrowPoints(object).map(([x, y]) => project(x, y, .3)), '#b8df87');
  }
  const boundary = mapLayout?.walls ?? (corridor ? [[wall, top, width - wall, top], [wall, bottom, width - wall, bottom]] : [
    [wall, wall, door.left, wall], [door.right, wall, width - wall, wall],
    [wall, wall, wall, height - wall], [width - wall, wall, width - wall, height - wall],
    [wall, height - wall, width - wall, height - wall],
  ]);
  const beams = [...boundary.map(([ax, ay, bx, by]) => ({ ax, ay, bx, by, thickness: 8 })),
    ...(map?.fixed ?? []).map(item => ({ ...item, thickness: item.radius * 2 }))];
  for (const { ax, ay, bx, by, thickness } of beams) {
    const pieces = Math.ceil(Math.hypot(bx - ax, by - ay) / 48);
    for (let i = 0; i < pieces; i++) {
      const x = ax + (bx - ax) * i / pieces, y = ay + (by - ay) * i / pieces;
      const u = ax + (bx - ax) * (i + 1) / pieces, v = ay + (by - ay) * (i + 1) / pieces;
      render.push({ depth: depth((x + u) / 2, (y + v) / 2), paint: () => beam(x, y, u, v, thickness, 25, '#9badb4', '#607787') });
    }
  }
  for (const object of layouts) {
    if (object.type === 'arrow') continue;
    const shape = segment(object);
    render.push({ depth: depth(object.x, object.y), paint: () => {
      if (object.type === 'wall') {
        beam(shape.ax, shape.ay, shape.bx, shape.by, shape.radius * 2, 19, '#ffce91', '#ad7545');
      } else {
        const base = project(object.x, object.y);
        const top = project(object.x, object.y, 24);
        const size = shape.radius;
        circle(base, size, '#825937', tilt);
        ctx.fillStyle = '#ad7545';
        ctx.fillRect(top[0] - size * scale, top[1], size * scale * 2, base[1] - top[1]);
        circle(top, size, '#ffce91', tilt);
      }
    } });
  }
  for (const person of run.people) render.push({ depth: depth(person.x, person.y), paint: () => {
    const { x, y, vx, vy } = person;
    const pace = Math.hypot(vx, vy);
    const sideX = pace > 1 ? -vy / pace : 1;
    const sideY = pace > 1 ? vx / pace : 0;
    const stride = Math.sin(run.ticks * .28 + person.id) * Math.min(3.5, pace / 24);
    const upset = person.blockedFor >= 1.6 && person.id % 4 === 0;
    const coat = person.direction < 0 || person.group === 1
      ? (upset ? '#df795e' : '#ee9b85')
      : (upset ? '#e89472' : person.id % 3 ? '#8ab9df' : '#badbd6');
    circle(project(x, y), 5.4, '#14243588', tilt);
    line(project(x, y, 6), project(x + sideX * 2 - sideY * stride, y + sideY * 2 + sideX * stride), '#253745', 3);
    line(project(x, y, 6), project(x - sideX * 2 + sideY * stride, y - sideY * 2 - sideX * stride), '#253745', 3);
    line(project(x, y, 6), project(x, y, 14), coat, 7);
    const armLift = upset ? 12 + Math.sin(run.ticks * .15 + person.id) * 2 : 0;
    for (const sign of [-1, 1]) {
      line(project(x + sign * sideX * 2, y + sign * sideY * 2, 12),
        project(x + sign * sideX * 6, y + sign * sideY * 6, 8 + (sign === 1 ? armLift : 0)), coat, 2.6);
    }
    circle(project(x, y, 18), 3.4, ['#f0ceb0', '#b68168', '#dbad8a'][person.id % 3]);
  } });
  for (const entry of render.sort((a, b) => a.depth - b.depth)) entry.paint();
}
