let bunchDraft = null;
let curveDrag = null;
const bunchDialog = $('#bunch-dialog');
const bunchGraph = $('#bunch-graph');
const bunchSpeed = $('#bunch-speed');
const bunchDuration = $('#bunch-duration');
bunchSpeed.min = String(1 / MAX_BUNCH_STRETCH);
bunchSpeed.max = String(MAX_SPEED);
const displaySeconds = seconds => String(Number(seconds.toFixed(seconds < 1 ? 6 : 4)));
const graphPoint = (x, y) => [40 + x * 280, 270 - y * 250];

function drawBunchGraph() {
  if (!bunchDraft) return;
  const curve = bunchDraft.curve;
  const slope = bunchDraft.duration / ((bunchDraft.end - bunchDraft.start) * edit.speed);
  const guideX = Math.min(1, 1 / slope), guideY = slope * guideX;
  const lower = graphPoint(guideX, guideY), upper = graphPoint(1 - guideX, 1 - guideY);
  $('#realtime-guides').setAttribute('d', `M40 270L${lower[0]} ${lower[1]} M320 20L${upper[0]} ${upper[1]}`);
  const a = graphPoint(curve[0], curve[1]), b = graphPoint(curve[2], curve[3]);
  $('#curve-path').setAttribute('d', `M40 270 C${a[0]} ${a[1]},${b[0]} ${b[1]},320 20`);
  $('#curve-guides').setAttribute('d', `M40 270L${a[0]} ${a[1]} M320 20L${b[0]} ${b[1]}`);
  for (let i = 0; i < 2; i++) {
    const point = i ? b : a;
    $(`#curve-handle-${i}`).setAttribute('cx', point[0]);
    $(`#curve-handle-${i}`).setAttribute('cy', point[1]);
    $(`#curve-handle-${i}`).classList.toggle('snapped', !!bunchDraft.snap?.[i]);
  }
  $('#curve-linear').setAttribute('aria-pressed', !bunchDraft.autoEase && curve.every((value, i) => Math.abs(value - LINEAR_CURVE[i]) < .001));
  $('#curve-ease').setAttribute('aria-pressed', !!bunchDraft.autoEase);
  const rate = (bunchDraft.end - bunchDraft.start) / bunchDraft.duration * edit.speed;
  $('#bunch-rate').textContent = `${Number(rate.toFixed(3))}× average${edit.speed === 1 ? '' : ' overall'}`;
}

function openBunchMapper(index) {
  if (!edit || saving) return;
  player.pause();
  bunchDraft = {...structuredClone(edit.bunches[index]), index};
  const span = bunchDraft.end - bunchDraft.start;
  bunchDuration.min = displaySeconds(span / MAX_SPEED);
  bunchDuration.max = displaySeconds(span * MAX_BUNCH_STRETCH);
  bunchDuration.value = displaySeconds(bunchDraft.duration);
  bunchSpeed.value = String(Number((span / bunchDraft.duration).toFixed(4)));
  $('#bunch-source-duration').textContent = `${span.toFixed(2)} s source`;
  drawBunchGraph();
  bunchDialog.showModal();
  bunchSpeed.select();
}

function moveCurveHandle(index, x, y, release = false) {
  if (!bunchDraft) return;
  const curve = bunchDraft.curve;
  x = clamp(x, 0, 1); y = clamp(y, 0, 1);
  const slope = bunchDraft.duration / ((bunchDraft.end - bunchDraft.start) * edit.speed);
  const dx = 280 * Math.min(1, 1 / slope), dy = 250 * Math.min(slope, 1);
  const px = (index ? 1 - x : x) * 280, py = (index ? 1 - y : y) * 250;
  const position = clamp((px * dx + py * dy) / (dx * dx + dy * dy), 0, 1);
  const snapped = !release && Math.hypot(px - position * dx, py - position * dy) <= 10;
  bunchDraft.autoEase = false;
  bunchDraft.snap ??= [false, false];
  bunchDraft.snap[index] = snapped;
  curve[index * 2] = snapped ? (index ? 1 - position * dx / 280 : position * dx / 280) : x;
  curve[index * 2 + 1] = snapped ? (index ? 1 - position * dy / 250 : position * dy / 250) : y;
  drawBunchGraph();
}

for (let i = 0; i < 2; i++) {
  const handle = $(`#curve-handle-${i}`);
  handle.addEventListener('pointerdown', event => {
    event.preventDefault();
    curveDrag = i;
    handle.setPointerCapture(event.pointerId);
  });
  handle.addEventListener('pointermove', event => {
    if (curveDrag !== i) return;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(bunchGraph.getScreenCTM().inverse());
    moveCurveHandle(i, (point.x - 40) / 280, (270 - point.y) / 250, event.altKey);
  });
  handle.addEventListener('pointerup', () => { curveDrag = null; });
  handle.addEventListener('pointercancel', () => { curveDrag = null; });
  handle.addEventListener('keydown', event => {
    if (!bunchDraft || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    const step = event.shiftKey ? .1 : .02;
    const x = bunchDraft.curve[i * 2] + (event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0);
    const y = bunchDraft.curve[i * 2 + 1] + (event.key === 'ArrowDown' ? -step : event.key === 'ArrowUp' ? step : 0);
    moveCurveHandle(i, x, y, event.altKey);
  });
}
function setLinearSpeed() {
  bunchDraft.curve = [...LINEAR_CURVE];
  bunchDraft.autoEase = false;
  bunchDraft.snap = [false, false];
  drawBunchGraph();
}
$('#curve-linear').onclick = setLinearSpeed;
$('#curve-ease').onclick = () => { bunchDraft.autoEase = true; bunchDraft.snap = [true, true]; window.FrameboxMath.refreshBunchCurve(bunchDraft, edit.speed); drawBunchGraph(); };
bunchSpeed.oninput = () => {
  if (!bunchSpeed.validity.valid) return;
  bunchDraft.duration = (bunchDraft.end - bunchDraft.start) / bunchSpeed.valueAsNumber;
  bunchDuration.value = displaySeconds(bunchDraft.duration);
  setLinearSpeed();
};
bunchDuration.oninput = () => {
  if (!bunchDuration.validity.valid) return;
  const span = bunchDraft.end - bunchDraft.start;
  bunchDraft.duration = clamp(bunchDuration.valueAsNumber, span / MAX_SPEED, span * MAX_BUNCH_STRETCH);
  bunchSpeed.value = String(Number((span / bunchDraft.duration).toFixed(4)));
  window.FrameboxMath.refreshBunchCurve(bunchDraft, edit.speed);
  drawBunchGraph();
};
$('#bunch-close').onclick = $('#bunch-cancel').onclick = () => bunchDialog.close();
bunchDialog.addEventListener('close', () => { bunchDraft = null; curveDrag = null; });
bunchDialog.addEventListener('keydown', event => {
  if (event.key === 'Enter' && event.target.matches('input')) $('#bunch-apply').click();
});
$('#bunch-apply').onclick = () => {
  if (!bunchDraft || !bunchSpeed.reportValidity() || !bunchDuration.reportValidity()) return;
  snapshot();
  const {index, ...updated} = bunchDraft;
  // Keep the exact source span / speed even when the display rounds it.
  edit.bunches[index] = updated;
  bunchDialog.close();
  updateEdit();
};
$('#bunch-remove').onclick = () => {
  if (!bunchDraft) return;
  snapshot();
  edit.bunches.splice(bunchDraft.index, 1);
  bunchDialog.close();
  updateEdit();
};
