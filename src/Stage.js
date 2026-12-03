import React, { useEffect, useRef, useState } from 'react';
import { View, Platform } from 'react-native';
import {
  byId,
  studioOf,
  clamp,
  visible,
  projection,
  footprint,
  turnOf,
  upper,
  snap,
  gap,
  layoutOf,
  wallPieces,
  wallIsFree,
  wallFaces,
  viewerSpace,
  faceOpenings,
  moveItem,
  snapWall,
  solveSection,
  solveCorner,
  previewRoom,
  dragOpening,
} from './planner';
import { rayToWall, posAt, pointInPoly, openingAt, wallOf, EPS } from './geometry';
import { T, Btn, Art, C, fill, row, Icon } from './ui';

const WALL = 6; // wall thickness on the top plan, in pixels
const box = (left, top, width, height) => ({ position: 'absolute', left, top, width, height });
const identity = { zoom: 1, x: 0, y: 0 };
const shade = (hex, amount) => {
  const n = parseInt(hex.slice(1), 16);
  const f = (c) => clamp(Math.round(c * (1 + amount)), 0, 255);
  return 'rgb(' + [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(f).join(',') + ')';
};

// ---------------------------------------------------------------------------
// Top plan
function bandRect(p, k, pad = 0) {
  const { e } = p;
  const startAtLo = (e.dir === 'h' ? e.ux : e.uy) > 0;
  const loConvex = startAtLo ? e.startConvex : e.endConvex,
    hiConvex = startAtLo ? e.endConvex : e.startConvex;
  // Whole wall pieces know whether each end is an outside corner (see wallPieces).
  const extLo = (p.capLo ?? (p.lo <= e.lo + EPS && loConvex)) ? WALL : 0,
    extHi = (p.capHi ?? (p.hi >= e.hi - EPS && hiConvex)) ? WALL : 0;
  if (e.dir === 'h') {
    const y = e.ny < 0 ? e.coord * k - WALL : e.coord * k;
    return box(p.lo * k - extLo - pad, y - pad, (p.hi - p.lo) * k + extLo + extHi + 2 * pad, WALL + 2 * pad);
  }
  const x = e.nx < 0 ? e.coord * k - WALL : e.coord * k;
  return box(x - pad, p.lo * k - extLo - pad, WALL + 2 * pad, (p.hi - p.lo) * k + extLo + extHi + 2 * pad);
}
// Where, on the wall band, an opening sits: its normal and the band's origin in pixels.
function bandOf(room, o, k) {
  const piece = wallPieces(room).find(
    (p) =>
      p.e.dir === o.dir &&
      Math.abs(p.e.coord - (o.dir === 'h' ? o.y : o.x)) < 1.5 &&
      (o.dir === 'h' ? o.x : o.y) >= p.lo - 1.5 &&
      (o.dir === 'h' ? o.x : o.y) <= p.hi + 1.5,
  );
  const e = piece ? piece.e : (wallOf(layoutOf(room).polys, o) || {}).e;
  if (!e) return null;
  return o.dir === 'h'
    ? { e, line: e.coord * k + e.ny * (WALL / 2), along: o.x * k }
    : { e, line: e.coord * k + e.nx * (WALL / 2), along: o.y * k };
}
function OpeningMark({ room, o, k, selected, floor }) {
  const band = bandOf(room, o, k);
  if (!band) return null;
  const { e } = band;
  const len = o.w * k,
    h = o.dir === 'h';
  const at = (along, across, w, t) => (h ? box(along, across, w, t) : box(across, along, t, w));
  const a0 = band.along - len / 2,
    c0 = band.line - WALL / 2 - 1;
  const parts = [];
  const tone = selected ? C.accent : '#2d312e';
  if (o.kind === 'window') {
    parts.push(
      <View
        key="glass"
        style={{ ...at(a0, c0, len, WALL + 2), backgroundColor: '#d8e9f8', borderWidth: 1, borderColor: selected ? C.accent : '#5b8dc9' }}
      />,
      <View key="mid" style={{ ...at(a0, c0 + (WALL + 2) / 2, len, 1), backgroundColor: selected ? C.accent : '#5b8dc9' }} />,
    );
  } else {
    parts.push(<View key="gap" style={{ ...at(a0, c0, len, WALL + 2), backgroundColor: '#e7e4dc' }} />);
    if (o.kind === 'opening') {
      parts.push(
        <View key="j0" style={{ ...at(a0 - 1, c0, 2, WALL + 2), backgroundColor: tone }} />,
        <View key="j1" style={{ ...at(a0 + len - 1, c0, 2, WALL + 2), backgroundColor: tone }} />,
      );
    } else {
      const side = (o.swing === 'out' ? 1 : -1) * (h ? e.ny : e.nx); // swing direction on the cross axis
      const lead = o.hinge === 'end' ? -1 : 1; // from the hinge towards the latch
      const hinge = o.hinge === 'end' ? a0 + len : a0;
      const cross = band.line; // centre of the wall band
      const farX = h ? (lead > 0 ? 'Right' : 'Left') : side > 0 ? 'Right' : 'Left';
      const farY = h ? (side > 0 ? 'Bottom' : 'Top') : lead > 0 ? 'Bottom' : 'Top';
      const boxLeft = h ? (lead > 0 ? hinge : hinge - len) : side > 0 ? cross : cross - len;
      const boxTop = h ? (side > 0 ? cross : cross - len) : lead > 0 ? hinge : hinge - len;
      parts.push(
        <View
          key="arc"
          style={{
            ...box(boxLeft, boxTop, len, len),
            ['border' + farX + 'Width']: 1,
            ['border' + farY + 'Width']: 1,
            ['border' + farY + farX + 'Radius']: len,
            borderColor: selected ? C.accent : '#6b7280',
          }}
        />,
        <View
          key="leaf"
          style={{
            ...(h
              ? box(hinge - 1, side > 0 ? cross : cross - len, 2, len)
              : box(side > 0 ? cross : cross - len, hinge - 1, len, 2)),
            backgroundColor: tone,
          }}
        />,
      );
    }
  }
  if (selected)
    parts.push(
      <View
        key="ring"
        style={{
          ...at(a0 - 3, c0 - 3, len + 6, WALL + 8),
          borderWidth: 2,
          borderColor: C.accent,
          borderRadius: 4,
        }}
      />,
    );
  return <>{parts}</>;
}
function EdgeChips({ room, k, unit }) {
  // The overall width and depth already have their own dimension lines.
  const polys = layoutOf(room).polys;
  const xs = polys.flat().map((p) => p[0]),
    ys = polys.flat().map((p) => p[1]);
  const spanW = Math.max(...xs) - Math.min(...xs),
    spanD = Math.max(...ys) - Math.min(...ys);
  return wallPieces(room)
    .filter((p) => (p.hi - p.lo) * k >= 46)
    .filter((p) => Math.abs(p.hi - p.lo - (p.e.dir === 'h' ? spanW : spanD)) > 0.5)
    .map((p, i) => {
      const { e } = p;
      const mid = (p.lo + p.hi) / 2;
      const x = e.dir === 'h' ? mid * k : e.coord * k + e.nx * (WALL + 12);
      const y = e.dir === 'h' ? e.coord * k + e.ny * (WALL + 12) : mid * k;
      return (
        <View key={i} pointerEvents="none" style={{ position: 'absolute', left: x - 30, top: y - 7, width: 60, alignItems: 'center' }}>
          <T size={9} bold color={C.muted} style={{ backgroundColor: '#fffffff0', borderRadius: 3, paddingHorizontal: 3 }}>
            {gap(p.hi - p.lo, unit)}
          </T>
        </View>
      );
    });
}
function Blueprint({ room, studio, k, wall, grid, unit, maker, pick, hover, edit }) {
  const lay = layoutOf(room);
  const pieces = wallPieces(room);
  const tint = studio.floor
    .slice(1)
    .match(/../g)
    .map((c) => Math.round(parseInt(c, 16) * 0.28 + 255 * 0.72));
  const floor = 'rgb(' + tint.join(',') + ')';
  const step = unit === 'metric' ? 50 : 30.48,
    every = unit === 'metric' ? 2 : 3;
  const lines = [];
  if (grid)
    lay.rects.flat().forEach((r, ri) => {
      for (let n = Math.floor(r[0] / step) + 1; n * step < r[2] - EPS; n++)
        lines.push(
          <View key={'v' + ri + '_' + n} style={{ ...box(n * step * k, r[1] * k, 1, (r[3] - r[1]) * k), backgroundColor: n % every === 0 ? '#0000002a' : '#00000014' }} />,
        );
      for (let n = Math.floor(r[1] / step) + 1; n * step < r[3] - EPS; n++)
        lines.push(
          <View key={'h' + ri + '_' + n} style={{ ...box(r[0] * k, n * step * k, (r[2] - r[0]) * k, 1), backgroundColor: n % every === 0 ? '#0000002a' : '#00000014' }} />,
        );
    });
  const [bx0, by0, bx1, by1] = lay.polys.flat().reduce(
    (b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)],
    [Infinity, Infinity, -Infinity, -Infinity],
  );
  const labels = {
    N: [((bx0 + bx1) / 2) * k, by0 * k - 13],
    E: [bx1 * k + 13, ((by0 + by1) / 2) * k],
    S: [((bx0 + bx1) / 2) * k, by1 * k + 13],
    W: [bx0 * k - 13, ((by0 + by1) / 2) * k],
  };
  const sameWall = (a, b) =>
    a && b && a.dir === b.dir && Math.abs(a.coord - b.coord) < 1.5 && b.c0 >= a.lo - 1.5 && b.c1 <= a.hi + 1.5;
  return (
    <>
      {lay.rects.flat().map((r, i) => (
        <View
          key={'f' + i}
          style={{ ...box(r[0] * k - 0.5, r[1] * k - 0.5, (r[2] - r[0]) * k + 1, (r[3] - r[1]) * k + 1), backgroundColor: floor }}
        />
      ))}
      {lines}
      {pieces.map((p, i) => (
        <View
          key={'w' + i}
          style={{ ...bandRect(p, k), backgroundColor: p.e.wall === wall && !maker ? C.accent : '#2d312e' }}
        />
      ))}
      {maker &&
        pick &&
        pick.kind === 'wall' &&
        pieces.map((p, i) =>
          sameWall(p.e, pick) && p.lo - 1.5 <= pick.c1 && p.hi + 1.5 >= pick.c0 ? (
            <View
              key={'pk' + i}
              style={{
                ...bandRect(
                  { ...p, lo: Math.max(p.lo, pick.c0), hi: Math.min(p.hi, pick.c1) },
                  k,
                  1,
                ),
                backgroundColor: '#1d4ed8aa',
              }}
            />
          ) : null,
        )}
      {maker && pick && pick.kind === 'space' && (
        <>
          {lay.spaces.map((sp, si) =>
            sp.id === pick.id
              ? lay.rects[si].map((r, i) => (
                  <View
                    key={'sp' + si + '_' + i}
                    pointerEvents="none"
                    style={{ ...box(r[0] * k, r[1] * k, (r[2] - r[0]) * k, (r[3] - r[1]) * k), backgroundColor: '#2d6a4f1c' }}
                  />
                ))
              : null,
          )}
        </>
      )}
      {hover && (
        <View
          style={{
            ...bandRect(
              { e: hover.e, lo: Math.min(posAt(hover.e, hover.t0), posAt(hover.e, hover.t1)), hi: Math.max(posAt(hover.e, hover.t0), posAt(hover.e, hover.t1)) },
              k,
              1,
            ),
            backgroundColor: '#1d4ed8',
          }}
        />
      )}
      {lay.openings.map((o) => (
        <OpeningMark key={o.id} room={room} o={o} k={k} floor={floor} selected={maker && pick && pick.kind === 'opening' && pick.id === o.id} />
      ))}
      {maker && <EdgeChips room={room} k={k} unit={unit} />}
      {edit && edit.guide !== null && edit.guide !== undefined && (
        <View
          pointerEvents="none"
          style={
            edit.handle && edit.handle.e && edit.handle.e.dir === 'v'
              ? { ...box(edit.guide * k - 0.5, by0 * k - 24, 1, (by1 - by0) * k + 48), backgroundColor: '#1d4ed888' }
              : { ...box(bx0 * k - 24, edit.guide * k - 0.5, (bx1 - bx0) * k + 48, 1), backgroundColor: '#1d4ed888' }
          }
        />
      )}
      {Object.entries(labels).map(([label, [x, y]]) => (
        <T
          key={label}
          size={10}
          bold
          color={label === wall && !maker ? C.accent : C.muted}
          style={{ ...box(x - 8, y - 7, 16, 16), textAlign: 'center' }}
        >
          {label}
        </T>
      ))}
    </>
  );
}

