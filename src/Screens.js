import React, { useState } from 'react';
import { ScrollView, View, Pressable } from 'react-native';
import { items, studioOf, itemSize, roomSize, peso, shopping, clamp } from './planner';
import { owned, feed } from './state';
import Stage from './Stage';
import { Settings } from './Dialogs';
import * as cloud from './cloud';
import { useLayout, useApp, C, T, Btn, Seg, Field, Art, Icon, Grid, card, row, wrap } from './ui';

const PAGE = 1240; // widest the Discover page grows before it centres
// A centred strip that lines up with the grid below it (a module-level component so
// typing in the search box inside it does not remount it).
function Bar({ pad, style, children }) {
  return (
    <View style={{ width: '100%', maxWidth: PAGE, alignSelf: 'center', paddingHorizontal: pad, ...style }}>
      {children}
    </View>
  );
}

function RoomCard({ room, mode, community }) {
  const { state, send, open, go } = useApp(),
    p = state.disk.prefs,
    price = shopping(room).split;
  function edit() {
    const load = () => {
      send({ type: 'load', room });
      go('Studio');
    };
    if (!state.dirty) return load();
    open({
      type: 'confirm',
      title: 'Load Room?',
      message: 'This will replace your unsaved changes in Studio.',
      buttons: [['Load', load]],
    });
  }
  const remix = () => {
    send({ type: 'remix', room });
    go('Studio');
  };
  return (
    <View style={{ ...card, overflow: 'hidden' }}>
      <View style={{ aspectRatio: 1.5 }}>
        <Stage room={room} prefs={p} mode={mode} readonly />
      </View>
      <View style={{ padding: 12, gap: 4 }}>
        <View style={row}>
          <T bold size={15} style={{ flex: 1 }} numberOfLines={1}>
            {room.title}
          </T>
          {!community && room.isPublic && (
            <T bold size={10} color={C.accent}>
              Public
            </T>
          )}
        </View>
        <T size={11} color={C.muted}>
          {studioOf(room).name} • {roomSize(room, p.unit)}
        </T>
        <T
          size={12}
          bold
          color={
            !community && room.budgetCap !== null && price > room.budgetCap ? C.warn : C.accent
          }
        >
          {room.stickers.length} items • Est. {peso(price)}
        </T>
        <View style={{ ...wrap, marginTop: 6 }}>
          <Btn
            kind={community ? 'solid' : 'chip'}
            icon={community ? 'copy-all' : 'edit'}
            label={community ? 'Remix' : 'Edit'}
            onPress={community ? remix : edit}
          />
          <Btn
            label={community ? 'Shop Look' : 'Shop List'}
            icon="shopping-bag"
            onPress={() => open({ type: 'shop', room })}
          />
          {!community && (
            <Btn
              kind="text"
              icon="delete-outline"
              access="Delete Room"
              color={C.warn}
              onPress={() =>
                open({
                  type: 'confirm',
                  title: 'Delete Saved Room?',
                  message: 'Remove "' + room.title + '" permanently?',
                  buttons: [['Delete', () => send({ type: 'remove', id: room.id })]],
                })
              }
            />
          )}
        </View>
      </View>
    </View>
  );
}
export function Discover() {
  const { state, send, open, go } = useApp(),
    ui = useLayout();
  const [tab, setTab] = useState('catalog'),
    [mode, setMode] = useState('wall'),
    [style, setStyle] = useState('All'),
    [q, setQ] = useState('');
  const choices = ['All', ...new Set(items.flatMap((i) => i.styles))],
    search = q.trim().toLowerCase();
  const shown = items.filter(
    (i) =>
      (style === 'All' || i.styles.includes(style)) &&
      (i.name + ' ' + i.cat).toLowerCase().includes(search),
  );
  const unit = state.disk.prefs.unit;
  return (
    <View style={{ flex: 1 }}>
      <Bar pad={ui.pad} style={{ paddingTop: ui.pad, paddingBottom: 6 }}>
        <View style={{ ...wrap, justifyContent: 'space-between', gap: 12 }}>
          <View style={{ gap: 2, maxWidth: '100%', flexShrink: 1 }}>
            <T size={ui.slim ? 22 : 26} bold>
              Discover
            </T>
            <T size={13} color={C.muted}>
              {tab === 'catalog'
                ? 'Browse every piece, compare store prices, and place it in your room.'
                : 'Ready-made rooms. Remix one to start from it.'}
            </T>
          </View>
          <Seg
            small={false}
            choices={[
              ['catalog', 'Catalog'],
              ['books', 'Lookbooks'],
            ]}
            value={tab}
            onChange={setTab}
          />
        </View>
      </Bar>
      {tab === 'catalog' ? (
        <>
          <Bar pad={ui.pad} style={{ gap: 10, paddingTop: 8, paddingBottom: 4 }}>
            <View style={{ ...row, gap: 12 }}>
              <Field
                style={{ flex: 1, maxWidth: 520 }}
                placeholder="Search furniture or category..."
                value={q}
                onChangeText={setQ}
              />
              <T size={12} color={C.muted} style={{ marginLeft: 'auto' }}>
                {shown.length} {shown.length === 1 ? 'item' : 'items'}
              </T>
            </View>
            <View style={wrap}>
              {choices.map((s) => (
                <Btn
                  small
                  kind="chip"
                  key={s}
                  selected={s === style}
                  label={s}
                  onPress={() => setStyle(s)}
                />
              ))}
            </View>
          </Bar>
          <Grid
            data={shown}
            pad={ui.pad}
            gap={ui.slim ? 10 : 16}
            maxWidth={PAGE}
            columns={(w) => (w < 560 ? 2 : clamp(Math.floor(w / 240), 2, 5))}
            empty="No matching furniture found"
            render={(i) => (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={i.name}
                onPress={() =>
                  open({
                    type: 'product',
                    item: i,
                    place: () => {
                      send({ type: 'drop', item: i });
                      go('Studio');
                    },
                  })
                }
                style={({ hovered, pressed }) => ({
                  ...card,
                  overflow: 'hidden',
                  borderColor: hovered ? C.accent : C.line,
                  opacity: pressed ? 0.85 : 1,
                })}
              >
                <View style={{ aspectRatio: 300 / 222, backgroundColor: '#f1eee7' }}>
                  <Art item={i} />
                </View>
                <View style={{ padding: ui.slim ? 10 : 14, gap: 3 }}>
                  <T bold size={ui.slim ? 13 : 15} numberOfLines={1}>
                    {i.name}
                  </T>
                  <T size={11} color={C.muted} numberOfLines={1}>
                    {i.cat} • {itemSize(i, unit)}
                  </T>
                  <View style={{ ...row, justifyContent: 'space-between', marginTop: 6 }}>
                    <T size={ui.slim ? 13 : 15} bold color={C.accent}>
                      {peso(i.minPrice)}
                    </T>
                    <T size={10} color={C.muted} numberOfLines={1} style={{ flexShrink: 1 }}>
                      {i.styles.slice(0, 2).join(' · ')}
                    </T>
                  </View>
                </View>
              </Pressable>
            )}
          />
        </>
      ) : (
        <>
          <Bar pad={ui.pad} style={{ paddingTop: 8, paddingBottom: 4 }}>
            <View style={row}>
              <T size={12} color={C.muted}>
                Preview:
              </T>
              {[
                ['wall', 'North Wall'],
                ['plan', 'Top Plan'],
              ].map(([v, label]) => (
                <Btn
                  small
                  key={v}
                  label={label}
                  kind="chip"
                  selected={v === mode}
                  onPress={() => setMode(v)}
                />
              ))}
              <T size={12} color={C.muted} style={{ marginLeft: 'auto' }}>
                {feed(state).length} rooms
              </T>
            </View>
          </Bar>
          <Grid
            data={feed(state)}
            columns={(w) => (w >= 1000 ? 3 : w >= 640 ? 2 : 1)}
            pad={ui.pad}
            gap={16}
            maxWidth={PAGE}
            empty="No community lookbooks yet"
            render={(r) => <RoomCard room={r} mode={mode} community />}
          />
        </>
      )}
    </View>
  );
}
export function Storage() {
  const { state, send, open, go } = useApp(),
    ui = useLayout(),
    rooms = owned(state);
  const [mode, setMode] = useState('plan');
  if (!state.disk.user || !rooms.length) {
    const guest = !state.disk.user;
    return (
      <View
        style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          padding: ui.pad * 2,
          gap: 9,
        }}
      >
        <Icon name={guest ? 'bookmarks' : 'meeting-room'} color={C.muted} size={52} />
        <T bold size={18}>
          {guest ? 'Saved Rooms & Shopping Lists' : 'No saved rooms yet'}
        </T>
        <T color={C.muted} style={{ textAlign: 'center' }}>
          {guest
            ? 'Sign in to save a room and see its shopping list.'
            : 'Decorate a room in Studio and tap Save to keep it here.'}
        </T>
        <View style={{ ...wrap, justifyContent: 'center', marginTop: 7 }}>
          <Btn
            kind="solid"
            label={guest ? 'Sign In / Register' : 'Open Studio'}
            onPress={() => go(guest ? 'Account' : 'Studio')}
          />
        </View>
      </View>
    );
  }
  return (
    <View style={{ flex: 1 }}>
      <View style={{ ...wrap, padding: ui.pad, paddingBottom: 4 }}>
        <T size={18} bold>
          Saved Rooms ({rooms.length})
        </T>
        {[
          ['plan', 'Plan'],
          ['wall', 'Wall'],
        ].map(([v, label]) => (
          <Btn
            small
            key={v}
            kind="chip"
            selected={v === mode}
            label={label}
            onPress={() => setMode(v)}
          />
        ))}
        {!!state.room.stickers.length && (
          <Btn
            kind="text"
            label="Draft List"
            icon="receipt-long"
            onPress={() => open({ type: 'shop', room: state.room })}
          />
        )}
      </View>
      <Grid
        data={rooms}
        pad={ui.pad}
        gap={12}
        columns={(w) => (w >= 680 ? 2 : 1)}
        render={(r) => <RoomCard room={r} mode={mode} />}
      />
    </View>
  );
}
// Sign in or create an account (Supabase). Used by the login page and nowhere else.
export function AuthCard({ onDone }) {
  const [signUp, setSignUp] = useState(false),
    [email, setEmail] = useState(''),
    [name, setName] = useState(''),
    [pass, setPass] = useState(''),
    [errors, setErrors] = useState({}),
    [busy, setBusy] = useState(false),
    [note, setNote] = useState('');
  async function submit() {
    const e = {};
    if (signUp && name.trim().length < 2) e.name = 'Enter a name';
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) e.email = 'Enter a valid email';
    if (pass.length < 6) e.pass = 'Use at least 6 characters';
    setErrors(e);
    setNote('');
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      const user = signUp
        ? await cloud.signUp(email.trim(), pass, name.trim())
        : await cloud.signIn(email.trim(), pass);
      if (user) onDone && onDone(user);
      else {
        setSignUp(false);
        setNote('Account created. Open the link we emailed you, then sign in here.');
      }
      setPass('');
    } catch (err) {
      setErrors({ form: err.message });
    } finally {
      setBusy(false);
    }
  }
  return (
    <View style={{ ...card, padding: 20, gap: 10 }}>
      <T size={20} bold>
        {signUp ? 'Create Account' : 'Sign In to Roometry'}
      </T>
      <T color={C.muted} size={12}>
        Your saved rooms belong to your account, on any device.
      </T>
      {signUp && (
        <>
          <Field label="Display Name" value={name} onChangeText={setName} />
          {errors.name && <T color={C.warn}>{errors.name}</T>}
        </>
      )}
      <Field
        label="Email"
        keyboardType="email-address"
        autoCapitalize="none"
        autoComplete="email"
        value={email}
        onChangeText={setEmail}
      />
      {errors.email && <T color={C.warn}>{errors.email}</T>}
      <Field
        label="Password"
        secureTextEntry
        autoComplete={signUp ? 'new-password' : 'current-password'}
        value={pass}
        onChangeText={setPass}
        onSubmitEditing={submit}
      />
      {errors.pass && <T color={C.warn}>{errors.pass}</T>}
      {errors.form && <T color={C.warn}>{errors.form}</T>}
      {!!note && <T color={C.accent}>{note}</T>}
      <Btn
        kind="solid"
        disabled={busy}
        label={busy ? 'Please wait…' : signUp ? 'Create Account' : 'Sign In'}
        onPress={submit}
      />
      <Btn
        kind="text"
        label={signUp ? 'Already have an account? Sign In' : 'Need an account? Register'}
        onPress={() => {
          setSignUp(!signUp);
          setErrors({});
          setNote('');
        }}
      />
    </View>
  );
}
export function Account() {
  const { state, go, logout } = useApp(),
    ui = useLayout(),
    user = state.disk.user;
  return (
    <ScrollView
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{
        flexGrow: 1,
        justifyContent: 'center',
        alignItems: 'center',
        padding: ui.pad * 1.5,
      }}
    >
      <View style={{ width: '100%', maxWidth: 460, gap: 16 }}>
        {user && (
          <View style={{ ...card, padding: 20, alignItems: 'center', gap: 8 }}>
            <View
              style={{
                width: 56,
                height: 56,
                borderRadius: 28,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: C.accent,
              }}
            >
              <T size={22} color="white">
                {user.name[0]?.toUpperCase() || '?'}
              </T>
            </View>
            <T size={18} bold>
              {user.name}
            </T>
            <T color={C.muted}>{user.email}</T>
            <T bold>Saved Rooms: {owned(state).length}</T>
            {state.dirty && (
              <Btn
                style={{ alignSelf: 'stretch' }}
                kind="solid"
                label="Return to Studio & Save Draft"
                onPress={() => go('Studio')}
              />
            )}
            <Btn style={{ alignSelf: 'stretch' }} label="Sign Out" icon="logout" onPress={logout} />
          </View>
        )}
        <View style={{ ...card, padding: 16 }}>
          <Settings />
        </View>
      </View>
    </ScrollView>
  );
}
