const catalog = require('./catalog.json');
const geo = require('./geometry');
const { items, studios, lookbooks } = catalog;
const itemMap = new Map(items.map((item) => [item.id, item]));
const byId = (id) => itemMap.get(id);
const studioOf = (room) => studios.find((studio) => studio.id === room.studioId) || studios[0];
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
const peso = (n) => '₱' + Math.round(n).toLocaleString('en-US');
const ratio = (unit) => (unit === 'imperial' ? 2.54 : 1);
const snap = (value, p) => {
  const step = p.snapOn ? (p.unit === 'imperial' ? 5.08 : 5) : 1;
  return Math.round(value / step) * step;
};
function gap(value, unit) {
  if (unit === 'metric')
    return Math.abs(value) < 100 ? Math.round(value) + ' cm' : (value / 100).toFixed(2) + ' m';
  const inches = Math.round(value / 2.54);
  if (Math.abs(inches) < 12) return inches + '"';
  const rest = Math.abs(inches) % 12;
  return Math.trunc(inches / 12) + "'" + (rest ? ' ' + rest + '"' : '');
}
function itemSize(i, u) {
  return (
    [i.wCm, i.dCm, i.hCm]
      .map((n) => Math.round(n / ratio(u)) + (u === 'imperial' ? '"' : ''))
      .join(' × ') + (u === 'metric' ? ' cm' : '')
  );
}
let serial = 0;
const uid = (prefix) => prefix + '_' + Date.now().toString(36) + '_' + (++serial).toString(36);

// ---------------------------------------------------------------------------
// Floor plan. A room without `spaces` is the plain rectangle roomW × roomD, with the
// windows its studio type has always had. Editing the plan stores `spaces` (one
// polygon each) and `openings` on the room; roomW/roomD always hold the overall size.
function defaultOpenings(kind, W, D) {
  const at = (id, x, w, sill, h) => ({
    id,
    kind: 'window',
    dir: 'h',
    x: Math.round(x),
    y: 0,
    w: Math.round(w),
    h,
    sill,
    hinge: 'start',
    swing: 'in',
  });
  if (kind === 'living') return [at('win_main', W * 0.77, W * 0.23, 100, 120)];
  if (kind === 'dining') return [at('win_main', W * 0.5, W * 0.29, 100, 125)];
  if (kind === 'bedroom') return [at('win_main', W * 0.22, W * 0.21, 105, 115)];
  return [];
}
const layouts = new WeakMap();
function layoutOf(room) {
  let c = layouts.get(room);
  if (c) return c;
  const spaces =
    room.spaces && room.spaces.length
      ? room.spaces
      : [{ id: 'main', name: 'Main Room', poly: geo.rectPoly(0, 0, room.roomW, room.roomD) }];
  const polys = spaces.map((s) => s.poly);
  c = {
    spaces,
    polys,
    plain: polys.length === 1 && polys[0].length === 4,
    openings: room.openings || defaultOpenings(studioOf(room).kind, room.roomW, room.roomD),
    edges: polys.map(geo.edgesOf),
    rects: polys.map(geo.polyToRects),
  };
  layouts.set(room, c);
  return c;
}
const floorArea = (room) => layoutOf(room).polys.reduce((sum, p) => sum + geo.polyArea(p), 0);
// Pieces of wall to draw. A wall two spaces share is drawn once (by the earlier space);
// `locked` spans are shared with any other space and cannot be dragged.
const pieceCache = new WeakMap();
function wallPieces(room) {
  const lay = layoutOf(room);
  const hit = pieceCache.get(lay);
  if (hit) return hit;
  const meets = (e, f) =>
    f.dir === e.dir && Math.abs(f.coord - e.coord) < geo.EPS && f.nx === -e.nx && f.ny === -e.ny;
  const cut = (spans, f) =>
    spans.flatMap(([a, b]) => {
      const lo = Math.max(a, f.lo),
        hi = Math.min(b, f.hi);
      if (hi - lo <= geo.EPS) return [[a, b]];
      const rest = [];
      if (lo - a > geo.EPS) rest.push([a, lo]);
      if (b - hi > geo.EPS) rest.push([hi, b]);
      return rest;
    });
  // A corner that sits on another space's wall (where an attached space meets the room)
  // is not an outside corner, so the wall stops there instead of poking into the room.
  const onOther = (s, x, y) =>
    lay.edges.some(
      (others, q) =>
        q !== s &&
        others.some((f) =>
          f.dir === 'h'
            ? Math.abs(y - f.coord) < geo.EPS && x >= f.lo - geo.EPS && x <= f.hi + geo.EPS
            : Math.abs(x - f.coord) < geo.EPS && y >= f.lo - geo.EPS && y <= f.hi + geo.EPS,
        ),
    );
  const out = [];
  lay.edges.forEach((es, s) =>
    es.forEach((e) => {
      let spans = [[e.lo, e.hi]];
      for (let q = 0; q < s; q++) for (const f of lay.edges[q]) if (meets(e, f)) spans = cut(spans, f);
      let open = [[e.lo, e.hi]];
      lay.edges.forEach((others, q) => {
        if (q !== s) for (const f of others) if (meets(e, f)) open = cut(open, f);
      });
      const startAtLo = (e.dir === 'h' ? e.ux : e.uy) > 0;
      const corner = (at) => (e.dir === 'h' ? onOther(s, at, e.coord) : onOther(s, e.coord, at));
      const capLo = (startAtLo ? e.startConvex : e.endConvex) && !corner(e.lo),
        capHi = (startAtLo ? e.endConvex : e.startConvex) && !corner(e.hi);
      for (const [lo, hi] of spans)
        out.push({ s, e, lo, hi, open, capLo: capLo && lo <= e.lo + geo.EPS, capHi: capHi && hi >= e.hi - geo.EPS });
    }),
  );
  pieceCache.set(lay, out);
  return out;
}
// Is this point of a wall free to drag (not shared with another space)?
const wallIsFree = (piece, pos) => piece.open.some(([a, b]) => pos >= a - geo.EPS && pos <= b + geo.EPS);
function rectInFloor(room, rect) {
  const lay = layoutOf(room);
  if (lay.plain)
    return (
      rect[0] >= -geo.EPS &&
      rect[1] >= -geo.EPS &&
      rect[2] <= room.roomW + geo.EPS &&
      rect[3] <= room.roomD + geo.EPS
    );
  return lay.edges.some((edges) => geo.rectInEdges(rect, edges));
}
function roomSize(r, u) {
  const area = floorArea(r);
  if (u === 'metric')
    return (
      (r.roomW / 100).toFixed(1) +
      ' × ' +
      (r.roomD / 100).toFixed(1) +
      ' m (' +
      (area / 10000).toFixed(1) +
      ' m²)'
    );
  return gap(r.roomW, u) + ' × ' + gap(r.roomD, u) + ' (' + Math.round(area / 929.0304) + ' sq ft)';
}
function newRoom(studio = studios[0], title = 'Untitled Room', userId = 'guest') {
  return {
    id: uid('draft'),
    studioId: studio.id,
    title,
    userId,
    roomW: studio.roomW,
    roomD: studio.roomD,
    ceilH: studio.ceilH,
    budgetCap: null,
    cloneFrom: null,
    isPublic: false,
    stickers: [],
  };
}
const defaults = { unit: 'metric', snapOn: true, showGrid: true, switchRule: 'ask' };
// Pieces turn to any whole degree. The floor sees the box around a turned piece.
const turnOf = (s) => (((Math.round(s.rotDeg || 0) % 360) + 360) % 360);
const square = (s) => turnOf(s) % 90 === 0;
function footprint(s, i = byId(s.itemId)) {
  const a = turnOf(s);
  if (a % 180 === 0) return [i.wCm, i.dCm];
  if (a % 90 === 0) return [i.dCm, i.wCm];
  const r = (a * Math.PI) / 180,
    c = Math.abs(Math.cos(r)),
    n = Math.abs(Math.sin(r));
  return [i.wCm * c + i.dCm * n, i.wCm * n + i.dCm * c];
}
// The four corners of a piece as it stands, turned about its centre.
function cornersOf(s, i = byId(s.itemId)) {
  const r = (turnOf(s) * Math.PI) / 180,
    c = Math.cos(r),
    n = Math.sin(r),
    hw = i.wCm / 2,
    hd = i.dCm / 2;
  return [
    [-hw, -hd],
    [hw, -hd],
    [hw, hd],
    [-hw, hd],
  ].map(([x, y]) => [s.xCm + x * c - y * n, s.yCm + x * n + y * c]);
}
// Do two turned rectangles overlap by more than a sliver? (separating axis test)
function cornersOverlap(A, B) {
  for (const P of [A, B])
    for (let k = 0; k < 2; k++) {
      let ax = P[k + 1][0] - P[k][0],
        ay = P[k + 1][1] - P[k][1];
      const len = Math.hypot(ax, ay) || 1;
      ax /= len;
      ay /= len;
      const a = A.map(([x, y]) => x * ax + y * ay),
        b = B.map(([x, y]) => x * ax + y * ay);
      if (Math.min(Math.max(...a), Math.max(...b)) - Math.max(Math.min(...a), Math.min(...b)) <= 0.5)
        return false;
    }
  return true;
}
// Is a point well inside a convex corner loop?
function insideCorners([px, py], P) {
  let sign = 0;
  for (let k = 0; k < P.length; k++) {
    const [x0, y0] = P[k],
      [x1, y1] = P[(k + 1) % P.length];
    const cross = (x1 - x0) * (py - y0) - (y1 - y0) * (px - x0);
    if (Math.abs(cross) < 1) return false;
    if (sign && Math.sign(cross) !== sign) return false;
    sign = Math.sign(cross);
  }
  return true;
}
// Does a piece, turned however it is, stand on the floor?
function pieceInFloor(room, s) {
  const r = rectOf(s);
  if (rectInFloor(room, r)) return true;
  const lay = layoutOf(room);
  if (square(s) || lay.plain) return false;
  const pts = cornersOf(s);
  return lay.edges.some(
    (edges) =>
      pts.every((p) => geo.pointInEdges(p, edges)) &&
      !edges.some((e) =>
        (e.dir === 'h'
          ? [
              [e.lo, e.coord],
              [e.hi, e.coord],
            ]
          : [
              [e.coord, e.lo],
              [e.coord, e.hi],
            ]
        ).some((v) => insideCorners(v, pts)),
      ),
  );
}
const rectOf = (s) => {
  const [w, d] = footprint(s);
  return [s.xCm - w / 2, s.yCm - d / 2, s.xCm + w / 2, s.yCm + d / 2];
};
const topOf = (s) => s.elevCm + byId(s.itemId).hCm;

