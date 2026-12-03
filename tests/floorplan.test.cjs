const test = require('node:test');
const assert = require('node:assert/strict');
const geo = require('../src/geometry');
const P = require('../src/planner');
const { initialState, reduce } = require('../src/state');

const {
  byId,
  newRoom,
  studios,
  layoutOf,
  floorArea,
  roomSize,
  sectionEdit,
  cornerEdit,
  solveSection,
  solveCorner,
  shapeEdit,
  addSpaceEdit,
  removeSpaceEdit,
  commitEdit,
  withLayout,
  wallFaces,
  faceOpenings,
  moveItem,
} = P;
const living = studios.find((s) => s.id === 'std_living');
const blank = () => newRoom(); // 4 m x 4 m, no windows
const area = (room) => Math.round(floorArea(room));
const plan = (state, change) => reduce(state, { type: 'plan', ...change });
const north = (room) => layoutOf(room).edges[0].find((e) => e.wall === 'N');
// the first edge with this outward direction and a coordinate, for readable tests
const edgeAt = (room, s, wall, coord) =>
  layoutOf(room).edges[s].find((e) => e.wall === wall && Math.abs(e.coord - coord) < 0.5);

test('a middle section of a wall moves on its own and the neighbours stay straight', () => {
  const room = blank();
  const out = sectionEdit(room, { s: 0, e: 0, t0: 150, t1: 250, d: 60 });
  assert.equal(out.error, undefined);
  assert.deepEqual(out.spaces[0].poly, [[0, 0], [150, 0], [150, -60], [250, -60], [250, 0], [400, 0], [400, 400], [0, 400]]);
  const { room: next } = commitEdit(room, out);
  assert.equal(next.roomW, 400);
  assert.equal(next.roomD, 460); // the bump grew the overall depth
  assert.equal(area(next), 160000 + 100 * 60);
  assert.equal(roomSize(next, 'metric'), '4.0 × 4.6 m (16.6 m²)');
  for (const e of layoutOf(next).edges[0]) assert.ok(e.dir === 'h' || e.dir === 'v');
  // dragging back to where it started restores the plain rectangle
  const back = sectionEdit(room, { s: 0, e: 0, t0: 150, t1: 250, d: 0 });
  assert.deepEqual(back.spaces[0].poly, [[0, 0], [400, 0], [400, 400], [0, 400]]);
});

test('whole walls, corners and the minimum wall length behave', () => {
  const room = blank();
  const tall = sectionEdit(room, { s: 0, e: 1, t0: 0, t1: 400, d: 100 }); // east wall out
  assert.equal(commitEdit(room, tall).room.roomW, 500);
  const corner = cornerEdit(room, { s: 0, v: 2, dx: 50, dy: 80 }); // bottom-right corner
  const grown = commitEdit(room, corner).room;
  assert.deepEqual([grown.roomW, grown.roomD], [450, 480]);
  assert.ok(layoutOf(grown).plain); // still a plain rectangle...
  assert.deepEqual(grown.base, [0, 0, 400, 400]); // ...that remembers its original size for Reset Floor Plan
  assert.equal(sectionEdit(room, { s: 0, e: 0, t0: 150, t1: 250, d: 30 }).error, 'short');
  assert.ok(sectionEdit(room, { s: 0, e: 1, t0: 0, t1: 400, d: -380 }).error); // walls would be too short
  // a drag that goes too far stops at the last legal step
  const solved = solveSection(room, { s: 0, e: 1, t0: 0, t1: 400 }, -390, 5);
  assert.equal(solved.d, -300);
  const shrunk = solveCorner(room, { s: 0, v: 2, dx: -390, dy: -390 }, 5);
  assert.ok(shrunk.dx >= -300 && shrunk.dy >= -300 && !shrunk.error);
});

test('L, T, U and stepped plans come from dragging sections', () => {
  const room = blank();
  const l = commitEdit(room, sectionEdit(room, { s: 0, e: 1, t0: 0, t1: 200, d: -150 })).room;
  assert.equal(area(l), 160000 - 150 * 200);
  const stepped = commitEdit(l, sectionEdit(l, { s: 0, e: layoutOf(l).edges[0].findIndex((e) => e.wall === 'E' && e.coord === 250), t0: 0, t1: 100, d: -100 })).room;
  assert.equal(stepped.spaces[0].poly.length, 8);
  const u = commitEdit(room, sectionEdit(room, { s: 0, e: 0, t0: 140, t1: 260, d: -200 })).room;
  assert.equal(area(u), 160000 - 120 * 200);
  for (const kind of ['rect', 'l', 'u', 't']) {
    const out = shapeEdit(room, { s: 0, kind });
    assert.equal(out.error, undefined, kind);
    assert.equal(Math.round(geo.polyArea(out.spaces[0].poly)), Math.round(geo.polyArea(geo.shapePoly(kind, 400, 400))));
  }
  assert.ok(floorArea(commitEdit(room, shapeEdit(room, { s: 0, kind: 'l' })).room) < 160000);
});

