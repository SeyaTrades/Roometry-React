import React, { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { View, Pressable, ActivityIndicator, StatusBar, ScrollView } from 'react-native';
import { useFonts } from 'expo-font';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { AppContext, T, Icon, Btn, C, useLayout } from './src/ui';
import { reduce, initialState } from './src/state';
import Studio from './src/Studio';
import { Discover, Storage, Account, AuthCard } from './src/Screens';
import * as cloud from './src/cloud';
import { Dialog } from './src/Dialogs';

const pages = { Studio, Discover, Storage, Account };
const icons = {
  Studio: ['weekend-outline', 'weekend'],
  Discover: ['explore-outline', 'explore'],
  Storage: ['bookmarks-outline', 'bookmarks'],
  Account: ['person-outline', 'person'],
};
// Each signed-in account gets its own Shell: its rooms and settings come from Supabase.
function Shell({ user, logout }) {
  const [state, send] = useReducer(reduce, undefined, initialState),
    [loaded, setLoaded] = useState(false);
  const [tab, go] = useState('Studio'),
    [visited, setVisited] = useState({ Studio: true });
  const [dialogs, setDialogs] = useState([]),
    [message, setMessage] = useState('');
  const [readError, setReadError] = useState(false),
    [attempt, setAttempt] = useState(0);
  const sequence = useRef(0),
    timer = useRef(),
    writes = useRef(Promise.resolve()),
    lastDisk = useRef(null);
  const layout = useLayout();
  const notify = useCallback((text) => {
    clearTimeout(timer.current);
    setMessage(text);
    timer.current = setTimeout(() => setMessage(''), 2400);
  }, []);
  useEffect(() => {
    let active = true;
    Promise.all([cloud.pullRooms(), cloud.pullPrefs(user.id)])
      .then(([rooms, prefs]) => {
        if (!active) return;
        send({ type: 'hydrate', data: { user, rooms, prefs } });
        setLoaded(true);
      })
      .catch(() => {
        if (active) setReadError(true);
      });
    return () => {
      active = false;
      clearTimeout(timer.current);
    };
  }, [attempt, user]);
  // Send what changed to Supabase: this account's saved, changed or deleted rooms, and its settings.
  useEffect(() => {
    if (!loaded) return;
    const before = lastDisk.current,
      now = state.disk;
    lastDisk.current = now;
    if (!before || before === now) return;
    const mine = (list) => new Map(list.filter((r) => r.userId === user.id).map((r) => [r.id, r]));
    const was = mine(before.rooms),
      is = mine(now.rooms);
    const jobs = [];
    for (const [id, r] of is) if (was.get(id) !== r) jobs.push(() => cloud.pushRoom(r));
    for (const id of was.keys()) if (!is.has(id)) jobs.push(() => cloud.dropRoom(id));
    if (before.prefs !== now.prefs) jobs.push(() => cloud.pushPrefs(user.id, now.prefs));
    for (const job of jobs)
      writes.current = writes.current.then(job).catch(() => notify('Could not save to your account. Check your connection.'));
  }, [loaded, state.disk, notify, user]);
  useEffect(() => {
    if (state.notice) notify(state.notice.text);
  }, [state.notice, notify]);
  function navigate(tab) {
    setVisited((v) => ({ ...v, [tab]: true }));
    go(tab);
  }
  const open = (dialog) => {
    const entry = { ...dialog, key: ++sequence.current };
    setDialogs((old) => [...old, entry]);
  };
  const close = () => setDialogs((old) => old.slice(0, -1));
  const current = dialogs[dialogs.length - 1];
  const rail = layout.desk;
  const nav = (
    <View
      style={{
        flexDirection: rail ? 'column' : 'row',
        backgroundColor: rail ? '#f5faf5' : '#e9efe8',
        borderColor: C.line,
        borderRightWidth: rail ? 1 : 0,
        borderTopWidth: rail ? 0 : 1,
        width: rail ? 81 : undefined,
        height: rail ? undefined : 62,
      }}
    >
      {Object.keys(pages).map((name) => (
        <Pressable
          key={name}
          accessibilityRole="tab"
          accessibilityState={{ selected: name === tab }}
          accessibilityLabel={name}
          onPress={() => navigate(name)}
          style={{
            alignItems: 'center',
            justifyContent: 'center',
            gap: 2,
            height: rail ? 66 : undefined,
            flex: rail ? undefined : 1,
          }}
        >
          <View
            style={{
              backgroundColor: tab === name ? C.tint : 'transparent',
              width: rail ? 56 : 64,
              height: 32,
              borderRadius: 18,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Icon name={icons[name][tab === name ? 1 : 0]} size={24} color="#414a43" />
          </View>
          <T size={12}>{name}</T>
        </Pressable>
      ))}
    </View>
  );
  return (
    <AppContext.Provider value={{ state, send, open, close, go: navigate, notify, logout }}>
      <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }}>
        <StatusBar barStyle="dark-content" />
        <View style={{ flex: 1, flexDirection: rail ? 'row' : 'column' }}>
          {rail && nav}
          <View style={{ flex: 1, minWidth: 0, minHeight: 0 }}>
            {readError ? (
              <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', gap: 10 }}>
                <T>Could not load your saved rooms. Check your connection.</T>
                <Btn
                  label="Retry"
                  onPress={() => {
                    setReadError(false);
                    setAttempt((n) => n + 1);
                  }}
                />
              </View>
            ) : loaded ? (
              Object.entries(pages)
                .filter(([name]) => visited[name])
                .map(([name, Screen]) => (
                  <View key={name} style={{ flex: 1, display: tab === name ? 'flex' : 'none' }}>
                    <Screen />
                  </View>
                ))
            ) : (
              <ActivityIndicator color={C.accent} style={{ flex: 1 }} />
            )}
          </View>
          {!rail && nav}
        </View>
        {!!message && (
          <View
            pointerEvents="none"
            style={{
              position: 'absolute',
              bottom: rail ? 18 : 74,
              left: 16,
              right: 16,
              alignItems: 'center',
            }}
          >
            <T
              accessibilityLiveRegion="polite"
              color="white"
              style={{ backgroundColor: '#2e322f', borderRadius: 6, padding: 12 }}
            >
              {message}
            </T>
          </View>
        )}
        {current && <Dialog key={current.key} dialog={current} />}
      </SafeAreaView>
    </AppContext.Provider>
  );
}
export default function App() {
  const [loaded, error] = useFonts({
    RoometryRegular: require('./assets/roboto-regular.ttf'),
    RoometryBold: require('./assets/roboto-bold.ttf'),
    RoometryIcons: require('./assets/material-icons.otf'),
  });
  return (
    <SafeAreaProvider>
      {loaded || error ? <Gate /> : <ActivityIndicator style={{ flex: 1 }} color={C.accent} />}
    </SafeAreaProvider>
  );
}
// The login page comes first; once signed in, the planner opens with that account's rooms.
function Gate() {
  const [user, setUser] = useState(undefined); // undefined while checking for a session
  useEffect(() => {
    let active = true;
    cloud.currentUser().then((u) => active && setUser(u));
    const stop = cloud.onUserChange((u) => active && setUser(u));
    return () => {
      active = false;
      stop();
    };
  }, []);
  const logout = useCallback(async () => {
    await cloud.signOut();
    setUser(null);
  }, []);
  if (user === undefined) return <ActivityIndicator style={{ flex: 1 }} color={C.accent} />;
  if (!user) return <Login onDone={setUser} />;
  return <Shell key={user.id} user={user} logout={logout} />;
}
function Login({ onDone }) {
  const { pad } = useLayout();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }}>
      <StatusBar barStyle="dark-content" />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', alignItems: 'center', padding: pad * 1.5 }}
      >
        <View style={{ width: '100%', maxWidth: 420, gap: 18 }}>
          <View style={{ alignItems: 'center', gap: 6 }}>
            <View
              style={{
                width: 64,
                height: 64,
                borderRadius: 18,
                backgroundColor: C.accent,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Icon name="weekend" size={34} color="white" />
            </View>
            <T size={28} bold>
              Roometry
            </T>
            <T color={C.muted} style={{ textAlign: 'center' }}>
              Plan your room, try layouts, and check the cost in pesos.
            </T>
          </View>
          <AuthCard onDone={onDone} />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