// Closest spot inside the floor for something that no longer fits.
function fitInFloor(room, s) {
  const [w, d] = footprint(s);
  const ok = (x, y) => rectInFloor(room, [x - w / 2, y - d / 2, x + w / 2, y + d / 2]);
  if (ok(s.xCm, s.yCm)) return s;
  const step = 5,
    maxR = Math.max(room.roomW, room.roomD);
  for (let r = step; r <= maxR; r += step) {
    let best = null;
    for (let k = -r; k <= r; k += step)
      for (const [dx, dy] of [
        [k, -r],
        [k, r],
        [-r, k],
        [r, k],
      ]) {
        if (!ok(s.xCm + dx, s.yCm + dy)) continue;
        const dist = dx * dx + dy * dy;
        if (!best || dist < best.dist) best = { dist, x: s.xCm + dx, y: s.yCm + dy };
      }
    if (best) return { ...s, xCm: best.x, yCm: best.y };
  }
  return s;
}
// Keep a piece inside the overall bounds of the plan.
function clampBox(s, room) {
  const i = byId(s.itemId);
  const [w, d] = footprint(s, i);
  return {
    ...s,
    xCm: w >= room.roomW ? room.roomW / 2 : clamp(s.xCm, w / 2, room.roomW - w / 2),
    yCm: d >= room.roomD ? room.roomD / 2 : clamp(s.yCm, d / 2, room.roomD - d / 2),
    elevCm: clamp(s.elevCm, 0, Math.max(0, room.ceilH - i.hCm)),
  };
}
// ...and, in an irregular plan, on the floor.
function constrain(s, room) {
  const out = clampBox(s, room);
  return layoutOf(room).plain ? out : fitInFloor(room, out);
}