test('attaching spaces to every side keeps the plan at the origin and recalculates the area', () => {
  let room = blank();
  const sides = ['N', 'E', 'S', 'W'];
  let total = 160000;
  for (const wall of sides) {
    const lay = layoutOf(room);
    const idx = lay.edges[0].findIndex((e) => e.wall === wall && e.len >= 300);
    const out = addSpaceEdit(room, { s: 0, e: idx, shape: 'rect', w: 200, d: 150, offset: (lay.edges[0][idx].len - 200) / 2 });
    assert.equal(out.error, undefined, wall);
    room = commitEdit(room, out).room;
    total += 200 * 150;
    assert.equal(area(room), total, wall);
    const [x0, y0] = geo.bboxOf(layoutOf(room).polys);
    assert.deepEqual([x0, y0], [0, 0], 'plan starts at 0,0 after attaching ' + wall);
  }
  assert.equal(layoutOf(room).spaces.length, 5);
  assert.deepEqual([room.roomW, room.roomD], [700, 700]);
  assert.equal(geo.layoutProblem(layoutOf(room).polys), null);
});

test('spaces cannot overlap, float free or be removed if that cuts the plan in two', () => {
  const room = blank();
  const e = layoutOf(room).edges[0].findIndex((x) => x.wall === 'S');
  const added = commitEdit(room, addSpaceEdit(room, { s: 0, e, shape: 'rect', w: 200, d: 200, offset: 100 })).room;
  const east = layoutOf(added).edges[1].findIndex((x) => x.wall === 'E');
  assert.equal(addSpaceEdit(added, { s: 0, e: east, shape: 'rect', w: 200, d: 400, offset: 0 }).error, undefined);
  const into = layoutOf(added).edges[0].findIndex((x) => x.wall === 'N');
  assert.equal(addSpaceEdit(added, { s: 0, e: into, shape: 'rect', w: 100, d: 100, offset: -300 }).error, 'fit'); // beside the wall, not on it
  const second = commitEdit(added, addSpaceEdit(added, { s: 1, e: layoutOf(added).edges[1].findIndex((x) => x.wall === 'S'), shape: 'rect', w: 200, d: 150, offset: 0 })).room;
  assert.equal(layoutOf(second).spaces.length, 3);
  assert.equal(removeSpaceEdit(second, { s: 1 }).error, 'detached'); // the last space hangs off it
  const gone = removeSpaceEdit(second, { s: 2 });
  assert.equal(gone.error, undefined);
  assert.equal(removeSpaceEdit(blank(), { s: 0 }).error, 'empty');
});

test("an added space has its own walls and does not drag the main room along", () => {
  const room = blank();
  const e = layoutOf(room).edges[0].findIndex((x) => x.wall === 'E');
  const added = commitEdit(room, addSpaceEdit(room, { s: 0, e, shape: 'rect', w: 200, d: 200, offset: 100 })).room;
  const before = layoutOf(added).polys[0];
  const far = layoutOf(added).edges[1].findIndex((x) => x.wall === 'E');
  const out = sectionEdit(added, { s: 1, e: far, t0: 0, t1: 200, d: 100 }); // its far wall out
  assert.equal(out.error, undefined);
  assert.deepEqual(out.spaces[0].poly, before); // main room untouched
  assert.equal(commitEdit(added, out).room.roomW, 400 + 300);
  // its walls shared with the main room cannot be dragged away
  const shared = layoutOf(added).edges[1].findIndex((x) => x.wall === 'W');
  assert.ok(sectionEdit(added, { s: 1, e: shared, t0: 0, t1: 200, d: 60 }).error);
  assert.deepEqual(solveSection(added, { s: 1, e: shared, t0: 0, t1: 200 }, 60, 5).d, 0);
});

