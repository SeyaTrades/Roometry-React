import React, { useState } from 'react';
import { View } from 'react-native';
import { useApp, T, Btn, Seg, Field, Toggle, C, card, row, wrap } from './ui';
import { layoutOf, wallPieces, pickedWall, roomSize, gap, ratio, openingLabel } from './planner';
import { tOf } from './geometry';

const NAME = { N: 'North', E: 'East', S: 'South', W: 'West' };
const shapes = [
  ['rect', 'Rectangle'],
  ['l', 'L-Shape'],
  ['u', 'U-Shape'],
  ['t', 'T-Shape'],
];
function Section({ title, children }) {
  return (
    <View style={{ ...card, padding: 12, gap: 8 }}>
      <T bold size={13}>
        {title}
      </T>
      {children}
    </View>
  );
}
function Line({ label, children }) {
  return (
    <View style={{ ...row, justifyContent: 'space-between' }}>
      <T size={12} color={C.muted} style={{ flex: 1 }}>
        {label}
      </T>
      {children}
    </View>
  );
}

// Floor Plan Maker: shapes, extra spaces, doors and windows, and what is selected.
export default function FloorPlan({ preview }) {
  const { state, send, open } = useApp();
  const room = state.room,
    shown = preview || room,
    prefs = state.disk.prefs,
    pick = state.pick;
  const lay = layoutOf(room),
    step = ratio(prefs.unit),
    unitName = prefs.unit === 'metric' ? 'cm' : 'in';
  const plan = (change) => send({ type: 'plan', ...change });
  const untouched = !room.spaces && !room.openings;
  const view = (fields) => send({ type: 'view', fields });
  const nudge = prefs.unit === 'metric' ? 10 : 10.16;
  const wall = pickedWall(room, pick);
  const space = pick && pick.kind === 'space' ? lay.spaces.findIndex((s) => s.id === pick.id) : -1;
  const opening = pick && pick.kind === 'opening' ? lay.openings.find((o) => o.id === pick.id) : null;
  const target = space >= 0 ? space : wall ? wall.s : 0;
  const editValue = (title, cm, apply) =>
    open({
      type: 'number',
      title,
      label: 'Value (' + unitName + ')',
      initial: (cm / step).toFixed(prefs.unit === 'metric' ? 0 : 1),
      apply: (n) => apply(n * step),
    });
  const valueRow = (label, cm, apply) => (
    <Line label={label}>
      <Btn small kind="chip" access={'Edit ' + label} label={gap(cm, prefs.unit)} onPress={() => editValue(label, cm, apply)} />
    </Line>
  );
  const pieceOf = () => {
    const e = wall.e;
    const t = [tOf(e, pick.c0), tOf(e, pick.c1)].sort((a, b) => a - b);
    return { s: wall.s, e: e.i, t0: t[0], t1: t[1] };
  };
  const wallBox = wall && (
    <Section title="Selected Wall">
      <T size={12} color={C.muted}>
        {NAME[wall.e.wall]}-facing wall of {lay.spaces[wall.s].name}
      </T>
      <Line label="Length (this segment)">
        <T bold size={13}>
          {gap(pick.c1 - pick.c0, prefs.unit)}
        </T>
      </Line>
      <Line label={wall.e.dir === 'h' ? 'Distance from north edge' : 'Distance from west edge'}>
        <T bold size={13}>
          {gap(pick.coord, prefs.unit)}
        </T>
      </Line>
      <View style={wrap}>
        <Btn small label="Push Out" onPress={() => plan({ op: 'section', ...pieceOf(), d: nudge })} />
        <Btn small label="Pull In" onPress={() => plan({ op: 'section', ...pieceOf(), d: -nudge })} />
        <Btn
          small
          kind="chip"
          label="Whole Wall"
          onPress={() => view({ pick: { ...pick, c0: wall.e.lo, c1: wall.e.hi } })}
        />
      </View>
      <T size={11} color={C.muted}>
        Drag a dot on the wall to move just that section, or drag the wall itself to move all of it.
      </T>
    </Section>
  );
  const openingBox = opening && (
    <Section title={'Selected ' + openingLabel[opening.kind]}>
      {valueRow('Width', opening.w, (cm) => plan({ op: 'set', id: opening.id, fields: { w: cm } }))}
      {opening.kind !== 'opening' &&
        valueRow('Height', opening.h, (cm) => plan({ op: 'set', id: opening.id, fields: { h: cm } }))}
      {opening.kind === 'window' &&
        valueRow('Height Above Floor', opening.sill, (cm) => plan({ op: 'set', id: opening.id, fields: { sill: cm } }))}
      {valueRow(
        opening.dir === 'h' ? 'Distance from West' : 'Distance from North',
        opening.dir === 'h' ? opening.x : opening.y,
        (cm) => plan({ op: 'set', id: opening.id, fields: opening.dir === 'h' ? { x: cm } : { y: cm } }),
      )}
      {opening.kind === 'door' && (
        <View style={wrap}>
          <Btn
            small
            label={opening.swing === 'in' ? 'Swing Outward' : 'Swing Inward'}
            onPress={() => plan({ op: 'set', id: opening.id, fields: { swing: opening.swing === 'in' ? 'out' : 'in' } })}
          />
          <Btn
            small
            label="Flip Hinge"
            onPress={() => plan({ op: 'set', id: opening.id, fields: { hinge: opening.hinge === 'start' ? 'end' : 'start' } })}
          />
        </View>
      )}
      <View style={wrap}>
        <Btn small kind="text" icon="delete-outline" label="Remove" color={C.warn} onPress={() => plan({ op: 'remove', id: opening.id })} />
      </View>
      <T size={11} color={C.muted}>
        {opening.kind === 'window'
          ? 'Drag it along the wall, or onto another wall, to move it.'
          : 'Drag it along a wall or onto another wall, or drop it in an open part of the room to put up a wall there with the door in it.'}
      </T>
    </Section>
  );
  const spaceBox = space >= 0 && (
    <Section title={'Selected: ' + lay.spaces[space].name}>
      <Line label="Floor area">
        <T bold size={13}>
          {areaText(lay.polys[space], prefs.unit)}
        </T>
      </Line>
      {lay.spaces.length > 1 && (
        <View style={wrap}>
          <Btn small label="Add Door Between Rooms" onPress={() => plan({ op: 'link', s: space })} />
          <Btn
            small
            kind="text"
            icon="delete-outline"
            label="Remove Space"
            color={C.warn}
            onPress={() =>
              open({
                type: 'confirm',
                title: 'Remove ' + lay.spaces[space].name + '?',
                message: 'Furniture inside it moves onto the remaining floor.',
                buttons: [['Remove', () => plan({ op: 'removeSpace', s: space })]],
              })
            }
          />
        </View>
      )}
    </Section>
  );
  return (
    <View style={{ gap: 10 }}>
      <View style={row}>
        <T size={16} bold style={{ flex: 1 }}>
          Floor Plan Maker
        </T>
        <Btn small kind="solid" label="Done" onPress={() => view({ maker: false, pick: null })} />
      </View>
      <Section title="Room Shapes">
        <T size={11} color={C.muted}>
          Applies to {lay.spaces[target].name}. Pick a shape, then fine-tune it by dragging the walls.
        </T>
        <View style={wrap}>
          {shapes.map(([kind, label]) => (
            <Btn key={kind} small kind="chip" label={label} onPress={() => plan({ op: 'shape', s: target, kind })} />
          ))}
        </View>
      </Section>
      <Section title="Add Space">
        <Btn icon="add-box" label="Add Attached Space" onPress={() => open({ type: 'addSpace' })} />
        <T size={11} color={C.muted}>
          Attach another room to any outside wall to make L, T, U or stepped plans.
        </T>
      </Section>
      <Section title="Windows & Openings">
        <View style={wrap}>
          {['window', 'door', 'opening'].map((kind) => (
            <Btn key={kind} small kind="chip" label={'Add ' + openingLabel[kind]} onPress={() => plan({ op: 'add', kind })} />
          ))}
        </View>
        <T size={11} color={C.muted}>
          {wall
            ? 'Added to the selected wall.'
            : 'Tap a wall first to choose where it goes, otherwise the longest wall is used.'}
        </T>
      </Section>
      {wallBox}
      {openingBox}
      {spaceBox}
      <Section title="Dimensions">
        <Line label="Overall">
          <T bold size={13}>
            {roomSize(shown, prefs.unit)}
          </T>
        </Line>
        {lay.spaces.map((sp, i) => (
          <Line key={sp.id} label={sp.name}>
            <Btn
              small
              kind="chip"
              selected={space === i}
              label={areaText(sp.poly, prefs.unit)}
              onPress={() => view({ pick: { kind: 'space', id: sp.id } })}
            />
          </Line>
        ))}
        <Line label="Doors and windows">
          <T bold size={13}>
            {lay.openings.length}
          </T>
        </Line>
      </Section>
      <Section title="Start Over">
        <Btn
          icon="close"
          label="Reset Floor Plan"
          color={C.warn}
          disabled={untouched}
          onPress={() =>
            open({
              type: 'confirm',
              title: 'Reset floor plan?',
              message:
                'Do you want to reset the floor plan? The room goes back to its original shape with its own doors and windows. Furniture in the parts that are removed is deleted; furniture in the original room stays.',
              cancelLabel: 'No',
              buttons: [['Yes', () => plan({ op: 'reset' })]],
            })
          }
        />
        <T size={11} color={C.muted}>
          {untouched
            ? 'The floor plan is already the original layout.'
            : 'Puts the room back to its original shape. Furniture outside it is removed.'}
        </T>
      </Section>
    </View>
  );
}
function areaText(poly, unit) {
  const area = Math.abs(poly.reduce((sum, [x1, y1], i) => {
    const [x2, y2] = poly[(i + 1) % poly.length];
    return sum + (x1 * y2 - x2 * y1);
  }, 0)) / 2;
  return unit === 'metric' ? (area / 10000).toFixed(1) + ' m²' : Math.round(area / 929.0304) + ' sq ft';
}