// ---------------------------------------------------------------------------
// Stacking and collisions.
const FLOOR_ONLY = new Set(['Sofas', 'Chairs', 'Beds']); // never carried on something else
const FLAT_TOP = new Set(['Tables', 'Storage', 'Kitchen']); // can carry other pieces
const hasTop = (i) => i.zone === 'floor' && FLAT_TOP.has(i.cat);
const tucks = (a, b) =>
  (a.cat === 'Chairs' && b.cat === 'Tables') || (a.cat === 'Tables' && b.cat === 'Chairs');
const overlapArea = (a, b) => {
  const w = Math.min(a[2], b[2]) - Math.max(a[0], b[0]),
    h = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
  return w > 0.5 && h > 0.5 ? w * h : 0;
};
// Floor area two pieces share (none when turned pieces only look close).
const shared = (s, o) => {
  const a = overlapArea(rectOf(s), rectOf(o));
  return a && (square(s) && square(o) ? true : cornersOverlap(cornersOf(s), cornersOf(o))) ? a : 0;
};
const MIN_SUPPORT = 0.6; // share of a piece that must sit on what carries it

function placement(room, s, others, fixed = false) {
  const i = byId(s.itemId),
    r = rectOf(s);
  if (!pieceInFloor(room, s)) return { ok: false, reason: 'outside' };
  if (i.zone === 'rug') return { ok: true, elev: s.elevCm, onId: null };
  const area = (r[2] - r[0]) * (r[3] - r[1]);
  const hits = others
    .map((o) => ({ o, oi: byId(o.itemId), a: shared(s, o) }))
    .filter((h) => h.a > 0 && h.oi.zone !== 'rug');
  let elev = s.elevCm,
    onId = fixed ? s.onId || null : null;
  if (!fixed && i.zone === 'floor' && !FLOOR_ONLY.has(i.cat)) {
    let best = null;
    for (const h of hits)
      if (hasTop(h.oi) && h.a >= MIN_SUPPORT * area) {
        const t = topOf(h.o);
        if (!best || t > best.t) best = { t, id: h.o.id };
      }
    if (best) {
      elev = best.t;
      onId = best.id;
    }
  }
  const free = (e) =>
    hits.every(
      (h) =>
        h.o.id === onId ||
        tucks(i, h.oi) ||
        Math.min(e + i.hCm, topOf(h.o)) - Math.max(e, h.o.elevCm) <= 0.5,
    );
  if (!free(elev)) {
    if (i.zone === 'floor') return { ok: false, reason: 'collision' };
    // Wall and ceiling pieces slide up or down to sit above or below what they touch.
    const options = [elev];
    for (const h of hits) options.push(topOf(h.o), h.o.elevCm - i.hCm);
    options.sort((a, b) => Math.abs(a - elev) - Math.abs(b - elev));
    const found = options.find((e) => e >= 0 && e + i.hCm <= room.ceilH + geo.EPS && free(e));
    if (found === undefined) return { ok: false, reason: 'collision' };
    elev = found;
  }
  if (elev + i.hCm > room.ceilH + geo.EPS) return { ok: false, reason: 'ceiling' };
  return { ok: true, elev, onId };
}
function descendants(room, id) {
  const out = new Set(),
    queue = [id];
  while (queue.length) {
    const head = queue.pop();
    for (const s of room.stickers)
      if (s.onId === head && !out.has(s.id)) {
        out.add(s.id);
        queue.push(s.id);
      }
  }
  return out;
}
// Re-attach or release stacked pieces after anything underneath changed.
function restack(room) {
  let stickers = room.stickers;
  for (let pass = 0; pass < 4; pass++) {
    const map = new Map(stickers.map((s) => [s.id, s]));
    let changed = false;
    stickers = stickers.map((s) => {
      if (!s.onId) return s;
      const p = map.get(s.onId);
      const share = p ? shared(s, p) : 0;
      const area = (footprint(s)[0] * footprint(s)[1]) | 0;
      if (!p || share < MIN_SUPPORT * area) {
        changed = true;
        return { ...s, onId: null, elevCm: 0 };
      }
      const elevCm = topOf(p);
      if (elevCm === s.elevCm) return s;
      changed = true;
      return { ...s, elevCm };
    });
    if (!changed) break;
  }
  return stickers === room.stickers ? room : { ...room, stickers };
}
// Closest valid spot to where a piece was dropped: itself, then spiralling outwards.
function placeNear(room, s, others) {
  const first = placement(room, s, others);
  if (first.ok) return { ...s, elevCm: first.elev, onId: first.onId };
  const step = 10,
    maxR = Math.max(room.roomW, room.roomD, 400);
  for (let r = step; r <= maxR; r += step) {
    let best = null;
    for (let k = -r; k <= r; k += step)
      for (const [dx, dy] of [
        [k, -r],
        [k, r],
        [-r, k],
        [r, k],
      ]) {
        const cand = { ...s, xCm: s.xCm + dx, yCm: s.yCm + dy };
        const p = placement(room, cand, others);
        if (!p.ok) continue;
        const dist = dx * dx + dy * dy;
        if (!best || dist < best.dist) best = { dist, s: { ...cand, elevCm: p.elev, onId: p.onId } };
      }
    if (best) return best.s;
  }
  return null;
}
// Move, turn or lift one piece (and everything stacked on it). Returns the new sticker
// list, or null when it would leave the floor, hit something or touch the ceiling.
function moveItem(room, id, patch) {
  const s = room.stickers.find((x) => x.id === id);
  if (!s) return null;
  const i = byId(s.itemId);
  const group = descendants(room, id);
  const others = room.stickers.filter((x) => x.id !== id && !group.has(x.id));
  const attempt = (change) => {
    // Walls of an irregular plan stop a piece rather than throwing it across the room.
    let next = clampBox({ ...s, ...change }, room);
    const lifted = change.elevCm !== undefined && change.elevCm !== s.elevCm;
    const moved = next.xCm !== s.xCm || next.yCm !== s.yCm || next.rotDeg !== s.rotDeg;
    if (i.zone === 'floor' && (lifted || moved)) next = { ...next, onId: null };
    if (i.zone === 'floor' && moved && !lifted) next = { ...next, elevCm: 0 };
    const p = placement(room, next, others);
    if (!p.ok) return null;
    next = { ...next, elevCm: p.elev, onId: p.onId };
    const updates = new Map([[id, next]]);
    const dx = next.xCm - s.xCm,
      dy = next.yCm - s.yCm;
    const queue = [id];
    while (queue.length) {
      const parent = updates.get(queue.shift());
      for (const c of room.stickers) {
        if (c.onId !== parent.id) continue;
        const moved2 = clampBox({ ...c, xCm: c.xCm + dx, yCm: c.yCm + dy, elevCm: topOf(parent) }, room);
        const check = placement(room, moved2, others.filter((o) => o.id !== c.id), true);
        if (!check.ok) return null;
        updates.set(c.id, { ...moved2, elevCm: check.elev });
        queue.push(c.id);
      }
    }
    return updates;
  };
  const done = (updates, slid) => ({
    main: updates.get(id),
    stickers: room.stickers.map((x) => updates.get(x.id) || x),
    slid,
  });
  const full = attempt(patch);
  if (full) return done(full, false);
  if (patch.xCm === undefined || patch.yCm === undefined) return null;
  // Blocked: go as far as possible toward where it was dragged, so it stops right against
  // the wall or the piece in the way, sliding along it when the drag is at an angle.
  const toward = (fx, fy, tx, ty) => {
    let lo = 0,
      hi = 1,
      best = null;
    for (let n = 0; n < 12; n++) {
      const t = (lo + hi) / 2;
      const u = attempt({ ...patch, xCm: fx + (tx - fx) * t, yCm: fy + (ty - fy) * t });
      if (u) {
        lo = t;
        best = u;
      } else hi = t;
    }
    return best;
  };
  const then = (u, tx, ty) => {
    if (!u) return null;
    const m = u.get(id);
    return toward(m.xCm, m.yCm, tx, ty) || u;
  };
  const tx = patch.xCm,
    ty = patch.yCm;
  const options = [
    toward(s.xCm, s.yCm, tx, ty),
    then(toward(s.xCm, s.yCm, tx, s.yCm), tx, ty),
    then(toward(s.xCm, s.yCm, s.xCm, ty), tx, ty),
  ].filter(Boolean);
  if (!options.length) return null;
  const miss = (u) => (u.get(id).xCm - tx) ** 2 + (u.get(id).yCm - ty) ** 2;
  return done(options.reduce((a, b) => (miss(b) < miss(a) ? b : a)), true);
}
function resize(room, width, depth, ceiling) {
  const W = clamp(width, 200, geo.MAX_SPAN),
    D = clamp(depth, 200, geo.MAX_SPAN),
    H = clamp(ceiling, 220, 400);
  const lay = layoutOf(room);
  const sx = W / room.roomW,
    sy = D / room.roomD;
  const polys = lay.plain
    ? [geo.rectPoly(0, 0, W, D)]
    : lay.polys.map((p) => geo.scalePoly(p, sx, sy));
  if (geo.layoutProblem(polys))
    return refit({ ...room, ceilH: H, openings: clampOpenings(room.openings, H) });
  const openings = room.openings
    ? geo.reconcileOpenings(
        polys,
        room.openings.map((o) => ({
          ...o,
          x: Math.round(o.x * sx),
          y: Math.round(o.y * sy),
        })),
      ).openings
    : undefined;
  const spaces = lay.spaces.map((sp, n) => ({ ...sp, poly: polys[n] }));
  const b = baseOf(room); // the original room scales with the plan
  const base = [Math.round(b[0] * sx), Math.round(b[1] * sy), Math.round(b[2] * sx), Math.round(b[3] * sy)];
  return withLayout(room, spaces, openings, { ceilH: H, base });
}
// The room as it was before walls were dragged or spaces added, as [x, y, w, d] in the
// plan's current coordinates. Reset Floor Plan goes back to it.
function baseOf(room) {
  if (room.base) return room.base;
  if (room.spaces) {
    const main = layoutOf(room).polys[0];
    return geo.largestRect(main) || [0, 0, room.roomW, room.roomD];
  }
  return [0, 0, room.roomW, room.roomD];
}
// Back to the original room: added spaces and dragged-out parts go, along with the
// furniture standing in them; furniture in the original room stays.
function resetPlan(room) {
  const [bx, by, bw, bd] = baseOf(room);
  const inside = (s) =>
    s.xCm >= bx - 0.5 && s.xCm <= bx + bw + 0.5 && s.yCm >= by - 0.5 && s.yCm <= by + bd + 0.5;
  const kept = room.stickers.filter(inside);
  const main = { id: 'main', name: 'Main Room', poly: geo.rectPoly(bx, by, bw, bd) };
  const next = withLayout({ ...room, stickers: kept, base: undefined, openings: undefined }, [main], [], {
    base: [bx, by, bw, bd],
  });
  return { room: { ...next, openings: undefined }, removed: room.stickers.length - kept.length };
}
function clampOpenings(openings, ceilH) {
  return (
    openings &&
    openings.map((o) => {
      const sill = Math.min(o.sill, ceilH - 60);
      return { ...o, sill, h: Math.min(o.h, ceilH - sill) };
    })
  );
}
// Adopt new geometry: shift everything so the plan starts at 0,0, update the overall
// size, keep the doors and windows on their walls and move furniture back onto the floor.
function withLayout(room, spaces, openings, extra = {}) {
  const [x0, y0, x1, y1] = geo.bboxOf(spaces.map((s) => s.poly));
  const dx = -x0,
    dy = -y0;
  const shift = (p) => [geo.r2(p[0] + dx), geo.r2(p[1] + dy)];
  const nextSpaces = spaces.map((s) => ({ ...s, poly: s.poly.map(shift) }));
  const { base: givenBase, ...rest } = extra;
  // The original room moves with the plan when it is shifted back to 0,0.
  const b = givenBase || baseOf(room);
  const W = geo.r2(x1 - x0),
    D = geo.r2(y1 - y0);
  const origin = [geo.r2(b[0] + dx), geo.r2(b[1] + dy), b[2], b[3]];
  const whole =
    Math.abs(origin[0]) < 0.5 && Math.abs(origin[1]) < 0.5 && Math.abs(origin[2] - W) < 0.5 && Math.abs(origin[3] - D) < 0.5;
  const single =
    whole &&
    nextSpaces.length === 1 &&
    nextSpaces[0].poly.length === 4 &&
    nextSpaces[0].id === 'main' &&
    nextSpaces[0].name === 'Main Room';
  const base = openings || (single && !dx && !dy ? undefined : layoutOf(room).openings);
  const next = {
    ...room,
    ...rest,
    roomW: W,
    roomD: D,
    base: single ? undefined : origin,
    spaces: single ? undefined : nextSpaces,
    openings: base && base.map((o) => ({ ...o, x: geo.r2(o.x + dx), y: geo.r2(o.y + dy) })),
    stickers: room.stickers.map((s) => ({ ...s, xCm: s.xCm + dx, yCm: s.yCm + dy })),
  };
  if (next.openings) next.openings = clampOpenings(next.openings, next.ceilH);
  return refit(next);
}
function refit(room) {
  return restack({ ...room, stickers: room.stickers.map((s) => constrain(s, room)) });
}
function spawn(room, item, prefs) {
  const offset = ((room.stickers.length % 5) - 2) * 20;
  const band = room.stickers.filter((s) => s.zIdx >= item.spawnZ && s.zIdx < item.spawnZ + 9);
  const base = constrain(
    {
      id: uid('stk'),
      itemId: item.id,
      rotDeg: 0,
      flipX: false,
      isLocked: false,
      onId: null,
      xCm: snap(room.roomW / 2 + offset, prefs),
      yCm: snap(item.zone === 'wall' ? item.dCm / 2 + 2 : room.roomD / 2 + offset, prefs),
      elevCm: item.defElev,
      zIdx: band.length ? Math.max(...band.map((s) => s.zIdx)) + 1 : item.spawnZ,
    },
    room,
  );
  return placeNear(room, base, room.stickers) || base;
}
function duplicate(s, room) {
  const copy = constrain(
    {
      ...s,
      id: uid('stk'),
      isLocked: false,
      onId: null,
      elevCm: s.onId ? 0 : s.elevCm,
      xCm: s.xCm + (s.xCm > room.roomW * 0.75 ? -25 : 25),
      zIdx: Math.max(...room.stickers.map((x) => x.zIdx)) + 1,
    },
    room,
  );
  return placeNear(room, copy, room.stickers) || copy;
}
// A copy set directly on top of the original (null when it cannot be carried or fit).
function stackCopy(s, room) {
  const copy = {
    ...s,
    id: uid('stk'),
    isLocked: false,
    onId: null,
    elevCm: s.elevCm,
    zIdx: Math.max(...room.stickers.map((x) => x.zIdx)) + 1,
  };
  const p = placement(room, copy, room.stickers);
  return p.ok && p.onId === s.id ? { ...copy, elevCm: p.elev, onId: p.onId } : null;
}
// Pieces left hanging when what carried them went away fall to the next surface.
function dropFallen(room, ids) {
  let current = room;
  for (const id of [...ids].sort(
    (a, b) =>
      current.stickers.find((s) => s.id === a).elevCm - current.stickers.find((s) => s.id === b).elevCm,
  )) {
    const s = current.stickers.find((x) => x.id === id);
    const others = current.stickers.filter((x) => x.id !== id);
    const dropped = { ...s, onId: null, elevCm: 0 };
    const p = placement(current, dropped, others);
    const next = p.ok ? { ...dropped, elevCm: p.elev, onId: p.onId } : dropped;
    current = { ...current, stickers: current.stickers.map((x) => (x.id === id ? next : x)) };
  }
  return current;
}
function uniqueTitle(title, saves, ignore) {
  const clean = title.trim() || 'Untitled Room';
  const taken = new Set(saves.filter((r) => r.id !== ignore).map((r) => r.title.toLowerCase()));
  if (!taken.has(clean.toLowerCase())) return clean;
  const stem = clean.replace(/\s*\(\d+\)$/, '');
  let n = 2;
  while (taken.has((stem + ' (' + n + ')').toLowerCase())) n++;
  return stem + ' (' + n + ')';
}
function shopping(room) {
  const counts = new Map();
  for (const s of room.stickers) counts.set(s.itemId, (counts.get(s.itemId) || 0) + 1);
  const rows = Array.from(counts, ([id, qty]) => ({ item: byId(id), qty })).filter((r) => r.item);
  const split = rows.reduce((sum, { item, qty }) => sum + qty * item.minPrice, 0);
  const ikea = rows.every(({ item }) => item.listings.some((l) => l.store === 'IKEA PH'))
    ? rows.reduce(
        (sum, { item, qty }) =>
          sum + qty * item.listings.find((l) => l.store === 'IKEA PH').bestPrice,
        0,
      )
    : null;
  return { rows, split, ikea };
}
const walls = ['N', 'E', 'S', 'W'];
function projection(s, r, wall) {
  const i = byId(s.itemId);
  const index = walls.indexOf(wall);
  const exact = (turnOf(s) - index * 90 + 360) % 360,
    rel = (Math.round(exact / 90) * 90) % 360,
    t = (exact * Math.PI) / 180;
  const side = rel === 90 || rel === 270;
  const face = side ? 'side' : rel === 180 ? 'back' : 'front';
  return {
    u: [s.xCm, s.yCm, r.roomW - s.xCm, r.roomD - s.yCm][index],
    depth: [s.yCm, r.roomW - s.xCm, r.roomD - s.yCm, s.xCm][index],
    span: index % 2 ? r.roomD : r.roomW,
    maxDepth: index % 2 ? r.roomW : r.roomD,
    w: i.wCm * Math.abs(Math.cos(t)) + i.dCm * Math.abs(Math.sin(t)),
    face: i.views.includes(face) ? face : 'front',
    flip: rel === 90 ? !s.flipX : s.flipX,
  };
}
const upper = (s) => ['wall', 'ceiling'].includes(byId(s.itemId).zone) || s.elevCm >= 90;
const planLayer = (s) => (byId(s.itemId).zone === 'rug' ? 0 : upper(s) ? 2 : 1);
function visible(room, mode, wall, level, full, active) {
  if (mode === 'plan')
    return room.stickers
      .filter((s) => level === 'All' || (level === 'Upper') === upper(s))
      .sort((a, b) => planLayer(a) - planLayer(b) || a.elevCm - b.elevCm || a.zIdx - b.zIdx);
  const lay = layoutOf(room);
  return room.stickers
    .filter((s) => {
      // pieces in other spaces are on the far side of a wall from this viewer
      if (active !== undefined && active !== null && lay.edges[active])
        if (!geo.pointInEdges([s.xCm, s.yCm], lay.edges[active])) return false;
      const p = projection(s, room, wall);
      return full || p.depth <= p.maxDepth * 0.55;
    })
    .sort(
      (a, b) =>
        Number(byId(b.itemId).zone === 'rug') - Number(byId(a.itemId).zone === 'rug') ||
        projection(a, room, wall).depth - projection(b, room, wall).depth ||
        a.elevCm - b.elevCm ||
        a.zIdx - b.zIdx,
    );
}