// ---------------------------------------------------------------------------
// Wall views are drawn from the same walls, doors and windows as the plan.
function Elevation({ room, studio, wall, w, h, k, active }) {
  const faces = wallFaces(room, wall, active);
  const maxDepth = wall === 'N' || wall === 'S' ? room.roomD : room.roomW;
  const baseAt = (depth) => h * (0.85 + 0.12 * clamp(depth / maxDepth, 0, 1));
  const planks = [0.88, 0.92, 0.96].map((f) => h * f);
  return (
    <View style={{ ...fill, overflow: 'hidden', backgroundColor: '#dedbd3' }}>
      <View style={{ ...box(0, h * 0.85, w, h * 0.15 + 4), backgroundColor: shade(studio.floor, 0.04) }}>
        {planks.map((y, i) => (
          <View key={i} style={{ ...box(0, y - h * 0.85, w, 1), backgroundColor: '#00000018' }} />
        ))}
      </View>
      {faces.map((f, i) => {
        const base = baseAt(f.depth),
          top = base - room.ceilH * k,
          left = f.u0 * k,
          width = (f.u1 - f.u0) * k;
        const wallColor = shade(studio.wall, -0.025 * Math.min(i, 4));
        return (
          <React.Fragment key={'face' + i}>
            <View style={{ ...box(left, top, width, base - top), backgroundColor: wallColor }}>
              <View style={{ ...box(0, 0, width, Math.max(6, (base - top) * 0.05)), backgroundColor: '#00000008' }} />
              <View style={{ ...box(0, 0, 1, base - top), backgroundColor: '#0000001c' }} />
              <View style={{ ...box(width - 1, 0, 1, base - top), backgroundColor: '#0000001c' }} />
              <View style={{ ...box(0, base - top - Math.max(5, room.ceilH * k * 0.03), width, Math.max(5, room.ceilH * k * 0.03)), backgroundColor: '#fdfbf7' }} />
            </View>
            {faceOpenings(room, f, wall).map(({ o, u }) => {
              const ow = o.w * k,
                oh = o.h * k,
                ox = u * k - ow / 2,
                oy = base - o.sill * k - oh;
              if (o.kind === 'window') {
                const pad = Math.max(2, ow * 0.045);
                return (
                  <View key={o.id} style={{ ...box(ox, oy, ow, oh), backgroundColor: '#ffffff' }}>
                    <View style={{ ...box(pad, pad, ow - 2 * pad, oh - 2 * pad), backgroundColor: '#d9eaf8' }}>
                      <View style={{ ...box((ow - 2 * pad) / 2 - pad / 2, 0, pad, oh - 2 * pad), backgroundColor: '#fff' }} />
                      <View style={{ ...box(0, (oh - 2 * pad) / 2 - pad / 2, ow - 2 * pad, pad), backgroundColor: '#fff' }} />
                    </View>
                  </View>
                );
              }
              if (o.kind === 'door')
                return (
                  <View key={o.id} style={{ ...box(ox, oy, ow, oh), backgroundColor: '#a47a52', borderWidth: Math.max(2, ow * 0.04), borderColor: '#fdfbf7' }}>
                    <View style={{ ...box(ow * 0.7, oh * 0.5, Math.max(4, ow * 0.06), Math.max(4, ow * 0.06)), borderRadius: 4, backgroundColor: '#d9c9a8' }} />
                  </View>
                );
              return <View key={o.id} style={{ ...box(ox, oy, ow, oh), backgroundColor: shade(studio.wall, -0.2) }} />;
            })}
          </React.Fragment>
        );
      })}
    </View>
  );
}