// The Add Space sheet: choose a wall, a shape and a size.
export function AddSpace() {
  const { state, send, close, notify } = useApp();
  const room = state.room,
    lay = layoutOf(room),
    prefs = state.disk.prefs,
    scale = ratio(prefs.unit);
  const pieces = wallPieces(room);
  const choices = lay.edges
    .flatMap((es, s) => es.map((e) => ({ s, e, id: s + ':' + e.i })))
    .map((c) => {
      const p = pieces.find((q) => q.s === c.s && q.e.i === c.e.i);
      const free = p ? p.open.reduce((sum, [a, b]) => sum + (b - a), 0) : 0;
      return { ...c, free };
    })
    .filter((c) => c.free >= 40);
  const preferred = pickedWall(room, state.pick);
  const first =
    (preferred && choices.find((c) => c.s === preferred.s && c.e.i === preferred.e.i)) ||
    [...choices].sort((a, b) => b.free - a.free)[0];
  const [choice, setChoice] = useState(first ? first.id : null);
  const [shape, setShape] = useState('rect');
  const picked = choices.find((c) => c.id === choice) || first;
  const [width, setWidth] = useState(String(Math.round(Math.min(picked ? picked.e.len : 300, 300) / scale)));
  const [depth, setDepth] = useState(String(Math.round(200 / scale)));
  const [door, setDoor] = useState(true);
  const unitName = prefs.unit === 'metric' ? 'cm' : 'in';
  const label = (c) =>
    NAME[c.e.wall] + ' wall of ' + lay.spaces[c.s].name + ' (' + gap(c.e.len, prefs.unit) + ')';
  if (!picked)
    return (
      <View style={{ gap: 10 }}>
        <T>There is no free outside wall to attach to.</T>
        <Btn label="Close" onPress={close} />
      </View>
    );
  const add = () => {
    const w = Number(width) * scale,
      d = Number(depth) * scale;
    if (!Number.isFinite(w) || !Number.isFinite(d) || w < 100 || d < 100) {
      notify('A space must be at least 1 m each way.');
      return;
    }
    close();
    send({ type: 'plan', op: 'addSpace', s: picked.s, e: picked.e.i, shape, w, d, offset: (picked.e.len - w) / 2, door });
  };
  return (
    <View style={{ gap: 12 }}>
      <T size={12} color={C.muted}>
        Attach to
      </T>
      <View style={{ gap: 6 }}>
        {choices.map((c) => (
          <Btn key={c.id} kind="chip" selected={c.id === picked.id} label={label(c)} onPress={() => setChoice(c.id)} />
        ))}
      </View>
      <T size={12} color={C.muted}>
        Shape
      </T>
      <Seg choices={shapes} value={shape} onChange={setShape} small={false} />
      <Field label={'Width along the wall (' + unitName + ')'} keyboardType="decimal-pad" value={width} onChangeText={setWidth} />
      <Field label={'Depth away from the wall (' + unitName + ')'} keyboardType="decimal-pad" value={depth} onChangeText={setDepth} />
      <Toggle label="Add a door in the shared wall (drag it where you want it)" value={door} change={setDoor} />
      <View style={{ ...wrap, justifyContent: 'flex-end' }}>
        <Btn kind="text" label="Cancel" onPress={close} />
        <Btn kind="solid" label="Add Space" onPress={add} />
      </View>
    </View>
  );
}