test('windows and doors live on walls and follow them', () => {
  const room = newRoom(living);
  const lay = layoutOf(room);
  assert.equal(lay.openings.length, 1); // the living room window, now data instead of a picture
  const win = lay.openings[0];
  assert.equal(win.dir, 'h');
  assert.ok(Math.abs(win.x - 450 * 0.77) < 1);
  // the same window is on the north wall of both views
  const face = wallFaces(room, 'N').find((f) => f.e.coord === 0);
  assert.equal(faceOpenings(room, face, 'N')[0].o.id, win.id);
  assert.equal(wallFaces(room, 'S')[0].e.coord, 380);
  assert.equal(faceOpenings(room, wallFaces(room, 'S')[0], 'S').length, 0);
  // add a door and a window, then push the north wall out: they ride with it
  let s = { ...initialState(), room };
  s = plan(s, { op: 'add', kind: 'door' });
  const door = layoutOf(s.room).openings.find((o) => o.kind === 'door');
  assert.ok(door);
  assert.equal(layoutOf(s.room).openings.length, 2);
  const wall = layoutOf(s.room).edges[0].find((x) => x.dir === door.dir && Math.abs(x.coord - (door.dir === 'h' ? door.y : door.x)) < 1);
  s = plan(s, { op: 'section', s: 0, e: wall.i, t0: 0, t1: wall.len, d: 80 });
  const moved = layoutOf(s.room).openings.find((o) => o.id === door.id);
  assert.ok(geo.wallOf(layoutOf(s.room).polys, moved), 'the door is still on a wall');
  assert.equal(layoutOf(s.room).openings.length, 2);
  assert.equal(s.room.roomD, 380 + 80); // the wall really moved, so the door moved with it
});

test('openings can be dragged to other walls, resized, kept apart and removed', () => {
  let s = { ...initialState(), room: blank() };
  s = plan(s, { op: 'add', kind: 'window' });
  const id = s.pick.id;
  const first = layoutOf(s.room).openings[0];
  assert.equal(first.kind, 'window');
  s = plan(s, { op: 'drag', id, x: 5, y: 200 }); // onto the west wall
  const onWest = layoutOf(s.room).openings.find((o) => o.id === id);
  assert.deepEqual([onWest.dir, onWest.x], ['v', 0]);
  s = plan(s, { op: 'add', kind: 'door' });
  const door = layoutOf(s.room).openings.find((o) => o.id === s.pick.id);
  s = plan(s, { op: 'drag', id: door.id, x: 0, y: onWest.y }); // onto the window: slides clear of it
  const slid = layoutOf(s.room).openings.find((o) => o.id === door.id);
  assert.ok(!geo.clash(slid, layoutOf(s.room).openings.filter((o) => o.id !== slid.id)));
  s = plan(s, { op: 'set', id, fields: { w: 150, sill: 80 } });
  assert.equal(layoutOf(s.room).openings.find((o) => o.id === id).w, 150);
  s = plan(s, { op: 'remove', id });
  assert.equal(layoutOf(s.room).openings.length, 1);
  const crowded = plan({ ...s, room: { ...s.room, openings: [] } }, { op: 'add', kind: 'opening' });
  assert.equal(layoutOf(crowded.room).openings.length, 1);
});

test('openings that lose their wall are dropped and reported', () => {
  let s = { ...initialState(), room: newRoom(living) };
  const e = layoutOf(s.room).edges[0].findIndex((x) => x.wall === 'N');
  // pull the whole north wall in: the window comes with it
  s = plan(s, { op: 'section', s: 0, e, t0: 0, t1: 450, d: -100 });
  assert.equal(layoutOf(s.room).openings.length, 1);
  assert.equal(layoutOf(s.room).openings[0].y, 100 - 100);
  // removing a space takes the doors on its walls with it
  const east = layoutOf(s.room).edges[0].findIndex((x) => x.wall === 'E');
  s = plan(s, { op: 'addSpace', s: 0, e: east, shape: 'rect', w: 200, d: 200, offset: 20 });
  const sp = layoutOf(s.room).spaces[1];
  assert.equal(s.pick.id, sp.id);
  s = plan(s, { op: 'add', kind: 'door' });
  const wall = layoutOf(s.room).edges[1].find((x) => x.wall === 'E');
  s = plan(s, { op: 'drag', id: s.pick.id, x: wall.coord, y: wall.lo + 50 });
  const before = layoutOf(s.room).openings.length;
  s = plan(s, { op: 'removeSpace', s: 1 });
  assert.ok(layoutOf(s.room).openings.length < before);
  assert.match(s.notice.text, /no longer fit/);
});

