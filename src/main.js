const level = plaza;

const ui = Object.fromEntries(Array.from(document.querySelectorAll('[id]'), node => [node.id, node]));
const canvas = ui.map;
const ctx = canvas.getContext('2d');
const tile = canvas.width / level.width;
const tickMs = 1000 / level.ticksPerSecond;
const heatScale = 60;
const labels = ['A', 'B'];
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
let phase = 'ready';
let fence = null;
let pointer = null;
let canPlace = false;
let cursor = { x: 10, y: 7 };
let run = null;
let baseline = null;
let lastPlacement = null;
let message = '';
let frameId;
let lastFrame;
let elapsed = 0;

const editable = () => baseline !== null && (phase === 'ready' || phase === 'done');

function sync() {
  const remaining = run ? Math.ceil((run.limit - run.tick) / level.ticksPerSecond) : level.seconds;
  ui.goal.textContent = `${level.target}명`;
  ui.time.textContent = `${remaining}초`;
  ui.arrivals.textContent = `${run?.arrived ?? 0}명`;
  ui.progress.max = level.target;
  ui.progress.value = run?.arrived ?? 0;
  ui.a.textContent = run?.exits[0].arrived ?? 0;
  ui.b.textContent = run?.exits[1].arrived ?? 0;
  ui.run.textContent = { ready: baseline === null ? '기본 배치 실행' : '실행', running: '일시정지', paused: '계속 실행', done: '다시 실행' }[phase];
  ui.reset.disabled = phase !== 'running' && phase !== 'paused';
  ui.remove.disabled = !editable() || !fence;
  ui.heat.disabled = !run;
  ui['heat-key'].hidden = ui.heat.disabled || !ui.heat.checked;
  ui['fence-status'].textContent = fence ? '1개 배치' : '미배치';
  ui.baseline.textContent = baseline === null ? '—' : `${baseline}명`;
  ui.result.textContent = lastPlacement === null ? '—' : `${lastPlacement}명`;
  if (ui.status.textContent !== message) ui.status.textContent = message;
}

function verdict() {
  if (lastPlacement === null) return '';
  const diff = lastPlacement - baseline;
  const comparison = diff === 0 ? '기본 배치와 같음' : `기본 배치보다 ${Math.abs(diff)}명 ${diff > 0 ? '증가' : '감소'}`;
  return `${lastPlacement >= level.target ? '목표 달성' : '목표 미달'} · ${comparison}`;
}

function rectangle(cell, fill, inset = 0) {
  const x = cell % level.width * tile;
  const y = Math.floor(cell / level.width) * tile;
  ctx.fillStyle = fill;
  ctx.fillRect(x + inset, y + inset, tile - inset * 2, tile - inset * 2);
}

function draw(alpha = 1) {
  ctx.fillStyle = '#23362f';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.beginPath();
  ctx.strokeStyle = '#30453b';
  for (let x = tile; x < canvas.width; x += tile) { ctx.moveTo(x + .5, 0); ctx.lineTo(x + .5, canvas.height); }
  for (let y = tile; y < canvas.height; y += tile) { ctx.moveTo(0, y + .5); ctx.lineTo(canvas.width, y + .5); }
  ctx.stroke();
  for (const [cell, wall] of level.walls.entries()) {
    if (wall) rectangle(cell, '#111d1a');
    else if (run && ui.heat.checked && run.density[cell]) {
      rectangle(cell, `rgba(251, 122, 76, ${Math.min(.85, run.density[cell] / heatScale)})`, 1);
    }
  }
  for (const [group, gates] of [level.entrances, level.exits].entries()) {
    for (const [i, gate] of gates.entries()) {
      const cell = gate.y * level.width + gate.x;
      rectangle(cell, group ? '#dfec92' : '#87cdea', 2);
      ctx.fillStyle = '#14241c';
      ctx.font = 'bold 18px system-ui';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(group ? labels[i] : String(i + 1), (gate.x + .5) * tile, (gate.y + .5) * tile);
    }
  }
  for (const cell of fenceCells(level, fence)) rectangle(cell, '#ffc479', 3);
  if (pointer && editable()) {
    for (const cell of fenceCells(level, pointer)) {
      if (cell >= 0 && cell < level.walls.length) rectangle(cell, canPlace ? '#ffc47986' : '#f47d775e', 5);
    }
  }
  for (const person of run?.people ?? []) {
    const prevX = person.previous % level.width;
    const prevY = Math.floor(person.previous / level.width);
    const x = prevX + (person.cell % level.width - prevX) * alpha;
    const y = prevY + (Math.floor(person.cell / level.width) - prevY) * alpha;
    ctx.beginPath();
    ctx.arc((x + .5) * tile, (y + .5) * tile, tile * .25, 0, Math.PI * 2);
    ctx.fillStyle = person.entrance ? '#f4ab86' : '#a2e0f5';
    ctx.fill();
  }
}

