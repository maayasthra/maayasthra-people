import React, { useState, useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { html, Icon, Av, Logo } from './ui.jsx';
import { ThemeSwitch } from './ThemeSwitch.jsx';
import { Tour } from './Tour.jsx';
import { loadUserState, saveUserState } from './userState.js';
import { applyTheme } from './theme.js';
import { LEAVES0, HIST0, TODISO, TOD, DAY, isoOf, BY, ROLEMAP } from './data.js';
import { refreshPoll } from './refreshPoll.js';
import { checkLeaveSnapshot, loadLeaves, persistLeaves } from './leave.js';
import { loadAttendance, mergeAtt, persistAtt } from './attendanceDb.js';
import { loadBoard, persistBoard, clearCompletedTasks, loadAnnouncements, persistAnnouncements, subscribeBoard, subscribeTables } from './tasksDb.js';
import { cleanRetiredPhotos } from './staffPhoto.js';
import { loadStaff, onStaffPhotos } from './staff.js';
import { Login, SetPassword } from './screens/Login.jsx';
import { supabase, authEnabled, currentSession, resolveUser, onAuthChange, signOutAuth, isLinkFlow, resetFlow } from './auth.js';
import { Home } from './screens/Home.jsx';
import { EmployeeForm } from './screens/EmployeeForm.jsx';
import { Profile } from './screens/Profile.jsx';
import { OrgChart } from './screens/OrgChart.jsx';
import { CalendarView } from './screens/Calendar.jsx';
import { MyLeaves } from './screens/Leaves.jsx';
import { Requests } from './screens/Requests.jsx';
import { Settings } from './screens/Settings.jsx';
import { QuickSearch } from './QuickSearch.jsx';
import { CheckWidget } from './Attendance.jsx';
import { EarlyDialog } from './AwayDialog.jsx';
import { MySettings } from './screens/MySettings.jsx';
import { Payslips } from './screens/Payslips.jsx';
import { Notes } from './screens/Notes.jsx';
import { PayslipGenerator } from './screens/PayslipGenerator.jsx';
import { usePayslips } from './payslipsDb.js';
import { applySettings, withChange, normalize } from './settings.js';
import { loadAtt, saveAtt, setMe, checkOut, dayKey as dayKeyNow, sessionsOf, isIn, workedNet, getDay, toTs, setEarly, minuteOfDay, awayIntervals } from './attendance.js';
import { MyHours } from './screens/Hours.jsx';
import { AttendancePage } from './screens/AttendancePage.jsx';
import { TaskBoard } from './task/TaskBoard.jsx';
import { MyTasks } from './task/MyTasks.jsx';
import { TeamView } from './task/TeamView.jsx';
import { EodReports } from './task/EodReports.jsx';
import { EodDialog } from './task/EodDialog.jsx';
import { submitEod } from './eodDb.js';
import { loadGroups, saveGroups } from './groupsDb.js';
import { About } from './screens/About.jsx';
import { Members } from './screens/Members.jsx';
import { Announcements } from './screens/Announcements.jsx';
import { ChangePassword } from './screens/ChangePassword.jsx';
import { VERSION } from './about.js';
import { useUpdateAvailable } from './updates.js';
import { useAnnouncementAlerts, useTaskAlerts, useEodReminder, checkOutSound } from './alerts.js';
import { useNotifications } from './notifications.js';
import { NotificationBell } from './NotificationBell.jsx';
import { AnnouncementAlert } from './AnnouncementAlert.jsx';
import { TaskDetail } from './task/TaskDetail.jsx';
import { myTasksOf, isDoing, stopFor, startTimer, finishedBy, loadTasks, saveTasks, loadCollapsed, saveCollapsed, loadCustom, saveCustom, loadLayout, saveLayout, loadView, saveView } from './tasks.js';
import { IS_DEMO } from './env.js';
import { createSaveQueue } from './saveQueue.js';
import './styles.css';
import './untitled.css';
import { startExitMotion } from './exit.js';
import { startTooltips } from './tooltips.js';

const ALL = { notes: 'My notes', about: 'About', mysettings: 'My settings', payslips: 'Payslips', paygen: 'Make payslips', announcements: 'Announcements', members: 'Members', board: 'Board', mytasks: 'My Tasks', eod: 'EOD reports', team: 'Team', home: 'Home', people: 'People', org: 'Org chart', calendar: 'Calendar', attendance: 'Attendance', hours: 'My Hours', leaves: 'My Leaves', requests: 'Requests', settings: 'Settings' };
const SHORT = { notes: 'Notes', mytasks: 'Mine', eod: 'EOD', org: 'Org', leaves: 'Leaves', attendance: 'Hours', hours: 'Hours' };

const SEED_ANN = IS_DEMO ? [
  { id: 1, kind: 'holiday', title: 'Studio closed for Dussehra', body: 'The studio is closed on 20 October. Normal hours resume the next working day.', date: TODISO, by: 'Meera Iyer' },
  { id: 2, kind: 'reminder', title: 'Planning time off for Diwali?', body: 'Please send leave requests for the Diwali week early so the team can plan coverage.', date: isoOf(TOD - 2 * DAY), by: 'Meera Iyer' },
  { id: 3, kind: 'general', title: 'Keep your profile current', body: 'Add your phone number and an emergency contact from your profile. It takes a minute.', date: isoOf(TOD - 5 * DAY), by: 'Meera Iyer' }
] : [];

/* Two clear buttons switch between the apps. The active one is filled with its own colour. */
function AppSwitch({ app, setApp }) {
  return html`<div className="apps2" role="tablist" aria-label="Apps">${[['people', 'People', 'people', '#0A84FF'], ['task', 'Task', 'board', '#BF5AF2']].map(([k, l, ic, c]) => html`<button key=${k} role="tab" aria-selected=${app === k} className=${app === k ? 'on' : ''} style=${{ '--c': c }} onClick=${() => setApp(k)}><${Icon} n=${ic} s=${20}/><span>${l}</span></button>`)}</div>`;
}
const Brand = () => html`<div className="brand"><${Logo}/></div>`;

function TopRight({ user, role, open, signOut, goAbout, goSettings, isNew }) {
  const [menu, setMenu] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!menu) return;
    const f = ev => { if (ref.current && !ref.current.contains(ev.target)) setMenu(false); };
    const k = ev => { if (ev.key === 'Escape') setMenu(false); };
    document.addEventListener('mousedown', f); document.addEventListener('keydown', k);
    return () => { document.removeEventListener('mousedown', f); document.removeEventListener('keydown', k); };
  }, [menu]);
  return html`<div className="tr" ref=${ref}>
    <button className="tr-me" onClick=${() => setMenu(m => !m)} aria-haspopup="menu" aria-expanded=${menu} aria-label="Account menu">
      <${Av} e=${user} s=${32}/><span className="tr-n"><b>${user.name}</b><span>${role === 'admin' ? 'Admin' : role === 'pm' ? 'Project manager' : 'Employee'}</span></span></button>
    ${menu && html`<div className="menu" role="menu">
      <div className="menu-h"><b>${user.name}</b><span>${user.email}</span></div>
      <div className="th-row"><span>Appearance</span><${ThemeSwitch}/></div>
      <button role="menuitem" className="dup" onClick=${() => { setMenu(false); open(user.n); }}><${Icon} n="user" s=${16}/> My profile</button>
      <button role="menuitem" className="dup" onClick=${() => { setMenu(false); goSettings(); }}><${Icon} n="settings" s=${16}/> My settings</button>
      <button role="menuitem" className="dup" onClick=${() => { setMenu(false); goAbout(); }}><${Icon} n="info" s=${16}/> About · v${VERSION}${isNew && html`<em className="new-p">New</em>`}</button>
      <button role="menuitem" className="menu-o" onClick=${() => { setMenu(false); signOut(); }}><${Icon} n="logout" s=${16}/> Sign out</button></div>`}
  </div>`;
}

