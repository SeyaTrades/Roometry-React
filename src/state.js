const {
  studios,
  lookbooks,
  uid,
  newRoom,
  defaults,
  spawn,
  duplicate,
  stackCopy,
  moveItem,
  dropFallen,
  descendants,
  resize,
  uniqueTitle,
  layoutOf,
  commitEdit,
  reasonText,
  sectionEdit,
  cornerEdit,
  shapeEdit,
  addSpaceEdit,
  linkEdit,
  removeSpaceEdit,
  addOpening,
  setOpening,
  dragOpening,
  removeOpening,
} = require('./planner');
const geo = require('./geometry');

function initialState() {
  return {
    disk: { user: null, rooms: [], prefs: { ...defaults } },
    room: newRoom(),
    selected: null,
    dirty: false,
    pan: false,
    mode: 'plan',
    wall: 'N',
    maker: false, // Floor Plan Maker open
    pick: null, // wall piece, space or opening chosen in the Floor Plan Maker
    viewSpace: null, // the space wall views look from (id)
    notice: null, // a short message for the app to show: { text, n }
  };
}
const owned = (state) =>
  state.disk.rooms
    .filter((r) => state.disk.user && r.userId === state.disk.user.id)
    .sort((a, b) => b.savedAt.localeCompare(a.savedAt));
const feed = (state) => [...state.disk.rooms.filter((r) => r.isPublic), ...lookbooks];
function save(state, fields = {}, copy = false) {
  if (!state.disk.user) return state;
  const saves = owned(state);
  const existing = !copy && saves.some((r) => r.id === state.room.id);
  const id = existing ? state.room.id : uid('rm');
  const room = {
    ...state.room,
    ...fields,
    id,
    userId: state.disk.user.id,
    savedAt: new Date().toISOString(),
  };
  room.title = uniqueTitle(room.title, saves, id);
  const rooms = state.disk.rooms.filter((r) => r.id !== id).concat(room);
  return { ...state, room, dirty: false, disk: { ...state.disk, rooms } };
}
const say = (state, text) => ({
  ...state,
  notice: { text, n: (state.notice ? state.notice.n : 0) + 1 },
});