test('furniture is pushed back onto the floor when the plan changes, in every view', () => {
  let s = { ...initialState(), room: blank() };
  s = reduce(s, { type: 'drop', item: byId('itm_sofa') });
  const sofa = s.room.stickers[0];
  assert.deepEqual([sofa.xCm, sofa.yCm], [160, 160]); // first drops are nudged off-centre
  // cut an L out of the middle of the room where the sofa stands
  const e = layoutOf(s.room).edges[0].findIndex((x) => x.wall === 'E');
  s = plan(s, { op: 'section', s: 0, e, t0: 100, t1: 300, d: -250 });
  const now = s.room.stickers[0];
  assert.ok(P.rectInFloor(s.room, P.rectOf(now)), 'sofa sits inside the new floor');
  assert.match(s.notice.text, /moved onto the floor/);
  // the wall views use the same geometry and see the notch
  const faces = wallFaces(s.room, 'E');
  assert.equal(faces.length, 3);
  assert.deepEqual(faces.map((f) => f.depth), [0, 0, 250]);
  assert.equal(P.visible(s.room, 'plan', 'N', 'All', false).length, 1);
  assert.equal(P.visible(s.room, 'wall', 'N', 'All', true).length, 1);
  // furniture cannot be dragged out of an irregular room
  const toward = moveItem(s.room, now.id, { xCm: 395, yCm: 200 }); // into the notch
  assert.ok(!toward || P.rectInFloor(s.room, P.rectOf(toward.main)));
  const slid = moveItem(s.room, now.id, { xCm: 100, yCm: 200 });
  assert.ok(slid && P.rectInFloor(s.room, P.rectOf(slid.main)));
  assert.equal(P.placement(s.room, { ...now, xCm: 350, yCm: 200 }, []).reason, 'outside');
});

test('resizing the whole plan from the dimensions dialog scales every space and opening', () => {
  let s = { ...initialState(), room: newRoom(living) };
  const east = layoutOf(s.room).edges[0].findIndex((x) => x.wall === 'E');
  s = plan(s, { op: 'addSpace', s: 0, e: east, shape: 'l', w: 200, d: 300, offset: 40 });
  const spaces = layoutOf(s.room).spaces.length;
  const w = s.room.roomW,
    d = s.room.roomD;
  s = reduce(s, { type: 'size', values: [w * 1.5, d * 1.2, 280] });
  assert.equal(layoutOf(s.room).spaces.length, spaces);
  assert.equal(s.room.roomW, Math.round(w * 1.5));
  assert.equal(s.room.ceilH, 280);
  assert.equal(geo.layoutProblem(layoutOf(s.room).polys), null);
  assert.ok(layoutOf(s.room).openings.every((o) => geo.wallOf(layoutOf(s.room).polys, o)));
  const small = reduce(s, { type: 'size', values: [200, 200, 260] });
  assert.equal(geo.layoutProblem(layoutOf(small.room).polys), null);
});

test('switching room type and saving keeps the plan in step', () => {
  let s = { ...initialState(), room: blank() };
  s = plan(s, { op: 'shape', s: 0, kind: 'l' });
  assert.equal(layoutOf(s.room).polys[0].length, 6);
  s = { ...s, disk: { ...s.disk, user: { id: 'u', name: 'u', email: 'u@u' } } };
  s = reduce(s, { type: 'save', fields: { title: 'Plan' } });
  const saved = JSON.parse(JSON.stringify(s.disk.rooms[0]));
  const loaded = reduce(initialState(), { type: 'load', room: saved });
  assert.deepEqual(layoutOf(loaded.room).polys, layoutOf(s.room).polys);
  assert.equal(roomSize(loaded.room, 'metric'), roomSize(s.room, 'metric'));
  const reset = reduce(s, { type: 'switch', studioId: 'std_living', keep: true });
  assert.equal(reset.room.spaces, undefined);
  assert.equal(layoutOf(reset.room).openings.length, 1);
});

// ---------------------------------------------------------------------------
// Stacking and collisions
const drop = (state, id) => reduce(state, { type: 'drop', item: byId(id) });
const only = (state, id) => state.room.stickers.find((x) => x.itemId === id);

test('wall shelves stack above each other and the other views show the height', () => {
  let s = { ...initialState(), room: blank() };
  s = drop(s, 'itm_wshelf');
  s = drop(s, 'itm_wshelf');
  s = drop(s, 'itm_wshelf');
  const [a, b, c] = s.room.stickers;
  assert.equal(a.elevCm, 135);
  assert.ok(b.elevCm === 153 || b.elevCm === 117, 'second shelf sits right above or below');
  assert.notEqual(c.elevCm, b.elevCm);
  assert.notEqual(c.elevCm, a.elevCm);
  const ranges = s.room.stickers.map((x) => [x.elevCm, x.elevCm + 18]).sort((p, q) => p[0] - q[0]);
  for (let i = 1; i < ranges.length; i++) assert.ok(ranges[i][0] >= ranges[i - 1][1], 'no shelves overlap in height');
  // the wall view puts them at different heights; the plan shows each with its height
  assert.equal(new Set(s.room.stickers.map((x) => x.elevCm)).size, 3);
  assert.equal(P.visible(s.room, 'wall', 'N', 'All', true).length, 3);
  assert.equal(P.visible(s.room, 'plan', 'N', 'Upper', false).length, 3);
});

