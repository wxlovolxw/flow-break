(() => {
  const ui = Object.fromEntries(Array.from(document.querySelectorAll('[id]'), node => [node.id, node]));
  const canvas = ui.map;
  const ctx = canvas.getContext('2d');
  const layouts = [];
  const labels = { ready: '실행', running: '일시정지', paused: '계속 실행', done: '다시 실행' };
  let phase = 'ready';
  let baseline = null;
  let latest = null;
  let round = startCrowd(stage);
  let tool = null;
  let selected = null;
  let pointer = null;
  let drag = null;
  let cursor = { x: 360, y: 105 };
  let message = '기본 배치를 실행해 출구 앞에서 사람이 어떻게 모이는지 보세요.';
  let raf;
  let previous;
  let accumulator = 0;

  const editing = () => baseline !== null && (phase === 'ready' || phase === 'done');
  const seconds = value => `${value.toFixed(1)}초`;
  const pretty = result => result ? `${result.deadline}명 · ${result.finish === null ? '미완료' : seconds(result.finish)}` : '—';
  const shownAngle = () => Number(ui.angle.value) * Math.PI / 180;

  function sync() {
    ui.time.textContent = seconds(round.ticks * dt);
    ui.time.classList.toggle('overtime', round.ticks * dt > stage.seconds);
    ui.arrivals.textContent = `${round.count}명`;
    ui.progress.value = round.count;
    ui.run.textContent = phase === 'ready' && baseline === null ? '기본 배치 실행' : labels[phase];
    ui.reset.disabled = phase !== 'running' && phase !== 'paused';
    ui.remove.disabled = !editing() || selected === null;
    ui.pillar.disabled = ui.wall.disabled = !editing() || layouts.length >= stage.limit;
    ui.angle.disabled = !editing() || !(tool === 'wall' || selected?.type === 'wall');
    ui.degrees.textContent = `${ui.angle.value}°`;
    for (const type of ['pillar', 'wall']) ui[type].setAttribute('aria-pressed', String(tool === type));
    ui.pieces.textContent = `${layouts.length} / ${stage.limit}개`;
    ui['heat-key'].hidden = !ui.heat.checked;
    ui.baseline.textContent = pretty(baseline);
    ui.result.textContent = pretty(latest);
    if (ui.status.textContent !== message) ui.status.textContent = message;
    if (latest) {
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
    const { width, height, wall, door } = stage;
    ctx.fillStyle = '#18232e';
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = '#222f3a';
    ctx.fillRect(wall, wall, width - wall * 2, height - wall * 2);
    ctx.fillStyle = '#293a49';
    ctx.fillRect(wall, 276, width - wall * 2, height - wall - 276);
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
      if (object !== drag?.object) drawObject(object, object === selected ? '#ffd49e' : '#edae60');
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

  function frame(now) {
    if (phase !== 'running') return;
    accumulator += previous === undefined ? 0 : Math.min((now - previous) / 1000, .18);
    previous = now;
    while (accumulator >= dt && round.finished === null && round.ticks < 3600) {
      accumulator -= dt;
      advance(round);
    }
    if (round.finished !== null || round.ticks >= 3600) {
      const result = { finish: round.finished, deadline: round.atDeadline ?? round.count };
      phase = 'done';
      if (layouts.length) latest = result;
      else baseline = result;
      message = '결과를 확인하고 구조물을 배치하거나 옮겨보세요.';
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

  function place(position) {
    if (!editing() || !tool || layouts.length >= stage.limit) return;
    const object = { ...position, type: tool, angle: shownAngle() };
    if (!allowed(object)) {
      message = '벽, 다른 구조물, 출발 구역과 겹치지 않는 곳을 골라보세요.';
      refresh();
      return;
    }
    layouts.push(object);
    selected = object;
    tool = null;
    ready('구조물을 배치했어요. 드래그해 옮기거나 실행할 수 있어요.');
  }

  for (const type of ['pillar', 'wall']) ui[type].addEventListener('click', () => {
    if (!editing() || layouts.length >= stage.limit) return;
    selected = null;
    tool = tool === type ? null : type;
    if (tool === 'wall') ui.angle.value = 0;
    message = tool ? '지도에서 설치할 위치를 선택하세요.' : '구조물을 선택하거나 다시 실행하세요.';
    refresh();
  });

  function mapPosition(event) {
    const bounds = canvas.getBoundingClientRect();
    return { x: (event.clientX - bounds.left) * stage.width / bounds.width, y: (event.clientY - bounds.top) * stage.height / bounds.height };
  }

  canvas.addEventListener('pointerdown', event => {
    if (!editing()) return;
    const position = mapPosition(event);
    if (tool) { place(position); return; }
    selected = layouts.find(object => {
      const line = segment(object);
      const foot = nearest(position.x, position.y, line);
      return Math.hypot(position.x - foot.x, position.y - foot.y) <= line.radius + 5;
    }) ?? null;
    if (selected) {
      ui.angle.value = Math.round(selected.angle * 180 / Math.PI);
      drag = { object: selected, candidate: { ...selected }, offsetX: selected.x - position.x, offsetY: selected.y - position.y };
      canvas.setPointerCapture(event.pointerId);
    }
    refresh();
  });
  canvas.addEventListener('pointermove', event => {
    if (!editing()) return;
    pointer = mapPosition(event);
    if (drag) drag.candidate = { ...drag.object, x: pointer.x + drag.offsetX, y: pointer.y + drag.offsetY };
    draw();
  });
  canvas.addEventListener('pointerleave', () => { pointer = null; if (editing()) draw(); });
  canvas.addEventListener('pointercancel', () => { drag = null; draw(); });
  canvas.addEventListener('pointerup', () => {
    if (!drag) return;
    const { object, candidate } = drag;
    drag = null;
    if (allowed(candidate, object)) {
      if (object.x === candidate.x && object.y === candidate.y) { refresh(); return; }
      Object.assign(object, candidate);
      ready('구조물을 옮겼어요. 다시 실행해 비교하세요.');
    } else {
      message = '그 위치에는 설치할 수 없어 원래 위치로 돌아왔어요.';
      refresh();
    }
  });
  canvas.addEventListener('keydown', event => {
    if (!editing() || !tool) return;
    if (event.key === 'Enter') { event.preventDefault(); place(cursor); return; }
    const map = { ArrowLeft: [-6, 0], ArrowRight: [6, 0], ArrowUp: [0, -6], ArrowDown: [0, 6] };
    if (!Object.hasOwn(map, event.key)) return;
    event.preventDefault();
    const [x, y] = map[event.key];
    cursor = { x: clamp(cursor.x + x, stage.wall, stage.width - stage.wall), y: clamp(cursor.y + y, stage.wall, 276) };
    pointer = cursor;
    draw();
  });

  ui.angle.addEventListener('input', () => {
    const angle = shownAngle();
    if (editing() && selected?.type === 'wall') {
      if (allowed({ ...selected, angle }, selected)) {
        selected.angle = angle;
        ready('분리벽 각도를 바꿨어요.');
        return;
      }
      ui.angle.value = Math.round(selected.angle * 180 / Math.PI);
      message = '다른 구조물이나 벽과 겹치는 각도예요.';
    }
    refresh();
  });
  ui.run.addEventListener('click', () => {
    if (phase === 'running') {
      cancelAnimationFrame(raf);
      phase = 'paused';
      message = '일시정지 중이에요.';
      refresh();
      return;
    }
    if (phase !== 'paused') { round = startCrowd(stage, layouts); accumulator = 0; }
    drag = pointer = tool = selected = null;
    phase = 'running';
    previous = undefined;
    message = '실행을 끝내거나 중단하면 구조물을 바꿀 수 있어요.';
    refresh();
    raf = requestAnimationFrame(frame);
  });
  ui.reset.addEventListener('click', () => { cancelAnimationFrame(raf); ready('실행을 중단했어요.'); });
  ui.remove.addEventListener('click', () => {
    if (!editing() || !selected) return;
    layouts.splice(layouts.indexOf(selected), 1);
    selected = null;
    ready('선택한 구조물을 삭제했어요.');
  });
  ui.heat.addEventListener('change', refresh);
  refresh();
})();
