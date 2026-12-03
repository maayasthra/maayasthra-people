import { supabase } from './auth.js';
import { storeStaffPhoto } from './staffPhoto.js';
import { readAll } from './readAll.js';
import { EMP, BY, ROLEMAP, DEPTS } from './data.js';

/* The staff directory, kept in Supabase. Row n in the app is the database id. */
const toApp = (r, p) => ({
  n: r.id, empId: r.emp_code, email: r.email, name: r.name, g: 'f', role: r.job_title, dept: r.department, city: r.city,
  join: r.join_date || '', dob: r.birth_date || '', status: r.status, mgr: r.manager_id || 0,
  shiftStart: r.shift_start.slice(0, 5), shiftEnd: r.shift_end.slice(0, 5), bio: r.bio, photo: r.photo,
  phone: p ? p.phone : '', emergency: p ? p.emergency_name : '', emergencyRelation: p ? (p.emergency_relation || '') : '', emergencyPhone: p ? p.emergency_phone : ''
});
const toRow = e => ({
  email: e.email, name: e.name, job_title: e.role, department: e.dept, city: e.city, join_date: e.join || null, birth_date: e.dob || null,
  status: e.status, role: e.access, manager_id: e.mgr || null, shift_start: e.shiftStart, shift_end: e.shiftEnd
});

// Replace the in-memory directory with what the database holds. Private details come back only for the rows this person may see.
let staffLoad = 0;
// Photos are the heavy part of the staff list, so the list loads without them. Each photo is downloaded once, and again only when its
// counter (photo_rev) changes. Until it arrives the person shows the usual placeholder avatar. If the counter column does not exist yet
// (migration 0056 not run), everything loads together as before.
const COLS = 'id, emp_code, email, name, job_title, department, city, join_date, birth_date, status, role, manager_id, shift_start, shift_end, bio, photo_rev';
const photoCache = new Map(), photoBusy = new Set();
let photoListener = null;
export const onStaffPhotos = fn => { photoListener = fn; };
async function fetchPhotos(ids) {
  const want = ids.filter(id => !photoBusy.has(id)); want.forEach(id => photoBusy.add(id));
  for (let i = 0; i < want.length; i += 10) {
    const chunk = want.slice(i, i + 10);
    try {
      const { data, error } = await supabase.from('employees').select('id, photo, photo_rev').in('id', chunk);
      if (error || !data) continue;
      data.forEach(r => { photoCache.set(r.id, { rev: r.photo_rev, photo: r.photo || '' }); if (BY[r.id]) BY[r.id].photo = r.photo || ''; });
      if (photoListener) photoListener();
    } catch (x) { /* the placeholder stays; the next refresh tries again */ }
    finally { chunk.forEach(id => photoBusy.delete(id)); }
  }
}
export async function loadStaff() {
  const request = ++staffLoad;
  let light = true;
  const [a, b] = await Promise.all([
    readAll(() => supabase.from('employees').select(COLS).order('id'), 'x').catch(() => { light = false; return readAll(() => supabase.from('employees').select('*').order('id'), 'Could not load the staff list.'); }),
    readAll(() => supabase.from('employee_private').select('*').order('employee_id'), 'Could not load the staff list.')
  ]);
  // A newer login/refresh owns the shared directory. Never let an older
  // privileged response restore private contacts after an account switch.
  if (request !== staffLoad) throw new Error('The staff list was refreshed again. Please try again.');
  const priv = {}; b.forEach(p => { priv[p.employee_id] = p; });
  const stale = [];
  a.forEach(r => {
    if (light) {
      const c = photoCache.get(r.id);
      if (!r.photo_rev) { photoCache.delete(r.id); r.photo = ''; }
      else { r.photo = c ? c.photo : ''; if (!c || c.rev !== r.photo_rev) stale.push(r.id); }
    } else photoCache.set(r.id, { rev: null, photo: r.photo || '' });
  });
  EMP.splice(0, EMP.length, ...a.map(r => toApp(r, priv[r.id])));
  Object.keys(BY).forEach(k => delete BY[k]); Object.keys(ROLEMAP).forEach(k => delete ROLEMAP[k]);
  a.forEach((r, i) => { BY[r.id] = EMP[i]; ROLEMAP[r.id] = r.role; });
  DEPTS.splice(0, DEPTS.length, ...[...new Set(EMP.map(e => e.dept).filter(Boolean))].sort());
  if (stale.length) fetchPhotos(stale);
}

const upsertPrivate = async (id, e, base) => {
  // Only the contact fields that changed are written, so a private-details list that failed to load can never blank them
  const f = { phone: ['phone', 'phone'], emergency_name: ['emergency', 'emergency'], emergency_relation: ['emergencyRelation', 'emergencyRelation'], emergency_phone: ['emergencyPhone', 'emergencyPhone'] };
  const row = { employee_id: id };
  Object.entries(f).forEach(([col, [k]]) => { if (!base || (e[k] || '') !== (base[k] || '')) row[col] = e[k] || ''; });
  const { error } = await supabase.from('employee_private').upsert(row);
  if (error) throw new Error('Could not save contact details.');
};
const NOT_ALLOWED = 'Only admins can change that.';
const nice = m => /Reporting relationships cannot contain a cycle/i.test(m) ? 'Reporting relationships cannot contain a cycle. Choose another manager.' : /duplicate key/i.test(m) ? 'That work email is already in the staff list.' : /at least one admin/i.test(m) ? 'There must be at least one admin.' : 'Could not save. Check your connection and try again.';