test('a piece dropped on a table rests on it, carries along, and falls when the table goes', () => {
  let s = { ...initialState(), room: blank() };
  s = drop(s, 'itm_dtable');
  const table = s.room.stickers[0];
  s = reduce(s, { type: 'item', id: table.id, op: 'coords', fields: { xCm: 150, yCm: 150 } });
  s = drop(s, 'itm_plant'); // lands next to the table
  const plant = only(s, 'itm_plant');
  s = reduce(s, { type: 'item', id: plant.id, op: 'coords', fields: { xCm: 150, yCm: 150 } });
  const onTop = only(s, 'itm_plant');
  assert.equal(onTop.onId, table.id);
  assert.equal(onTop.elevCm, byId('itm_dtable').hCm);
  // move the table: the plant goes with it
  s = reduce(s, { type: 'item', id: table.id, op: 'coords', fields: { xCm: 250, yCm: 250 } });
  const carried = only(s, 'itm_plant');
  assert.deepEqual([carried.xCm, carried.yCm, carried.elevCm], [250, 250, 75]);
  // the plant on the table shows at table height in the wall view
  const p = P.projection(carried, s.room, 'N');
  assert.equal(p.depth, 250);
  // delete the table: the plant falls to the floor
  s = reduce(s, { type: 'item', id: table.id, op: 'delete' });
  const fallen = only(s, 'itm_plant');
  assert.deepEqual([fallen.onId, fallen.elevCm], [null, 0]);
  // pick the plant back up and put it down away from anything
  s = reduce(s, { type: 'item', id: fallen.id, op: 'coords', fields: { xCm: 80, yCm: 80 } });
  assert.equal(only(s, 'itm_plant').elevCm, 0);
});

test('collisions are blocked, and so are stacks that reach the ceiling', () => {
  let s = { ...initialState(), room: blank() };
  s = drop(s, 'itm_sofa');
  s = drop(s, 'itm_armchair');
  const sofa = only(s, 'itm_sofa'),
    chair = only(s, 'itm_armchair');
  assert.ok(P.placement(s.room, chair, s.room.stickers.filter((x) => x.id !== chair.id)).ok);
  // an armchair cannot be pushed into the sofa
  const others = s.room.stickers.filter((x) => x.id !== chair.id);
  const into = moveItem(s.room, chair.id, { xCm: sofa.xCm + 30, yCm: sofa.yCm });
  assert.ok(!into || P.placement(s.room, into.main, others).ok, 'a move into the sofa is refused or pushed clear');
  assert.equal(P.placement(s.room, { ...chair, xCm: sofa.xCm + 30, yCm: sofa.yCm }, others).reason, 'collision');
  const blocked = reduce(s, { type: 'item', id: chair.id, op: 'coords', fields: { xCm: sofa.xCm, yCm: sofa.yCm } });
  const after = only(blocked, 'itm_armchair');
  assert.ok(!(Math.abs(after.xCm - sofa.xCm) < 20 && Math.abs(after.yCm - sofa.yCm) < 20), 'armchair is not inside the sofa');
  // two tall shelves cannot be stacked under a 260 cm ceiling
  let t = { ...initialState(), room: blank() };
  t = drop(t, 'itm_shelf');
  const tall = t.room.stickers[0];
  assert.equal(reduce(t, { type: 'item', id: tall.id, op: 'stack' }).room.stickers.length, 1);
  assert.match(reduce(t, { type: 'item', id: tall.id, op: 'stack' }).notice.text, /no room/);
  // with a taller ceiling the second shelf goes on top
  t = { ...t, room: { ...t.room, ceilH: 410 } };
  const stacked = reduce(t, { type: 'item', id: tall.id, op: 'stack' });
  assert.equal(stacked.room.stickers.length, 2);
  assert.equal(stacked.room.stickers[1].elevCm, byId('itm_shelf').hCm);
  assert.equal(stacked.room.stickers[1].onId, tall.id);
  // chairs tuck under a table; a sofa still cannot go on top of one
  let u = { ...initialState(), room: blank() };
  u = drop(u, 'itm_dtable');
  u = drop(u, 'itm_dchair');
  const dchair = only(u, 'itm_dchair'),
    table = only(u, 'itm_dtable');
  const tucked = moveItem(u.room, dchair.id, { xCm: table.xCm, yCm: table.yCm });
  assert.ok(tucked);
  assert.equal(tucked.main.elevCm, 0);
});

