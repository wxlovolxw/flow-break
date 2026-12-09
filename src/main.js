(() => {
  const ui = Object.fromEntries(Array.from(document.querySelectorAll('[id]'), node => [node.id, node]));
  const canvas = ui.map;
  const ctx = canvas.getContext('2d');
  const stages = [
    { level: stage, button: 'exit-stage', name: '좁은 출구', instruction: '구조물을 배치해 출구 앞의 병목을 풀어보세요.' },
    { level: corridorStage, button: 'corridor-stage', name: '양방향 통로', instruction: '마주 오는 두 흐름에 각각 지나갈 공간을 만들어 주세요.' },
    { level: mergeStage, button: 'merge-stage', name: '환승 Y자 합류', instruction: '위아래 대칭 통로에서 온 두 무리가 한 통로로 매끄럽게 합류하도록 해보세요.' },
    { level: lobbyStage, button: 'lobby-stage', name: '두 출구 로비', instruction: '한 대기 구역에서 출발한 보행자가 두 출구로 나뉘도록 유도해 보세요.' },
  ];
  let layouts = [];
  let history = [];
  const savedStages = new Map();
  const labels = { ready: '실행', running: '일시정지', paused: '계속 실행', done: '다시 실행' };
  let phase = 'ready';
  let baseline = null;
  const baselineByLevel = new Map();
  const pendingBaselines = new Set();
  let latest = null;
  let level = stage;
  let round = startCrowd(level);
  let tool = null;
  let selected = null;
  let pointer = null;
  let drag = null;
  let trayDrag = null;
  let suppressClick = null;
  let beforeRotation = null;
  const defaultCamera = { yaw: -.37, pitch: .7, zoom: 1, focus: false };
  const camera = { ...defaultCamera };
  const cameraGoal = { yaw: camera.yaw, pitch: camera.pitch };
  let cameraFrame = null;
  let cameraTime = null;
  let observing = false;
  let orbit = null;
  let playback = 1;
  let cursor = { x: 360, y: 105 };
  let message = '구조물을 바로 놓거나, 빈 지도에서 실행해 보세요.';
  let raf;
  let previous;
  let accumulator = 0;

  const editing = () => !observing && (phase === 'ready' || phase === 'done');
  const structureTypes = Object.keys(geometry);
  const canRotate = type => type === 'wall' || type === 'arrow';
  const arrowLimit = 8;
  const arrowCount = () => layouts.filter(object => object.type === 'arrow').length;
  const canPlace = type => editing() && (type === 'arrow' ? arrowCount() < arrowLimit : layouts.length - arrowCount() < level.limit);
  const seconds = value => `${value.toFixed(1)}초`;
  const pretty = result => result ? `${result.deadline}명 · ${result.finish === null ? '미완료' : seconds(result.finish)}` : '—';
  const shownAngle = () => Number(ui.angle.value) * Math.PI / 180;

  function sync() {
    ui.deadline.textContent = `${level.seconds}초 안에`;
    ui.target.textContent = `${level.people}명`;
    const corridor = Boolean(level.corridor);
    ui.time.textContent = seconds(round.ticks * dt);
    ui.time.classList.toggle('overtime', round.ticks * dt > level.seconds);
    ui.arrivals.textContent = `${round.count}명`;
    ui.progress.max = level.people;
    ui.progress.value = round.count;
    ui.run.textContent = labels[phase];
    ui.reset.disabled = phase !== 'running' && phase !== 'paused';
    ui.remove.disabled = !editing() || selected === null;
    ui.undo.disabled = !editing() || history.length === 0;
    for (const type of structureTypes) {
      ui[type].disabled = !canPlace(type);
      ui[type].setAttribute('aria-pressed', String(tool === type));
    }
    ui.angle.disabled = !editing() || !(canRotate(tool) || canRotate(selected?.type));
    ui['turn-left'].disabled = ui['turn-right'].disabled = ui.angle.disabled;
    ui['flip-arrow'].disabled = !editing() || (tool !== 'arrow' && selected?.type !== 'arrow');
    ui['plan-view'].setAttribute('aria-pressed', String(!observing));
    ui['observation-view'].setAttribute('aria-pressed', String(observing));
    ui['camera-exit'].setAttribute('aria-pressed', String(camera.focus));
    ui['camera-tools'].hidden = !observing;
    ui['speed-normal'].setAttribute('aria-pressed', String(playback === 1));
    ui['speed-fast'].setAttribute('aria-pressed', String(playback === 2));
    canvas.classList.toggle('observing', observing);
    const wallSelected = selected?.type === 'wall';
    const pillarSelected = selected?.type === 'pillar';
    ui['wall-tools'].hidden = !editing() || (!wallSelected && !pillarSelected) || Boolean(drag);
    if (!ui['wall-tools'].hidden) {
      for (const id of ['wall-shorter', 'wall-longer', 'near-turn-left', 'near-turn-right']) ui[id].hidden = !wallSelected;
      ui['pillar-thinner'].hidden = ui['pillar-thicker'].hidden = !pillarSelected;
      const line = segment(selected);
      if (wallSelected) {
        ui['wall-shorter'].disabled = wallSize(selected) <= wallLength.min;
        ui['wall-longer'].disabled = wallSize(selected) >= wallLength.max;
      } else {
        ui['pillar-thinner'].disabled = line.radius <= pillarRadius.min;
        ui['pillar-thicker'].disabled = line.radius >= pillarRadius.max;
      }
      const top = Math.min(line.ay, line.by) - (pillarSelected ? line.radius : 0);
      const bottom = Math.max(line.ay, line.by) + (pillarSelected ? line.radius : 0);
      const below = top < 110;
      ui['wall-tools'].style.left = `${clamp(selected.x / level.width * 100, 24, 76)}%`;
      ui['wall-tools'].style.top = `${(below ? bottom + 24 : top - 24) / level.height * 100}%`;
      ui['wall-tools'].classList.toggle('below', below);
    }
    ui.degrees.textContent = `${ui.angle.value}°`;
    for (const entry of stages) {
      ui[entry.button].setAttribute('aria-pressed', String(entry.level === level));
      ui[entry.button].disabled = phase === 'running' || phase === 'paused';
    }
    ui['leftbound-legend'].hidden = !corridor && !level.map?.groups[1];
    ui['direction-counts'].hidden = !corridor && !level.map;
    if (corridor) ui['direction-counts'].textContent = `오른쪽 출구 ${round.rightbound} / 50 · 왼쪽 출구 ${round.leftbound} / 50`;
    if (level.map) {
      ui['direction-counts'].textContent = level.map.chooseExit
        ? level.map.exits.map((exit, i) => `${exit.label} ${round.exitArrivals[i]}명`).join(' · ')
        : level.map.groups.map((group, i) => `${group.label} ${round.groupArrivals[i]} / ${group.count}`).join(' · ');
    }
    ui.pieces.textContent = `구조물 ${layouts.length - arrowCount()} / ${level.limit} · 스티커 ${arrowCount()} / ${arrowLimit}`;
    ui['heat-key'].hidden = !ui.heat.checked;
    ui.baseline.textContent = pendingBaselines.has(level) && !baseline ? '계산 중' : pretty(baseline);
    ui.result.textContent = pretty(latest);
    if (ui.status.textContent !== message) ui.status.textContent = message;
    if (latest && baseline) {
      let change = ` · ${latest.deadline - baseline.deadline >= 0 ? '+' : ''}${latest.deadline - baseline.deadline}명`;
      if (latest.finish !== null && baseline.finish !== null) {
        const difference = baseline.finish - latest.finish;
        change = Math.abs(difference) < .05 ? ' · 기본과 같은 시간' : ` · 기본보다 ${seconds(Math.abs(difference))} ${difference > 0 ? '단축' : '증가'}`;
      }
      ui.verdict.textContent = `${latest.deadline === level.people ? '목표 달성' : '목표 미달'}${change}`;
    } else ui.verdict.textContent = '';
  }

  function drawObject(object, color) {
    const line = segment(object);
    ctx.beginPath();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = line.radius * 2;
    ctx.lineCap = 'round';
    if (object.type === 'arrow') {
      arrowPoints(object).forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
      ctx.closePath();
      ctx.fill();
      if (object === selected) {
        ctx.lineWidth = 1.5;
        ctx.strokeStyle = '#f4ffe0';
        ctx.stroke();
      }
    } else if (object.type === 'pillar') {
      ctx.arc(object.x, object.y, line.radius, 0, Math.PI * 2);
      ctx.fill();
      if (object === selected) {
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#fff0cb';
        ctx.stroke();
      }
    } else {
      ctx.moveTo(line.ax, line.ay);
      ctx.lineTo(line.bx, line.by);
      ctx.stroke();
    }
  }

  function drawMap() {
    const { width, height, wall, map } = level;
    const { walls, gates } = mapEdges(level);
    ctx.fillStyle = '#293a49';
    if (map.outline) {
      ctx.beginPath();
      map.outline.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
      ctx.closePath();
      ctx.fill();
    } else ctx.fillRect(wall, wall, width - 2 * wall, height - 2 * wall);
    map.groups.forEach((group, index) => {
      ctx.fillStyle = index ? '#624a4b' : '#365467';
      ctx.fillRect(group.x - 10, group.y - 10, (group.columns - 1) * spawnSpacing + 23,
        (Math.ceil(group.count / group.columns) - 1) * spawnSpacing + 23);
    });
    for (const [ax, ay, bx, by] of walls) {
      ctx.beginPath();
      ctx.strokeStyle = '#889da6';
      ctx.lineWidth = 6;
      ctx.lineCap = 'square';
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
    }
    for (const { ax, ay, bx, by, radius } of map.fixed) {
      ctx.beginPath();
      ctx.strokeStyle = '#687e8b';
      ctx.lineWidth = radius * 2;
      ctx.lineCap = 'round';
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
    }
    for (const { line: [ax, ay, bx, by], label } of gates) {
      ctx.beginPath();
      ctx.strokeStyle = '#7cd5aa';
      ctx.lineWidth = 7;
      ctx.lineCap = 'butt';
      ctx.moveTo(ax, ay);
      ctx.lineTo(bx, by);
      ctx.stroke();
      ctx.font = 'bold 12px system-ui';
      ctx.fillStyle = '#a6e9cb';
      ctx.textAlign = 'center';
      if (ay === by) ctx.fillText(label, (ax + bx) / 2, ay === wall ? ay - 8 : ay + 17);
      else {
        ctx.save();
        ctx.translate(ax + (ax === wall ? -8 : 14), (ay + by) / 2);
        ctx.rotate(-Math.PI / 2);
        ctx.fillText(label, 0, 0);
        ctx.restore();
      }
    }
  }

  function draw() {
    if (observing) { drawObservation(ctx, round, layouts, camera, ui.heat.checked); return; }
    const { width, height, wall, door, buildBottom } = level;
    ctx.fillStyle = '#18232e';
    ctx.fillRect(0, 0, width, height);
    if (level.map) drawMap();
    else if (level.corridor) {
      const { top, bottom, buildLeft, buildRight } = level.corridor;
      ctx.fillStyle = '#293a49';
      ctx.fillRect(wall, top, width - wall * 2, bottom - top);
      ctx.fillStyle = '#314752';
      ctx.fillRect(buildLeft, top, buildRight - buildLeft, bottom - top);
      ctx.fillStyle = '#889da6';
      ctx.fillRect(wall, top - 3, width - wall * 2, 6);
      ctx.fillRect(wall, bottom - 3, width - wall * 2, 6);
      ctx.fillStyle = '#7cd5aa';
      ctx.fillRect(wall - 6, top + 4, 8, bottom - top - 8);
      ctx.fillRect(width - wall - 2, top + 4, 8, bottom - top - 8);
      ctx.fillStyle = '#b2d8ed';
      ctx.font = '15px system-ui';
      ctx.textAlign = 'center';
      ctx.fillText('오른쪽으로 →', width * .2, bottom + 28);
      ctx.fillStyle = '#f0b49e';
      ctx.fillText('← 왼쪽으로', width * .8, bottom + 28);
    } else {
      ctx.fillStyle = '#222f3a';
      ctx.fillRect(wall, wall, width - wall * 2, height - wall * 2);
      ctx.fillStyle = '#293a49';
      ctx.fillRect(wall, buildBottom, width - wall * 2, height - wall - buildBottom);
      ctx.strokeStyle = '#889da6';
      ctx.lineWidth = 6;
      ctx.lineCap = 'square';
      ctx.beginPath();
      ctx.moveTo(door.left, wall);
      ctx.lineTo(wall, wall);
      ctx.lineTo(wall, height - wall);
      ctx.lineTo(width - wall, height - wall);
      ctx.lineTo(width - wall, wall);
      ctx.lineTo(door.right, wall);
      ctx.stroke();
      ctx.fillStyle = '#7cd5aa';
      ctx.fillRect(door.left, 6, door.right - door.left, wall - 6);
      ctx.fillStyle = '#143625';
      ctx.font = 'bold 13px system-ui';
      ctx.textAlign = 'center';
      ctx.fillText('출구', (door.left + door.right) / 2, 20);
    }
    for (const object of layouts) {
      if (object === drag?.object) continue;
      if (object === selected && object.type === 'wall') {
        const line = segment(object);
        ctx.beginPath();
        ctx.lineWidth = line.radius * 2 + 7;
        ctx.lineCap = 'round';
        ctx.strokeStyle = '#fff0cb';
        ctx.moveTo(line.ax, line.ay);
        ctx.lineTo(line.bx, line.by);
        ctx.stroke();
      }
      drawObject(object, object.type === 'arrow' ? '#b8df87' : object === selected ? '#ffd49e' : '#edae60');
      if (object === selected && object.type === 'wall') {
        const line = segment(object);
        for (const [x, y] of [[line.ax, line.ay], [line.bx, line.by]]) {
          ctx.beginPath();
          ctx.arc(x, y, 8, 0, Math.PI * 2);
          ctx.fillStyle = '#f7faf1';
          ctx.fill();
          ctx.strokeStyle = '#374d58';
          ctx.lineWidth = 2;
          ctx.stroke();
        }
      }
    }
    if (editing() && (drag || (tool && pointer))) {
      const candidate = drag ? drag.candidate : { ...pointer, type: tool, angle: shownAngle() };
      drawObject(candidate, allowed(candidate, drag?.object)
        ? (candidate.type === 'arrow' ? '#b8df87b8' : '#ffce91b8') : '#f07b76c0');
    }
    if (ui.heat.checked) {
      for (const person of round.people) {
        if (person.pressure < .33) continue;
        ctx.beginPath();
        ctx.fillStyle = `rgba(243,114,79,${Math.min(.34, person.pressure * .22)})`;
        ctx.arc(person.x, person.y, 15, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    for (const person of round.people) {
      ctx.beginPath();
      ctx.fillStyle = person.direction < 0 || person.group === 1 ? '#ee9b85' : person.speed > 90 ? '#addcf7' : '#7fb4df';
      ctx.arc(person.x, person.y, radius - .55, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function refresh() { sync(); draw(); }

  const complete = run => run.finished !== null || run.ticks >= 3600;
  const resultOf = run => ({ finish: run.finished, deadline: run.atDeadline ?? run.count });

  function calculateBaseline() {
    const scenario = level;
    if (baselineByLevel.has(scenario) || pendingBaselines.has(scenario)) return;
    pendingBaselines.add(scenario);
    const reference = startCrowd(scenario);
    function stepReference() {
      if (baselineByLevel.has(scenario)) { pendingBaselines.delete(scenario); return; }
      const until = performance.now() + 6;
      do { advance(reference); } while (!complete(reference) && performance.now() < until);
      if (!complete(reference)) { requestAnimationFrame(stepReference); return; }
      const result = resultOf(reference);
      baselineByLevel.set(scenario, result);
      pendingBaselines.delete(scenario);
      if (scenario === level) { baseline = result; sync(); }
    }
    requestAnimationFrame(stepReference);
  }

  function frame(now) {
    if (phase !== 'running') return;
    accumulator += previous === undefined ? 0 : Math.min((now - previous) / 1000, .18) * playback;
    previous = now;
    while (accumulator >= dt && !complete(round)) {
      accumulator -= dt;
      advance(round);
    }
    if (complete(round)) {
      const result = resultOf(round);
      phase = 'done';
      if (layouts.length) latest = result;
      else { baseline = result; baselineByLevel.set(level, result); }
      message = '구조물을 지도에 끌어 놓거나, 도구를 고른 뒤 빈 곳을 누르세요.';
      refresh();
      return;
    }
    refresh();
    raf = requestAnimationFrame(frame);
  }

  function allowed(object, except = null) {
    return validObject(level, object, layouts.filter(item => item !== except));
  }

  function ready(note) {
    phase = 'ready';
    round = startCrowd(level, layouts);
    message = note;
    refresh();
  }

  const snapshot = () => layouts.map(object => ({ ...object }));

  function wallSize(object) {
    return object.length ?? geometry.wall.half * 2;
  }

  function resizeFromEnd(object, end, position) {
    const line = segment(object);
    const anchor = end === 1 ? { x: line.ax, y: line.ay } : { x: line.bx, y: line.by };
    const dx = Math.cos(object.angle) * end;
    const dy = Math.sin(object.angle) * end;
    const length = clamp((position.x - anchor.x) * dx + (position.y - anchor.y) * dy, wallLength.min, wallLength.max);
    return { ...object, length, x: anchor.x + dx * length / 2, y: anchor.y + dy * length / 2 };
  }

  function updateWallSize(delta) {
    if (!editing() || selected?.type !== 'wall') return;
    const length = clamp(wallSize(selected) + delta, wallLength.min, wallLength.max);
    if (length === wallSize(selected)) return;
    if (!allowed({ ...selected, length }, selected)) {
      message = '벽이나 다른 구조물과 겹치는 길이예요.';
      refresh();
      return;
    }
    history.push(snapshot());
    selected.length = length;
    ready('분리벽 길이를 바꿨어요.');
  }

  function updatePillarSize(delta) {
    if (!editing() || selected?.type !== 'pillar') return;
    const current = segment(selected).radius;
    const radius = clamp(current + delta, pillarRadius.min, pillarRadius.max);
    if (radius === current) return;
    if (!allowed({ ...selected, radius }, selected)) {
      message = '이만큼 굵어지면 벽, 다른 구조물 또는 출발 구역과 겹쳐요.';
      refresh();
      return;
    }
    history.push(snapshot());
    selected.radius = radius;
    ready('원형 기둥 굵기를 바꿨어요.');
  }

  function undo() {
    if (!editing() || !history.length) return;
    layouts.splice(0, layouts.length, ...history.pop());
    selected = tool = pointer = beforeRotation = drag = null;
    ready('직전 구조물 편집을 되돌렸어요.');
  }

  function place(position) {
    if (!tool || !canPlace(tool)) return;
    const object = { ...position, type: tool, angle: shownAngle() };
    if (!allowed(object)) {
      message = '벽, 다른 구조물, 출발 구역과 겹치지 않는 곳을 골라보세요.';
      refresh();
      return;
    }
    history.push(snapshot());
    layouts.push(object);
    selected = object;
    tool = null;
    const placed = {
      arrow: '스티커를 붙였어요. 방향을 뒤집거나 실행해 보세요.',
      pillar: '기둥을 배치했어요. 가늘게·굵게 버튼으로 굵기를 바꿀 수 있어요.',
      wall: '구조물을 배치했어요. 드래그해 옮기거나 실행할 수 있어요.',
    };
    ready(placed[object.type]);
  }

  function selectTool(type) {
    selected = null;
    tool = type;
    if (canRotate(tool)) ui.angle.value = tool === 'arrow' && !level.corridor &&
      (!level.map || level.map.exits[0].side === 'top') ? -90 : 0;
    message = tool ? '빈 곳에 놓으세요. 기존 구조물을 누르면 선택돼요.' : '구조물을 선택하거나 다시 실행하세요.';
  }

  for (const type of structureTypes) {
    const button = ui[type];
    button.addEventListener('click', event => {
      if (suppressClick === button && event.detail > 0) { suppressClick = null; return; }
      if (!canPlace(type)) return;
      selectTool(tool === type ? null : type);
      refresh();
    });
    button.addEventListener('pointerdown', event => {
      if (!canPlace(type) || event.button !== 0 || event.isPrimary === false) return;
      suppressClick = null;
      trayDrag = { id: event.pointerId, x: event.clientX, y: event.clientY, active: false };
      button.setPointerCapture(event.pointerId);
    });
    button.addEventListener('pointermove', event => {
      if (trayDrag?.id !== event.pointerId) return;
      if (!trayDrag.active && Math.hypot(event.clientX - trayDrag.x, event.clientY - trayDrag.y) >= 7) {
        trayDrag.active = true;
        selectTool(type);
        sync();
      }
      if (trayDrag.active) { pointer = mapPosition(event); draw(); }
    });
    button.addEventListener('pointerup', event => {
      if (trayDrag?.id !== event.pointerId) return;
      const active = trayDrag.active;
      trayDrag = null;
      if (!active) return;
      suppressClick = button;
      const position = mapPosition(event);
      pointer = null;
      if (position.x >= 0 && position.y >= 0 && position.x <= level.width && position.y <= level.height) {
        place(position);
        if (tool) { tool = null; refresh(); }
      }
      else { selectTool(null); refresh(); }
    });
    button.addEventListener('pointercancel', event => {
      if (trayDrag?.id !== event.pointerId) return;
      trayDrag = pointer = null;
      selectTool(null);
      refresh();
    });
  }

  function mapPosition(event) {
    const bounds = canvas.getBoundingClientRect();
    return { x: (event.clientX - bounds.left) * level.width / bounds.width, y: (event.clientY - bounds.top) * level.height / bounds.height };
  }

  canvas.addEventListener('pointerdown', event => {
    if (event.button !== 0 || event.isPrimary === false) return;
    if (observing) {
      orbit = { id: event.pointerId, x: event.clientX, y: event.clientY };
      canvas.setPointerCapture(event.pointerId);
      return;
    }
    if (!editing()) return;
    const position = mapPosition(event);
    if (selected?.type === 'wall') {
      const line = segment(selected);
      const reach = 12 * level.width / canvas.getBoundingClientRect().width;
      const ends = [[line.ax, line.ay, -1], [line.bx, line.by, 1]];
      const handle = ends.find(([x, y]) => Math.hypot(position.x - x, position.y - y) <= reach);
      if (handle) {
        drag = { id: event.pointerId, object: selected, candidate: { ...selected }, end: handle[2], start: position };
        canvas.setPointerCapture(event.pointerId);
        return;
      }
    }
    const hit = layouts.find(object => {
      const line = segment(object);
      const foot = nearest(position.x, position.y, line);
      const touchPad = 12 * level.width / canvas.getBoundingClientRect().width;
      return Math.hypot(position.x - foot.x, position.y - foot.y) <= Math.max(line.radius + 5, touchPad);
    });
    if (tool && !hit) { place(position); return; }
    selected = hit ?? null;
    if (selected) {
      tool = null;
      ui.angle.value = Math.round(selected.angle * 180 / Math.PI);
      drag = { id: event.pointerId, object: selected, candidate: { ...selected }, offsetX: selected.x - position.x, offsetY: selected.y - position.y };
      canvas.setPointerCapture(event.pointerId);
    }
    refresh();
  });
  canvas.addEventListener('pointermove', event => {
    if (observing && orbit?.id === event.pointerId) {
      aimCamera((event.clientX - orbit.x) * .0032, (event.clientY - orbit.y) * .0023);
      orbit.x = event.clientX;
      orbit.y = event.clientY;
      return;
    }
    if (!editing() || (drag && drag.id !== event.pointerId)) return;
    pointer = mapPosition(event);
    if (drag?.end) {
      const shape = segment(drag.object);
      const x = drag.end === 1 ? shape.bx : shape.ax;
      const y = drag.end === 1 ? shape.by : shape.ay;
      drag.candidate = resizeFromEnd(drag.object, drag.end, {
        x: x + pointer.x - drag.start.x, y: y + pointer.y - drag.start.y,
      });
    } else if (drag) {
      drag.candidate = { ...drag.object, x: pointer.x + drag.offsetX, y: pointer.y + drag.offsetY };
    }
    draw();
  });
  canvas.addEventListener('pointerleave', () => { pointer = null; if (editing()) draw(); });
  canvas.addEventListener('pointercancel', event => {
    if (orbit?.id === event.pointerId) orbit = null;
    if (!drag || drag.id !== event.pointerId) return;
    drag = null;
    draw();
  });
  canvas.addEventListener('pointerup', event => {
    if (orbit?.id === event.pointerId) orbit = null;
    if (!drag || drag.id !== event.pointerId) return;
    const { object, candidate, end } = drag;
    drag = null;
    if (allowed(candidate, object)) {
      if (object.x === candidate.x && object.y === candidate.y && object.length === candidate.length) { refresh(); return; }
      history.push(snapshot());
      Object.assign(object, candidate);
      ready(end ? '분리벽 길이를 바꿨어요.' : '구조물을 옮겼어요. 다시 실행해 비교하세요.');
    } else {
      message = '그 위치에는 설치할 수 없어 원래 위치로 돌아왔어요.';
      refresh();
    }
  });
  canvas.addEventListener('keydown', event => {
    if (observing) {
      const controls = {
        ArrowLeft: () => aimCamera(-.12, 0), ArrowRight: () => aimCamera(.12, 0),
        ArrowUp: () => aimCamera(0, .07), ArrowDown: () => aimCamera(0, -.07),
        '+': () => zoomCamera(.16), '-': () => zoomCamera(-.16),
      };
      if (!Object.hasOwn(controls, event.key)) return;
      event.preventDefault();
      controls[event.key]();
      return;
    }
    if (!editing()) return;
    if (event.key === 'Escape') { selectTool(null); pointer = null; refresh(); return; }
    if (event.key === 'Delete') { event.preventDefault(); removeSelected(); return; }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') { event.preventDefault(); undo(); return; }
    if (!tool) return;
    if (event.key === 'Enter') { event.preventDefault(); place(cursor); return; }
    const map = { ArrowLeft: [-6, 0], ArrowRight: [6, 0], ArrowUp: [0, -6], ArrowDown: [0, 6] };
    if (!Object.hasOwn(map, event.key)) return;
    event.preventDefault();
    const [x, y] = map[event.key];
    const corridor = level.corridor;
    cursor = {
      x: clamp(cursor.x + x, corridor?.buildLeft ?? level.wall, corridor?.buildRight ?? (level.width - level.wall)),
      y: clamp(cursor.y + y, corridor?.top ?? level.wall, corridor?.bottom ?? level.buildBottom),
    };
    pointer = cursor;
    draw();
  });

  function previewRotation() {
    const angle = shownAngle();
    if (editing() && canRotate(selected?.type)) {
      if (allowed({ ...selected, angle }, selected)) {
        beforeRotation ??= snapshot();
        selected.angle = angle;
        ready('구조물 각도를 바꿨어요.');
        return;
      }
      ui.angle.value = Math.round(selected.angle * 180 / Math.PI);
      message = '다른 구조물이나 벽과 겹치는 각도예요.';
    }
    refresh();
  }
  function finishRotation() {
    if (beforeRotation) history.push(beforeRotation);
    beforeRotation = null;
    sync();
  }
  ui.angle.addEventListener('input', previewRotation);
  ui.angle.addEventListener('change', finishRotation);
  for (const [id, delta] of [['turn-left', -15], ['turn-right', 15], ['near-turn-left', -15], ['near-turn-right', 15], ['flip-arrow', 180]]) {
    ui[id].addEventListener('click', () => {
      if (ui.angle.disabled) return;
      const next = Number(ui.angle.value) + delta;
      ui.angle.value = String(next > 180 ? next - 360 : next < -180 ? next + 360 : next);
      previewRotation();
      finishRotation();
    });
  }
  function setView(next) {
    observing = next;
    drag = trayDrag = pointer = orbit = null;
    if (!next && cameraFrame !== null) {
      cancelAnimationFrame(cameraFrame);
      cameraFrame = cameraTime = null;
      cameraGoal.yaw = camera.yaw;
      cameraGoal.pitch = camera.pitch;
    }
    canvas.setAttribute('aria-label', next
      ? '사선 관찰 지도. 방향키로 회전하고 더하기와 빼기로 확대·축소합니다.'
      : '이동과 설치 지도. 방향키로 위치를 바꾸고 Enter로 배치합니다.');
    refresh();
  }
  function zoomCamera(delta) {
    camera.zoom = clamp(camera.zoom + delta, .65, 2.5);
    draw();
  }
  function easeCamera(now) {
    const elapsed = cameraTime === null ? 16 : Math.min(now - cameraTime, 50);
    cameraTime = now;
    const fraction = 1 - Math.exp(-elapsed / 92);
    camera.yaw += (cameraGoal.yaw - camera.yaw) * fraction;
    camera.pitch += (cameraGoal.pitch - camera.pitch) * fraction;
    if (Math.abs(cameraGoal.yaw - camera.yaw) + Math.abs(cameraGoal.pitch - camera.pitch) < .001) {
      Object.assign(camera, cameraGoal);
      cameraFrame = cameraTime = null;
    } else {
      cameraFrame = requestAnimationFrame(easeCamera);
    }
    if (phase !== 'running') draw();
  }
  function aimCamera(yaw, pitch) {
    cameraGoal.yaw += yaw;
    cameraGoal.pitch = clamp(cameraGoal.pitch + pitch, .25, 1.16);
    if (cameraFrame === null) cameraFrame = requestAnimationFrame(easeCamera);
  }
  function switchStage(next) {
    if (level === next || phase === 'running' || phase === 'paused') return;
    finishRotation();
    savedStages.set(level, { layouts, history, latest });
    level = next;
    const saved = savedStages.get(level);
    layouts = saved?.layouts ?? [];
    history = saved?.history ?? [];
    baseline = baselineByLevel.get(level) ?? null;
    latest = saved?.latest ?? null;
    const corridor = Boolean(level.corridor);
    selected = tool = drag = pointer = trayDrag = orbit = null;
    cursor = level === mergeStage ? { x: 460, y: 230 } : { x: 360, y: corridor || level.map ? 230 : 105 };
    const index = stages.findIndex(entry => entry.level === level);
    ui['stage-number'].textContent = `스테이지 ${index + 1}`;
    ui['stage-name'].textContent = stages[index].name;
    ui['stage-instruction'].textContent = stages[index].instruction;
    ui['camera-exit'].textContent = corridor || level.map ? '중앙 보기' : '출구 보기';
    ui['blue-legend'].textContent = level.map?.groups[0].label ?? (corridor ? '왼쪽에서 출발' : '보행자');
    ui['orange-legend'].textContent = level.map?.groups[1]?.label ?? '오른쪽에서 출발';
    ready('구조물을 바로 놓거나, 빈 지도에서 실행해 보세요.');
  }
  for (const entry of stages) ui[entry.button].addEventListener('click', () => switchStage(entry.level));
  ui['plan-view'].addEventListener('click', () => setView(false));
  ui['observation-view'].addEventListener('click', () => setView(true));
  ui['camera-left'].addEventListener('click', () => aimCamera(-Math.PI / 12, 0));
  ui['camera-right'].addEventListener('click', () => aimCamera(Math.PI / 12, 0));
  ui['camera-less'].addEventListener('click', () => zoomCamera(-.2));
  ui['camera-more'].addEventListener('click', () => zoomCamera(.2));
  ui['camera-reset'].addEventListener('click', () => {
    camera.zoom = defaultCamera.zoom;
    camera.focus = false;
    const yaw = (cameraGoal.yaw - defaultCamera.yaw) % (Math.PI * 2);
    const resetTurn = Math.atan2(Math.sin(-yaw), Math.cos(-yaw));
    aimCamera(resetTurn, defaultCamera.pitch - cameraGoal.pitch);
    refresh();
  });
  ui['camera-exit'].addEventListener('click', () => {
    camera.focus = !camera.focus;
    camera.zoom = camera.focus ? 1.65 : 1;
    refresh();
  });
  canvas.addEventListener('wheel', event => {
    if (!observing || !event.ctrlKey) return;
    event.preventDefault();
    zoomCamera(event.deltaY < 0 ? .14 : -.14);
  }, { passive: false });
  ui['wall-shorter'].addEventListener('click', () => updateWallSize(-16));
  ui['wall-longer'].addEventListener('click', () => updateWallSize(16));
  ui['pillar-thinner'].addEventListener('click', () => updatePillarSize(-pillarRadius.step));
  ui['pillar-thicker'].addEventListener('click', () => updatePillarSize(pillarRadius.step));
  ui['speed-normal'].addEventListener('click', () => { playback = 1; sync(); });
  ui['speed-fast'].addEventListener('click', () => { playback = 2; sync(); });

  ui.run.addEventListener('click', () => {
    if (phase === 'running') {
      cancelAnimationFrame(raf);
      phase = 'paused';
      message = '일시정지 중이에요.';
      refresh();
      return;
    }
    const restarting = phase !== 'paused';
    if (restarting) {
      round = startCrowd(level, layouts);
      accumulator = 0;
      if (layouts.length) calculateBaseline();
    }
    drag = trayDrag = pointer = tool = selected = null;
    phase = 'running';
    previous = undefined;
    message = '지도를 끌어 시점을 돌리고, 확대해서 병목을 가까이 보세요.';
    setView(restarting || observing);
    raf = requestAnimationFrame(frame);
  });
  ui.reset.addEventListener('click', () => { cancelAnimationFrame(raf); setView(false); ready('실행을 중단했어요.'); });
  function removeSelected() {
    if (!editing() || !selected) return;
    history.push(snapshot());
    layouts.splice(layouts.indexOf(selected), 1);
    selected = drag = null;
    ready('선택한 구조물을 삭제했어요.');
  }
  ui.remove.addEventListener('click', removeSelected);
  ui.undo.addEventListener('click', undo);
  ui.heat.addEventListener('change', refresh);
  refresh();
})();