// Admin: add or change a person. Returns the saved record.
// When editing, pass the record the form was opened with: only the fields that were actually changed are written,
// so someone else's change to a different field (a new photo, a status) is not undone by a stale form.
export const newCreationKey = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');

const creationAttempts = new Map();

export async function saveEmployee(e, base) {
  if (e.photo && e.photo !== base?.photo) {
    if (!e.n) e.creationKey ||= newCreationKey();
    e = { ...e, photo: await storeStaffPhoto(supabase, e.photo) };
  }
  let id = e.n, recoveredBase;
  if (id) {
    const next = { ...toRow(e), bio: e.bio || '', photo: e.photo || '' };
    const was = base ? { ...toRow(base), bio: base.bio || '', photo: base.photo || '' } : creationAttempts.get(e.creationKey);
    const patch = was ? Object.fromEntries(Object.entries(next).filter(([k, v]) => v !== was[k])) : next;
    if (Object.keys(patch).length) {
      const { data, error } = await supabase.from('employees').update(patch).eq('id', id).select('id');
      if (error) throw new Error(nice(error.message));
      if (!data.length) throw new Error(NOT_ALLOWED);
    }
    const pk = ['phone', 'emergency', 'emergencyRelation', 'emergencyPhone'];
    if (base && !pk.some(k => (e[k] || '') !== (base[k] || ''))) { await loadStaff(); return BY[id]; }
  } else {
    e.creationKey ||= newCreationKey();
    if (!creationAttempts.has(e.creationKey)) creationAttempts.set(e.creationKey, { ...toRow(e), bio: e.bio || '', photo: e.photo || '' });
    const { data, error } = await supabase.from('employees').insert({ ...toRow(e), bio: e.bio || '', photo: e.photo || '', creation_key: e.creationKey }).select('id').single();
    if (error) {
      const recovered = await supabase.from('employees').select('id').eq('creation_key', e.creationKey).maybeSingle();
      if (recovered.error || !recovered.data) throw new Error(nice(error.message));
      id = recovered.data.id;
      recoveredBase = creationAttempts.get(e.creationKey);
    } else id = data.id;
  }
  try {
    if (recoveredBase) {
      const next = { ...toRow(e), bio: e.bio || '', photo: e.photo || '' };
      const patch = Object.fromEntries(Object.entries(next).filter(([k, v]) => v !== recoveredBase[k]));
      if (Object.keys(patch).length) {
        const { data, error } = await supabase.from('employees').update(patch).eq('id', id).select('id');
        if (error) throw new Error(nice(error.message));
        if (!data.length) throw new Error(NOT_ALLOWED);
      }
    }
    // Keep the core baseline until contacts and readback also succeed. A partial
    // creation retry must not rewrite unchanged fields with stale form values.
    if (e.creationKey) creationAttempts.set(e.creationKey, { ...toRow(e), bio: e.bio || '', photo: e.photo || '' });
    await upsertPrivate(id, e, base);
    await loadStaff();
    creationAttempts.delete(e.creationKey);
    return BY[id];
  } catch (error) {
    error.employeeId = id;
    throw error;
  }
}

// Anyone: change only their own contact details, about line and photo.
export async function saveMyProfile(e) {
  const { error } = await supabase.rpc('save_my_profile_for', { p_employee: e.n, p_phone: e.phone || '', p_bio: e.bio || '', p_photo: e.photo === null ? null : await storeStaffPhoto(supabase, e.photo), p_emergency_name: e.emergency || '', p_emergency_phone: e.emergencyPhone || '', p_emergency_relation: e.emergencyRelation || '' });
  if (error) throw new Error('Could not save. Check your connection and try again.');
  await loadStaff();
}

// Admin: change someone's app access. A database trigger copies it to their sign-in account.
export async function saveRole(id, role) {
  const { data, error } = await supabase.from('employees').update({ role }).eq('id', id).select('id');
  if (!error && !data.length) throw new Error(NOT_ALLOWED);
  if (error) throw new Error(/at least one admin/i.test(error.message) ? 'There must be at least one admin.' : 'Could not change the role. Try again.');
  await loadStaff();
}

// Admin: when each person last signed in, when their account was created, and whether they have signed up yet.
export async function loadMembers() {
  const { data, error } = await supabase.rpc('admin_members');
  if (error) throw new Error('Could not load the members list.');
  const out = {};
  data.forEach(r => { out[r.employee_id] = { last: r.last_sign_in ? Date.parse(r.last_sign_in) : 0, created: r.account_created ? Date.parse(r.account_created) : 0, signedUp: !!r.signed_up }; });
  return out;
}