test('stacked pieces keep their links when a room is remixed or turned', () => {
  let s = { ...initialState(), room: blank() };
  s = drop(s, 'itm_dtable');
  const table = s.room.stickers[0];
  s = drop(s, 'itm_nstand');
  const stand = only(s, 'itm_nstand');
  s = reduce(s, { type: 'item', id: stand.id, op: 'coords', fields: { xCm: table.xCm, yCm: table.yCm } });
  assert.equal(only(s, 'itm_nstand').onId, table.id);
  const remixed = reduce(initialState(), { type: 'remix', room: s.room });
  const [rt, rs] = [remixed.room.stickers.find((x) => x.itemId === 'itm_dtable'), remixed.room.stickers.find((x) => x.itemId === 'itm_nstand')];
  assert.equal(rs.onId, rt.id);
  assert.notEqual(rt.id, table.id);
  const turned = reduce(s, { type: 'item', id: table.id, op: 'turn' });
  assert.equal(turned.room.stickers.find((x) => x.id === table.id).rotDeg, 90);
  assert.ok(P.rectInFloor(turned.room, P.rectOf(turned.room.stickers[0])));
});

test('wall views look from one space, so a neighbour\'s shared wall never hides the far wall', () => {
  let s = { ...initialState(), room: blank() };
  const east = layoutOf(s.room).edges[0].findIndex((x) => x.wall === 'E');
  s = plan(s, { op: 'addSpace', s: 0, e: east, shape: 'rect', w: 200, d: 200, offset: 100 });
  s = plan(s, { op: 'add', kind: 'door' }); // lands on the longest wall
  const room = s.room;
  assert.equal(layoutOf(room).spaces.length, 2);
  // from the main room looking west: its own west wall only (the neighbour's west wall is the shared one behind the camera)
  const fromMain = wallFaces(room, 'W', 0);
  assert.deepEqual(fromMain.map((f) => [f.s, f.depth]), [[0, 0]]);
  // from the added room looking west the shared wall is the near wall
  const fromAdded = wallFaces(room, 'W', 1);
  assert.deepEqual(fromAdded.map((f) => [f.s, f.depth]), [[0, 0], [1, 400]]); // the main room's far wall shows around it
  // looking east from the main room you see its own shared wall; the added room's far wall shows through behind it
  assert.deepEqual(wallFaces(room, 'E', 0).map((f) => f.s), [1, 0]);
  // pieces in the other space are on the far side of a wall
  s = reduce(s, { type: 'drop', item: byId('itm_plant') });
  assert.equal(P.spaceAt(s.room, s.room.stickers[0].xCm, s.room.stickers[0].yCm), 0);
  assert.equal(P.visible(s.room, 'wall', 'N', 'All', true, 0).length, 1);
  assert.equal(P.visible(s.room, 'wall', 'N', 'All', true, 1).length, 0);
  assert.equal(P.viewerSpace(s.room, s.room.stickers[0].id, null), 0);
  assert.equal(P.viewerSpace(s.room, null, layoutOf(s.room).spaces[1].id), 1);
});

test('reset floor plan returns the original room and removes only furniture outside it', () => {
  let s = { ...initialState(), room: newRoom(living) };
  s = reduce(s, { type: 'drop', item: byId('itm_sofa') });
  const sofa = s.room.stickers[0];
  const east = layoutOf(s.room).edges[0].findIndex((x) => x.wall === 'E');
  s = plan(s, { op: 'addSpace', s: 0, e: east, shape: 'l', w: 200, d: 300, offset: 40 });
  // a plant standing in the added space
  s = reduce(s, { type: 'drop', item: byId('itm_plant') });
  const [ax0, ay0, ax1, ay1] = geo.bboxOf([layoutOf(s.room).polys[1]]);
  const plant = s.room.stickers.find((x) => x.itemId === 'itm_plant');
  s = reduce(s, { type: 'item', id: plant.id, op: 'coords', fields: { xCm: (ax0 + ax1) / 2, yCm: ay0 + 40 } });
  assert.equal(P.spaceAt(s.room, s.room.stickers[1].xCm, s.room.stickers[1].yCm), 1);
  s = plan(s, { op: 'add', kind: 'door' });
  s = plan(s, { op: 'section', s: 0, e: layoutOf(s.room).edges[0].findIndex((x) => x.wall === 'S'), t0: 100, t1: 200, d: -60 });
  assert.ok(s.room.spaces && s.room.openings);
  s = plan(s, { op: 'reset' });
  assert.equal(s.room.spaces, undefined);
  assert.equal(s.room.base, undefined);
  assert.equal(s.room.openings, undefined); // back to the living room's own window
  assert.deepEqual([s.room.roomW, s.room.roomD], [living.roomW, living.roomD]);
  assert.equal(layoutOf(s.room).openings.length, 1);
  assert.deepEqual(s.room.stickers.map((x) => x.itemId), ['itm_sofa']); // the plant went with its space
  assert.ok(P.rectInFloor(s.room, P.rectOf(s.room.stickers[0])));
  assert.equal(s.room.stickers[0].id, sofa.id);
  assert.equal(s.pick, null);
  assert.match(s.notice.text, /Floor plan reset · 1 item removed/);
  assert.equal(s.dirty, true);
});

