const layout = JSON.parse(new URLSearchParams(location.search).get('layout'));
for (const id of ['outline', 'controls', 'close', 'menu']) {
  const rect = layout[id];
  Object.assign(document.getElementById(id).style, {
    left: rect.x + 'px', top: rect.y + 'px', width: rect.width + 'px', height: rect.height + 'px'
  });
}

let state = { status: 'ready', elapsedMs: 0 };
let menuOpen = false;
const toggle = document.getElementById('toggle');
const options = document.getElementById('options');
const close = document.getElementById('close');
const label = document.getElementById('label');
const symbol = document.getElementById('symbol');
const continueButton = document.getElementById('continue');
const newButton = document.getElementById('new-recording');

function clock(milliseconds) {
  const seconds = Math.floor(milliseconds / 1000);
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

function update() {
  const recording = state.status === 'recording';
  const paused = state.status === 'paused';
  const working = ['starting', 'working', 'saving'].includes(state.status);
  document.body.dataset.status = state.status;
  for (const button of [toggle, options, continueButton, newButton]) button.disabled = working;
  const action = recording ? 'Pause recording' : paused ? 'Resume recording' : 'Start recording';
  toggle.setAttribute('aria-label', action);
  toggle.title = action + (recording ? '' : ' (Enter)');
  symbol.textContent = recording ? 'Ⅱ' : '▶';
  if (state.status === 'starting') label.textContent = 'Starting…';
  else if (working) label.textContent = 'Saving…';
  else if (state.status === 'ready') label.textContent = 'Record';
  else label.textContent = `${paused ? 'Resume · ' : ''}${clock(state.elapsedMs + (recording ? Date.now() - state.segmentStarted : 0))}`;
  continueButton.textContent = state.status === 'ready' ? 'Start recording' : 'Continue recording';
  close.title = state.status === 'ready' ? 'Close frame (Esc)' : 'Save recording and close (Esc)';
  close.setAttribute('aria-label', state.status === 'ready' ? 'Close frame' : 'Save recording and close');
}

async function captureAction(action) {
  toggle.disabled = true;
  options.disabled = true;
  try {
    await window.framebox.frameMenu(false);
    state = await action();
  } catch (error) {
    toggle.title = error.message;
  } finally {
    update();
  }
}

window.framebox.on('capture-state', next => { state = next; update(); });
window.framebox.on('frame-menu', open => {
  menuOpen = open;
  document.getElementById('menu').hidden = !open;
  options.setAttribute('aria-expanded', String(open));
});
window.framebox.on('error', message => { label.textContent = 'Error'; toggle.title = message; });
toggle.onclick = () => captureAction(() => window.framebox.toggleCapture());
options.onclick = () => window.framebox.frameMenu(!menuOpen);
continueButton.onclick = () => captureAction(() => window.framebox.startCapture());
newButton.onclick = () => captureAction(() => window.framebox.newCapture());
close.onclick = () => window.framebox.dismissCapture();
addEventListener('keydown', event => {
  if (event.key === 'Escape') { event.preventDefault(); window.framebox.dismissCapture(); }
  if (event.key === 'Enter') {
    event.preventDefault();
    if (!event.repeat) captureAction(() => window.framebox.startCapture());
  }
});
setInterval(update, 200);
update();
