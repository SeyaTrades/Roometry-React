// Pure rectilinear (axis-aligned) floor-plan geometry. All units are centimetres.
// A room is a list of "spaces"; each space is a simple polygon whose walls are
// horizontal or vertical. Polygons are kept clockwise on screen (y grows down),
// which makes "outward" the left-hand side of every wall.
const EPS = 0.01;
const MIN_EDGE = 40; // shortest wall piece
const MIN_SPAN = 60; // narrowest notch or corridor
const MIN_SPACE = 100; // smallest side of one space
const MAX_SPAN = 2000; // largest overall width or depth
const MIN_SHARED = 40; // wall two spaces must share to count as attached
const MIN_OPENING = 40;

const r2 = (n) => Math.round(n * 100) / 100;
const clampN = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const rectPoly = (x, y, w, d) => [
  [x, y],
  [x + w, y],
  [x + w, y + d],
  [x, y + d],
];
const twiceArea = (p) =>
  p.reduce((sum, [x1, y1], i) => {
    const [x2, y2] = p[(i + 1) % p.length];
    return sum + (x1 * y2 - x2 * y1);
  }, 0);
const polyArea = (p) => Math.abs(twiceArea(p)) / 2;
const orient = (p) => (twiceArea(p) < 0 ? p.slice().reverse() : p);
const bboxOf = (polys) => {
  const pts = polys.flat();
  const xs = pts.map((p) => p[0]),
    ys = pts.map((p) => p[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
};

// Drop repeated points and points that sit on a straight run.
function clean(poly) {
  const p = poly.map(([x, y]) => [r2(x), r2(y)]);
  let changed = true;
  while (changed && p.length >= 3) {
    changed = false;
    for (let i = 0; i < p.length; i++) {
      const a = p[(i + p.length - 1) % p.length],
        b = p[i],
        c = p[(i + 1) % p.length];
      const dup = Math.abs(b[0] - a[0]) < EPS && Math.abs(b[1] - a[1]) < EPS;
      const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
      if (dup || Math.abs(cross) < EPS) {
        p.splice(i, 1);
        changed = true;
        break;
      }
    }
  }
  return p;
}
const tidy = (poly) => orient(clean(poly));

const WALL_NAMES = { '0,-1': 'N', '1,0': 'E', '0,1': 'S', '-1,0': 'W' };
function edgesOf(poly) {
  return poly.map((a, i) => {
    const n = poly.length,
      b = poly[(i + 1) % n],
      before = poly[(i + n - 1) % n],
      after = poly[(i + 2) % n];
    const dx = b[0] - a[0],
      dy = b[1] - a[1];
    const turn = (p, q, r) => (q[0] - p[0]) * (r[1] - q[1]) - (q[1] - p[1]) * (r[0] - q[0]);
    const ux = Math.abs(dx) < EPS ? 0 : Math.sign(dx),
      uy = Math.abs(dy) < EPS ? 0 : Math.sign(dy);
    const h = uy === 0;
    return {
      i,
      a,
      b,
      ux,
      uy,
      nx: uy,
      ny: -ux,
      len: Math.abs(dx) + Math.abs(dy),
      startConvex: turn(before, a, b) > 0,
      endConvex: turn(a, b, after) > 0,
      dir: h ? 'h' : 'v',
      coord: h ? a[1] : a[0],
      lo: h ? Math.min(a[0], b[0]) : Math.min(a[1], b[1]),
      hi: h ? Math.max(a[0], b[0]) : Math.max(a[1], b[1]),
      wall: WALL_NAMES[uy + ',' + -ux] || 'N',
    };
  });
}
// Distance along an edge (from its start) of a coordinate measured on its axis.
const tOf = (e, pos) => (e.dir === 'h' ? (pos - e.a[0]) * e.ux : (pos - e.a[1]) * e.uy);
const posAt = (e, t) => (e.dir === 'h' ? e.a[0] + e.ux * t : e.a[1] + e.uy * t);

function pointInEdges([px, py], edges) {
  let inside = false;
  for (const e of edges) {
    if (e.dir === 'h') {
      if (Math.abs(py - e.coord) < EPS && px >= e.lo - EPS && px <= e.hi + EPS) return true;
    } else {
      if (Math.abs(px - e.coord) < EPS && py >= e.lo - EPS && py <= e.hi + EPS) return true;
      if (e.coord > px && py >= e.lo && py < e.hi) inside = !inside;
    }
  }
  return inside;
}
const pointInPoly = (pt, poly) => pointInEdges(pt, edgesOf(poly));
// True when the axis-aligned rectangle [x0,y0,x1,y1] lies fully inside the polygon.
function rectInEdges([x0, y0, x1, y1], edges) {
  if (!pointInEdges([(x0 + x1) / 2, (y0 + y1) / 2], edges)) return false;
  for (const e of edges) {
    if (e.dir === 'h') {
      if (e.coord > y0 + EPS && e.coord < y1 - EPS && Math.min(e.hi, x1) - Math.max(e.lo, x0) > EPS)
        return false;
    } else if (e.coord > x0 + EPS && e.coord < x1 - EPS && Math.min(e.hi, y1) - Math.max(e.lo, y0) > EPS)
      return false;
  }
  return true;
}
const rectInPoly = (rect, poly) => rectInEdges(rect, edgesOf(poly));
// The biggest axis-aligned rectangle inside a rectilinear polygon, as [x, y, w, d].
function largestRect(poly) {
  const xs = [...new Set(poly.map((p) => p[0]))].sort((a, b) => a - b);
  const ys = [...new Set(poly.map((p) => p[1]))].sort((a, b) => a - b);
  const edges = edgesOf(poly);
  let best = null;
  for (let i = 0; i < xs.length; i++)
    for (let j = i + 1; j < xs.length; j++)
      for (let k = 0; k < ys.length; k++)
        for (let l = k + 1; l < ys.length; l++) {
          const area = (xs[j] - xs[i]) * (ys[l] - ys[k]);
          if (best && area <= best.area) continue;
          if (rectInEdges([xs[i], ys[k], xs[j], ys[l]], edges))
            best = { area, r: [xs[i], ys[k], xs[j] - xs[i], ys[l] - ys[k]] };
        }
  return best ? best.r : null;
}
// Cut a rectilinear polygon into rectangles [x0,y0,x1,y1] (used to fill floors).
function polyToRects(poly) {
  const es = edgesOf(poly).filter((e) => e.dir === 'v');
  const ys = [...new Set(poly.map((p) => p[1]))].sort((a, b) => a - b);
  const rects = [];
  for (let k = 0; k + 1 < ys.length; k++) {
    const mid = (ys[k] + ys[k + 1]) / 2;
    const xs = es
      .filter((e) => e.lo <= mid && mid < e.hi)
      .map((e) => e.coord)
      .sort((a, b) => a - b);
    for (let j = 0; j + 1 < xs.length; j += 2) {
      const last = rects[rects.length - 1];
      if (last && Math.abs(last[1 + 2] - ys[k]) < EPS && last[0] === xs[j] && last[2] === xs[j + 1])
        last[3] = ys[k + 1];
      else rects.push([xs[j], ys[k], xs[j + 1], ys[k + 1]]);
    }
  }
  // Slabs that repeat the same x-span are merged above only when adjacent in order;
  // run a second pass for spans separated by other rectangles.
  const merged = [];
  for (const r of rects) {
    const same = merged.find((m) => m[0] === r[0] && m[2] === r[2] && Math.abs(m[3] - r[1]) < EPS);
    if (same) same[3] = r[3];
    else merged.push(r.slice());
  }
  return merged;
}
const rectsOverlap = (a, b) =>
  Math.min(a[2], b[2]) - Math.max(a[0], b[0]) > EPS &&
  Math.min(a[3], b[3]) - Math.max(a[1], b[1]) > EPS;
function polysOverlap(p, q) {
  const rq = polyToRects(q);
  return polyToRects(p).some((a) => rq.some((b) => rectsOverlap(a, b)));
}

// Why a single polygon is not allowed, or null when it is fine.
function polyProblem(poly) {
  if (poly.length < 4) return 'shape';
  const es = edgesOf(poly),
    n = es.length;
  for (const e of es) {
    if (e.len < MIN_EDGE - EPS) return 'short';
    if (e.ux !== 0 && e.uy !== 0) return 'diagonal';
  }
  const box = (e) => [Math.min(e.a[0], e.b[0]), Math.min(e.a[1], e.b[1]), Math.max(e.a[0], e.b[0]), Math.max(e.a[1], e.b[1])];
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      if (j === i + 1 || (i === 0 && j === n - 1)) continue;
      const A = es[i],
        B = es[j],
        a = box(A),
        b = box(B);
      if (a[0] <= b[2] + EPS && b[0] <= a[2] + EPS && a[1] <= b[3] + EPS && b[1] <= a[3] + EPS)
        return 'crossing';
      if (A.dir === B.dir && Math.min(A.hi, B.hi) - Math.max(A.lo, B.lo) > EPS && Math.abs(A.coord - B.coord) < MIN_SPAN - EPS)
        return 'narrow';
    }
  return null;
}
// Length of wall that two polygons share (they sit on opposite sides of it).
function sharedLength(p, q) {
  const eq = edgesOf(q);
  let total = 0;
  for (const a of edgesOf(p))
    for (const b of eq)
      if (a.dir === b.dir && Math.abs(a.coord - b.coord) < EPS && a.nx === -b.nx && a.ny === -b.ny)
        total += Math.max(0, Math.min(a.hi, b.hi) - Math.max(a.lo, b.lo));
  return total;
}
// Why a set of spaces is not allowed, or null when it is a valid floor plan.
function layoutProblem(polys) {
  if (!polys.length) return 'empty';
  for (const p of polys) {
    const bad = polyProblem(p);
    if (bad) return bad;
    const [x0, y0, x1, y1] = bboxOf([p]);
    if (x1 - x0 < MIN_SPACE - EPS || y1 - y0 < MIN_SPACE - EPS) return 'small';
  }
  const [x0, y0, x1, y1] = bboxOf(polys);
  if (x1 - x0 > MAX_SPAN + EPS || y1 - y0 > MAX_SPAN + EPS) return 'large';
  for (let i = 0; i < polys.length; i++)
    for (let j = i + 1; j < polys.length; j++) if (polysOverlap(polys[i], polys[j])) return 'overlap';
  const seen = new Set([0]),
    queue = [0];
  while (queue.length) {
    const i = queue.pop();
    polys.forEach((q, j) => {
      if (!seen.has(j) && sharedLength(polys[i], q) >= MIN_SHARED - EPS) {
        seen.add(j);
        queue.push(j);
      }
    });
  }
  return seen.size === polys.length ? null : 'detached';
}

// Move one section [t0,t1] of edge i by d (positive = outward), splitting the wall
// where needed so only that section moves. The neighbours stretch, staying straight.
function moveSection(poly, i, t0, t1, d) {
  const n = poly.length,
    a = poly[i],
    b = poly[(i + 1) % n];
  const len = Math.abs(b[0] - a[0]) + Math.abs(b[1] - a[1]);
  const ux = Math.sign(b[0] - a[0]),
    uy = Math.sign(b[1] - a[1]);
  const at = (t) => [a[0] + ux * t, a[1] + uy * t];
  const out = [],
    moves = [];
  const put = (p, moved) => {
    out.push(p);
    moves.push(moved);
  };
  let pendingB = false;
  for (let j = 0; j < n; j++) {
    put(poly[j].slice(), false);
    if (j === i) {
      // A stationary point stays on the old wall, a moved copy steps off it, so the
      // sides of the pushed section are perpendicular rather than diagonal.
      if (t0 > EPS) {
        put(at(t0), false);
        put(at(t0), true);
      } else moves[moves.length - 1] = true;
      if (t1 < len - EPS) {
        put(at(t1), true);
        put(at(t1), false);
      } else pendingB = true;
    } else if (j === (i + 1) % n && pendingB) {
      moves[moves.length - 1] = true;
      pendingB = false;
    }
  }
  if (pendingB) moves[0] = true;
  return out.map(([x, y], j) => (moves[j] ? [x + uy * d, y - ux * d] : [x, y]));
}

// ---------------------------------------------------------------------------
// Openings: doors, windows and doorless gaps stored as a point on a wall.
// { id, kind, dir:'h'|'v', x, y, w, h, sill, hinge:'start'|'end', swing:'in'|'out' }
const OPENING_DEFAULTS = {
  window: { w: 110, h: 120, sill: 90 },
  door: { w: 90, h: 210, sill: 0 },
  opening: { w: 120, h: 220, sill: 0 },
};
const lineOf = (o) => (o.dir === 'h' ? o.y : o.x);
const alongOf = (o) => (o.dir === 'h' ? o.x : o.y);
const withAlong = (o, along, line) =>
  o.dir === 'h' ? { ...o, x: r2(along), y: r2(line) } : { ...o, x: r2(line), y: r2(along) };
let openingSerial = 0;
const openingId = () => 'op_' + Date.now().toString(36) + '_' + (++openingSerial).toString(36);

function onEdge(o, e, slack = 1) {
  if (o.dir !== e.dir || Math.abs(lineOf(o) - e.coord) > slack) return false;
  return alongOf(o) - o.w / 2 >= e.lo - slack && alongOf(o) + o.w / 2 <= e.hi + slack;
}
function wallOf(polys, o) {
  for (let s = 0; s < polys.length; s++) {
    const e = edgesOf(polys[s]).find((x) => onEdge(o, x));
    if (e) return { s, e };
  }
  return null;
}
const clash = (o, others, margin = 2) =>
  others.some(
    (q) =>
      q.id !== o.id &&
      q.dir === o.dir &&
      Math.abs(lineOf(q) - lineOf(o)) <= 1 &&
      Math.min(alongOf(q) + q.w / 2, alongOf(o) + o.w / 2) -
        Math.max(alongOf(q) - q.w / 2, alongOf(o) - o.w / 2) >
        margin,
  );
// Slide an opening onto the closest wall that can hold it (shrinks it if needed).
function fitOpening(polys, o, maxDist = 150) {
  let best = null;
  polys.forEach((poly, s) =>
    edgesOf(poly).forEach((e) => {
      if (e.dir !== o.dir) return;
      const dist = Math.abs(e.coord - lineOf(o));
      if (dist > maxDist) return;
      const lo = Math.max(e.lo, alongOf(o) - o.w / 2),
        hi = Math.min(e.hi, alongOf(o) + o.w / 2);
      if (hi - lo < MIN_OPENING - EPS) return;
      const score = dist * 1000 - (hi - lo);
      if (!best || score < best.score) best = { score, e, lo, hi, s };
    }),
  );
  if (!best) return null;
  return { ...withAlong(o, (best.lo + best.hi) / 2, best.e.coord), w: r2(best.hi - best.lo) };
}
// Keep every opening on a real wall after the geometry changed; returns what was lost.
function reconcileOpenings(polys, openings) {
  const kept = [];
  let dropped = 0;
  for (const o of openings) {
    const fitted = wallOf(polys, o) ? o : fitOpening(polys, o);
    if (!fitted || clash(fitted, kept)) dropped++;
    else kept.push(fitted);
  }
  return { openings: kept, dropped };
}
// Closest wall to a point, as the opening fields that would place it there.
function nearestWall(polys, px, py, w) {
  let best = null;
  polys.forEach((poly, s) =>
    edgesOf(poly).forEach((e) => {
      const width = Math.min(w, e.len - 10);
      if (width < MIN_OPENING) return;
      const along = e.dir === 'h' ? px : py,
        line = e.dir === 'h' ? py : px;
      const dist = Math.hypot(along - clampN(along, e.lo, e.hi), line - e.coord);
      if (!best || dist < best.dist) best = { dist, s, e, width, along };
    }),
  );
  if (!best) return null;
  const { e, width } = best;
  const c = clampN(best.along, e.lo + width / 2, e.hi - width / 2);
  return { s: best.s, e, dir: e.dir, along: c, line: e.coord, w: width, dist: best.dist };
}
// The straight line across the floor through (px, py), wall to wall: dir 'v' runs north to
// south at x = px, 'h' west to east at y = py. Null when it would run along an existing wall.
function chordThrough(poly, px, py, dir) {
  const es = edgesOf(poly);
  const across = dir === 'v' ? 'h' : 'v';
  const pos = dir === 'v' ? px : py,
    at = dir === 'v' ? py : px;
  let lo = -Infinity,
    hi = Infinity;
  for (const e of es) {
    if (e.dir !== across || pos < e.lo - EPS || pos > e.hi + EPS) continue;
    if (e.coord <= at + EPS && e.coord > lo) lo = e.coord;
    if (e.coord >= at - EPS && e.coord < hi) hi = e.coord;
  }
  if (!isFinite(lo) || !isFinite(hi) || hi - lo < EPS) return null;
  if (es.some((e) => e.dir === dir && Math.abs(e.coord - pos) < EPS && Math.min(e.hi, hi) - Math.max(e.lo, lo) > EPS))
    return null;
  const mid = dir === 'v' ? [pos, (lo + hi) / 2] : [(lo + hi) / 2, pos];
  if (!pointInPoly(mid, poly)) return null;
  return {
    dir,
    line: pos,
    lo,
    hi,
    len: hi - lo,
    a: dir === 'v' ? [pos, lo] : [lo, pos],
    b: dir === 'v' ? [pos, hi] : [hi, pos],
  };
}
// Cut a polygon in two along a straight line between two points on its outline.
function splitPoly(poly, a, b) {
  const same = (p, q) => Math.abs(p[0] - q[0]) < EPS && Math.abs(p[1] - q[1]) < EPS;
  const insert = (pts, p) => {
    if (pts.some((q) => same(q, p))) return pts;
    for (let k = 0; k < pts.length; k++) {
      const q = pts[k],
        r = pts[(k + 1) % pts.length];
      const onH =
        Math.abs(q[1] - r[1]) < EPS && Math.abs(p[1] - q[1]) < EPS && p[0] >= Math.min(q[0], r[0]) - EPS && p[0] <= Math.max(q[0], r[0]) + EPS;
      const onV =
        Math.abs(q[0] - r[0]) < EPS && Math.abs(p[0] - q[0]) < EPS && p[1] >= Math.min(q[1], r[1]) - EPS && p[1] <= Math.max(q[1], r[1]) + EPS;
      if (onH || onV) return [...pts.slice(0, k + 1), p, ...pts.slice(k + 1)];
    }
    return null;
  };
  let pts = insert(poly.map((p) => [p[0], p[1]]), a);
  if (!pts) return null;
  pts = insert(pts, b);
  if (!pts) return null;
  const n = pts.length,
    ia = pts.findIndex((q) => same(q, a)),
    ib = pts.findIndex((q) => same(q, b));
  const walk = (from, to) => {
    const out = [];
    for (let k = from; ; k = (k + 1) % n) {
      out.push(pts[k]);
      if (k === to) break;
    }
    return out;
  };
  const one = tidy(walk(ia, ib)),
    two = tidy(walk(ib, ia));
  return one.length >= 4 && two.length >= 4 ? [one, two] : null;
}
// Closest free position for an opening along the wall it sits on.
function freeAlong(o, e, others, step = 5) {
  const lo = e.lo + o.w / 2,
    hi = e.hi - o.w / 2;
  if (hi < lo - EPS) return null;
  const base = clampN(alongOf(o), lo, hi);
  for (let k = 0; k <= (e.len / step) * 2; k++) {
    for (const sign of k ? [1, -1] : [1]) {
      const c = base + sign * k * step;
      if (c < lo - EPS || c > hi + EPS) continue;
      const cand = withAlong(o, c, e.coord);
      if (!clash(cand, others)) return cand;
    }
  }
  return null;
}
// A door on the wall that spaces i and j share, centred on the stretch they have in
// common (slid clear of anything already there). Null when they share too little wall.
function doorBetween(polys, i, j, openings, width = 90) {
  let best = null;
  for (const a of edgesOf(polys[i]))
    for (const b of edgesOf(polys[j])) {
      if (a.dir !== b.dir || Math.abs(a.coord - b.coord) > EPS || a.nx !== -b.nx || a.ny !== -b.ny) continue;
      const lo = Math.max(a.lo, b.lo),
        hi = Math.min(a.hi, b.hi);
      if (hi - lo < MIN_OPENING + 20) continue;
      if (!best || hi - lo > best.hi - best.lo) best = { dir: a.dir, coord: a.coord, lo, hi };
    }
  if (!best) return null;
  const w = Math.min(width, best.hi - best.lo - 20);
  const seed = withAlong(
    { id: openingId(), kind: 'door', dir: best.dir, w, h: 210, sill: 0, hinge: 'start', swing: 'in' },
    (best.lo + best.hi) / 2,
    best.coord,
  );
  return freeAlong(seed, { lo: best.lo, hi: best.hi, len: best.hi - best.lo, coord: best.coord }, openings);
}
// Which opening (if any) holds this point, with a bit of slack for fingers.
function openingAt(openings, x, y, slack = 6) {
  for (let i = openings.length - 1; i >= 0; i--) {
    const o = openings[i];
    const reach = o.kind === 'door' ? o.w : 0;
    const dx = o.dir === 'h' ? Math.abs(x - o.x) - o.w / 2 : Math.abs(x - o.x),
      dy = o.dir === 'v' ? Math.abs(y - o.y) - o.w / 2 : Math.abs(y - o.y);
    if (dx <= slack + (o.dir === 'v' ? reach : 0) && dy <= slack + (o.dir === 'h' ? reach : 0))
      return o;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Templates. Everything attaches along its straight top edge (y = 0).
const round5 = (n) => Math.round(n / 5) * 5;
function shapePoly(kind, w, d) {
  const W = round5(w),
    D = round5(d);
  const pts = {
    rect: [[0, 0], [W, 0], [W, D], [0, D]],
    l: [[0, 0], [W, 0], [W, round5(D * 0.45)], [round5(W * 0.55), round5(D * 0.45)], [round5(W * 0.55), D], [0, D]],
    u: [[0, 0], [W, 0], [W, D], [round5(W * 0.7), D], [round5(W * 0.7), round5(D * 0.5)], [round5(W * 0.3), round5(D * 0.5)], [round5(W * 0.3), D], [0, D]],
    t: [[0, 0], [W, 0], [W, round5(D * 0.4)], [round5(W * 0.7), round5(D * 0.4)], [round5(W * 0.7), D], [round5(W * 0.3), D], [round5(W * 0.3), round5(D * 0.4)], [0, round5(D * 0.4)]],
  };
  return pts[kind] || pts.rect;
}
// Build a space that hangs off edge ei of polygon `poly`, starting `offset` along it.
function attachSpace(poly, ei, kind, w, d, offset) {
  const e = edgesOf(poly)[ei];
  const ox = e.a[0] + e.ux * offset,
    oy = e.a[1] + e.uy * offset;
  const pts = shapePoly(kind, w, d).map(([lx, ly]) => [ox + e.ux * lx + e.nx * ly, oy + e.uy * lx + e.ny * ly]);
  return tidy(pts);
}
// Same overall shape at a new size for one polygon, anchored at its top-left corner.
function reshape(poly, kind) {
  const [x0, y0, x1, y1] = bboxOf([poly]);
  return tidy(shapePoly(kind, x1 - x0, y1 - y0).map(([x, y]) => [x + x0, y + y0]));
}
function scalePoly(poly, sx, sy) {
  return tidy(poly.map(([x, y]) => [Math.round(x * sx), Math.round(y * sy)]));
}
// First wall hit when looking from (x, y) towards dir ('left'|'right'|'up'|'down').
function rayToWall(polys, x, y, dir) {
  let best = null;
  const horiz = dir === 'left' || dir === 'right';
  for (const poly of polys)
    for (const e of edgesOf(poly)) {
      if (horiz !== (e.dir === 'v')) continue;
      const cross = horiz ? y : x,
        pos = horiz ? x : y;
      if (cross < e.lo + EPS || cross > e.hi - EPS) continue;
      const gap = dir === 'left' || dir === 'up' ? pos - e.coord : e.coord - pos;
      if (gap < -EPS) continue;
      if (best === null || gap < best.gap) best = { gap, at: e.coord };
    }
  return best;
}

module.exports = {
  EPS,
  MIN_EDGE,
  MIN_SPAN,
  MIN_SPACE,
  MAX_SPAN,
  MIN_SHARED,
  MIN_OPENING,
  OPENING_DEFAULTS,
  r2,
  clampN,
  rectPoly,
  twiceArea,
  polyArea,
  orient,
  clean,
  tidy,
  bboxOf,
  edgesOf,
  tOf,
  posAt,
  pointInPoly,
  pointInEdges,
  rectInPoly,
  largestRect,
  chordThrough,
  splitPoly,
  rectInEdges,
  polyToRects,
  rectsOverlap,
  polysOverlap,
  polyProblem,
  sharedLength,
  layoutProblem,
  moveSection,
  lineOf,
  alongOf,
  withAlong,
  openingId,
  onEdge,
  wallOf,
  clash,
  fitOpening,
  reconcileOpenings,
  nearestWall,
  freeAlong,
  doorBetween,
  openingAt,
  shapePoly,
  attachSpace,
  reshape,
  scalePoly,
  rayToWall,
};
