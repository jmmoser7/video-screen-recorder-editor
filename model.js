/* Shared, pure editing math. Times always refer to the original source. */
(function (root) {
  const MAX_SPEED = 60;
  const MIN_OUTPUT_DURATION = 1 / 30;
  const MAX_BUNCH_STRETCH = 16;
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  function cutsNormalized(cuts, start, end) {
    const result = [];
    for (const [a, b] of cuts.map(([a,b]) => [clamp(Math.min(a,b),start,end),clamp(Math.max(a,b),start,end)]).filter(([a,b]) => b-a > .001).sort((a,b)=>a[0]-b[0])) {
      const last = result.at(-1);
      if (last && a <= last[1]) last[1] = Math.max(last[1], b);
      else result.push([a,b]);
    }
    return result;
  }
  function retained(start,end,cuts) {
    const out = []; let cursor=start;
    for(const [a,b] of cutsNormalized(cuts,start,end)) { if(a-cursor>.001) out.push([cursor,a]); cursor=b; }
    if(end-cursor>.001) out.push([cursor,end]);
    return out;
  }
  function viewZoom(lo, hi, duration, anchor, factor) {
    const span=clamp((hi-lo)*factor,Math.min(.25,duration),duration);
    const ratio=(anchor-lo)/(hi-lo);
    const left=clamp(anchor-span*ratio,0,duration-span);
    return [left,left+span];
  }
  const LINEAR_CURVE = [1 / 3, 1 / 3, 2 / 3, 2 / 3];
  const EASE_CURVE = [.42, 0, .58, 1];
  function isLinearCurve(curve) {
    return Math.abs(curve[0] - curve[1]) < 1e-10 && Math.abs(curve[2] - curve[3]) < 1e-10;
  }
  function realtimeCurve(span, duration, speed = 1) {
    const slope = duration / (span * speed);
    const reach = Math.min(1 / 3, 1 / (3 * slope));
    return [reach, reach * slope, 1 - reach, 1 - reach * slope];
  }
  function refreshBunchCurve(bunch, speed = 1) {
    if (bunch.autoEase) {
      bunch.curve = realtimeCurve(bunch.end - bunch.start, bunch.duration, speed);
      return;
    }
    const slope = bunch.duration / ((bunch.end - bunch.start) * speed);
    for (let i = 0; i < 2; i++) {
      if (!bunch.snap?.[i]) continue;
      const reach = Math.min(i ? 1 - bunch.curve[2] : bunch.curve[0], 1, 1 / slope);
      bunch.curve[i * 2] = i ? 1 - reach : reach;
      bunch.curve[i * 2 + 1] = i ? 1 - reach * slope : reach * slope;
    }
  }
  function cubic(t, a, b) {
    return 3 * (1 - t) ** 2 * t * a + 3 * (1 - t) * t ** 2 * b + t ** 3;
  }
  // X is output time; Y is source progress. Inverting Y maps source to output.
  function curveValue(value, curve, inverse = false) {
    value = clamp(value, 0, 1);
    if (value === 0 || value === 1 || isLinearCurve(curve)) return value;
    const axis = inverse ? 1 : 0;
    let lo = 0, hi = 1;
    for (let i = 0; i < 36; i++) {
      const middle = (lo + hi) / 2;
      if (cubic(middle, curve[axis], curve[axis + 2]) < value) lo = middle;
      else hi = middle;
    }
    return cubic((lo + hi) / 2, curve[1 - axis], curve[3 - axis]);
  }
  function validateBunches(bunches = [], duration) {
    if (!Array.isArray(bunches) || bunches.length > 128) throw new Error('Invalid bunch ranges.');
    const sorted = bunches.map(bunch => {
      const {start, end, duration: output, curve} = bunch;
      if (![start, end, output].every(Number.isFinite) || start < 0 || end > duration + .001 || end - start < .05 - 1e-8 || output < (end - start) / MAX_SPEED - 1e-8 || output > (end - start) * MAX_BUNCH_STRETCH + 1e-8) {
        throw new Error(`Bunch duration must be between 1/${MAX_SPEED}× and ${MAX_BUNCH_STRETCH}× its source duration.`);
      }
      if (!Array.isArray(curve) || curve.length !== 4 || curve.some(v => !Number.isFinite(v) || v < 0 || v > 1)) {
        throw new Error('Bézier handles must stay inside the graph.');
      }
      return {start, end, duration: output, curve: [...curve]};
    }).sort((a, b) => a.start - b.start);
    if (sorted.some((bunch, i) => i && bunch.start < sorted[i - 1].end - 1e-8)) throw new Error('Bunch ranges cannot overlap.');
    return sorted;
  }
  function bunchTime(source, bunches = []) {
    let offset = 0;
    for (const bunch of bunches) {
      if (source <= bunch.start) break;
      const span = bunch.end - bunch.start;
      if (source < bunch.end) return bunch.start + offset + bunch.duration * curveValue((source - bunch.start) / span, bunch.curve, true);
      offset += bunch.duration - span;
    }
    return source + offset;
  }
  function bunchSource(output, bunches = []) {
    let offset = 0;
    for (const bunch of bunches) {
      const start = bunch.start + offset;
      if (output <= start) break;
      const span = bunch.end - bunch.start;
      if (output < start + bunch.duration) return bunch.start + span * curveValue((output - start) / bunch.duration, bunch.curve);
      offset += bunch.duration - span;
    }
    return output - offset;
  }
  function editedDuration(start, end, cuts, bunches = [], speed = 1) {
    return retained(start, end, cuts).reduce((sum, [a, b]) => sum + bunchTime(b, bunches) - bunchTime(a, bunches), 0) / speed;
  }
  // A single preview frame can span several cuts at high speed. Count only
  // retained time, carrying the remainder into the next visible interval.
  function previewMap(start, end, cuts, bunches, speed) {
    const ranges = retained(start, end, cuts).map(([a, b]) => [bunchTime(a, bunches), bunchTime(b, bunches)]);
    return elapsed => {
      let time = elapsed * speed;
      for (const [a, b] of ranges) {
        if (time < b - a) return a + time;
        time -= b - a;
      }
      return null;
    };
  }
  function retimePlan(start, end, cuts, bunches, speed = 1) {
    return retained(start, end, cuts).map(([a, b]) => {
      const points = [a, b];
      for (const bunch of bunches) {
        const steps = isLinearCurve(bunch.curve) ? 1 : 64;
        for (let i = 0; i <= steps; i++) {
          // Reuse the exact shared endpoint for adjacent sections.
          const source = i === steps ? bunch.end : bunch.start + (bunch.end - bunch.start) * cubic(i / steps, bunch.curve[1], bunch.curve[3]);
          if (source > a && source < b) points.push(source);
        }
      }
      const origin = bunchTime(a, bunches);
      const knots = [...new Set(points)].sort((x, y) => x - y).map(source => ({source: source - a, output: (bunchTime(source, bunches) - origin) / speed}));
      return {start: a, end: b, duration: knots.at(-1).output, knots};
    });
  }
  const api={MAX_SPEED,MAX_BUNCH_STRETCH,MIN_OUTPUT_DURATION,clamp,cutsNormalized,retained,viewZoom,LINEAR_CURVE,EASE_CURVE,isLinearCurve,realtimeCurve,refreshBunchCurve,curveValue,validateBunches,bunchTime,bunchSource,editedDuration,previewMap,retimePlan};
  if(typeof module!=='undefined') module.exports=api; else root.FrameboxMath=api;
})(globalThis);