// ---------------------------------------------------------------------------
// Wall views are drawn from the same geometry as the top plan.
// With several spaces a wall view needs a viewer: `active` is the index of the space
// the camera stands in. Walls of other spaces behind that camera are not drawn.
function depthAt(room, wall, x, y) {
  return wall === 'N' ? y : wall === 'S' ? room.roomD - y : wall === 'E' ? room.roomW - x : x;
}
function spaceAt(room, x, y) {
  return layoutOf(room).edges.findIndex((edges) => geo.pointInEdges([x, y], edges));
}
// Which space a wall view is looking from: that of the selected piece, else the chosen one.
function viewerSpace(room, selected, viewId) {
  const sel = room.stickers.find((s) => s.id === selected);
  if (sel) {
    const i = spaceAt(room, sel.xCm, sel.yCm);
    if (i >= 0) return i;
  }
  const v = layoutOf(room).spaces.findIndex((sp) => sp.id === viewId);
  return v >= 0 ? v : 0;
}
function wallFaces(room, wall, active) {
  const lay = layoutOf(room),
    W = room.roomW,
    D = room.roomD;
  const faces = [];
  lay.edges.forEach((es, s) =>
    es.forEach((e) => {
      if (e.wall !== wall) return;
      const f = { s, e };
      if (wall === 'N') Object.assign(f, { u0: e.lo, u1: e.hi, depth: e.coord });
      else if (wall === 'S') Object.assign(f, { u0: W - e.hi, u1: W - e.lo, depth: D - e.coord });
      else if (wall === 'E') Object.assign(f, { u0: e.lo, u1: e.hi, depth: W - e.coord });
      else Object.assign(f, { u0: D - e.hi, u1: D - e.lo, depth: e.coord });
      faces.push(f);
    }),
  );
  let shown = faces;
  if (active !== undefined && active !== null && lay.polys[active]) {
    const camera = Math.max(...lay.polys[active].map(([x, y]) => depthAt(room, wall, x, y)));
    shown = faces.filter((f) => f.s === active || f.depth < camera - 0.5);
  }
  return shown.sort((a, b) => a.depth - b.depth);
}
function faceOpenings(room, face, wall) {
  const W = room.roomW,
    D = room.roomD;
  return layoutOf(room)
    .openings.filter((o) => geo.onEdge(o, face.e, 1.5))
    .map((o) => ({
      o,
      u: wall === 'N' ? o.x : wall === 'S' ? W - o.x : wall === 'E' ? o.y : D - o.y,
    }));
}