test('reset floor plan removes a dragged-out corner and what stands in it, keeping the rest in place', () => {
  let s = { ...initialState(), room: newRoom() }; // 4 m x 4 m
  s = reduce(s, { type: 'drop', item: byId('itm_sofa') });
  const sofa = s.room.stickers[0];
  s = reduce(s, { type: 'item', id: sofa.id, op: 'coords', fields: { xCm: 120, yCm: 100 } });
  // pull the right part of the north wall out by 1.5 m: a strip sticks out at the top right
  s = plan(s, { op: 'section', s: 0, e: 0, t0: 250, t1: 400, d: 150 });
  assert.deepEqual([s.room.roomW, s.room.roomD], [400, 550]);
  assert.deepEqual(s.room.base, [0, 150, 400, 400]); // the original room moved down with the plan
  s = reduce(s, { type: 'drop', item: byId('itm_nstand') });
  const stand = s.room.stickers.find((x) => x.itemId === 'itm_nstand');
  s = reduce(s, { type: 'item', id: stand.id, op: 'coords', fields: { xCm: 325, yCm: 75 } });
  assert.ok(s.room.stickers.find((x) => x.id === stand.id).yCm < 150, 'the stand is in the strip');
  s = plan(s, { op: 'reset' });
  assert.deepEqual([s.room.roomW, s.room.roomD], [400, 400]);
  assert.equal(s.room.spaces, undefined);
  assert.deepEqual(s.room.stickers.map((x) => [x.itemId, x.xCm, x.yCm]), [['itm_sofa', 120, 100]]);
  assert.match(s.notice.text, /1 item removed/);
  // nothing left to reset
  assert.equal(reduce(s, { type: 'plan', op: 'reset' }).room.stickers.length, 1);
});

test('a door can be cut through the wall two rooms share, and moved along it', () => {
  let s = { ...initialState(), room: blank() };
  const south = layoutOf(s.room).edges[0].findIndex((x) => x.wall === 'S');
  const args = { op: 'addSpace', s: 0, e: south, shape: 'rect', w: 200, d: 200, offset: 100 };
  // without the option there is just a wall
  const plain = plan(s, args);
  assert.equal(layoutOf(plain.room).openings.length, 0);
  // with it, a door sits on the shared wall, selected, and both rooms see it
  s = plan(s, { ...args, door: true });
  const door = layoutOf(s.room).openings[0];
  assert.equal(door.kind, 'door');
  assert.deepEqual(s.pick, { kind: 'opening', id: door.id });
  const polys = layoutOf(s.room).polys;
  assert.ok(polys.every((p) => geo.wallOf([p], door)), 'the door is on both rooms\' wall');
  assert.equal(door.y, 400);
  assert.ok(door.x >= 100 && door.x <= 300);
  const fromMain = wallFaces(s.room, 'S', 0).find((f) => f.e.coord === 400);
  assert.equal(faceOpenings(s.room, fromMain, 'S')[0].o.id, door.id);
  const fromAdded = wallFaces(s.room, 'N', 1).find((f) => f.e.coord === 400);
  assert.equal(faceOpenings(s.room, fromAdded, 'N')[0].o.id, door.id);
  // the user can slide it to where they want it
  s = plan(s, { op: 'drag', id: door.id, x: 130, y: 400 });
  const moved = layoutOf(s.room).openings[0];
  assert.ok(Math.abs(moved.x - 130) < 6 && moved.y === 400);
  // a room added without a door can get one afterwards; a second one fits beside the first
  let t = plan({ ...initialState(), room: blank() }, { ...args, w: 300, offset: 50 });
  t = plan(t, { op: 'link', s: 1 });
  assert.equal(layoutOf(t.room).openings.length, 1);
  t = plan(t, { op: 'link', s: 1 });
  assert.equal(layoutOf(t.room).openings.length, 2);
  assert.ok(!geo.clash(layoutOf(t.room).openings[1], [layoutOf(t.room).openings[0]]));
  // a single room has nothing to link
  assert.match(plan({ ...initialState(), room: blank() }, { op: 'link', s: 0 }).notice.text, /shared wall/);
});

