// Roometry's Supabase connection: accounts, saved rooms and settings.
// The tables are described in supabase/schema.sql; the database's security rules make
// sure each account can only read and change its own rooms and settings.
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';

const URL = 'https://qzalymbbrssvmjnclluf.supabase.co';
const KEY = 'sb_publishable_Gd9T27b2q7D0sa0Rht5NzA_aMgdgc5t'; // public key; the database rules protect the data

export const supabase = createClient(URL, KEY, {
  auth: {
    storage: Platform.OS === 'web' ? undefined : AsyncStorage,
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: Platform.OS === 'web',
  },
});

const toUser = (u) =>
  u && {
    id: u.id,
    email: u.email,
    name: u.user_metadata?.username || (u.email || '').split('@')[0],
  };

export async function currentUser() {
  const { data } = await supabase.auth.getSession();
  return toUser(data.session?.user) || null;
}
export function onUserChange(fn) {
  const { data } = supabase.auth.onAuthStateChange((_event, session) => fn(toUser(session?.user) || null));
  return () => data.subscription.unsubscribe();
}
const plain = (error) => {
  const m = error?.message || 'Something went wrong. Try again.';
  if (/invalid login credentials/i.test(m)) return 'Wrong email or password.';
  if (/email not confirmed/i.test(m)) return 'Confirm your email first: open the link we sent you, then sign in.';
  if (/already registered/i.test(m)) return 'That email already has an account. Sign in instead.';
  return m;
};
export async function signIn(email, password) {
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw new Error(plain(error));
  return toUser(data.user);
}
// Returns the new user, or null when Supabase first wants the email confirmed.
export async function signUp(email, password, username) {
  // The confirmation email links back to the site the person signed up on.
  const back = Platform.OS === 'web' ? window.location.origin + window.location.pathname : undefined;
  const { data, error } = await supabase.auth.signUp({ email, password, options: { data: { username }, emailRedirectTo: back } });
  if (error) throw new Error(plain(error));
  return data.session ? toUser(data.user) : null;
}
export async function signOut() {
  await supabase.auth.signOut();
}

// --- rooms: the app's room shape <-> saved_rooms + placed_stickers rows
const roomRow = (r) => ({
  id: r.id,
  user_id: r.userId,
  studio_id: r.studioId,
  title: r.title,
  room_w_cm: r.roomW,
  room_d_cm: r.roomD,
  ceil_h_cm: r.ceilH,
  budget_limit: r.budgetCap ?? null,
  is_public: !!r.isPublic,
  cloned_from_room_id: null, // the room it came from may be someone else's, or gone
  updated_at: r.savedAt,
  spaces: r.spaces ?? null,
  openings: r.openings ?? null,
  base: r.base ?? null,
});
const pieceRow = (roomId, s) => ({
  id: s.id,
  room_id: roomId,
  item_id: s.itemId,
  x_cm: s.xCm,
  y_cm: s.yCm,
  rot_deg: s.rotDeg || 0,
  elev_cm: s.elevCm || 0,
  flip_x: !!s.flipX,
  is_locked: !!s.isLocked,
  z_index: s.zIdx ?? 10,
  on_id: s.onId || null,
});
const fromRows = (r, pieces) => ({
  id: r.id,
  userId: r.user_id,
  studioId: r.studio_id,
  title: r.title,
  roomW: r.room_w_cm,
  roomD: r.room_d_cm,
  ceilH: r.ceil_h_cm,
  budgetCap: r.budget_limit === null ? null : Number(r.budget_limit),
  isPublic: r.is_public,
  cloneFrom: r.cloned_from_room_id,
  savedAt: r.updated_at,
  ...(r.spaces ? { spaces: r.spaces } : {}),
  ...(r.openings ? { openings: r.openings } : {}),
  ...(r.base ? { base: r.base } : {}),
  stickers: pieces.map((p) => ({
    id: p.id,
    itemId: p.item_id,
    xCm: p.x_cm,
    yCm: p.y_cm,
    rotDeg: Math.round(p.rot_deg),
    elevCm: p.elev_cm,
    flipX: p.flip_x,
    isLocked: p.is_locked,
    zIdx: p.z_index,
    ...(p.on_id ? { onId: p.on_id } : {}),
  })),
});

// The account's own rooms plus everyone's public rooms (for Discover).
export async function pullRooms() {
  const { data: rooms, error } = await supabase.from('saved_rooms').select('*').order('updated_at', { ascending: false });
  if (error) throw error;
  if (!rooms.length) return [];
  const { data: pieces, error: e2 } = await supabase
    .from('placed_stickers')
    .select('*')
    .in('room_id', rooms.map((r) => r.id));
  if (e2) throw e2;
  return rooms.map((r) => fromRows(r, pieces.filter((p) => p.room_id === r.id)));
}
export async function pushRoom(room) {
  const { error } = await supabase.from('saved_rooms').upsert(roomRow(room));
  if (error) throw error;
  const { error: e2 } = await supabase.from('placed_stickers').delete().eq('room_id', room.id);
  if (e2) throw e2;
  if (room.stickers.length) {
    const { error: e3 } = await supabase.from('placed_stickers').insert(room.stickers.map((s) => pieceRow(room.id, s)));
    if (e3) throw e3;
  }
}
export async function dropRoom(id) {
  const { error } = await supabase.from('saved_rooms').delete().eq('id', id);
  if (error) throw error;
}

// --- settings (user_preferences.preferences)
export async function pullPrefs(userId) {
  const { data, error } = await supabase.from('user_preferences').select('preferences').eq('user_id', userId).maybeSingle();
  if (error) throw error;
  const p = data?.preferences || {};
  return {
    ...(p.unit ? { unit: p.unit } : {}),
    ...(p.snap_on !== undefined ? { snapOn: p.snap_on } : {}),
    ...(p.show_grid !== undefined ? { showGrid: p.show_grid } : {}),
    ...(p.switch_rule ? { switchRule: p.switch_rule } : {}),
  };
}
export async function pushPrefs(userId, prefs) {
  const preferences = { unit: prefs.unit, snap_on: prefs.snapOn, show_grid: prefs.showGrid, switch_rule: prefs.switchRule };
  const { error } = await supabase.from('user_preferences').upsert({ user_id: userId, preferences });
  if (error) throw error;
}