// A card that is in the Retainer column is a retainer task, and stays one wherever it is moved
const flagRet = ts => ts.map(t => (t.cols || []).includes('retainer') && !t.retainer ? { ...t, retainer: true } : t);

function App() {
  const [nav, setNav] = useState({ view: 'home' });
  const [auth, setAuth] = useState(null);
  const [leaves, setLeavesRaw] = useState(() => [...LEAVES0.map(l => ({ ...l, state: 'pending' })), ...HIST0]);
  const leavesRef = useRef(leaves), [syncErr, setSyncErr] = useState(''), saving = useRef({ leave: 0, att: 0 });
  const applyLeaves = l => { leavesRef.current = l; setLeavesRaw(l); };
  // Screens change the list as before. In the live app each change is saved to the database, then the list is re-read.
  const setLeaves = fn => {
    const prev = leavesRef.current, next = typeof fn === 'function' ? fn(prev) : fn;
    applyLeaves(next);
    if (IS_DEMO) return;
    saving.current.leave++;
    persistLeaves(prev, next).then(loadLeaves)
      .catch(e => { setSyncErr(e.message || 'Could not save. Try again.'); return loadLeaves(); })
      .then(l => { if (l) applyLeaves(l); }).catch(() => {}).finally(() => { saving.current.leave--; });
  };
  const leaveViewer = useRef(auth);
  leaveViewer.current = auth;
  const submitRequest = async request => {
    if (IS_DEMO) { applyLeaves([request, ...leavesRef.current]); return; }
    saving.current.leave++;
    try {
      await persistLeaves([], [request]);
      // The insert is acknowledged. A failed readback must not make the user send it again.
      const before = leavesRef.current;
      try {
        const rows = await loadLeaves();
        if (leaveViewer.current === auth && leavesRef.current === before) applyLeaves(rows);
      } catch { if (leaveViewer.current === auth) setSyncErr('Leave saved. Could not refresh the list.'); }
    } finally { saving.current.leave--; }
  };
  const updateReady = useUpdateAvailable();
  const [pwOpen, setPwOpen] = useState(false), [tour, setTour] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [, syncTick] = useState(0);
  const syncChanged = () => syncTick(n => n + 1);
  const syncFailed = e => setSyncErr(e.message || 'Could not save. Your edits are still pending.');
  const [groups, setGroupsRaw] = useState([]), gsync = useRef(null);
  // Board groups: admins edit them, project managers see them. Changes save a moment after the last edit.
  useEffect(() => {
    if (!auth || !(auth.role === 'admin' || auth.role === 'pm')) { setGroupsRaw([]); return; }
    let live = true;
    const g = createSaveQueue([], saveGroups, syncFailed, syncChanged, 600);
    gsync.current = g;
    const load = () => { if (g.dirty || g.running) return; loadGroups().then(l => { if (live && g.replace(l)) setGroupsRaw(l); }).catch(() => {}); };
    load();
    const unsub = IS_DEMO ? null : subscribeTables('mp-groups', ['board_groups'], load);
    return () => { live = false; g.dispose(); if (gsync.current === g) gsync.current = null; if (unsub) unsub(); };
  }, [auth && auth.user.n, auth && auth.role]);
  const setGroups = fn => {
    const g = gsync.current; if (!g) return;
    const next = typeof fn === 'function' ? fn(g.current) : fn;
    g.set(next); setGroupsRaw(next);
  };
  const [eodAsk, setEodAsk] = useState(null), [eodTick, setEodTick] = useState(0), [eodLate, setEodLate] = useState(null), [eodEdit, setEodEdit] = useState(null), [earlyAsk, setEarlyAsk] = useState(null);
  const [bootErr, setBootErr] = useState('');
  const [seenVer, setSeenVer] = useState(() => { try { return localStorage.getItem('mp-seen-version'); } catch (x) { return null; } });
  useEffect(() => { if (nav.view === 'about' && seenVer !== VERSION) { try { localStorage.setItem('mp-seen-version', VERSION); } catch (x) {} setSeenVer(VERSION); } }, [nav.view]);
  const [ann, setAnnRaw] = useState(SEED_ANN);
  const annRef = useRef(ann);
  const applyAnn = a => { annRef.current = a; setAnnRaw(a); };
  const setAnn = fn => {
    const prev = annRef.current, next = typeof fn === 'function' ? fn(prev) : fn;
    applyAnn(next);
    if (IS_DEMO) return;
    persistAnnouncements(prev, next, auth && auth.user.n).then(loadAnnouncements).then(applyAnn)
      .catch(e => { setSyncErr(e.message || 'Could not save. Try again.'); return loadAnnouncements().then(applyAnn); }).catch(() => {});
  };
  const alerts = useAnnouncementAlerts(auth, ann);
  const [ver, setVer] = useState(0);
  const [att, setAttRaw] = useState(() => IS_DEMO ? loadAtt() : {});
  const attRef = useRef(att);
  const applyAtt = a => { attRef.current = a; setAttRaw(a); };
  // Check-ins and hour edits are saved to the database in the live app, then the recent days are re-read.
  const setAtt = fn => {
    const prev = attRef.current, next = typeof fn === 'function' ? fn(prev) : fn;
    applyAtt(next);
    if (IS_DEMO) return;
    saving.current.att++;
    persistAtt(prev, next).then(() => loadAttendance(3)).then(f => applyAtt(mergeAtt(attRef.current, f)))
      .catch(e => { setSyncErr(e.message || 'Could not save. Try again.'); return loadAttendance(120).then(applyAtt); }).catch(() => {}).finally(() => { saving.current.att--; });
  };
  const [sOpen, setSOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [booting, setBooting] = useState(authEnabled), [linkFlow, setLinkFlow] = useState(isLinkFlow);
  const [app, setAppState] = useState('people');
  const [tasks, setTasksRaw] = useState(() => IS_DEMO ? flagRet(loadTasks()) : []), [collapsed, setCollapsed] = useState(loadCollapsed);
  const [focus, setFocus] = useState(null);
  const [taskSel, setTaskSel] = useState(null), [tq, setTq] = useState('');
  const [tf, setTf] = useState(loadView), [custom, setCustomRaw] = useState(() => IS_DEMO ? loadCustom() : []), [layout, setLayoutRaw] = useState(() => IS_DEMO ? loadLayout() : { order: [], hidden: [] });
  const board = useRef(null);
  const who = useRef({ mgr: false, me: 0 });
  who.current = { mgr: !!auth && (auth.role === 'admin' || auth.role === 'pm'), me: auth ? auth.user.n : 0 };
  const newBoard = (tasks, custom, layout) => {
    const b = { tasks, custom, layout }, owner = who.current.me;
    b.sync = createSaveQueue({ tasks, custom, layout }, (prev, next, onProgress) => persistBoard(prev, next, { ...who.current, onProgress, isActive: () => board.current === b && who.current.me === owner }), syncFailed, syncChanged);
    return b;
  };
  if (!board.current) board.current = newBoard(tasks, custom, layout);
  const [navHidden, setNavHidden] = useState(() => { try { return localStorage.getItem('mp-nav') === '1'; } catch (x) { return false; } });
  const bump = () => setVer(v => v + 1);
  useEffect(() => { if (IS_DEMO) saveAtt(att); }, [att]);
  // A tab left open overnight still shows yesterday. Once it is a new day and nothing is waiting to be saved, start fresh.
  useEffect(() => {
    if (IS_DEMO) return;
    const day = TODISO, chk = () => { const b = board.current; if (dayKeyNow() !== day && !b.sync.dirty && !b.sync.running && !gsync.current?.dirty && !gsync.current?.running && !saving.current.leave && !saving.current.att) window.location.reload(); };
    const t = setInterval(chk, 60000); document.addEventListener('visibilitychange', chk);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', chk); };
  }, []);
  useEffect(() => {
    if (IS_DEMO) return;
    if (!auth) { applyAtt({}); applyLeaves([]); return; }
    let ok = true;
    const fresh = days => loadAttendance(days).then(f => { if (ok) applyAtt(days > 10 ? f : mergeAtt(attRef.current, f)); }).catch(e => { if (ok && days > 10) setSyncErr(e.message); });
    const initialAttendance = fresh(120);
    let revision = null, confirmed = null, latest = 0;
    const lv = async () => {
      if (document.hidden || saving.current.leave) return;
      const before = leavesRef.current, request = ++latest;
      try {
        const result = await checkLeaveSnapshot(confirmed === before ? revision : null);
        if (!ok || request !== latest || saving.current.leave || leavesRef.current !== before) return;
        if (result.leaves) applyLeaves(result.leaves);
        revision = result.revision;
        confirmed = leavesRef.current;
      } catch (error) { if (ok && !confirmed) setSyncErr(error.message); }
    };
    lv();
    const at = () => { if (!saving.current.att) fresh(3); };
    let attTimer, leaveTimer;
    const refreshRecent = () => initialAttendance.then(() => { if (ok) at(); });
    // The staff list (photos, names, new people, roles) is refreshed whenever anyone changes it, and every few minutes as a backup.
    let sm = 0, lastStaff = Date.now(); const staffNow = () => { lastStaff = Date.now(); loadStaff().then(() => {
      if (!ok) return;
      // Follow changes to this person's own access or status without a reload
      const mine = BY[auth.user.n];
      if (!mine || mine.status === 'Exited') { signOutAuth(); setAuth(null); return; }
      const dbRole = ROLEMAP[auth.user.n], role = dbRole === 'Admin' ? 'admin' : dbRole === 'Project manager' ? 'pm' : 'employee';
      if (role !== auth.role) { setAuth({ user: mine, role }); setNav({ view: 'home' }); setTaskSel(null); }
      bump();
    }).catch(() => {}); };
    const unsubStaff = subscribeTables('mp-staff', ['employees'], () => { clearTimeout(sm); sm = setTimeout(staffNow, 400); });
    onStaffPhotos(() => bump());
    const staffTick = setInterval(() => { if (!document.hidden) staffNow(); }, 300000);
    const attPoll = refreshPoll(refreshRecent, 60000);
    const unsub = subscribeTables('mp-live', ['attendance_days', 'leave_requests'], event => {
      if (event.table === 'attendance_days') {
        clearTimeout(attTimer); attTimer = setTimeout(refreshRecent, 300);
      } else {
        clearTimeout(leaveTimer); leaveTimer = setTimeout(lv, 300);
      }
    }, attPoll.status);
    const t = setInterval(lv, 60000), vis = () => { if (!document.hidden) { refreshRecent(); lv(); if (Date.now() - lastStaff > 60000) staffNow(); } };
    document.addEventListener('visibilitychange', vis);
    return () => { ok = false; attPoll.stop(); unsub(); unsubStaff(); clearTimeout(sm); clearInterval(staffTick); clearTimeout(attTimer); clearTimeout(leaveTimer); clearInterval(t); document.removeEventListener('visibilitychange', vis); };
  }, [auth]);
  useEffect(() => {
    if (IS_DEMO || auth?.role !== 'admin') return;
    let running = false;
    const key = 'mp-photo-cleanup-' + auth.user.n;
    const run = async () => {
      if (running || document.hidden) return;
      running = true;
      try {
        if (Date.now() - Number(localStorage.getItem(key)) >= 86400000) {
          await cleanRetiredPhotos(supabase);
          localStorage.setItem(key, String(Date.now()));
        }
      } catch (error) { console.warn('Staff photo cleanup will retry.'); }
      finally { running = false; }
    };
    run();
    const timer = setInterval(run, 3600000);
    document.addEventListener('visibilitychange', run);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', run); };
  }, [auth?.user.n, auth?.role]);
  // Restore a saved session on load, and follow sign-outs from other tabs
  useEffect(() => {
    if (!authEnabled) return;
    let live = true;
    (async () => {
      if (!isLinkFlow()) {
        const sess = await currentSession();
        if (sess && live) { const r = await resolveUser(sess); if (r.user && live) { setMe(r.user.n); setAuth({ user: r.user, role: r.role }); } else if (r.retry && live) setBootErr(r.error); else if (r.error) signOutAuth(); }
      }
      if (live) setBooting(false);
    })();
    const sub = onAuthChange((ev, sess) => { if (ev === 'SIGNED_OUT') setAuth(null); if (ev === 'PASSWORD_RECOVERY' && !resetFlow.active) setLinkFlow(true); });
    return () => { live = false; sub.unsubscribe(); };
  }, []);
  // The board is shared. Changes are saved half a second after the last edit, and other people's changes arrive live.
  const queueSave = () => { const b = board.current; b.sync.set({ tasks: b.tasks, custom: b.custom, layout: b.layout }); };
  const flushSaves = async () => {
    do { await board.current.sync.flush(); await gsync.current?.flush(); }
    while (board.current.sync.dirty || gsync.current?.dirty);
  };
  // Browsers cannot reliably finish async writes while closing. Warn while edits are pending.
  useEffect(() => {
    const beforeUnload = ev => {
      if (board.current.sync.dirty || board.current.sync.running || gsync.current?.dirty || gsync.current?.running) {
        ev.preventDefault(); ev.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  }, []);
  const setTasks = fn => { const b = board.current; b.tasks = flagRet(typeof fn === 'function' ? fn(b.tasks) : fn); setTasksRaw(b.tasks); if (!IS_DEMO) queueSave(); };
  const setCustom = fn => { const b = board.current; b.custom = typeof fn === 'function' ? fn(b.custom) : fn; setCustomRaw(b.custom); if (!IS_DEMO) queueSave(); };
  const setLayout = fn => { const b = board.current; b.layout = typeof fn === 'function' ? fn(b.layout) : fn; setLayoutRaw(b.layout); if (!IS_DEMO) queueSave(); };
  const refreshBoard = async force => {
    const b = board.current; if (b.sync.dirty || b.sync.running) return;
    try {
      const f = await loadBoard(), a = await loadAnnouncements();
      if (board.current !== b || !b.sync.replace(f)) return;
      if (JSON.stringify(f.tasks) !== JSON.stringify(b.tasks) || JSON.stringify(f.custom) !== JSON.stringify(b.custom)) { b.tasks = f.tasks; b.custom = f.custom; setTasksRaw(f.tasks); setCustomRaw(f.custom); }
      if (JSON.stringify(f.layout) !== JSON.stringify(b.layout)) { b.layout = f.layout; setLayoutRaw(f.layout); }
      if (JSON.stringify(a) !== JSON.stringify(annRef.current)) applyAnn(a);
    } catch (e) { if (force) setSyncErr(e.message); }
  };
  useEffect(() => {
    if (IS_DEMO) return;
    board.current.sync.dispose();
    board.current = newBoard([], [], { order: [], hidden: [] });
    setTasksRaw([]); setCustomRaw([]); setLayoutRaw({ order: [], hidden: [] }); applyAnn([]);
    if (!auth) return;
    let active = true;
    const initialBoard = refreshBoard(true);
    const refresh = () => initialBoard.then(() => { if (active) return refreshBoard(false); });
    let t = 0; const poke = () => { clearTimeout(t); t = setTimeout(refresh, 300); };
    const poll = refreshPoll(refresh, 45000);
    const unsub = subscribeBoard(poke, poll.status), vis = () => { if (!document.hidden) refresh(); };
    document.addEventListener('visibilitychange', vis);
    return () => { active = false; poll.stop(); unsub(); clearTimeout(t); document.removeEventListener('visibilitychange', vis); };
  }, [auth && auth.user.n]);
  const notif = useNotifications(auth ? auth.user.n : null);
  const pay = usePayslips(auth ? auth.user.n : null);
  // Per-person settings (tour seen, tasks already announced) come from the database
  const [ustate, setUstate] = useState(null), prefsReady = useRef(false), prefsRef = useRef({}), [mySet, setMySet] = useState(() => normalize(null));
  useEffect(() => {
    if (!auth) { setUstate(null); prefsReady.current = false; prefsRef.current = {}; setMySet(applySettings(null)); return; }
    const n = auth.user.n; let live = true;
    loadUserState(n).then(st => {
      if (!live) return;
      // Settings kept in this browser before they moved to the database are carried over once
      const patch = {};
      try {
        if (!st.tourDone && localStorage.getItem('mp-tour-' + n) === '1') { st.tourDone = true; patch.tourDone = true; }
        if (!st.seenTasks) { const old = JSON.parse(localStorage.getItem('mp-seen-tasks-' + n) || 'null'); if (Array.isArray(old)) { st.seenTasks = old; patch.seenTasks = old; } }
      } catch (e) { /* ignore */ }
      if (Object.keys(patch).length) saveUserState(n, patch).catch(() => {});
      // Which board columns were open or closed, and the board filters, come back exactly as they were left
      const pr = st.prefs || {};
      prefsRef.current = pr; setMySet(applySettings(pr.app));
      if (pr.collapsed && typeof pr.collapsed === 'object') setCollapsed(pr.collapsed);
      if (pr.view && typeof pr.view === 'object') setTf(v => ({ ...v, ...pr.view }));
      prefsReady.current = true;
      setUstate(st);
    }).catch(() => { if (live) setUstate({ tourDone: true, seenTasks: null, prefs: {}, offline: true }); });   // if the settings cannot be read, do not nag with the tour
    return () => { live = false; };
  }, [auth && auth.user.n]);
  const saveState = patch => { if (auth) saveUserState(auth.user.n, patch).catch(() => {}); };
  // Personal settings (sounds, reminders). Merged into the saved preferences so the board layout saved there is never lost.
  const changeSettings = patch => { const next = withChange(mySet, patch); applySettings(next); setMySet(next); prefsRef.current = { ...prefsRef.current, app: next }; saveState({ prefs: prefsRef.current }); };
  const resetSettings = () => { const d = normalize(null); applySettings(d); setMySet(d); const { app: _drop, ...rest } = prefsRef.current; prefsRef.current = rest; saveState({ prefs: prefsRef.current }); };
  // Save the board layout choices a moment after the last change
  useEffect(() => {
    if (!auth || !prefsReady.current) return;
    const t = setTimeout(() => { prefsRef.current = { ...prefsRef.current, collapsed, view: { dept: tf.dept, hideEmpty: tf.hideEmpty, labels: tf.labels, lfilter: tf.lfilter } }; saveState({ prefs: prefsRef.current }); }, 700);
    return () => clearTimeout(t);
  }, [collapsed, tf]);
  useTaskAlerts(tasks, auth ? auth.user.n : null, notif.add, ustate, ustate && ustate.offline ? null : seen => saveState({ seenTasks: seen }));
  useEodReminder({ user: auth ? ((!IS_DEMO && BY[auth.user.n]) || auth.user) : null, role: auth ? auth.role : null, att, eodTick, onFire: n => notif.add([n]), has: notif.has });
  useEffect(() => { if (IS_DEMO) saveTasks(tasks); }, [tasks]);
  useEffect(() => { saveCollapsed(collapsed); }, [collapsed]);
  useEffect(() => { if (IS_DEMO) saveCustom(custom); }, [custom]);
  useEffect(() => { if (IS_DEMO) saveLayout(layout); }, [layout]);
  useEffect(() => { saveView(tf); }, [tf]);
  useEffect(() => { try { localStorage.setItem('mp-nav', navHidden ? '1' : '0'); } catch (x) {} }, [navHidden]);

  // A new person is offered the walkthrough once; after that it is only on request from the account menu
  useEffect(() => {
    if (!auth || !ustate || ustate.tourDone) return;
    const t = setTimeout(() => { setAppState('people'); setNav({ view: 'home' }); setTour(true); }, 1600);
    return () => clearTimeout(t);
  }, [auth && auth.user.n, ustate && ustate.tourDone, !!ustate]);

  if (booting) return html`<div className="boot"><span className="mark"></span></div>`;
  if (bootErr && !auth) return html`<div className="boot"><span className="mark"></span><p className="boot-t">${bootErr}</p><button className="btn sec2" onClick=${() => location.reload()}>Try again</button></div>`;
  if (!auth && linkFlow) return html`<${SetPassword} onDone=${(user, role) => { setMe(user.n); setLinkFlow(false); setNav({ view: 'home' }); setAuth({ user, role }); }}/>`;
  if (!auth) return html`<${Login} onLogin=${(user, role) => { setMe(user.n); setNav({ view: 'home' }); setAuth({ user, role }); window.scrollTo({ top: 0 }); }}/>`;
  // The live record, so a change to your own details (shift times, name) shows straight away
  const user = (!IS_DEMO && BY[auth.user.n]) || auth.user, role = auth.role;
  const TASKGROUPS = [['Tasks', ['board', 'mytasks']], ['Reports', ['eod', 'team']], ['Personal', ['notes']]];
  const NAVGROUPS = [[null, ['home', 'notes']], ['Company', ['announcements', 'members', 'org', 'calendar']], ['Time, leave and pay', ['attendance', 'hours', 'leaves', 'requests', 'payslips']], ['Admin', ['settings', 'paygen']]];
  const peopleKeys = role === 'admin' ? ['home', 'notes', 'announcements', 'members', 'org', 'calendar', 'attendance', 'leaves', 'requests', 'settings', 'paygen'] : ['home', 'notes', 'announcements', 'members', 'org', 'calendar', 'hours', 'leaves', 'requests', 'payslips'];
  // These stay in the menu for everyone but only admins can open them. Everyone else sees them switched off.
  const locked = k => role !== 'admin' && ['members', 'leaves', 'requests', 'payslips'].includes(k);
  // Admins and project managers get the whole task app. Everyone else gets only their own tasks.
  const isMgr = role === 'admin' || role === 'pm';
  const seenNow = seenVer === VERSION || nav.view === 'about';
  // Employees check out only after sending the day's report; admins and project managers just check out. Anything marked as in progress goes back to the to-do list at check-out.
  const stopMyTimers = at => setTasks(ts => ts.map(t => isDoing(t, user.n) ? { ...t, time: stopFor(t.time, user.n, at) } : t));
  // Stepping away pauses the clock on every card running for you, and remembers which ones. "I'm back" starts those again, so a break never counts as work and nothing needs restarting by hand.
  const AWAYK = 'mp-away-timers-' + user.n;
  const pauseForAway = () => {
    const ids = tasks.filter(t => isDoing(t, user.n)).map(t => t.id);
    try { localStorage.setItem(AWAYK, JSON.stringify(ids)); } catch (x) { /* ignore */ }
    stopMyTimers(Date.now());
  };
  const resumeAfterAway = () => {
    let ids = []; try { ids = JSON.parse(localStorage.getItem(AWAYK) || '[]'); localStorage.removeItem(AWAYK); } catch (x) { ids = []; }
    if (!Array.isArray(ids) || !ids.length) return;
    setTasks(ts => ids.reduce((acc, id) => { const t = acc.find(x => x.id === id); return t && !t.done && !finishedBy(t, user.n) && (t.cols || []).includes(user.n) && !isDoing(t, user.n) ? startTimer(acc, id, user.n) : acc; }, ts));
  };
  const reallyOut = () => { if (isMgr) { setAtt(a => checkOut(a, user.n)); stopMyTimers(Date.now()); checkOutSound(); } else setEodAsk('out'); };
  // Checking out more than 30 minutes before the shift ends (and not just for lunch) asks for a reason once; it can be skipped
  const requestOut = () => {
    const left = toTs(dayKeyNow(), user.shiftEnd) - Date.now(), m = minuteOfDay(Date.now()), rec = getDay(att, user.n, dayKeyNow());
    if (left > 30 * 60000 && !rec.early && !(m >= 13 * 60 && m < 14 * 60)) setEarlyAsk({ left }); else reallyOut();
  };
  const sendEod = async rows => {
    await submitEod(rows, user.n); notif.clearKind('eod');
    if (eodAsk === 'out') { setAtt(a => checkOut(a, user.n)); stopMyTimers(Date.now()); checkOutSound(); }
    setEodAsk(null); setEodTick(t => t + 1);
  };
  const sendEdit = async rows => { await submitEod(rows, user.n, eodEdit); setEodEdit(null); setEodTick(t => t + 1); };
  const sendLate = async rows => { await submitEod(rows, user.n, eodLate); setEodLate(null); setEodTick(t => t + 1); };
  const taskKeys = isMgr ? ['board', 'mytasks', 'eod', 'team', 'notes'] : ['mytasks', 'eod', 'notes'];
  const keys = app === 'task' ? taskKeys : peopleKeys;
  const searchPages = [...new Set([...peopleKeys, ...taskKeys, 'about', 'mysettings'])].filter(k => !locked(k)).map(id => ({
    type: 'page', id, title: ALL[id], icon: ({ about: 'info', mysettings: 'settings' })[id] || id
  }));
  const setApp = a => { setAppState(a); setNav({ view: a === 'task' ? (isMgr ? 'board' : 'mytasks') : 'home' }); setTaskSel(null); setSOpen(false); window.scrollTo({ top: 0 }); };
  const openTask = (id, ctx) => setTaskSel({ id, ctx });
  // Where a bell entry takes you: a new task opens it, an EOD reminder opens today's report
  const onNotif = i => { if (i.kind === 'task') { if (tasks.some(t => t.id === i.ref)) { if (app !== 'task') setAppState('task'); setTaskSel({ id: i.ref }); } } else if (i.kind === 'eod') setEodAsk('save'); else if (i.kind === 'payslip') { setAppState('people'); setNav({ view: 'payslips' }); setTaskSel(null); window.scrollTo({ top: 0 }); } };
  const goTask = id => { setAppState('task'); setNav({ view: 'mytasks' }); setTaskSel(id ? { id } : null); window.scrollTo({ top: 0 }); };
  const top = () => window.scrollTo({ top: 0 });
  const startTour = () => { setAppState('people'); setNav({ view: 'home' }); setTaskSel(null); setTimeout(() => setTour(true), 150); };
  const go = v => { if (locked(v)) return; setNav({ view: v }); setTaskSel(null); setMoreOpen(false); top(); };
  const open = (id, tab) => { setNav(p => ({ view: 'profile', id, tab: typeof tab === 'string' ? tab : undefined, from: p.view === 'profile' ? p.from : p.view === 'form' ? (p.from || 'home') : p.view })); top(); };
  const openForm = id => { setNav(p => ({ view: 'form', id, from: p.view === 'profile' ? p.from : p.view })); top(); };
  const back = () => { setNav({ view: nav.from || 'home' }); top(); };
  const formDone = id => { if (id) { setNav(p => ({ view: 'profile', id, from: p.from || 'home' })); } else go(nav.from || 'home'); top(); };
  const signOut = async () => {
    if (leaving) return;
    setLeaving(true);
    try {
      await flushSaves();
      const result = await signOutAuth();
      if (result?.error) throw result.error;
      setAuth(null); setAppState('people'); setTaskSel(null); setNav({ view: 'home' }); top();
    } catch (e) { syncFailed(e); } finally { setLeaving(false); }
  };
  const refreshApp = async () => { if (leaving) return; setLeaving(true); try { await flushSaves(); location.reload(); } catch (e) { syncFailed(e); setLeaving(false); } };
  const unsaved = board.current.sync.dirty || !!gsync.current?.dirty;
  const mob = app === 'task' ? keys : role === 'admin' ? ['home', 'org', 'attendance', 'requests', 'more'] : ['home', 'org', 'hours', 'leaves', 'more'];
  const more = keys.filter(k => !mob.includes(k));
  const active = nav.view === 'profile' || nav.view === 'form' ? (nav.from || 'home') : nav.view;
  const leavePending = role === 'admin' ? leaves.filter(l => !l.past && l.state === 'pending').length : 0;
  const payWaiting = role === 'admin' ? (pay.list || []).filter(r => r.status === 'requested').length : 0;
  const pending = leavePending + payWaiting;       // what the Requests badge counts

  const home = html`<${Home} role=${role} user=${user} leaves=${leaves} setLeaves=${setLeaves} ann=${ann} setAnn=${setAnn} att=${att} setAtt=${setAtt} onOut=${requestOut} tasks=${tasks} goTask=${goTask} go=${go} openForm=${openForm} open=${open} eodTick=${eodTick} onLateEod=${setEodLate} payWaiting=${payWaiting}/>`;
  const clearCompleted = async ids => {
    if (IS_DEMO) {
      const selected = new Set(ids), removed = tasks.filter(t => t.done && selected.has(t.id)).map(t => t.id);
      setTasks(ts => ts.filter(t => !(t.done && selected.has(t.id))));
      return removed;
    }
    await flushSaves();
    const result = await clearCompletedTasks(ids);
    await refreshBoard(true);
    return result;
  };
  const taskScreen = nav.view === 'eod' ? html`<${EodReports} user=${user} role=${role} tick=${eodTick} checkedIn=${isIn(sessionsOf(att, user.n))} att=${att} onEditToday=${() => setEodAsk('save')}/>`
    : nav.view === 'mytasks' || !isMgr ? html`<${MyTasks} tasks=${tasks} setTasks=${setTasks} user=${user} tq=${tq} openTask=${openTask} canDelete=${isMgr} tick=${eodTick} onEdit=${setEodEdit} away=${awayIntervals(att, user.n, dayKeyNow())}/>`
    : nav.view === 'team' && isMgr ? html`<${TeamView} tasks=${tasks} openTask=${openTask} onPick=${n => { setTf(f => ({ ...f, dept: 'All' })); setFocus(n); go('board'); }}/>`
    : html`<${TaskBoard} tasks=${tasks} setTasks=${setTasks} user=${user} role=${role} tf=${tf} setTf=${setTf} tq=${tq} openTask=${openTask} focus=${focus} collapsed=${collapsed} setCollapsed=${setCollapsed} custom=${custom} setCustom=${setCustom} groups=${groups} setGroups=${setGroups} layout=${layout} setLayout=${setLayout} onClearCompleted=${clearCompleted}/>`;
  const screen = nav.view === 'about' ? html`<${About}/>` : nav.view === 'notes' ? html`<${Notes} user=${user}/>` : nav.view === 'payslips' && !locked('payslips') ? html`<${Payslips} user=${user} pay=${pay}/>` : nav.view === 'mysettings' ? html`<${MySettings} user=${user} role=${role} st=${mySet} change=${changeSettings} reset=${resetSettings} onPassword=${() => setPwOpen(true)} onTour=${startTour}/>` : app === 'task' ? taskScreen : nav.view === 'home' ? home
    : nav.view === 'org' ? html`<${OrgChart} open=${open} user=${user} key=${ver}/>`
    : nav.view === 'profile' ? html`<${Profile} key=${nav.id + '-' + ver + (nav.tab || '')} id=${nav.id} tab=${nav.tab} from=${nav.from} back=${back} open=${open} openForm=${openForm} user=${user} role=${role} leaves=${leaves} att=${att} setAtt=${setAtt} ver=${ver}/>`
    : nav.view === 'form' ? html`<${EmployeeForm} key=${'f' + nav.id} id=${nav.id} role=${role} user=${user} done=${formDone} bump=${bump}/>`
    : nav.view === 'calendar' ? html`<${CalendarView} leaves=${leaves} open=${open} key=${ver}/>`
    : nav.view === 'attendance' && role === 'admin' ? html`<${AttendancePage} att=${att} leaves=${leaves} open=${open} user=${user}/>`
    : nav.view === 'hours' ? html`<${MyHours} user=${user} att=${att} setAtt=${setAtt} leaves=${leaves}/>`
    : nav.view === 'leaves' ? html`<${MyLeaves} leaves=${leaves} setLeaves=${setLeaves} submitRequest=${submitRequest} user=${user} key=${user.n}/>`
    : nav.view === 'paygen' && role === 'admin' ? html`<${PayslipGenerator}/>`
    : nav.view === 'requests' && role === 'admin' ? html`<${Requests} user=${user} leaves=${leaves} setLeaves=${setLeaves} open=${open} pay=${pay}/>`
    : nav.view === 'announcements' ? html`<${Announcements} ann=${ann} setAnn=${setAnn} user=${user} role=${role}/>`
    : nav.view === 'members' && role === 'admin' ? html`<${Members} open=${open} openForm=${openForm}/>`
    : nav.view === 'settings' && role === 'admin' ? html`<${Settings} onChange=${bump}/>`
    : home;

  const brand = html`<${Brand}/>`;
  return html`<div inert=${leaving ? '' : undefined} aria-busy=${leaving} className=${'app' + (navHidden ? ' no-side' : '') + (app === 'task' && nav.view === 'board' ? ' wide' : '')}>
    <aside className="side">${brand}
      <${AppSwitch} app=${app} setApp=${setApp}/>
      <nav className="nav" aria-label="Main">${(app === 'task' ? TASKGROUPS : NAVGROUPS).map(g => [g[0], g[1].filter(k => keys.includes(k))]).filter(g => g[1].length).map((g, gi) => html`<div className=${'nav-sec' + (g[0] ? ' lb' : '')} key=${g[0] || 'top'} role="group" aria-label=${g[0] || undefined}>${g[0] && html`<span className="nav-g" aria-hidden="true">${g[0]}</span>`}${g[1].map(k => html`<button key=${k} className=${'nav-b' + (active === k ? ' on' : '') + (locked(k) ? ' dis' : '')} onClick=${() => go(k)} aria-current=${active === k ? 'page' : undefined} disabled=${locked(k)} title=${locked(k) ? 'Only admins can open this' : undefined}>
        <${Icon} n=${k}/>${ALL[k]}${locked(k) ? html`<span className="nav-lock" aria-hidden="true"><${Icon} n="lock" s=${14}/></span>` : k === 'requests' && pending > 0 && html`<span className="cnt">${pending}</span>`}</button>`)}</div>`)}</nav>
      <div className="side-acct">
        <button className=${'side-about' + (nav.view === 'profile' && nav.id === user.n ? ' on' : '')} onClick=${() => open(user.n)} aria-current=${nav.view === 'profile' && nav.id === user.n ? 'page' : undefined}><${Icon} n="user" s=${17}/><span>My profile</span></button>
        <button className=${'side-about' + (nav.view === 'mysettings' ? ' on' : '')} onClick=${() => go('mysettings')} aria-current=${nav.view === 'mysettings' ? 'page' : undefined}><${Icon} n="settings" s=${17}/><span>My settings</span></button>
        <button className=${'side-about' + (nav.view === 'about' ? ' on' : '')} onClick=${() => go('about')} aria-current=${nav.view === 'about' ? 'page' : undefined}><${Icon} n="info" s=${17}/><span>About</span><small>v${VERSION}</small>${!seenNow && html`<em className="new-p">New</em>`}</button>
      </div>
    </aside>
    <div className="col">
      <header className="hdr"><button className="ib nav-t" onClick=${() => setNavHidden(h => !h)} aria-label=${navHidden ? 'Show the navigation bar' : 'Hide the navigation bar'} title=${navHidden ? 'Show the navigation bar' : 'Hide the navigation bar'}><${Icon} n="sidebar" s=${18}/></button><div className="hdr-b"><${AppSwitch} app=${app} setApp=${setApp}/></div>
        <div className=${'hs' + (sOpen ? ' open' : '')}><${QuickSearch} key=${app + user.n} tasks=${isMgr ? tasks : myTasksOf(tasks, user.n)}
          pages=${searchPages} taskQuery=${app === 'task' ? tq : undefined} setTaskQuery=${setTq} showSearch=${setSOpen}
          onPick=${item => {
            setSOpen(false); setMoreOpen(false); setTaskSel(null);
            if (item.type === 'task') { goTask(item.id); return; }
            if (item.type === 'person') {
              if (app === 'people') open(item.id);
              else { setAppState('people'); setNav({ view: 'profile', id: item.id, from: 'home' }); top(); }
              return;
            }
            setAppState(item.id === 'notes' ? app : taskKeys.includes(item.id) ? 'task' : 'people');
            go(item.id);
          }}/></div>
        <button className="ib hs-b" onClick=${() => { setSOpen(o => !o); setTimeout(() => { const el = document.getElementById('quick-search'); if (el) el.focus(); }, 30); }} aria-label="Search"><${Icon} n="search" s=${17}/></button>
        <div className="ck-d"><${CheckWidget} user=${user} att=${att} setAtt=${setAtt} onOut=${requestOut} onAway=${pauseForAway} onBack=${resumeAfterAway}/></div>
        <${NotificationBell} notif=${notif} onOpen=${onNotif}/>
        <${TopRight} user=${user} role=${role} open=${open} signOut=${signOut} goAbout=${() => go('about')} goSettings=${() => go('mysettings')} isNew=${!seenNow}/></header>
      <div className="ck-m"><${CheckWidget} user=${user} att=${att} setAtt=${setAtt} onOut=${requestOut} onAway=${pauseForAway} onBack=${resumeAfterAway}/></div>
      <main className="main" key=${app + nav.view + (nav.id || '')}>${screen}</main>
      ${updateReady && html`<div className="sync-err upd" role="status"><span>A new version of Maayasthra People is ready.</span><button onClick=${refreshApp}>Refresh</button></div>`}
      ${unsaved && html`<div role="status"><span>Changes are not saved yet. Keep this page open.</span> <button onClick=${() => flushSaves().then(() => setSyncErr('')).catch(() => {})}>Save now / retry</button></div>`}
      ${syncErr && html`<div className="sync-err" role="alert"><span>${syncErr}</span><button onClick=${() => setSyncErr('')} aria-label="Dismiss">Dismiss</button></div>`}
    </div>
    ${tour && html`<${Tour} name=${user.name.split(' ')[0]} role=${role} onClose=${() => { setUstate(st => ({ ...(st || {}), tourDone: true })); saveState({ tourDone: true }); setTour(false); }}/>`}
    ${pwOpen && html`<${ChangePassword} user=${user} onClose=${() => setPwOpen(false)}/>`}
    ${alerts.current && html`<${AnnouncementAlert} a=${alerts.current} count=${alerts.count} perm=${alerts.perm} askPerm=${alerts.askPerm} onClose=${() => alerts.dismiss(alerts.current.id)}/>`}
    ${earlyAsk && html`<${EarlyDialog} left=${earlyAsk.left} onCancel=${() => setEarlyAsk(null)} onDone=${r => { if (r) setAtt(a => setEarly(a, user.n, r.why, r.note)); setEarlyAsk(null); reallyOut(); }}/>`}
    ${eodEdit && html`<${EodDialog} att=${att} user=${user} tasks=${tasks} worked=${0} mode="edit" day=${eodEdit} noHours=${isMgr} onSend=${sendEdit} onCancel=${() => setEodEdit(null)}/>`}
    ${eodLate && html`<${EodDialog} att=${att} user=${user} tasks=${tasks} worked=${0} mode="late" day=${eodLate} noHours=${false} onSend=${sendLate} onCancel=${() => setEodLate(null)}/>`}
    ${eodAsk && html`<${EodDialog} att=${att} user=${user} tasks=${tasks} worked=${workedNet(sessionsOf(att, user.n), getDay(att, user.n, dayKeyNow()).away, Date.now())} mode=${eodAsk} noHours=${isMgr} onSend=${sendEod} onCancel=${() => setEodAsk(null)}/>`}
    ${taskSel && html`<${TaskDetail} key=${taskSel.id} id=${taskSel.id} ctx=${taskSel.ctx} tasks=${tasks} setTasks=${setTasks} user=${user} role=${role} leaves=${leaves} custom=${custom} close=${() => setTaskSel(null)}/>`}
    <nav className="bnav" style=${{ gridTemplateColumns: 'repeat(' + mob.length + ', 1fr)' }} aria-label="Main">${mob.map(k => k === 'more'
      ? html`<button key=${k} className=${more.includes(active) || moreOpen ? 'on' : ''} onClick=${() => setMoreOpen(o => !o)} aria-expanded=${moreOpen}><${Icon} n="dots" s=${22}/>More</button>`
      : html`<button key=${k} className=${(active === k && !moreOpen ? 'on' : '') + (locked(k) ? ' dis' : '')} onClick=${() => go(k)} disabled=${locked(k)}><${Icon} n=${k} s=${22}/>${SHORT[k] || ALL[k]}${k === 'requests' && pending > 0 && html`<span className="cnt">${pending}</span>`}</button>`)}</nav>
    ${moreOpen && html`<div className="mo-bg" onClick=${() => setMoreOpen(false)}></div><div className="mo" role="menu">${more.map(k => html`<button key=${k} role="menuitem" className=${(active === k ? 'on' : '') + (locked(k) ? ' dis' : '')} onClick=${() => go(k)} disabled=${locked(k)}><${Icon} n=${k} s=${22}/>${ALL[k]}${k === 'requests' && pending > 0 && html`<span className="cnt">${pending}</span>`}</button>`)}</div>`}
  </div>`;
}

applyTheme();
startExitMotion();
startTooltips();
const rootEl = document.getElementById('root');
const root = rootEl.__root || (rootEl.__root = createRoot(rootEl));   // reused when the dev server reloads this file
root.render(html`<${App}/>`);