// ---------------------------------------------------------------------------
// Floor-plan edits. Each returns { spaces, openings, dropped } in the coordinate frame
// of the room (not yet normalised), or { error } with a reason the user can read.
const reasons = {
  short: 'A wall would become too short.',
  crossing: 'Walls cannot cross each other.',
  narrow: 'That would leave a gap that is too narrow.',
  small: 'A space cannot be smaller than 1 m.',
  large: 'The plan cannot be wider or deeper than 20 m.',
  overlap: 'Spaces cannot overlap.',
  detached: 'Every space must share a wall with the rest of the plan.',
  diagonal: 'Walls must stay straight.',
  shape: 'That shape is not valid.',
  empty: 'A plan needs at least one space.',
  fit: 'There is no room on that wall.',
  link: 'There is no free stretch of shared wall for a door.',
};
const reasonText = (code) => reasons[code] || reasons.shape;
function settle(room, lay, polys, openings, extra = {}) {
  const bad = geo.layoutProblem(polys);
  if (bad) return { error: bad };
  const rec = geo.reconcileOpenings(polys, openings);
  return {
    spaces: polys.map((poly, i) => ({ ...(extra.spaces || lay.spaces)[i], poly })),
    openings: rec.openings,
    dropped: rec.dropped,
  };
}
// Openings that sit on the piece of wall being moved travel with it.
function riding(openings, e, t0, t1, d) {
  return openings.map((o) => {
    if (o.dir !== e.dir || Math.abs(geo.lineOf(o) - e.coord) > 1) return o;
    const t = geo.tOf(e, geo.alongOf(o));
    if (t < t0 - geo.EPS || t > t1 + geo.EPS) return o;
    return e.dir === 'h' ? { ...o, y: o.y + e.ny * d } : { ...o, x: o.x + e.nx * d };
  });
}
function sectionEdit(room, { s, e, t0, t1, d }) {
  const lay = layoutOf(room),
    edge = lay.edges[s][e];
  const poly = geo.tidy(geo.moveSection(lay.polys[s], e, t0, t1, d));
  return settle(room, lay, lay.polys.map((p, i) => (i === s ? poly : p)), riding(lay.openings, edge, t0, t1, d));
}
// Pull a corner: both walls that meet there move, so the room grows or shrinks both ways.
function cornerEdit(room, { s, v, dx, dy }) {
  const lay = layoutOf(room),
    n = lay.polys[s].length;
  const into = lay.edges[s][(v + n - 1) % n],
    out = lay.edges[s][v];
  let poly = lay.polys[s],
    openings = lay.openings;
  for (const e of [into, out]) {
    const d = e.dir === 'h' ? dy * e.ny : dx * e.nx;
    // The second wall is already longer after the first moved, so "the whole wall"
    // is spelled with an unbounded end rather than its original length.
    poly = geo.moveSection(poly, e.i, 0, Infinity, d);
    openings = riding(openings, e, 0, e.len, d);
  }
  return settle(room, lay, lay.polys.map((p, i) => (i === s ? geo.tidy(poly) : p)), openings);
}
function shapeEdit(room, { s, kind }) {
  const lay = layoutOf(room);
  const poly = geo.reshape(lay.polys[s], kind);
  const polys = lay.polys.map((p, i) => (i === s ? poly : p));
  const bad = geo.layoutProblem(polys);
  if (bad) return { error: bad };
  const rec = geo.reconcileOpenings(
    polys,
    lay.openings.map((o) => o),
  );
  const loose = lay.openings.length - rec.openings.length;
  return {
    spaces: lay.spaces.map((sp, i) => ({ ...sp, poly: polys[i] })),
    openings: rec.openings,
    dropped: loose,
  };
}
function addSpaceEdit(room, { s, e, shape, w, d, offset, door }) {
  const lay = layoutOf(room);
  const poly = geo.attachSpace(lay.polys[s], e, shape, w, d, offset);
  const polys = [...lay.polys, poly];
  if (geo.sharedLength(lay.polys[s], poly) < geo.MIN_SHARED) return { error: 'fit' };
  const bad = geo.layoutProblem(polys);
  if (bad) return { error: bad };
  let n = lay.spaces.length + 1;
  while (lay.spaces.some((sp) => sp.name === 'Space ' + n)) n++;
  // Optionally cut a door through the wall the two rooms share.
  const link = door ? geo.doorBetween(polys, s, polys.length - 1, lay.openings) : null;
  return {
    spaces: [...lay.spaces, { id: uid('sp'), name: 'Space ' + n, poly }],
    openings: link ? [...lay.openings, link] : lay.openings,
    dropped: 0,
    doorId: link ? link.id : null,
  };
}
// A door between space s and the first neighbour it shares enough wall with.
function linkEdit(room, s) {
  const lay = layoutOf(room);
  for (let j = 0; j < lay.polys.length; j++) {
    if (j === s) continue;
    const link = geo.doorBetween(lay.polys, s, j, lay.openings);
    if (link) return { openings: [...lay.openings, link], id: link.id };
  }
  return { error: 'link' };
}
function removeSpaceEdit(room, { s }) {
  const lay = layoutOf(room);
  if (lay.polys.length < 2) return { error: 'empty' };
  const keep = lay.spaces.filter((_, i) => i !== s);
  const polys = keep.map((sp) => sp.poly);
  const bad = geo.layoutProblem(polys);
  if (bad) return { error: bad };
  const rec = geo.reconcileOpenings(polys, lay.openings);
  return { spaces: keep, openings: rec.openings, dropped: rec.dropped };
}
// Move a drag so its wall coordinate lands on the grid, or on another wall's line.
function snapWall(room, edge, d, step, reach) {
  const lay = layoutOf(room);
  const axis = edge.dir === 'h' ? edge.ny : edge.nx;
  const target = edge.coord + d * axis;
  let value = Math.round(target / step) * step,
    guide = null;
  let best = reach;
  for (const poly of lay.polys)
    for (const p of poly) {
      const c = edge.dir === 'h' ? p[1] : p[0];
      if (Math.abs(c - edge.coord) < geo.EPS) continue;
      if (Math.abs(c - target) <= best) {
        best = Math.abs(c - target);
        value = c;
        guide = c;
      }
    }
  return { d: (value - edge.coord) * axis, guide };
}
// Largest step towards the wanted change that still gives a legal plan.
function solveSection(room, args, wanted, step = 5) {
  const sign = Math.sign(wanted) || 1;
  for (let d = wanted; sign * d >= -geo.EPS; d -= sign * step) {
    const r = sectionEdit(room, { ...args, d: geo.r2(d) });
    if (!r.error) return { ...r, d: geo.r2(d) };
  }
  return { error: sectionEdit(room, { ...args, d: wanted }).error };
}
function solveCorner(room, args, step = 5) {
  const top = Math.max(Math.abs(args.dx), Math.abs(args.dy));
  const n = Math.max(1, Math.ceil(top / step));
  for (let k = n; k >= 0; k--) {
    const f = k / n;
    const dx = Math.round((args.dx * f) / step) * step,
      dy = Math.round((args.dy * f) / step) * step;
    const r = cornerEdit(room, { ...args, dx, dy });
    if (!r.error) return { ...r, dx, dy };
  }
  return { error: 'short' };
}
// A drawable copy of the room for the in-progress edit (no normalising, no refit).
function previewRoom(room, edit) {
  const [x0, y0, x1, y1] = geo.bboxOf(edit.spaces.map((s) => s.poly));
  return {
    ...room,
    spaces: edit.spaces,
    openings: edit.openings,
    roomW: geo.r2(x1 - x0),
    roomD: geo.r2(y1 - y0),
    _raw: true,
  };
}
function commitEdit(room, edit) {
  const before = new Map(room.stickers.map((s) => [s.id, s]));
  const next = withLayout(room, edit.spaces, edit.openings);
  const [x0, y0] = geo.bboxOf(edit.spaces.map((s) => s.poly));
  const moved = next.stickers.filter((s) => {
    const o = before.get(s.id);
    return Math.abs(o.xCm - x0 - s.xCm) > 0.5 || Math.abs(o.yCm - y0 - s.yCm) > 0.5;
  }).length;
  return { room: next, moved, shift: [-x0, -y0] };
}