function objectBox(s, r, isPlan, wall, k, h) {
  const i = byId(s.itemId),
    [fw, fd] = footprint(s);
  if (isPlan) {
    const w = Math.max(10, fw * k),
      height = Math.max(10, fd * k);
    return {
      s,
      i,
      x: s.xCm * k - w / 2,
      y: s.yCm * k - height / 2,
      w,
      h: height,
      iw: Math.max(10, i.wCm * k), // the piece itself, before it is turned
      ih: Math.max(10, i.dCm * k),
      variant: upper(s) ? 'upper' : 'plan',
      rotate: turnOf(s),
      flip: s.flipX,
    };
  }
  const p = projection(s, r, wall),
    w = Math.max(8, p.w * k),
    rug = i.zone === 'rug';
  const height = rug ? Math.max(12, fd * k * 0.11) : Math.max(8, i.hCm * k);
  const floor = h * (0.85 + 0.12 * clamp(p.depth / p.maxDepth, 0, 1));
  return {
    s,
    i,
    x: p.u * k - w / 2,
    y: rug ? floor - height * 0.65 : floor - s.elevCm * k - height,
    w,
    h: height,
    variant: p.face,
    flip: p.flip,
    far: p.depth > p.maxDepth * 0.55,
    floor,
    depth: p.depth,
    u: p.u,
  };
}
function Rulers({ b, room, plan, w, h, k, unit, wall, active }) {
  const list = [];
  function add(x, y, endX, endY, cm, near = false) {
    if (cm <= (near ? 0.99 : 2)) return;
    list.push({ x, y, endX, endY, cm, color: near ? C.accent : C.blue });
  }
  const polys = layoutOf(room).polys;
  const cx = b.x + b.w / 2,
    cy = b.y + b.h / 2,
    right = b.x + b.w,
    bottom = b.y + b.h;
  if (plan) {
    const side = (dir, x, y) => rayToWall(polys, x / k, y / k, dir);
    const left = side('left', b.x, cy),
      east = side('right', right, cy),
      north = side('up', cx, b.y),
      south = side('down', cx, bottom);
    if (left) add(left.at * k, cy, b.x, cy, left.gap);
    if (east) add(right, cy, east.at * k, cy, east.gap);
    if (north) add(cx, north.at * k, cx, b.y, north.gap);
    if (south) add(cx, bottom, cx, south.at * k, south.gap);
    if (b.i.zone !== 'rug') {
      const nearest = {};
      const record = (side, start, end, across) => {
        const dist = end - start;
        if (dist >= k && (!nearest[side] || dist < nearest[side].dist))
          nearest[side] = { start, end, across, dist };
      };
      for (const s of room.stickers) {
        if (s.id === b.s.id || byId(s.itemId).zone === 'rug') continue;
        const q = objectBox(s, room, true, 'N', k, h);
        if (q.y + q.h > b.y && q.y < bottom) {
          const at = (Math.max(b.y, q.y) + Math.min(bottom, q.y + q.h)) / 2;
          record('left', q.x + q.w, b.x, at);
          record('right', right, q.x, at);
        }
        if (q.x + q.w > b.x && q.x < right) {
          const at = (Math.max(q.x, b.x) + Math.min(right, q.x + q.w)) / 2;
          record('top', q.y + q.h, b.y, at);
          record('bottom', bottom, q.y, at);
        }
      }
      for (const [side, n] of Object.entries(nearest)) {
        if (side === 'left' || side === 'right') {
          const y = Math.abs(n.across - cy) < 12 ? cy + 11 : n.across;
          add(n.start, y, n.end, y, n.dist / k, true);
        } else {
          const x = Math.abs(n.across - cx) < 18 ? cx + 18 : n.across;
          add(x, n.start, x, n.end, n.dist / k, true);
        }
      }
    }
  } else {
    const behind = wallFaces(room, wall, active)
      .filter((f) => f.u0 * k <= cx + 1 && f.u1 * k >= cx - 1 && f.depth <= (b.depth || 0) + 1)
      .pop();
    const lo = behind ? behind.u0 * k : 0,
      hi = behind ? behind.u1 * k : w;
    add(lo, cy, b.x, cy, (b.x - lo) / k);
    add(right, cy, hi, cy, (hi - right) / k);
    add(cx, bottom, cx, b.floor, b.s.elevCm);
  }
  return list.map((l, i) => (
    <React.Fragment key={i}>
      <View
        style={{
          ...box(l.x, l.y, Math.max(1, l.endX - l.x), Math.max(1, l.endY - l.y)),
          backgroundColor: l.color,
        }}
      />
      <View
        style={{
          position: 'absolute',
          left: (l.x + l.endX) / 2 - 32,
          top: (l.y + l.endY) / 2 - 7,
          width: 64,
          alignItems: 'center',
        }}
      >
        <T
          bold
          size={10}
          color={l.color}
          style={{ backgroundColor: '#fffffff0', borderRadius: 3, paddingHorizontal: 2 }}
        >
          {gap(l.cm, unit)}
        </T>
      </View>
    </React.Fragment>
  ));
}