test('a door dropped in open floor puts up a wall there with the door in it', () => {
  // the plan from the screenshot: a main room, a strip along the top and a narrow second room
  const poly = [[0, 0], [615, 0], [615, 85], [545, 85], [545, 400], [478, 400], [478, 85], [410, 85], [410, 400], [0, 400]];
  let s = { ...initialState(), room: { ...newRoom(), roomW: 615, roomD: 400, spaces: [{ id: 'main', name: 'Main Room', poly }] } };
  assert.equal(geo.layoutProblem(layoutOf(s.room).polys), null);
  s = reduce(s, { type: 'drop', item: byId('itm_sofa') });
  s = plan(s, { op: 'add', kind: 'door' });
  const id = s.pick.id;
  // drop it in the strip just before the second room: it lines up with that room's wall at x = 478
  s = plan(s, { op: 'drag', id, x: 470, y: 40 });
  const lay = layoutOf(s.room);
  assert.equal(lay.spaces.length, 2, 'the strip is split off with a new wall');
  const door = lay.openings.find((o) => o.id === id);
  assert.deepEqual([door.dir, door.x], ['v', 478]);
  assert.ok(door.y > 0 && door.y < 85);
  assert.ok(door.w <= 75 && door.w >= geo.MIN_OPENING, 'the door shrinks to fit the 85 cm opening');
  assert.ok(lay.polys.every((p) => geo.wallOf([p], door)), 'both sides see the door');
  assert.equal(geo.layoutProblem(lay.polys), null);
  assert.deepEqual([s.room.roomW, s.room.roomD], [615, 400]);
  assert.equal(s.room.stickers.length, 1);
  // the furniture stays where it was and the main room keeps its name
  assert.equal(lay.spaces[0].name, 'Main Room');
  // a door dropped right next to a wall still goes on that wall, without a new one
  s = plan(s, { op: 'add', kind: 'door' });
  const second = s.pick.id;
  s = plan(s, { op: 'drag', id: second, x: 200, y: 392 });
  const after = layoutOf(s.room);
  assert.equal(after.spaces.length, 2);
  assert.deepEqual([after.openings.find((o) => o.id === second).dir, after.openings.find((o) => o.id === second).y], ['h', 400]);
  // windows never make walls: in open floor they go to the nearest wall
  s = plan(s, { op: 'add', kind: 'window' });
  const win = s.pick.id;
  s = plan(s, { op: 'drag', id: win, x: 200, y: 200 });
  assert.equal(layoutOf(s.room).spaces.length, 2);
  assert.ok(geo.wallOf(layoutOf(s.room).polys, layoutOf(s.room).openings.find((o) => o.id === win)));
  // Reset Floor Plan takes the new wall away again
  s = plan(s, { op: 'reset' });
  assert.equal(s.room.spaces, undefined);
});

test('an attached space: its walls stop at the room, and a dragged bed stops flush against the wall', () => {
  const room = blank();
  const north = layoutOf(room).edges[0].findIndex((e) => e.wall === 'N');
  const r = commitEdit(room, addSpaceEdit(room, { s: 0, e: north, shape: 'rect', w: 300, d: 200, offset: 50, door: false })).room;
  // each side wall of the new space has an outside corner at one end only;
  // the end on the room's wall does not poke into the room
  const sides = P.wallPieces(r).filter((p) => p.s === 1 && p.e.dir === 'v');
  assert.equal(sides.length, 2);
  for (const p of sides) assert.equal([p.capLo, p.capHi].filter(Boolean).length, 1);
  // a bed dragged up past the room's north wall stops right against it
  const main = layoutOf(r).polys[0];
  const x0 = Math.min(...main.map((p) => p[0])),
    top = Math.min(...main.map((p) => p[1]));
  const bed = byId('itm_bed');
  const b = { id: 'b', itemId: bed.id, xCm: x0 + bed.wCm / 2, yCm: top + bed.dCm / 2 + 60, rotDeg: 0, elevCm: 0, flipX: false, isLocked: false, zIdx: 10 };
  const moved = moveItem({ ...r, stickers: [b] }, 'b', { xCm: b.xCm, yCm: top - 100 });
  assert.ok(moved && moved.slid);
  assert.ok(Math.abs(P.rectOf(moved.main)[1] - top) < 0.5, 'flush against the wall');
  assert.ok(P.rectInFloor(r, P.rectOf(moved.main)));
});