// ---------------------------------------------------------------------------
// Doors, windows and gaps.
const openingLabel = { window: 'Window', door: 'Door', opening: 'Opening' };
// The wall edge a picked wall piece lies on, or null.
function pickedWall(room, pick) {
  if (!pick || pick.kind !== 'wall') return null;
  return (
    layoutOf(room)
      .edges.flatMap((es, s) => es.map((e) => ({ s, e })))
      .find(
        ({ e }) =>
          e.dir === pick.dir &&
          Math.abs(e.coord - pick.coord) < 1.5 &&
          pick.c0 >= e.lo - 1.5 &&
          pick.c1 <= e.hi + 1.5,
      ) || null
  );
}
function findWall(room, pick) {
  const lay = layoutOf(room);
  const hit = pickedWall(room, pick);
  if (hit) return hit;
  let best = null;
  lay.edges.forEach((es, s) =>
    es.forEach((e) => {
      if (!best || e.len > best.e.len) best = { s, e };
    }),
  );
  return best;
}
function addOpening(room, kind, pick) {
  const lay = layoutOf(room);
  const wall = findWall(room, pick);
  if (!wall) return { error: 'fit' };
  const { e } = wall;
  const base = geo.OPENING_DEFAULTS[kind];
  const lo = pick && pick.kind === 'wall' && pick.dir === e.dir ? Math.max(e.lo, pick.c0) : e.lo,
    hi = pick && pick.kind === 'wall' && pick.dir === e.dir ? Math.min(e.hi, pick.c1) : e.hi;
  const w = Math.min(base.w, Math.max(geo.MIN_OPENING, e.len - 10));
  const sill = Math.min(base.sill, Math.max(0, room.ceilH - 60));
  const o = {
    id: geo.openingId(),
    kind,
    dir: e.dir,
    w,
    h: Math.min(base.h, room.ceilH - sill),
    sill,
    hinge: 'start',
    swing: 'in',
  };
  const seed = geo.withAlong(o, (lo + hi) / 2, e.coord);
  const placed = geo.freeAlong(seed, e, lay.openings) || geo.freeAlong({ ...seed, x: seed.x }, e, lay.openings);
  if (!placed) return { error: 'fit' };
  return { openings: [...lay.openings, placed], id: placed.id };
}
function setOpening(room, id, fields) {
  const lay = layoutOf(room);
  const o = lay.openings.find((x) => x.id === id);
  if (!o) return { error: 'fit' };
  const wall = geo.wallOf(lay.polys, o);
  const next = { ...o, ...fields };
  next.h = clamp(next.h, 30, room.ceilH);
  next.sill = clamp(next.sill, 0, Math.max(0, room.ceilH - next.h));
  if (wall) {
    const e = wall.e;
    next.w = clamp(next.w, geo.MIN_OPENING, e.len - 4);
    const placed = geo.freeAlong(
      next,
      e,
      lay.openings.filter((x) => x.id !== id),
    );
    if (!placed) return { error: 'fit' };
    return { openings: lay.openings.map((x) => (x.id === id ? placed : x)) };
  }
  return { openings: lay.openings.map((x) => (x.id === id ? next : x)) };
}
const WALL_SNAP = 20; // a door dropped this close to a wall goes on that wall
// Where an opening dragged to (x, y) in the plan would land, or null. Dropped on a wall it
// slides along that wall; a door or gap dropped in an open part of the floor puts up a wall
// across the room there, with the door in it, and splits that floor into two spaces.
function dragOpening(room, id, x, y) {
  const lay = layoutOf(room);
  const o = lay.openings.find((q) => q.id === id);
  if (!o) return null;
  const others = lay.openings.filter((q) => q.id !== id);
  const near = geo.nearestWall(lay.polys, x, y, o.w);
  const onWall = () => {
    if (!near) return null;
    const moved = geo.withAlong({ ...o, dir: near.dir, w: near.w }, near.along, near.line);
    const placed = geo.freeAlong(moved, near.e, others);
    return placed ? { opening: placed, openings: lay.openings.map((q) => (q.id === id ? placed : q)) } : null;
  };
  if (near && near.dist <= WALL_SNAP) return onWall();
  return (o.kind !== 'window' && wallAcross(room, o, x, y)) || onWall();
}
// A new wall across the floor at (x, y) holding the opening: along the shorter line across,
// lined up with a nearby wall or corner when one is within 30 cm.
function wallAcross(room, o, x, y) {
  const lay = layoutOf(room);
  const s = lay.polys.findIndex((p) => geo.pointInPoly([x, y], p));
  if (s < 0) return null;
  const poly = lay.polys[s];
  const near = (v, values) => {
    let best = null;
    for (const c of values) if (Math.abs(c - v) <= 30 && (best === null || Math.abs(c - v) < Math.abs(best - v))) best = c;
    return best === null ? Math.round(v / 5) * 5 : best;
  };
  const cx = near(x, poly.map((p) => p[0])),
    cy = near(y, poly.map((p) => p[1]));
  const lines = [
    geo.chordThrough(poly, cx, y, 'v') || geo.chordThrough(poly, Math.round(x / 5) * 5, y, 'v'),
    geo.chordThrough(poly, x, cy, 'h') || geo.chordThrough(poly, x, Math.round(y / 5) * 5, 'h'),
  ]
    .filter(Boolean)
    .sort((a, b) => a.len - b.len);
  const others = lay.openings.filter((q) => q.id !== o.id);
  for (const c of lines) {
    if (c.len < geo.MIN_OPENING + 10) continue;
    const parts = geo.splitPoly(poly, c.a, c.b);
    if (!parts) continue;
    const [big, small] = geo.polyArea(parts[0]) >= geo.polyArea(parts[1]) ? parts : [parts[1], parts[0]];
    const polys = lay.polys.map((p, i) => (i === s ? big : p)).concat([small]);
    if (geo.layoutProblem(polys)) continue;
    const w = Math.min(o.w, c.len - 10);
    const along = clamp(c.dir === 'v' ? y : x, c.lo + w / 2, c.hi - w / 2);
    const door = geo.withAlong({ ...o, dir: c.dir, w }, along, c.line);
    const rest = geo.reconcileOpenings(polys, others).openings;
    if (geo.clash(door, rest)) continue;
    let n = lay.spaces.length + 1;
    while (lay.spaces.some((sp) => sp.name === 'Space ' + n)) n++;
    const spaces = lay.spaces
      .map((sp, i) => (i === s ? { ...sp, poly: big } : sp))
      .concat([{ id: uid('sp'), name: 'Space ' + n, poly: small }]);
    return { opening: door, openings: [...rest, door], spaces };
  }
  return null;
}
function removeOpening(room, id) {
  return { openings: layoutOf(room).openings.filter((o) => o.id !== id) };
}