// Control points: a dot at the middle of every wall section, a square at every corner.
function makeHandles(room, k) {
  const lay = layoutOf(room);
  const pieces = wallPieces(room);
  const out = [];
  lay.edges.forEach((es, s) =>
    es.forEach((e) => {
      const count = clamp(Math.round(e.len / 80), 1, 6);
      for (let j = 0; j < count; j++) {
        const t0 = Math.round((e.len * j) / count),
          t1 = Math.round((e.len * (j + 1)) / count);
        const mid = posAt(e, (t0 + t1) / 2);
        const piece = pieces.find((p) => p.s === s && p.e.i === e.i && mid >= p.lo - EPS && mid <= p.hi + EPS);
        if (!piece || !wallIsFree(piece, mid)) continue;
        // A door or window sitting on the dot is dragged instead of the wall.
        const covered = lay.openings.some(
          (o) =>
            o.dir === e.dir &&
            Math.abs((o.dir === 'h' ? o.y : o.x) - e.coord) < 1.5 &&
            Math.abs((o.dir === 'h' ? o.x : o.y) - mid) < o.w / 2 + 8 / k,
        );
        if (covered) continue;
        const x = e.dir === 'h' ? mid : e.coord,
          y = e.dir === 'h' ? e.coord : mid;
        out.push({
          id: 's' + s + '_' + e.i + '_' + j,
          kind: 'section',
          s,
          e,
          t0,
          t1,
          x: x * k + e.nx * (WALL / 2),
          y: y * k + e.ny * (WALL / 2),
        });
      }
      const [vx, vy] = e.a;
      const shared = lay.polys.some((q, qi) => qi !== s && pointInPoly([vx, vy], q));
      if (!shared)
        out.push({
          id: 'c' + s + '_' + e.i,
          kind: 'corner',
          s,
          v: e.i,
          e,
          x: vx * k,
          y: vy * k,
        });
    }),
  );
  return out;
}
const touchDistance = (t) =>
  t?.length >= 2 ? Math.hypot(t[1].pageX - t[0].pageX, t[1].pageY - t[0].pageY) : 0;
