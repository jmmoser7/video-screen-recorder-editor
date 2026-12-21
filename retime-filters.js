const number = value => value.toFixed(10).replace(/\.?0+$/, '');

// FFmpeg skips audio samples above 2× per atempo filter. Chain smaller steps.
function tempoFilters(rate) {
  if (Math.abs(rate - 1) < 1e-9) return '';
  const stages = Math.ceil(Math.abs(Math.log2(rate)));
  // A later stage may receive only a few samples on a short, fast section.
  // Give each stage enough input for its window, then trim the result.
  return `apad=whole_dur=0.1,atempo=${number(rate ** (1 / stages))},`.repeat(stages);
}

// A tempo change in a running stretcher can bleed into the next section.
// Trim and pad at each section boundary, including when mixing curves and
// constant speeds. Intermediate knots belong to the same continuous curve.
function audioFilters({start, knots}, index, bunches) {
  const boundaries = new Set(bunches.flatMap(b => [b.start - start, b.end - start]));
  const filters = [], labels = [];
  let first = 0;
  for (let i = 1; i < knots.length; i++) {
    if (i < knots.length - 1 && !boundaries.has(knots[i].source)) continue;
    const a = knots[first], b = knots[i];
    const duration = b.output - a.output;
    const tempo = i === first + 1
      ? tempoFilters((b.source - a.source) / duration)
      : curvedTempoFilters(knots.slice(first, i + 1), `${index}_${i}`);
    const label = first === 0 && i === knots.length - 1 ? `[a${index}]` : `[part${index}_${i}]`;
    filters.push(`[0:a]atrim=start=${number(start + a.source)}:end=${number(start + b.source)},asetpts=PTS-STARTPTS,${tempo}apad=whole_dur=${number(duration)},atrim=duration=${number(duration)},asetpts=PTS-STARTPTS${label}`);
    labels.push(label);
    first = i;
  }
  if (labels.length > 1) filters.push(`${labels.join('')}concat=n=${labels.length}:v=0:a=1[a${index}]`);
  return filters;
}

// A balanced expression keeps long Bézier maps below FFmpeg's parser depth limit.
function timeExpression(knots, lo = 0, hi = knots.length - 1) {
  if (hi - lo === 1) {
    const a = knots[lo], b = knots[hi];
    return `${number(a.output)}+(T-${number(a.source)})*${number((b.output - a.output) / (b.source - a.source))}`;
  }
  const middle = Math.floor((lo + hi) / 2);
  return `if(lt(T,${number(knots[middle].source)}),${timeExpression(knots, lo, middle)},${timeExpression(knots, middle, hi)})`;
}

function curvedTempoFilters(knots, index) {
  const rates = knots.slice(1).map((knot, i) => {
    const previous = knots[i];
    return (knot.source - previous.source) / (knot.output - previous.output);
  });
  const stages = Math.max(1, Math.ceil(Math.max(...rates.map(rate => Math.abs(Math.log(rate) / Math.log(100))))));
  const chain = [];
  for (let stage = 0; stage < stages; stage++) {
    const name = `rubberband@range${index}stage${stage}`;
    let time = 0;
    const commands = rates.slice(1).map((rate, i) => {
      time += (knots[i + 1].source - knots[i].source) / rates[i] ** (stage / stages);
      return `${number(time)} ${name} tempo ${number(rate ** (1 / stages))}`;
    }).join(';');
    chain.push('asetnsamples=n=128');
    if (commands) chain.push(`asendcmd=c='${commands}'`);
    chain.push(`${name}=tempo=${number(rates[0] ** (1 / stages))}:window=short:smoothing=on`);
  }
  return chain.join(',') + ',';
}

function retimeFilters(plan, audio, bunches, speed) {
  const filters = [];
  for (const [i, range] of plan.entries()) {
    const timing = bunches.length
      ? `setpts=PTS-STARTPTS,setpts='(${timeExpression(range.knots)})/TB'`
      : `setpts=(PTS-STARTPTS)/${speed}`;
    filters.push(`[0:v]trim=start=${number(range.start)}:end=${number(range.end)},settb=AVTB,${timing}[v${i}]`);
    if (audio) filters.push(...audioFilters(range, i, bunches));
  }
  // Sampling on the output clock avoids duplicating the first frames and
  // discarding the last few seconds of source at high speeds.
  const sample = bunches.length > 0 || speed > 1;
  const inputs = plan.map((_, i) => `[v${i}]${audio ? `[a${i}]` : ''}`).join('');
  filters.push(`${inputs}concat=n=${plan.length}:v=1:a=${audio ? 1 : 0}${sample ? '[timed]' : '[v]'}${audio ? '[a]' : ''}`);
  if (sample) {
    // Concat rounds to microseconds. Subtract one tick so an exact frame
    // boundary rounded slightly up still lands on the correct frame.
    const fps = bunches.length ? 30 : "'max(30,source_fps)'";
    filters.push(`[timed]setpts=PTS-1,tpad=stop_mode=clone:stop_duration=${number(plan.at(-1).duration)},fps=${fps}:round=up[v]`);
  }
  return filters.join(';\n');
}

module.exports = {retimeFilters};