function refresh() {
  sync();
  const interpolating = !reducedMotion && run?.tick && (phase === 'running' || phase === 'paused');
  draw(interpolating ? elapsed / tickMs : 1);
}

function frame(now) {
  if (phase !== 'running') return;
  elapsed += lastFrame === undefined ? 0 : Math.min(now - lastFrame, 250);
  lastFrame = now;
  let progressed = false;
  while (elapsed >= tickMs && run.tick < run.limit) {
    elapsed -= tickMs;
    step(run);
    progressed = true;
  }
  if (run.tick === run.limit) {
    phase = 'done';
    if (run.fence) lastPlacement = run.arrived;
    else baseline = run.arrived;
    message = run.fence ? '지도에서 펜스를 옮기고 다시 실행할 수 있어요.' : '지도에서 펜스를 놓을 곳을 골라보세요.';
    ui.verdict.textContent = verdict();
    refresh();
    return;
  }
  if (progressed) sync();
  draw(reducedMotion || run.tick === 0 ? 1 : elapsed / tickMs);
  frameId = requestAnimationFrame(frame);
}

function prepare(nextMessage) {
  cancelAnimationFrame(frameId);
  run = null;
  phase = 'ready';
  message = nextMessage;
  ui.heat.checked = false;
  refresh();
}

function select(position) {
  if (!editable()) return;
  if (!validFence(level, position)) {
    message = '여기에는 놓을 수 없어요. 빈 칸 세 개가 세로로 이어진 곳을 골라보세요.';
    refresh();
    return;
  }
  fence = position;
  prepare('펜스를 배치했어요. 다시 실행해 도착 인원을 비교하세요.');
}

function preview(position) {
  if (position?.x === pointer?.x && position?.y === pointer?.y) return;
  pointer = position;
  canPlace = Boolean(position && validFence(level, position));
  draw();
}

function mapPosition(event) {
  const bounds = canvas.getBoundingClientRect();
  return {
    x: Math.floor((event.clientX - bounds.left) / bounds.width * level.width),
    y: Math.floor((event.clientY - bounds.top) / bounds.height * level.height) - 1,
  };
}

canvas.addEventListener('pointermove', event => { if (editable() && event.pointerType === 'mouse') preview(mapPosition(event)); });
canvas.addEventListener('pointerleave', () => { if (editable()) preview(null); });
canvas.addEventListener('click', event => {
  select(mapPosition(event));
});
canvas.addEventListener('focus', () => { if (editable() && canvas.matches(':focus-visible')) preview(cursor); });
canvas.addEventListener('blur', () => { if (editable()) preview(null); });
canvas.addEventListener('keydown', event => {
  if (!editable()) return;
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault();
    select(cursor);
    return;
  }
  const offsets = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  if (!Object.hasOwn(offsets, event.key)) return;
  event.preventDefault();
  const [dx, dy] = offsets[event.key];
  cursor = { x: Math.min(level.width - 6, Math.max(3, cursor.x + dx)), y: Math.min(level.height - 4, Math.max(1, cursor.y + dy)) };
  preview(cursor);
});

ui.run.addEventListener('click', () => {
  if (phase === 'running') {
    cancelAnimationFrame(frameId);
    phase = 'paused';
    message = '일시정지 중이에요. 펜스를 옮기려면 이번 실행을 끝내거나 중단하세요.';
    refresh();
    return;
  }
  if (phase !== 'paused') {
    run = createRun(level, fence);
    elapsed = 0;
  }
  pointer = null;
  phase = 'running';
  lastFrame = undefined;
  message = '실행이 끝나면 펜스를 놓거나 옮길 수 있어요.';
  refresh();
  frameId = requestAnimationFrame(frame);
});
ui.reset.addEventListener('click', () => prepare(baseline === null ? '기본 배치를 실행해 어디에 사람이 몰리는지 보세요.' : '펜스 위치를 정한 뒤 다시 실행하세요.'));
ui.remove.addEventListener('click', () => {
  if (!editable()) return;
  fence = null;
  prepare('펜스를 회수했어요. 지도에서 새 위치를 선택하세요.');
});
ui.heat.addEventListener('change', () => {
  sync();
  if (phase !== 'running') draw();
});
prepare('기본 배치를 실행해 어디에 사람이 몰리는지 보세요.');
