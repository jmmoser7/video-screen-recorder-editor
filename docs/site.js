'use strict';

const sample = document.querySelector('#sample');
const transport = document.querySelector('.transport');
const play = transport.querySelector('button');
const seek = transport.querySelector('input');
const speed = transport.querySelector('select');
const lessMotion = matchMedia('(prefers-reduced-motion: reduce)');

function playSilently(video) {
  video.muted = true;
  video.play().catch(() => { /* Native controls and posters remain available. */ });
}

function displayPlayback() {
  play.classList.toggle('playing', !sample.paused);
  play.setAttribute('aria-label', sample.paused ? 'Play sample' : 'Pause sample');
}

let animation;
function refreshPosition() {
  seek.value = sample.currentTime;
  const percent = 100 * sample.currentTime / Number(seek.max);
  seek.parentElement.style.setProperty('--progress', percent + '%');
  seek.setAttribute('aria-valuetext', sample.currentTime.toFixed(1) + ' seconds');
  if (!sample.paused) animation = requestAnimationFrame(refreshPosition);
}

if (sample.canPlayType('video/mp4')) {
  transport.hidden = false;
  sample.addEventListener('loadedmetadata', () => { seek.max = sample.duration; });
  sample.addEventListener('error', () => { transport.hidden = true; });
  sample.addEventListener('play', () => {
    displayPlayback();
    cancelAnimationFrame(animation);
    refreshPosition();
  });
  sample.addEventListener('pause', () => {
    displayPlayback();
    cancelAnimationFrame(animation);
  });
  play.addEventListener('click', () => sample.paused ? playSilently(sample) : sample.pause());
  seek.addEventListener('input', () => {
    sample.currentTime = Number(seek.value);
    if (sample.paused) refreshPosition();
  });
  speed.addEventListener('change', () => {
    sample.playbackRate = Number(speed.value);
    if (sample.paused) playSilently(sample);
  });
}

const deck = document.querySelector('.deck');
const controls = document.querySelector('.arrows');
const caption = document.querySelector('.caption');
const slides = Array.from(deck.children);
const demo = deck.querySelector('video');
let current = 0;
let inView = false;
let pausedByVisitor = false;
let startPoint;
let swiped = false;

function show(index) {
  current = (index + slides.length) % slides.length;
  slides.forEach((slide, i) => {
    const active = i === current;
    slide.className = active ? 'center' : 'side ' + ((i + 1) % slides.length === current ? 'left' : 'right');
    slide.firstElementChild.inert = !active;
    slide.setAttribute('aria-hidden', String(!active));
  });
  caption.textContent = slides[current].dataset.title;
  if (current !== 0) demo.pause();
  else if (inView && !pausedByVisitor && !lessMotion.matches) playSilently(demo);
}

controls.hidden = false;
deck.classList.add('ready');
show(0);
controls.querySelectorAll('button').forEach(button => {
  button.addEventListener('click', () => show(current + Number(button.dataset.step)));
});
deck.addEventListener('keydown', event => {
  if (event.target === demo) return;
  if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
    event.preventDefault();
    deck.focus({ preventScroll: true });
    show(current + (event.key === 'ArrowRight' ? 1 : -1));
  }
});
deck.addEventListener('pointerdown', event => {
  startPoint = event.clientX;
  swiped = false;
});
deck.addEventListener('pointercancel', () => { startPoint = undefined; });
deck.addEventListener('pointerup', event => {
  const delta = event.clientX - startPoint;
  startPoint = undefined;
  if (event.pointerType === 'touch' && Math.abs(delta) > 55) {
    swiped = true;
    show(current + (delta < 0 ? 1 : -1));
  }
});
deck.addEventListener('click', event => {
  if (swiped) { event.preventDefault(); return; }
  const target = event.target.closest('.side');
  if (target) show(slides.indexOf(target));
});
demo.addEventListener('pause', () => {
  if (inView && current === 0) pausedByVisitor = true;
});
demo.addEventListener('play', () => { pausedByVisitor = false; });

if ('IntersectionObserver' in window) {
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (entry.target === deck) {
        inView = entry.isIntersecting;
        if (!inView && !document.fullscreenElement) demo.pause();
        else if (inView && !lessMotion.matches && current === 0 && !pausedByVisitor) playSilently(demo);
      } else if (entry.isIntersecting) {
        if (!lessMotion.matches && sample.currentTime === 0) playSilently(sample);
        observer.unobserve(sample);
      }
    }
  }, { threshold: 0.35 });
  observer.observe(deck);
  if (!transport.hidden) observer.observe(sample);
}
lessMotion.addEventListener('change', () => {
  if (lessMotion.matches) { sample.pause(); demo.pause(); }
});

// Both download links work independently of GitHub's rate-limited metadata API.
if (location.protocol === 'https:') {
  fetch('https://api.github.com/repos/jmmoser7/video-screen-recorder-editor/releases/latest')
    .then(response => response.ok ? response.json() : null)
    .then(release => {
      if (/^v\d+\.\d+\.\d+$/.test(release?.tag_name)) {
        document.querySelector('#build').textContent = 'Stable · ' + release.tag_name;
      }
    })
    .catch(() => {});
}