export default function Stage({
  room,
  prefs,
  mode = 'plan',
  wall = 'N',
  level = 'All',
  full = false,
  selected,
  pan = false,
  readonly = false,
  maker = false,
  pick = null,
  viewSpace = null,
  onPick,
  onMove,
  onList,
  onPlanPick,
  onPlan,
  onPreview,
}) {
  const [size, setSize] = useState({ width: 0, height: 0 }),
    [camera, setCamera] = useState(identity),
    [live, setLive] = useState(null),
    [edit, setEdit] = useState(null),
    [frozen, setFrozen] = useState(null),
    [hover, setHover] = useState(null),
    [turning, setTurning] = useState(null);
  const drag = useRef(null),
    plane = useRef(null),
    handlesRef = useRef([]);
  useEffect(() => {
    setCamera(identity);
    setLive(null);
    setEdit(null);
    setFrozen(null);
    drag.current = null;
  }, [room.id, mode, wall, room.studioId]);
  const isPlan = mode === 'plan',
    studio = studioOf(room),
    span = isPlan || wall === 'N' || wall === 'S' ? room.roomW : room.roomD;
  const height = isPlan ? room.roomD : room.ceilH / 0.85,
    padding = readonly ? 8 : maker && isPlan ? 60 : 22,
    padTop = readonly ? padding : Math.max(padding, 46); // clear of the Items and zoom buttons
  const fit = Math.max(
    0.001,
    Math.min((size.width - 2 * padding) / span, (size.height - padTop - padding) / height) * camera.zoom,
  );
  const k = frozen ? frozen.k : fit;
  const w = span * k,
    h = height * k;
  const left = frozen ? frozen.left : (size.width - w) / 2 + camera.x,
    top = frozen ? frozen.top : padTop + (size.height - padTop - padding - h) / 2 + camera.y;
  const shown = edit ? edit.room : room; // geometry as it is while a wall is being dragged
  const r = live ? { ...shown, stickers: live } : shown;
  const active = isPlan ? null : viewerSpace(r, selected, viewSpace);
  const boxes = visible(r, mode, wall, level, full || readonly, active).map((s) =>
    objectBox(s, r, isPlan, wall, k, h),
  );
  const picked = boxes.find((b) => b.s.id === selected);
  const makerOn = maker && isPlan && !readonly;
  // The turn handle sits on the bottom-right corner of the selected piece.
  const turnHandle =
    picked && isPlan && !readonly && !makerOn && !pan && !picked.s.isLocked
      ? (() => {
          const t = (picked.rotate * Math.PI) / 180,
            cx = picked.x + picked.w / 2,
            cy = picked.y + picked.h / 2,
            hx = picked.iw / 2,
            hy = picked.ih / 2;
          const x = cx + hx * Math.cos(t) - hy * Math.sin(t),
            y = cy + hx * Math.sin(t) + hy * Math.cos(t);
          const len = Math.hypot(x - cx, y - cy) || 1;
          return { x: x + ((x - cx) / len) * 6, y: y + ((y - cy) / len) * 6, cx, cy };
        })()
      : null;
  const handles = makerOn ? makeHandles(shown, k) : [];
  handlesRef.current = handles;
  function zoomBy(factor) {
    setCamera((c) => {
      const zoom = clamp(c.zoom * factor, 0.7, 3.5);
      return { zoom, x: (c.x * zoom) / c.zoom, y: (c.y * zoom) / c.zoom };
    });
  }
  const view = useRef({ left, top });
  view.current = { left, top };
  useEffect(() => {
    const node = plane.current;
    if (Platform.OS !== 'web' || readonly || !node?.addEventListener) return;
    const wheel = (e) => {
      e.preventDefault();
      zoomBy(e.deltaY > 0 ? 0.91 : 1.1);
    };
    const moveOver = (e) => {
      if (drag.current) return;
      const rect = node.getBoundingClientRect();
      const x = e.clientX - rect.left - view.current.left,
        y = e.clientY - rect.top - view.current.top;
      const hit = handlesRef.current.find((hd) => Math.hypot(hd.x - x, hd.y - y) <= 11);
      setHover((old) => {
        const id = hit ? hit.id : null;
        return (old && old.id) === id ? old : hit || null;
      });
    };
    const leave = () => setHover(null);
    node.addEventListener('wheel', wheel, { passive: false });
    node.addEventListener('mousemove', moveOver);
    node.addEventListener('mouseleave', leave);
    return () => {
      node.removeEventListener('wheel', wheel);
      node.removeEventListener('mousemove', moveOver);
      node.removeEventListener('mouseleave', leave);
    };
  }, [readonly, size.width]);
  const stepCm = prefs.snapOn ? (prefs.unit === 'imperial' ? 5.08 : 5) : 1;
  function startMaker(n, x, y) {
    const radius = Platform.OS === 'web' ? 11 : 20;
    const lay = layoutOf(room);
    let best = null;
    for (const hd of handlesRef.current) {
      const dist = Math.hypot(hd.x - x, hd.y - y);
      if (dist <= radius && (!best || dist < best.dist)) best = { hd, dist };
    }
    const base = { px: n.pageX, py: n.pageY, moved: false, room, k, camera, pinch: touchDistance(n.touches), x, y };
    if (best) {
      drag.current = { ...base, kind: 'handle', handle: best.hd, start: null };
      setFrozen({ k, left, top });
      return;
    }
    const op = openingAt(lay.openings, x / k, y / k, 8 / k);
    if (op) {
      drag.current = { ...base, kind: 'opening', id: op.id, start: null };
      setFrozen({ k, left, top });
      return;
    }
    let near = null;
    for (const p of wallPieces(room)) {
      const b = p.e.dir === 'h' ? [p.lo * k, p.e.coord * k + p.e.ny * (WALL / 2)] : [p.e.coord * k + p.e.nx * (WALL / 2), p.lo * k];
      const dist =
        p.e.dir === 'h'
          ? Math.hypot(Math.max(p.lo * k - x, 0, x - p.hi * k), y - b[1])
          : Math.hypot(x - b[0], Math.max(p.lo * k - y, 0, y - p.hi * k));
      if (dist <= 9 && (!near || dist < near.dist)) near = { p, dist };
    }
    if (near) {
      const e = near.p.e;
      drag.current = {
        ...base,
        kind: 'wall',
        piece: near.p,
        handle: { kind: 'section', s: near.p.s, e, t0: 0, t1: e.len },
        start: null,
      };
      setFrozen({ k, left, top });
      return;
    }
    drag.current = { ...base, kind: 'camera', start: null };
  }
  function start(e) {
    const n = e.nativeEvent,
      x = n.locationX - left,
      y = n.locationY - top;
    if (makerOn) return startMaker(n, x, y);
    if (turnHandle && Math.hypot(x - turnHandle.x, y - turnHandle.y) <= (Platform.OS === 'web' ? 16 : 24)) {
      drag.current = {
        kind: 'rotate',
        px: n.pageX,
        py: n.pageY,
        x,
        y,
        cx: turnHandle.cx,
        cy: turnHandle.cy,
        s: picked.s,
        a0: Math.atan2(y - turnHandle.cy, x - turnHandle.cx),
        rot0: turnOf(picked.s),
        moved: false,
        pinch: touchDistance(n.touches),
      };
      return;
    }
    const hits = boxes
      .filter((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h)
      .reverse();
    const current = hits.find((b) => b.s.id === selected);
    drag.current = {
      px: n.pageX,
      py: n.pageY,
      hits,
      start: !pan && current && !current.s.isLocked ? current.s : null,
      camera,
      k,
      moved: false,
      pinch: touchDistance(n.touches),
    };
  }
  function dragWall(g, dx, dy) {
    const base = g.room,
      lay = layoutOf(base),
      hd = g.handle;
    let result;
    if (hd.kind === 'corner') {
      const args = { s: hd.s, v: hd.v };
      result = solveCorner(base, { ...args, dx: dx / g.k, dy: dy / g.k }, stepCm);
      if (!result.error) g.commit = { op: 'corner', ...args, dx: result.dx, dy: result.dy };
    } else {
      const e = lay.edges[hd.s][hd.e.i];
      const want = (dx * e.nx + dy * e.ny) / g.k;
      const snapped = snapWall(base, e, want, stepCm, 8 / g.k);
      const args = { s: hd.s, e: e.i, t0: hd.t0, t1: hd.t1 };
      result = solveSection(base, args, snapped.d, stepCm);
      if (!result.error) {
        g.commit = { op: 'section', ...args, d: result.d };
        result.guide = snapped.guide;
      }
    }
    if (result.error) {
      setEdit((old) => (old ? { ...old, blocked: result.error } : old));
      return;
    }
    const pv = previewRoom(base, result);
    const info = {
      room: pv,
      handle: { ...hd, e: hd.kind === 'corner' ? hd.e : lay.edges[hd.s][hd.e.i] },
      guide: result.guide ?? null,
      d: result.d,
      dx: result.dx,
      dy: result.dy,
      blocked: null,
      at: [g.x + dx, g.y + dy],
    };
    setEdit(info);
    onPreview && onPreview(pv);
  }
  function move(e) {
    const g = drag.current;
    if (!g) return;
    const n = e.nativeEvent,
      dist = touchDistance(n.touches);
    if (dist) {
      g.moved = true;
      if (!g.pinch) {
        g.pinch = dist;
        g.camera = camera;
      }
      const zoom = clamp((g.camera.zoom * dist) / g.pinch, 0.7, 3.5);
      setCamera({ ...g.camera, zoom });
      return;
    }
    if (g.pinch) return;
    const dx = n.pageX - g.px,
      dy = n.pageY - g.py;
    if (!g.moved && Math.hypot(dx, dy) < 3) return;
    g.moved = true;
    if (g.kind === 'rotate') {
      // turn to any whole degree, settling on square angles when close to one
      const a = Math.atan2(g.y + dy - g.cy, g.x + dx - g.cx);
      let deg = (((Math.round(g.rot0 + ((a - g.a0) * 180) / Math.PI) % 360) + 360) % 360);
      const square = Math.round(deg / 90) * 90;
      if (Math.abs(deg - square) <= 3) deg = square % 360;
      const result = moveItem(room, g.s.id, { rotDeg: deg });
      if (result) {
        g.next = result.main;
        setLive(result.stickers);
      }
      setTurning({ deg, blocked: !result });
      return;
    }
    if (g.kind === 'handle' || g.kind === 'wall') return dragWall(g, dx, dy);
    if (g.kind === 'opening') {
      const res = dragOpening(g.room, g.id, (g.x + dx) / g.k, (g.y + dy) / g.k);
      if (res) {
        g.drop = [(g.x + dx) / g.k, (g.y + dy) / g.k];
        const lay = layoutOf(g.room);
        setEdit({ room: previewRoom(g.room, { spaces: res.spaces || lay.spaces, openings: res.openings }), guide: null, blocked: null });
      }
      return;
    }
    if (!g.start) {
      setCamera({
        ...g.camera,
        x: clamp(g.camera.x + dx, -size.width, size.width),
        y: clamp(g.camera.y + dy, -size.height, size.height),
      });
      return;
    }
    const s = g.start,
      du = dx / g.k,
      dv = dy / g.k;
    let { xCm, yCm, elevCm } = s;
    if (isPlan) {
      xCm += du;
      yCm += dv;
    } else {
      if (wall === 'N' || wall === 'S') xCm += wall === 'N' ? du : -du;
      else yCm += wall === 'E' ? du : -du;
      if (['ceiling', 'wall', 'decor'].includes(byId(s.itemId).zone)) elevCm -= dv;
    }
    const result = moveItem(room, s.id, {
      xCm: snap(xCm, prefs),
      yCm: snap(yCm, prefs),
      elevCm: isPlan ? elevCm : snap(elevCm, prefs),
    });
    if (result) {
      g.next = result.main;
      setLive(result.stickers);
    }
  }
  function end() {
    const g = drag.current;
    if (!g) return;
    drag.current = null;
    if (g.kind === 'rotate') {
      if (g.next && g.moved) onMove(g.next); // keeps the last angle that fitted
      setLive(null);
      setTurning(null);
      return;
    }
    if (g.kind === 'handle' || g.kind === 'wall' || g.kind === 'opening' || g.kind === 'camera') {
      if (g.moved && g.kind === 'opening' && g.drop)
        onPlan({ op: 'drag', id: g.id, x: g.drop[0], y: g.drop[1] });
      else if (g.moved && g.commit && !g.pinch) {
        const c = g.commit;
        if (c.d || c.dx || c.dy) onPlan(c);
      }
      else if (!g.moved) {
        const lay = layoutOf(room);
        if (g.kind === 'opening') onPlanPick({ kind: 'opening', id: g.id });
        else if (g.kind === 'handle' || g.kind === 'wall') {
          const e = lay.edges[g.handle.s][g.handle.e.i];
          const [a, b] = [posAt(e, g.handle.t0), posAt(e, g.handle.t1)];
          onPlanPick({ kind: 'wall', dir: e.dir, coord: e.coord, c0: Math.min(a, b), c1: Math.max(a, b) });
        } else {
          const at = [g.x / g.k, g.y / g.k];
          const inside = lay.spaces.find((sp) => pointInPoly(at, sp.poly));
          onPlanPick(inside ? { kind: 'space', id: inside.id } : null);
        }
      }
      setEdit(null);
      setFrozen(null);
      setLive(null);
      onPreview && onPreview(null);
      return;
    }
    if (g.next && !g.pinch) onMove(g.next);
    else if (!g.moved) {
      const index = g.hits.findIndex((b) => b.s.id === selected);
      onPick(
        !g.hits.length || (g.hits.length === 1 && index === 0)
          ? null
          : g.hits[(index + 1) % g.hits.length].s.id,
      );
    }
    setLive(null);
  }
  const hot = edit && edit.handle ? edit.handle : hover;
  const hotSection =
    hot && hot.kind !== 'corner'
      ? { e: hot.e, t0: hot.t0, t1: hot.t1 }
      : hot && hot.kind === 'corner'
        ? { e: hot.e, t0: 0, t1: hot.e.len }
        : null;
  const [ox0, oy0, ox1, oy1] = shown.roomW
    ? layoutOf(shown).polys.flat().reduce(
        (b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)],
        [Infinity, Infinity, -Infinity, -Infinity],
      )
    : [0, 0, 0, 0];
  return (
    <View
      onLayout={(e) => setSize(e.nativeEvent.layout)}
      style={{ flex: 1, overflow: 'hidden', backgroundColor: '#e7e4dc' }}
    >
      {size.width > 0 && (
        <View pointerEvents="none" style={box(left, top, w, h)}>
          {isPlan ? (
            <Blueprint
              room={shown}
              studio={studio}
              k={k}
              wall={wall}
              grid={!readonly && prefs.showGrid}
              unit={prefs.unit}
              maker={makerOn}
              pick={pick}
              hover={hotSection}
              edit={edit}
            />
          ) : (
            <View style={{ ...box(-3, -3, w + 6, h + 6), borderWidth: 3, borderColor: '#2d312e' }}>
              <Elevation room={shown} studio={studio} wall={wall} w={w} h={h} k={k} active={active} />
            </View>
          )}
          {boxes.map((b) => {
            const active = b.s.id === selected && !makerOn,
              iw = isPlan ? b.iw : b.w,
              ih = isPlan ? b.ih : b.h;
            const opacity = makerOn ? 0.55 : !readonly && !active && b.far ? 0.58 : 1;
            return (
              <React.Fragment key={b.s.id}>
                {!isPlan && b.i.zone === 'ceiling' && (
                  <View
                    style={{
                      ...box(b.x + b.w / 2, 0, 1.5, Math.max(1, b.y + b.h * 0.1)),
                      backgroundColor: '#444',
                      opacity,
                    }}
                  />
                )}
                <View style={{ ...box(b.x, b.y, b.w, b.h), opacity }}>
                  <Art
                    item={b.i}
                    variant={b.variant}
                    style={{
                      ...box((b.w - iw) / 2, (b.h - ih) / 2, iw, ih),
                      transform: [{ rotate: (b.rotate || 0) + 'deg' }, { scaleX: b.flip ? -1 : 1 }],
                    }}
                  />
                  {active && (
                    <View
                      style={{
                        ...box((b.w - iw) / 2, (b.h - ih) / 2, iw, ih),
                        transform: [{ rotate: (b.rotate || 0) + 'deg' }],
                        borderWidth: 2,
                        borderColor: b.s.isLocked ? C.amber : C.accent,
                        borderRadius: 3,
                        backgroundColor: '#2d6a4f14',
                      }}
                    />
                  )}
                  {b.s.isLocked && (
                    <View
                      style={{
                        position: 'absolute',
                        right: -3,
                        top: -3,
                        borderRadius: 8,
                        padding: 2,
                        backgroundColor: C.amber,
                      }}
                    >
                      <Icon name="lock" size={9} color="white" />
                    </View>
                  )}
                  {isPlan && !readonly && b.i.zone !== 'rug' && b.s.elevCm > 0 && (
                    <T
                      size={8}
                      bold
                      color={C.blue}
                      style={{ position: 'absolute', bottom: 2, left: 2, backgroundColor: '#fffd' }}
                    >
                      ↑{gap(b.s.elevCm, prefs.unit)}
                    </T>
                  )}
                </View>
              </React.Fragment>
            );
          })}
          {turnHandle && (
            <View
              pointerEvents="none"
              style={{
                ...box(turnHandle.x - 13, turnHandle.y - 13, 26, 26),
                borderRadius: 13,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: turning ? C.accent : '#fff',
                borderWidth: 2,
                borderColor: C.accent,
                boxShadow: '0px 1px 4px #0003',
              }}
            >
              <Icon name="rotate-right" size={15} color={turning ? '#fff' : C.accent} />
            </View>
          )}
          {turnHandle && turning && (
            <View
              pointerEvents="none"
              style={{
                position: 'absolute',
                left: turnHandle.x + 16,
                top: turnHandle.y - 12,
                backgroundColor: turning.blocked ? C.warn : C.accent,
                borderRadius: 8,
                paddingHorizontal: 8,
                paddingVertical: 3,
              }}
            >
              <T size={11} bold color="white">
                {turning.blocked ? 'No room · ' + turning.deg + '°' : turning.deg + '°'}
              </T>
            </View>
          )}
          {picked && !readonly && !makerOn && (
            <Rulers b={picked} room={r} plan={isPlan} w={w} h={h} k={k} unit={prefs.unit} wall={wall} active={active} />
          )}
          {makerOn && (
            <>
              {[
                // Kept clear of the wall length labels, which sit just outside each wall.
                { key: 'W', x: ox0 * k, y: oy0 * k - 44, w: (ox1 - ox0) * k, h: 1, cm: ox1 - ox0, flat: true },
                { key: 'D', x: ox0 * k - 66, y: oy0 * k, w: 1, h: (oy1 - oy0) * k, cm: oy1 - oy0, flat: false },
              ].map((d) => (
                <React.Fragment key={d.key}>
                  <View pointerEvents="none" style={{ ...box(d.x, d.y, d.w, d.h), backgroundColor: '#6b7280' }} />
                  <View
                    pointerEvents="none"
                    style={{ position: 'absolute', left: d.x + (d.flat ? d.w / 2 - 28 : -28), top: d.y + (d.flat ? -8 : d.h / 2 - 8), width: 56, alignItems: 'center' }}
                  >
                    <T size={10} bold style={{ backgroundColor: '#fff', borderRadius: 8, paddingHorizontal: 6, paddingVertical: 1, borderWidth: 1, borderColor: C.line }}>
                      {gap(d.cm, prefs.unit)}
                    </T>
                  </View>
                </React.Fragment>
              ))}
              {(edit && edit.handle ? makeHandles(shown, k) : handles).map((hd) => {
                const hot2 = hot && hot.id === hd.id;
                const on = hot2 || (edit && edit.handle && edit.handle.kind === hd.kind && edit.handle.s === hd.s && hd.id === edit.handle.id);
                return (
                  <View
                    key={hd.id}
                    pointerEvents="none"
                    style={{
                      ...box(hd.x - 7, hd.y - 7, 14, 14),
                      borderRadius: hd.kind === 'corner' ? 3 : 7,
                      backgroundColor: on ? '#1d4ed8' : '#fff',
                      borderWidth: 2,
                      borderColor: on ? '#1d4ed8' : '#2d312e',
                    }}
                  />
                );
              })}
              {edit && edit.at && (
                <View
                  pointerEvents="none"
                  style={{ position: 'absolute', left: edit.at[0] + 14, top: edit.at[1] - 34, backgroundColor: edit.blocked ? C.warn : '#1d4ed8', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 }}
                >
                  <T size={11} bold color="white">
                    {edit.blocked
                      ? 'Blocked'
                      : edit.handle.kind === 'corner'
                        ? gap(Math.abs(edit.dx), prefs.unit) + ' × ' + gap(Math.abs(edit.dy), prefs.unit)
                        : (edit.d >= 0 ? '+' : '−') + gap(Math.abs(edit.d), prefs.unit)}
                  </T>
                </View>
              )}
            </>
          )}
        </View>
      )}
      {!readonly && (
        <>
          <View
            ref={plane}
            testID="stage-gestures"
            style={[fill, Platform.OS === 'web' && { touchAction: 'none', userSelect: 'none' }]}
            onStartShouldSetResponder={() => true}
            onResponderGrant={start}
            onResponderMove={move}
            onResponderRelease={end}
            onResponderTerminate={end}
            onResponderTerminationRequest={() => false}
          />
          <View
            pointerEvents="box-none"
            style={{
              position: 'absolute',
              top: 8,
              left: 8,
              right: 8,
              ...row,
              justifyContent: 'space-between',
            }}
          >
            <View style={row}>
              <Btn
                small
                kind="hud"
                label={'Items (' + room.stickers.length + ')'}
                onPress={onList}
              />
              {!isPlan && boxes.length < room.stickers.length && (
                <T size={10} style={{ backgroundColor: '#fffd', padding: 4, borderRadius: 8 }}>
                  {room.stickers.length - boxes.length} behind cut
                </T>
              )}
            </View>
            <View style={{ ...row, gap: 3 }}>
              <Btn small kind="hud" label="-" access="Zoom out" onPress={() => zoomBy(0.85)} />
              <Btn small kind="hud" label="Fit" onPress={() => setCamera(identity)} />
              <Btn small kind="hud" label="+" access="Zoom in" onPress={() => zoomBy(1.18)} />
            </View>
          </View>
        </>
      )}
    </View>
  );
}