// Floor Plan Maker actions: { type: 'plan', op, ... }
function plan(state, a) {
  const { room } = state;
  const lay = layoutOf(room);
  const commit = (edit, pickAfter) => {
    if (edit.error) return say(state, reasonText(edit.error));
    const { room: next, moved, shift } = commitEdit(room, edit);
    const out = {
      ...state,
      room: next,
      dirty: true,
      selected: next.stickers.some((s) => s.id === state.selected) ? state.selected : null,
      pick: pickAfter ? pickAfter(shift, next) : null,
    };
    const notes = [];
    if (edit.dropped)
      notes.push(
        edit.dropped + (edit.dropped === 1 ? ' door or window' : ' doors and windows') + ' no longer fit',
      );
    if (moved) notes.push(moved + (moved === 1 ? ' item' : ' items') + ' moved onto the floor');
    return notes.length ? say(out, notes.join(' · ')) : out;
  };
  const withOpenings = (list, pick) => ({
    ...state,
    room: { ...room, openings: list },
    dirty: true,
    pick,
  });
  switch (a.op) {
    case 'section': {
      const e = lay.edges[a.s][a.e];
      return commit(sectionEdit(room, a), ([dx, dy]) => {
        const axis = e.dir === 'h' ? e.ny : e.nx;
        const p0 = geo.posAt(e, a.t0),
          p1 = geo.posAt(e, a.t1);
        const along = [Math.min(p0, p1), Math.max(p0, p1)];
        return e.dir === 'h'
          ? { kind: 'wall', dir: 'h', coord: e.coord + a.d * axis + dy, c0: along[0] + dx, c1: along[1] + dx }
          : { kind: 'wall', dir: 'v', coord: e.coord + a.d * axis + dx, c0: along[0] + dy, c1: along[1] + dy };
      });
    }
    case 'corner':
      return commit(cornerEdit(room, a));
    case 'shape':
      return commit(shapeEdit(room, { s: a.s || 0, kind: a.kind }));
    case 'addSpace': {
      const edit = addSpaceEdit(room, a);
      // With a door, leave it selected so it can be dragged to where it should go.
      return commit(edit, (_, next) =>
        edit.doorId
          ? { kind: 'opening', id: edit.doorId }
          : { kind: 'space', id: next.spaces[next.spaces.length - 1].id },
      );
    }
    case 'link': {
      const r = linkEdit(room, a.s);
      return r.error ? say(state, reasonText(r.error)) : withOpenings(r.openings, { kind: 'opening', id: r.id });
    }
    case 'removeSpace':
      return commit(removeSpaceEdit(room, a));
    case 'add': {
      const r = addOpening(room, a.kind, state.pick);
      return r.error ? say(state, reasonText(r.error)) : withOpenings(r.openings, { kind: 'opening', id: r.id });
    }
    case 'set': {
      const r = setOpening(room, a.id, a.fields);
      return r.error
        ? say(state, 'That does not fit on the wall.')
        : withOpenings(r.openings, state.pick);
    }
    case 'drag': {
      const r = dragOpening(room, a.id, a.x, a.y);
      return r ? withOpenings(r.openings, { kind: 'opening', id: a.id }) : state;
    }
    case 'remove':
      return withOpenings(removeOpening(room, a.id).openings, null);
    case 'reset': {
      // Back to the room type's own rectangle, walls and windows. Furniture stays.
      const studio = studios.find((st) => st.id === room.studioId) || studios[0];
      const next = resize(
        { ...room, spaces: undefined, openings: undefined },
        studio.roomW,
        studio.roomD,
        room.ceilH,
      );
      const moved = next.stickers.filter((s, i) => {
        const o = room.stickers[i];
        return Math.abs(o.xCm - s.xCm) > 0.5 || Math.abs(o.yCm - s.yCm) > 0.5;
      }).length;
      const out = {
        ...state,
        room: next,
        dirty: true,
        selected: state.selected,
        pick: null,
      };
      return say(
        out,
        moved
          ? 'Floor plan reset · ' + moved + (moved === 1 ? ' item' : ' items') + ' moved onto the floor'
          : 'Floor plan reset',
      );
    }
    default:
      return state;
  }
}
function reduce(state, action) {
  const { room, disk } = state;
  const draft = (next) => ({ ...state, room: next, dirty: true });
  switch (action.type) {
    case 'hydrate':
      return {
        ...state,
        disk: { ...disk, ...action.data, prefs: { ...defaults, ...action.data?.prefs } },
      };
    case 'user':
      return { ...state, disk: { ...disk, user: action.user } };
    case 'prefs':
      return { ...state, disk: { ...disk, prefs: { ...disk.prefs, ...action.fields } } };
    case 'view':
      return { ...state, ...action.fields };
    case 'room':
      return draft({ ...room, ...action.fields });
    case 'size': {
      const next = resize(room, ...action.values);
      return { ...draft(next), pick: null };
    }
    case 'plan':
      return plan(state, action);
    case 'drop': {
      const s = spawn(room, action.item, disk.prefs);
      return { ...draft({ ...room, stickers: [...room.stickers, s] }), selected: s.id, pan: false };
    }
    case 'item': {
      const s = room.stickers.find((x) => x.id === action.id);
      if (!s || (s.isLocked && !['lock', 'copy'].includes(action.op))) return state;
      if (action.op === 'copy') {
        const c = duplicate(s, room);
        return { ...draft({ ...room, stickers: [...room.stickers, c] }), selected: c.id };
      }
      if (action.op === 'stack') {
        const c = stackCopy(s, room);
        if (!c) return say(state, 'There is no room to stack another on top of that.');
        return { ...draft({ ...room, stickers: [...room.stickers, c] }), selected: c.id };
      }
      if (action.op === 'delete') {
        const fallen = descendants(room, s.id);
        let next = { ...room, stickers: room.stickers.filter((x) => x.id !== s.id) };
        if (fallen.size) next = dropFallen(next, fallen);
        return { ...draft(next), selected: null };
      }
      if (action.op === 'lock')
        return draft({
          ...room,
          stickers: room.stickers.map((x) => (x.id === s.id ? { ...x, isLocked: !s.isLocked } : x)),
        });
      const patch = action.op === 'turn' ? { rotDeg: (s.rotDeg + 90) % 360 } : action.fields;
      const result = moveItem(room, s.id, patch);
      if (!result)
        return say(
          state,
          action.op === 'turn' ? 'There is no room to turn that here.' : 'Something is in the way there.',
        );
      return draft({ ...room, stickers: result.stickers });
    }
    case 'switch': {
      const studio = studios.find((st) => st.id === action.studioId);
      if (action.keep)
        return {
          ...draft(
            resize(
              { ...room, studioId: studio.id, spaces: undefined, openings: undefined },
              studio.roomW,
              studio.roomD,
              studio.ceilH,
            ),
          ),
          selected: null,
          pick: null,
        };
      return {
        ...state,
        room: newRoom(studio, uniqueTitle('Untitled Room', owned(state)), disk.user?.id),
        selected: null,
        pick: null,
        dirty: false,
      };
    }
    case 'save':
      return save(state, action.fields, action.copy);
    case 'load':
      return { ...state, room: action.room, selected: null, pick: null, dirty: false };
    case 'remix': {
      const r = action.room;
      const ids = new Map(r.stickers.map((s) => [s.id, uid('stk')]));
      return {
        ...draft({
          ...r,
          id: uid('draft'),
          userId: disk.user?.id || 'guest',
          isPublic: false,
          cloneFrom: r.id,
          title: uniqueTitle(r.title + ' Remix', owned(state)),
          stickers: r.stickers.map((s) => ({
            ...s,
            id: ids.get(s.id),
            onId: s.onId ? ids.get(s.onId) || null : null,
            isLocked: false,
          })),
        }),
        selected: null,
        pick: null,
      };
    }
    case 'remove':
      return {
        ...state,
        disk: {
          ...disk,
          rooms: disk.rooms.filter((r) => r.id !== action.id || r.userId !== disk.user?.id),
        },
      };
    default:
      return state;
  }
}
module.exports = { initialState, reduce, owned, feed };
