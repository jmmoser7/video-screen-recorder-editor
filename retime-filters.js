const number = value => Number(value.toFixed(10)).toString();

// A balanced expression keeps long Bézier maps below FFmpeg's parser depth limit.
function timeExpression(knots, lo = 0, hi = knots.length - 1) {
  if (hi - lo === 1) {
    const a = knots[lo], b = knots[hi];
    return `${number(a.output)}+(T-${number(a.source)})*${number((b.output - a.output) / (b.source - a.source))}`;
  }
  const middle = Math.floor((lo + hi) / 2);
  return `if(lt(T,${number(knots[middle].source)}),${timeExpression(knots, lo, middle)},${timeExpression(knots, middle, hi)})`;
}

function audioFilters(range, index) {
  const rates = range.knots.slice(1).map((knot, i) => {
    const previous = range.knots[i];
    return (knot.source - previous.source) / (knot.output - previous.output);
  });
  const stages = Math.max(1, Math.ceil(Math.max(...rates.map(rate => Math.abs(Math.log(rate) / Math.log(100))))));
  const chain = [];
  for (let stage = 0; stage < stages; stage++) {
    const name = `rubberband@range${index}stage${stage}`;
    let time = 0;
    const commands = rates.slice(1).map((rate, i) => {
      time += (range.knots[i + 1].source - range.knots[i].source) / rates[i] ** (stage / stages);
      return `${number(time)} ${name} tempo ${number(rate ** (1 / stages))}`;
    }).join(';');
    chain.push('asetnsamples=n=128');
    if (commands) chain.push(`asendcmd=c='${commands}'`);
    chain.push(`${name}=tempo=${number(rates[0] ** (1 / stages))}:window=short:smoothing=on`);
  }
  return `atrim=start=${number(range.start)}:end=${number(range.end)},asetpts=PTS-STARTPTS,${chain.join(',')},apad,atrim=duration=${number(range.duration)},asetpts=PTS-STARTPTS`;
}

function retimeFilters(plan, audio) {
  const filters = [];
  for (const [i, range] of plan.entries()) {
    filters.push(`[0:v]trim=start=${number(range.start)}:end=${number(range.end)},setpts=PTS-STARTPTS,setpts='(${timeExpression(range.knots)})/TB',tpad=stop_mode=clone:stop_duration=${number(range.duration)},fps=30,trim=duration=${number(range.duration)},setpts=PTS-STARTPTS[v${i}]`);
    if (audio) filters.push(`[0:a]${audioFilters(range, i)}[a${i}]`);
  }
  filters.push(plan.map((_, i) => `[v${i}]${audio ? `[a${i}]` : ''}`).join('') + `concat=n=${plan.length}:v=1:a=${audio ? 1 : 0}[v]${audio ? '[a]' : ''}`);
  return filters.join(';\n');
}

module.exports = {retimeFilters};