module.exports = {
  items,
  studios,
  lookbooks,
  byId,
  studioOf,
  clamp,
  peso,
  ratio,
  snap,
  gap,
  itemSize,
  roomSize,
  uid,
  newRoom,
  defaults,
  footprint,
  cornersOf,
  turnOf,
  pieceInFloor,
  constrain,
  resize,
  spawn,
  duplicate,
  uniqueTitle,
  shopping,
  walls,
  projection,
  upper,
  visible,
  // floor plan
  layoutOf,
  defaultOpenings,
  floorArea,
  wallPieces,
  wallIsFree,
  rectInFloor,
  rectOf,
  topOf,
  withLayout,
  baseOf,
  resetPlan,
  refit,
  wallFaces,
  spaceAt,
  viewerSpace,
  faceOpenings,
  reasonText,
  sectionEdit,
  cornerEdit,
  shapeEdit,
  addSpaceEdit,
  linkEdit,
  removeSpaceEdit,
  solveSection,
  solveCorner,
  snapWall,
  previewRoom,
  commitEdit,
  openingLabel,
  findWall,
  pickedWall,
  addOpening,
  setOpening,
  dragOpening,
  removeOpening,
  // stacking
  placement,
  placeNear,
  moveItem,
  descendants,
  restack,
  stackCopy,
  dropFallen,
  hasTop,
  FLOOR_ONLY,
};
