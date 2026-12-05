(() => {
  const ui = Object.fromEntries(Array.from(document.querySelectorAll('[id]'), node => [node.id, node]));
  const canvas = ui.map;
  const ctx = canvas.getContext('2d');
  const layouts = [];
  const history = [];
  const labels = { ready: '실행', running: '일시정지', paused: '계속 실행', done: '다시 실행' };
  let phase = 'ready';
  let baseline = null;
  let baselinePending = false;
  let latest = null;
  let round = startCrowd(stage);
  let tool = null;
  let selected = null;
  let pointer = null;
  let drag = null;
  let trayDrag = null;
  let suppressClick = null;
  let beforeRotation = null;
  const defaultCamera = { yaw: -.37, pitch: .7, zoom: 1, focus: false };
  const camera = { ...defaultCamera };
  let observing = false;
  let orbit = null;
  let playback = 1;
  let cursor = { x: 360, y: 105 };
  let message = '구조물을 바로 놓거나, 빈 지도에서 실행해 보세요.';
  let raf;
  let previous;
  let accumulator = 0;

  const editing = () => !observing && (phase === 'ready' || phase === 'done');
  const seconds = value => `${value.toFixed(1)}초`;
  const pretty = result => result ? `${result.deadline}명 · ${result.finish === null ? '미완료' : seconds(result.finish)}` : '—';
  const shownAngle = () => Number(ui.angle.value) * Math.PI / 180;

  function sync() {
    ui.time.textContent = seconds(round.ticks * dt);
    ui.time.classList.toggle('overtime', round.ticks * dt > stage.seconds);
    ui.arrivals.textContent = `${round.count}명`;
    ui.progress.value = round.count;
    ui.run.textContent = labels[phase];
    ui.reset.disabled = phase !== 'running' && phase !== 'paused';
    ui.remove.disabled = !editing() || selected === null;
    ui.undo.disabled = !editing() || history.length === 0;
    ui.pillar.disabled = ui.wall.disabled = !editing() || layouts.length >= stage.limit;
    ui.angle.disabled = !editing() || !(tool === 'wall' || selected?.type === 'wall');
    ui['turn-left'].disabled = ui['turn-right'].disabled = ui.angle.disabled;
    ui['plan-view'].setAttribute('aria-pressed', String(!observing));
    ui['observation-view'].setAttribute('aria-pressed', String(observing));
    ui['camera-exit'].setAttribute('aria-pressed', String(camera.focus));
    ui['camera-tools'].hidden = !observing;
    ui['speed-normal'].setAttribute('aria-pressed', String(playback === 1));
    ui['speed-fast'].setAttribute('aria-pressed', String(playback === 2));
    canvas.classList.toggle('observing', observing);
    ui['wall-tools'].hidden = !editing() || selected?.type !== 'wall' || Boolean(drag);
    if (!ui['wall-tools'].hidden) {
      ui['wall-shorter'].disabled = wallSize(selected) <= wallLength.min;
      ui['wall-longer'].disabled = wallSize(selected) >= wallLength.max;
      const line = segment(selected);
      const top = Math.min(line.ay, line.by);
      const below = top < 110;
      ui['wall-tools'].style.left = `${clamp(selected.x / stage.width * 100, 24, 76)}%`;
      ui['wall-tools'].style.top = `${(below ? Math.max(line.ay, line.by) + 24 : top - 24) / stage.height * 100}%`;
      ui['wall-tools'].classList.toggle('below', below);
    }
    ui.degrees.textContent = `${ui.angle.value}°`;
    for (const type of ['pillar', 'wall']) ui[type].setAttribute('aria-pressed', String(tool === type));
    ui.pieces.textContent = `${layouts.length} / ${stage.limit}개`;
    ui['heat-key'].hidden = !ui.heat.checked;
    ui.baseline.textContent = baselinePending && !baseline ? '계산 중' : pretty(baseline);
    ui.result.textContent = pretty(latest);
    if (ui.status.textContent !== message) ui.status.textContent = message;
    if (latest && baseline) {
      let change = ` · ${latest.deadline - baseline.deadline >= 0 ? '+' : ''}${latest.deadline - baseline.deadline}명`;
      if (latest.finish !== null && baseline.finish !== null) {
        const difference = baseline.finish - latest.finish;
        change = Math.abs(difference) < .05 ? ' · 기본과 같은 시간' : ` · 기본보다 ${seconds(Math.abs(difference))} ${difference > 0 ? '단축' : '증가'}`;
      }
      ui.verdict.textContent = `${latest.deadline === stage.people ? '목표 달성' : '목표 미달'}${change}`;
    }
  }

  function drawObject(object, color) {
    const line = segment(object);
    ctx.beginPath();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = line.radius * 2;
    ctx.lineCap = 'round';
    if (object.type === 'pillar') {
      ctx.arc(object.x, object.y, line.radius, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.moveTo(line.ax, line.ay);
      ctx.lineTo(line.bx, line.by);
      ctx.stroke();
    }
  }

  function draw() {
    if (observing) { drawObservation(ctx, round, layouts, camera, ui.heat.checked); return; }
    const { width, height, wall, door, buildBottom } = stage;
    ctx.fillStyle = '#18232e';
    ctx.fillRect(0, 0, width, height);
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
      drawObject(object, object === selected ? '#ffd49e' : '#edae60');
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
      drawObject(candidate, allowed(candidate, drag?.object) ? '#ffce91b8' : '#f07b76c0');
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
      ctx.fillStyle = person.speed > 90 ? '#addcf7' : '#7fb4df';
      ctx.arc(person.x, person.y, radius - .55, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function refresh() { sync(); draw(); }

  const complete = run => run.finished !== null || run.ticks >= 3600;
  const resultOf = run => ({ finish: run.finished, deadline: run.atDeadline ?? run.count });

  function calculateBaseline() {
    if (baseline || baselinePending) return;
    baselinePending = true;
    const reference = startCrowd(stage);
    function stepReference() {
      if (baseline) { baselinePending = false; return; }
      const until = performance.now() + 6;
      do { advance(reference); } while (!complete(reference) && performance.now() < until);
      if (!complete(reference)) { requestAnimationFrame(stepReference); return; }
      baseline = resultOf(reference);
      baselinePending = false;
      sync();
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
      else baseline = result;
      message = '구조물을 지도에 끌어 놓거나, 도구를 고른 뒤 빈 곳을 누르세요.';
      refresh();
      return;
    }
    refresh();
    raf = requestAnimationFrame(frame);
  }

  function allowed(object, except = null) {
    return validObject(stage, object, layouts.filter(item => item !== except));
  }

  function ready(note) {
    phase = 'ready';
    round = startCrowd(stage, layouts);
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

  function undo() {
    if (!editing() || !history.length) return;
    layouts.splice(0, layouts.length, ...history.pop());
    selected = tool = pointer = beforeRotation = drag = null;
    ready('직전 구조물 편집을 되돌렸어요.');
  }

  function place(position) {
    if (!editing() || !tool || layouts.length >= stage.limit) return;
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
    ready('구조물을 배치했어요. 드래그해 옮기거나 실행할 수 있어요.');
  }

  function selectTool(type) {
    selected = null;
    tool = type;
    if (tool === 'wall') ui.angle.value = 0;
    message = tool ? '빈 곳에 놓으세요. 기존 구조물을 누르면 선택돼요.' : '구조물을 선택하거나 다시 실행하세요.';
  }

  for (const type of ['pillar', 'wall']) {
    const button = ui[type];
    button.addEventListener('click', event => {
      if (suppressClick === button && event.detail > 0) { suppressClick = null; return; }
      if (!editing() || layouts.length >= stage.limit) return;
      selectTool(tool === type ? null : type);
      refresh();
    });
    button.addEventListener('pointerdown', event => {
      if (!editing() || event.button !== 0 || event.isPrimary === false || layouts.length >= stage.limit) return;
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
      if (position.x >= 0 && position.y >= 0 && position.x <= stage.width && position.y <= stage.height) {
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
    return { x: (event.clientX - bounds.left) * stage.width / bounds.width, y: (event.clientY - bounds.top) * stage.height / bounds.height };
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
      const reach = 12 * stage.width / canvas.getBoundingClientRect().width;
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
      const touchPad = 12 * stage.width / canvas.getBoundingClientRect().width;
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
      camera.yaw += (event.clientX - orbit.x) * .012;
      camera.pitch = clamp(camera.pitch + (event.clientY - orbit.y) * .008, .25, 1.16);
      orbit.x = event.clientX;
      orbit.y = event.clientY;
      draw();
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
        ArrowLeft: () => { camera.yaw -= .16; }, ArrowRight: () => { camera.yaw += .16; },
        ArrowUp: () => { camera.pitch = clamp(camera.pitch + .1, .25, 1.16); },
        ArrowDown: () => { camera.pitch = clamp(camera.pitch - .1, .25, 1.16); },
        '+': () => zoomCamera(.16), '-': () => zoomCamera(-.16),
      };
      if (!Object.hasOwn(controls, event.key)) return;
      event.preventDefault();
      controls[event.key]();
      draw();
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
    cursor = { x: clamp(cursor.x + x, stage.wall, stage.width - stage.wall), y: clamp(cursor.y + y, stage.wall, stage.buildBottom) };
    pointer = cursor;
    draw();
  });

  function previewRotation() {
    const angle = shownAngle();
    if (editing() && selected?.type === 'wall') {
      if (allowed({ ...selected, angle }, selected)) {
        beforeRotation ??= snapshot();
        selected.angle = angle;
        ready('분리벽 각도를 바꿨어요.');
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
  for (const [id, direction] of [['turn-left', -1], ['turn-right', 1], ['near-turn-left', -1], ['near-turn-right', 1]]) {
    ui[id].addEventListener('click', () => {
      if (ui.angle.disabled) return;
      const next = Number(ui.angle.value) + direction * 15;
      ui.angle.value = String(next > 180 ? next - 360 : next < -180 ? next + 360 : next);
      previewRotation();
      finishRotation();
    });
  }
  function setView(next) {
    observing = next;
    drag = trayDrag = pointer = orbit = null;
    canvas.setAttribute('aria-label', next
      ? '사선 관찰 지도. 방향키로 회전하고 더하기와 빼기로 확대·축소합니다.'
      : '이동과 설치 지도. 방향키로 위치를 바꾸고 Enter로 배치합니다.');
    refresh();
  }
  function zoomCamera(delta) {
    camera.zoom = clamp(camera.zoom + delta, .65, 2.5);
    draw();
  }
  ui['plan-view'].addEventListener('click', () => setView(false));
  ui['observation-view'].addEventListener('click', () => setView(true));
  ui['camera-left'].addEventListener('click', () => { camera.yaw -= Math.PI / 4; draw(); });
  ui['camera-right'].addEventListener('click', () => { camera.yaw += Math.PI / 4; draw(); });
  ui['camera-less'].addEventListener('click', () => zoomCamera(-.2));
  ui['camera-more'].addEventListener('click', () => zoomCamera(.2));
  ui['camera-reset'].addEventListener('click', () => { Object.assign(camera, defaultCamera); refresh(); });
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
      round = startCrowd(stage, layouts);
      accumulator = 0;
      if (layouts.length) calculateBaseline();
    }
    drag = trayDrag = pointer = tool = selected = null;
    phase = 'running';
    previous = undefined;
    message = '지도를 끌어 시점을 돌리고, 출구 보기로 병목을 가까이 보세요.';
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
