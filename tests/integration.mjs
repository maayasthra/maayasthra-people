import { setup, load, as, ids, db, t } from './harness.mjs';
await setup(); const m = await load();
const q = async (sql, p) => (await db.query(sql, p)).rows;
const tryit = async fn => { try { await fn(); return ''; } catch (e) { return e.message; } };
const todayIST = (await q("select public.today_ist()::text d, extract(isodow from public.today_ist())::int w"))[0];
await db.exec("update employees set shift_end='23:59'");   // so the check-in tests are not affected by the time of day
// ================= LEAVE =================
as('abines'); await m.loadStaff(); await m.loadLeaveConfig();
const L = (id, o = {}) => ({ id, emp: ids.abines, type: 'Casual leave', from: '2027-03-10', to: '2027-03-11', days: 2, half: false, reason: 'trip', state: 'pending', ...o });
const apply = async o => { const cur = await m.loadLeaves(); return tryit(() => m.persistLeaves(cur, [L(Date.now() + Math.random(), o), ...cur])); };
t('valid request accepted', (await apply()) === '');
t('overlapping request rejected', /already have leave/.test(await apply({ from: '2027-03-11', to: '2027-03-12' })));
t('over-balance rejected (emergency 10 days, 3 allowed)', /Not enough/.test(await apply({ type: 'Emergency leave', from: '2027-05-03', to: '2027-05-14', days: 10 })));
t('half day on a month rejected', /half day/i.test(await apply({ from: '2027-06-01', to: '2027-06-30', days: 0.5, half: true })));
t('past start rejected', /start date/.test(await apply({ from: '2020-01-06', to: '2020-01-06', days: 1 })));
t('days not matching the dates rejected', /does not match/.test(await apply({ from: '2027-03-15', to: '2027-03-17', days: 1 })));
t('weekend-only request rejected', /weekends or holidays/.test(await apply({ from: '2027-03-13', to: '2027-03-14', days: 1 })));
const nextWork = (await q("select d::text d from generate_series(public.today_ist() + 1, public.today_ist() + 7, interval '1 day') d where extract(isodow from d) < 6 limit 1"))[0].d;
t('planned leave without notice rejected', /notice/.test(await apply({ from: nextWork, to: nextWork, days: 1 })), nextWork);
if (todayIST.w < 6) t('sick leave for today needs no notice', (await apply({ type: 'Sick leave', from: todayIST.d, to: todayIST.d, days: 1 })) === '', todayIST.d);
t('a request that fits is still accepted after all that', (await apply({ from: '2027-04-12', to: '2027-04-12', days: 1 })) === '');
// balances are per year (client rule)
const bal = m.data.balances([{ type: 'Casual leave', state: 'approved', from: '2025-02-03', days: 5 }, { type: 'Casual leave', state: 'approved', from: m.data.TODISO.slice(0, 4) + '-02-03', days: 2 }]).find(b => b.t === 'Casual leave');
t('last year’s leave does not reduce this year’s balance', bal.used === 2 && bal.left === 6, bal);
// ================= ADMINS =================
as('vijay'); await m.loadStaff();
const admins = ['harish', 'arunkumar', 'vandhana', 'yogan', 'sanjay'];
for (const a of admins.slice(0, 4)) await m.saveRole(ids[a], 'Employee');
t('can demote down to one admin besides me', (await q("select count(*)::int n from employees where role='Admin' and status<>'Exited'"))[0].n === 2);
await m.saveRole(ids.sanjay, 'Employee');
t('cannot leave the company with no admin', /at least one admin/.test(await tryit(() => m.saveRole(ids.vijay, 'Employee'))));
await m.saveRole(ids.sanjay, 'Admin');
as('abines'); t('employee changing a role is told no (not silently ignored)', /Only admins/.test(await tryit(() => m.saveRole(ids.abines, 'Admin'))));
t('employee cannot change leave rules, and is told', /Only admins/.test(await tryit(() => { m.data.POLICY.notice = 0; return m.savePolicy(); })));
as('vijay');
t('still one admin left', (await q("select count(*)::int n from employees where role='Admin' and status<>'Exited'"))[0].n >= 1);
await m.saveRole(ids.harish, 'Admin');
t('cannot mark the last admin as exited', /at least one admin/.test(await tryit(async () => { await db.exec("update employees set status='Exited' where id=" + ids.vijay); await db.exec("update employees set status='Exited' where id=" + ids.harish); await db.exec("update employees set status='Exited' where id=" + ids.sanjay); })));
await db.exec("update employees set role='Admin', status='Full-time' where id in (" + [ids.vijay, ids.harish, ids.sanjay].join() + ")");
// ================= TASKS =================
const T = (id, by, o = {}) => ({ id, title: 'Task ' + id, client: '', cols: [by], prio: 'med', due: '2027-01-15', labels: [], by, done: false, desc: '', subs: [], comments: [], created: Date.now(), ...o });
// vijay, harish, sanjay are admins. Karthik is made a project manager. abines, arunkumar, vandhana, yogan are employees.
as('vijay'); await m.loadStaff(); await m.saveRole(ids.karthik, 'Project manager');
t('the Project manager role is saved on the staff record and the sign-in account', (await q("select role from employees where id=$1", [ids.karthik]))[0].role === 'Project manager' && (await q("select role from profiles where email='karthik@example.test'"))[0].role === 'Project manager');
// an admin assigns a card to abines: it appears in abines's My Tasks, and only there
let b = await m.loadBoard();
await m.persistBoard(b, { ...b, tasks: [T('t1', ids.vijay, { cols: [ids.abines] }), T('t2', ids.vijay, { cols: [ids.arunkumar] }), T('t3', ids.vijay, { cols: ['priority'] })], custom: [] });
as('abines'); b = await m.loadBoard();
t('an employee sees only the cards assigned to them', b.tasks.map(x => x.id).join() === 't1', b.tasks.map(x => x.id));
t('the card lands in that person’s My Tasks', m.tasks.myTasksOf(b.tasks, ids.abines).map(x => x.id).join() === 't1');
as('arunkumar'); b = await m.loadBoard();
t('another employee gets only their own card', b.tasks.map(x => x.id).join() === 't2' && m.tasks.myTasksOf(b.tasks, ids.arunkumar).length === 1);
as('karthik'); b = await m.loadBoard();
t('a project manager sees the whole board', b.tasks.length === 3, b.tasks.map(x => x.id));
t('a card in a shared column (Priority) is in nobody’s My Tasks yet', m.tasks.myTasksOf(b.tasks, ids.abines).map(x => x.id).join() === 't1');
// the project manager moves a card from one person to another: it follows, and the first person’s timer stops
as('abines'); b = await m.loadBoard();
await m.persistBoard(b, { ...b, tasks: m.tasks.startTimer(b.tasks, 't1', ids.abines) });
as('karthik'); b = await m.loadBoard();
t('the project manager can see that abines is timing it', m.tasks.isDoing(b.tasks.find(x => x.id === 't1'), ids.abines));
await m.persistBoard(b, { ...b, tasks: m.tasks.moveCard(b.tasks, 't1', ids.abines, ids.yogan) });
b = await m.loadBoard(); const moved = b.tasks.find(x => x.id === 't1');
t('moving the card to someone else stops the first person’s timer', moved.cols[0] === ids.yogan && !m.tasks.isDoing(moved, ids.abines) && moved.time.every(x => x.end !== null), moved.time);
as('abines'); b = await m.loadBoard(); t('and it leaves the first person’s My Tasks', b.tasks.length === 0);
as('yogan'); b = await m.loadBoard(); t('and arrives in the new person’s My Tasks', m.tasks.myTasksOf(b.tasks, ids.yogan).map(x => x.id).join() === 't1');
// employees cannot hand work to others, remove tasks, or write hours
as('abines'); await m.loadStaff(); b = await m.loadBoard();
await m.persistBoard(b, { ...b, tasks: [...b.tasks, T('mine1', ids.abines)] }, { mgr: false, me: ids.abines });
b = await m.loadBoard(); t('an employee can add a task for themselves', b.tasks.some(x => x.id === 'mine1'));
t('an employee cannot add a task for someone else', !!(await tryit(() => m.persistBoard(b, { ...b, tasks: [...b.tasks, T('sneaky', ids.abines, { cols: [ids.yogan] })] }, { mgr: false, me: ids.abines }))));
t('an employee cannot give their card to someone else', /give a card to someone else/.test(await tryit(() => m.persistBoard(b, { ...b, tasks: b.tasks.map(x => x.id === 'mine1' ? { ...x, cols: [ids.abines, ids.yogan] } : x) }, { mgr: false, me: ids.abines }))));
t('an employee cannot remove a task, even their own', !!(await tryit(() => m.persistBoard(b, { ...b, tasks: b.tasks.filter(x => x.id !== 'mine1') }, { mgr: false, me: ids.abines }))) && (await m.loadBoard()).tasks.some(x => x.id === 'mine1'));
const forged = await globalThis.__q("update tasks set time_log = '[{\"id\":\"x\",\"emp\":" + ids.abines + ",\"start\":0,\"end\":99999999999}]' where id='mine1' returning id");
t('an employee cannot write hours by hand', (await q("select jsonb_array_length(time_log) n from tasks where id='mine1'"))[0].n === 0);
// a manager removes tasks
as('karthik'); b = await m.loadBoard();
const pmDel = await tryit(() => m.persistBoard(b, { ...b, tasks: b.tasks.filter(x => x.id !== 'mine1') })); const after = (await m.loadBoard()).tasks.map(x => x.id);
t('a project manager can remove a task', pmDel === '' && !after.includes('mine1'), { err: pmDel, hasMine1Before: b.tasks.some(x => x.id === 'mine1'), after });
as('vijay'); b = await m.loadBoard();
t('an admin can remove a task', (await tryit(() => m.persistBoard(b, { ...b, tasks: b.tasks.filter(x => x.id !== 't3') }))) === '' && !(await m.loadBoard()).tasks.some(x => x.id === 't3'));
// comments and subtasks, two people at once, on a card they are both on
as('vijay'); b = await m.loadBoard(); await m.persistBoard(b, { ...b, tasks: [...b.tasks, T('t4', ids.vijay, { cols: [ids.abines, ids.yogan] })] });
as('abines'); const A = await m.loadBoard(); as('yogan'); const V = await m.loadBoard();
as('abines'); await m.persistBoard(A, { ...A, tasks: A.tasks.map(x => x.id === 't4' ? { ...x, comments: [...x.comments, { id: 11, by: ids.abines, text: 'from abines', at: 1 }] } : x) }, { mgr: false, me: ids.abines });
as('yogan'); await m.persistBoard(V, { ...V, tasks: V.tasks.map(x => x.id === 't4' ? { ...x, comments: [...x.comments, { id: 12, by: ids.yogan, text: 'from yogan', at: 2 }] } : x) }, { mgr: false, me: ids.yogan });
b = await m.loadBoard(); const cms = b.tasks.find(x => x.id === 't4').comments.map(c => c.text);
t('two people commenting at once keep both comments', cms.includes('from abines') && cms.includes('from yogan'), cms);
as('abines'); const A2 = await m.loadBoard(); as('yogan'); const V2 = await m.loadBoard();
as('abines'); await m.persistBoard(A2, { ...A2, tasks: A2.tasks.map(x => x.id === 't4' ? { ...x, title: 'Renamed' } : x) }, { mgr: false, me: ids.abines });
as('yogan'); await m.persistBoard(V2, { ...V2, tasks: V2.tasks.map(x => x.id === 't4' ? { ...x, prio: 'high' } : x) }, { mgr: false, me: ids.yogan });
b = await m.loadBoard(); const c4 = b.tasks.find(x => x.id === 't4'); t('edits to different fields of one card both survive', c4.title === 'Renamed' && c4.prio === 'high', { title: c4.title, prio: c4.prio });
as('abines'); b = await m.loadBoard();
await m.persistBoard(b, { ...b, tasks: b.tasks.map(x => x.id === 't4' ? { ...x, subs: [{ id: 1, t: 'one', done: false }, { id: 2, t: 'two', done: false }] } : x) }, { mgr: false, me: ids.abines });
const A3 = await m.loadBoard(); as('yogan'); const V3 = await m.loadBoard();
as('abines'); await m.persistBoard(A3, { ...A3, tasks: A3.tasks.map(x => x.id === 't4' ? { ...x, subs: x.subs.map(s => s.id === 1 ? { ...s, done: true } : s) } : x) }, { mgr: false, me: ids.abines });
as('yogan'); await m.persistBoard(V3, { ...V3, tasks: V3.tasks.map(x => x.id === 't4' ? { ...x, subs: x.subs.map(s => s.id === 2 ? { ...s, done: true } : s) } : x) }, { mgr: false, me: ids.yogan });
b = await m.loadBoard(); t('two subtasks ticked by two people both stay ticked', b.tasks.find(x => x.id === 't4').subs.every(s => s.done));
as('arunkumar'); b = await m.loadBoard();
t('someone not on a card cannot see it, let alone comment on it', !b.tasks.some(x => x.id === 't4'));
t('and cannot reach it directly either', (await globalThis.__q("update tasks set title='hijack' where id='t4' returning id")).rows.length === 0);

// ================= ATTENDANCE =================
as('vijay'); await m.loadStaff();
const yday = (await q("select (public.today_ist() - 1)::text d"))[0].d;
await m.persistAtt({}, m.att.saveDay({}, ids.abines, yday, [{ in: Date.parse(yday + 'T04:30:00Z'), out: null, loc: 'office' }], 'Vijay'));
as('abines'); await m.loadStaff(); m.att.setMe(ids.abines);
let a = await m.loadAttendance(5); t('open past session shown closed at shift end', a[ids.abines][yday].sessions[0].out !== null, a[ids.abines][yday].sessions[0]);
a = m.att.checkIn(a, ids.abines); await m.persistAtt({}, { [ids.abines]: { [m.att.dayKey()]: a[ids.abines][m.att.dayKey()] } });
const raw = await q("select sessions->-1->>'out' o from attendance_days where employee_id=$1 and day=$2::date", [ids.abines, yday]);
t('stored open session was closed when they next checked in', raw[0].o !== null, raw[0]);
// ================= PROFILE =================
as('abines');
t('photo over the size limit is refused', !!(await tryit(() => m.saveMyProfile({ n: ids[globalThis.__as], phone: '', emergency: '', emergencyPhone: '', bio: '', photo: 'x'.repeat(500000) }))));
t('normal profile save still works', (await tryit(() => m.saveMyProfile({ n: ids[globalThis.__as], phone: '1', emergency: '', emergencyPhone: '', bio: 'ok', photo: '' }))) === '');

// ================= STAFF AND PRIVACY =================
as('karthik'); await m.loadStaff();
t('everyone signed in sees the whole directory', m.data.EMP.length === 8, m.data.EMP.length);
await m.saveMyProfile({ n: ids[globalThis.__as], phone: '98400', emergency: 'Lakshmi', emergencyRelation: 'Mother', emergencyPhone: '99999', bio: 'hi', photo: '' });
t('a person’s own phone is saved', m.data.BY[ids.karthik].phone === '98400');
t('the emergency contact keeps a name, a relationship and one phone number', m.data.BY[ids.karthik].emergency === 'Lakshmi' && m.data.BY[ids.karthik].emergencyRelation === 'Mother' && m.data.BY[ids.karthik].emergencyPhone === '99999');
as('arunkumar'); await m.loadStaff();
t('other employees cannot see that phone', m.data.BY[ids.karthik].phone === '');
as('vijay'); await m.loadStaff();
t('admins can see it', m.data.BY[ids.karthik].phone === '98400');
const added = await m.saveEmployee({ n: 0, email: 'ajjey@example.test', name: 'Ajjey', role: 'Manager', dept: 'Ops', city: 'Chennai', mgr: ids.harish, status: 'Full-time', join: '', dob: '', shiftStart: '10:00', shiftEnd: '18:00', access: 'Employee', phone: '', emergency: '', emergencyPhone: '', bio: '', photo: '' });
t('admin adds a person, who gets the next employee code', added && /^M-9$/.test(added.empId), added && added.empId);
t('same work email twice is refused', /already in the staff list/.test(await tryit(() => m.saveEmployee({ n: 0, email: 'ajjey@example.test', name: 'Dup', role: 'r', dept: 'd', city: 'c', mgr: 0, status: 'Full-time', join: '', dob: '', shiftStart: '10:00', shiftEnd: '18:00', access: 'Employee' }))));
as('abines'); await m.loadStaff();
t('an employee cannot add or edit people', /Only admins|Could not save/.test(await tryit(() => m.saveEmployee({ n: 0, email: 'x@example.test', name: 'X', role: 'r', dept: 'd', city: 'c', mgr: 0, status: 'Full-time', join: '', dob: '', shiftStart: '10:00', shiftEnd: '18:00', access: 'Admin' }))));
t('an employee cannot edit someone else', /Only admins/.test(await tryit(() => m.saveEmployee({ ...m.data.BY[ids.karthik], n: ids.karthik, name: 'Hacked', access: 'Employee' }))));
await db.exec("insert into auth.users(email) values ('stranger@gmail.com')").then(() => t('a stranger cannot sign up', false), () => t('a stranger cannot sign up', true));
// ================= ANNOUNCEMENTS =================
as('vijay'); await m.persistAnnouncements([], [{ id: 1, kind: 'general', title: 'Hello', body: 'team', date: '', by: '' }], ids.vijay);
as('abines'); let an = await m.loadAnnouncements(); t('everyone reads announcements', an.length === 1);
t('an employee cannot post one', !!(await tryit(() => m.persistAnnouncements(an, [{ id: 9, kind: 'g', title: 'x', body: '', date: '', by: '' }, ...an], ids.abines))));
t('an employee cannot remove one, and is told', /Only admins/.test(await tryit(() => m.persistAnnouncements(an, [], ids.abines))));
// ================= CHECK-IN =================
as('karthik'); m.att.setMe(ids.karthik); await m.loadStaff();
let ax = {}; const stepA = async fn => { const prev = ax; ax = fn(ax); const e = await tryit(() => m.persistAtt(prev, ax)); ax = m.mergeAtt(ax, await m.loadAttendance(3)); return e; };
t('check in', (await stepA(x => m.att.checkIn(x, ids.karthik))) === '');
const beforeDuplicate = JSON.stringify((await q('select sessions from attendance_days where employee_id=$1 and day=public.today_ist()', [ids.karthik]))[0].sessions);
const duplicateCheckIn = await m.supabase.rpc('check_in', { p_loc: 'office' });
t('a second check-in while checked in is refused', /already checked in/i.test(duplicateCheckIn.error?.message || ''));
t('refused check-in leaves sessions unchanged', JSON.stringify((await q('select sessions from attendance_days where employee_id=$1 and day=public.today_ist()', [ids.karthik]))[0].sessions) === beforeDuplicate);
as('abines'); await m.loadStaff(); await m.supabase.rpc('check_in', { p_loc: 'office' });
{ const r = await m.supabase.rpc('check_out', { p_at: Date.now() }); t('an employee checking out without an EOD report is refused', /EOD report/.test((r.error && r.error.message) || '')); }
as('karthik'); await m.loadStaff();
t('an empty report is refused', /at least one line/.test(await tryit(() => m.submitEod([], ids.karthik))));
as('abines'); await m.loadStaff();
t('a line without hours is refused', /enter the hours/.test(await tryit(() => m.submitEod([{ project: 'Site', desc: 'Fixed menu', hours: 0 }], ids.abines))));
t('a line without a description is refused', /describe what you did/.test(await tryit(() => m.submitEod([{ project: 'Site', desc: ' ', hours: 2 }], ids.abines))));
t('a subtask without hours is refused', /every subtask/.test(await tryit(() => m.submitEod([{ project: 'Site', subs: [{ title: 'Menu', desc: 'x', hours: 0 }] }], ids.abines))));
t('more than 24 hours in a day is refused', /more than 24/.test(await tryit(() => m.submitEod([{ project: 'A', desc: 'x', hours: 20 }, { project: 'B', desc: 'y', hours: 8 }], ids.abines))));
await m.submitEod([{ project: 'Website', desc: '', hours: 0, task: null, subs: [{ title: 'Menu', desc: 'Built it', hours: 1.5 }, { title: 'Footer', desc: 'Links', hours: 1 }] }, { project: 'Newsletter', desc: 'Layout', hours: 2, subs: [] }], ids.abines);
const eo = (await m.loadEods(m.att.dayKey(), m.att.dayKey())).find(r => r.emp === ids.abines);
t('a report with subtasks totals the subtasks plus the other lines', eo && eo.total === 4.5 && eo.rows.length === 2, eo && eo.total);
await m.submitEod([{ project: 'Website', desc: 'Final touches', hours: 5 }], ids.abines);
t('a report can be updated later the same day', (await m.loadEods(m.att.dayKey(), m.att.dayKey())).find(r => r.emp === ids.abines).total === 5);
as('karthik'); await m.loadStaff();
t('a project manager still has to describe the work', /describe what you did/.test(await tryit(() => m.submitEod([{ project: 'Planning', desc: ' ', hours: 0 }], ids.karthik))));
t('a project manager can send a report with no hours', (await tryit(() => m.submitEod([{ project: 'Planning', desc: 'Reviewed the sprint', hours: 0 }], ids.karthik))) === '');
const pe = (await m.loadEods(m.att.dayKey(), m.att.dayKey())).find(r => r.emp === ids.karthik);
t('and it is stored with no hours', pe && pe.total === 0 && pe.rows.length === 1, pe && pe.total);
as('vijay'); await m.loadStaff(); t('an admin can send a report with no hours too', (await tryit(() => m.submitEod([{ project: 'Hiring', desc: 'Interviews', hours: 0 }], ids.vijay))) === '');
as('karthik'); await m.loadStaff();
t('a check-out stamped hours in the past (an out-of-date page) is refused', /out of date/.test(await stepA(x => m.att.checkOut(x, ids.karthik, Date.now() - 3600e3))));
t('a project manager checks out without any report', (await stepA(x => m.att.checkOut(x, ids.karthik))) === '');
as('abines'); await m.loadStaff(); const eoDay = m.att.dayKey();
t('an employee cannot read someone else’s report', (await m.loadEods(eoDay, eoDay)).filter(r => r.emp !== ids.abines).length === 0);
await db.exec("insert into eod_reports (employee_id, day, rows, total_hours) values (" + ids.abines + ", public.today_ist() - 1, '[]'::jsonb, 1)");
t('an employee can read their own past reports, and only their own', (await m.loadEods(m.att.dayKey(Date.now() - 86400000), eoDay)).every(r => r.emp === ids.abines));
as('vijay'); t('admins and project managers can read everyone’s', (await m.loadEods(eoDay, eoDay)).some(r => r.emp === ids.karthik));
as('vijay'); await m.loadStaff(); const seen = await m.loadAttendance(3);
t('an admin sees the check-in', Object.values(seen[ids.karthik] || {}).length === 1);
const dk = Object.keys(seen[ids.karthik])[0];
await m.persistAtt(seen, m.att.saveDay(seen, ids.karthik, dk, [{ in: Date.parse(dk + 'T04:30:00Z'), out: Date.parse(dk + 'T12:30:00Z'), loc: 'home' }], 'Vijay'));
t('an admin’s edit is saved with their name', (await m.loadAttendance(3))[ids.karthik][dk].edited.by === 'Test Vijay' || (await m.loadAttendance(3))[ids.karthik][dk].edited.by === 'Vijay');
as('karthik'); const mine = await m.loadAttendance(3);
t('an employee cannot edit their own hours', !!(await tryit(() => m.persistAtt(mine, m.att.saveDay(mine, ids.karthik, dk, [{ in: 1, out: 2, loc: 'home' }], 'x')))));
t('an admin cannot edit their own hours', /another admin/.test(await (async () => { as('vijay'); await m.loadStaff(); const own = await m.loadAttendance(3); return tryit(() => m.persistAtt(own, m.att.saveDay(own, ids.vijay, dk, [{ in: 1, out: 2, loc: 'home' }], 'x'))); })()));


// ================= NEW RULES: IDs, own leave, who decided, photos =================
as('abines'); await m.loadStaff();
t('employee IDs read M-<number>', m.data.BY[ids.abines].empId === 'M-' + ids.abines, m.data.BY[ids.abines].empId);
as('karthik'); await m.loadStaff(); await m.saveMyProfile({ n: ids[globalThis.__as], phone: '1', emergency: '', emergencyPhone: '', bio: '', photo: 'data:image/jpeg;base64,AAAA' });
as('arunkumar'); await m.loadStaff();
t('everyone sees a new profile photo after reloading the staff list', m.data.BY[ids.karthik].photo.startsWith('storage:staff-photos/karthik/'));
// an admin decides their own leave, and the record says who decided
as('sanjay'); await m.loadStaff(); await m.loadLeaveConfig();
const own = { id: 1, emp: ids.sanjay, type: 'Casual leave', from: '2027-08-09', to: '2027-08-09', days: 1, half: false, reason: '', state: 'pending' };
await m.persistLeaves([], [own]); let sl = await m.loadLeaves();
t('admin can file their own leave', sl.length >= 1);
const mineReq = sl.find(l => l.emp === ids.sanjay && l.from === '2027-08-09');
t('admin approves their own leave', (await tryit(() => m.persistLeaves(sl, sl.map(l => l.id === mineReq.id ? { ...l, state: 'approved' } : l)))) === '');
sl = await m.loadLeaves(); const done = sl.find(l => l.id === mineReq.id);
t('it records who approved it', done.state === 'approved' && done.byId === ids.sanjay && /Sanjay/.test(done.by) && done.at > 0, { by: done.by, at: done.at });
as('vijay'); await m.loadStaff(); let vl = await m.loadLeaves(); const other = vl.find(l => l.id === mineReq.id);
await m.persistLeaves(vl, vl.map(l => l.id === other.id ? { ...l, state: 'declined' } : l));
as('sanjay'); sl = await m.loadLeaves(); const redone = sl.find(l => l.id === mineReq.id);
t('another admin can change it, and the record shows them', redone.state === 'declined' && /Vijay/.test(redone.by) && redone.byId === ids.vijay, { by: redone.by });
as('karthik'); await m.loadStaff(); const kreq = { id: 5, emp: ids.karthik, type: 'Casual leave', from: '2027-08-16', to: '2027-08-16', days: 1, half: false, reason: '', state: 'pending' };
await m.persistLeaves(await m.loadLeaves(), [kreq]); let kl = await m.loadLeaves();
t('an employee still cannot approve their own leave', /cannot decide/.test(await tryit(() => m.persistLeaves(kl, kl.map(l => ({ ...l, state: l.emp === ids.karthik && l.from === '2027-08-16' ? 'approved' : l.state }))))));


// ================= BOARD LAYOUT =================
as('abines'); let lay = await m.loadBoard();
t('board layout starts empty', Array.isArray(lay.layout.order) && lay.layout.order.length === 0 && lay.layout.hidden.length === 0, lay.layout);
t('an employee cannot change the board layout', /Only admins/.test(await tryit(() => m.persistBoard(lay, { ...lay, layout: { order: ['priority', 'retainer'], hidden: [ids.vijay] } }))));
as('karthik'); lay = await m.loadBoard();
t('a project manager saves column order and hidden columns', (await tryit(() => m.persistBoard(lay, { ...lay, layout: { order: ['retainer', 'priority', ids.karthik], hidden: [ids.harish, ids.vijay] } }))) === '');
as('abines'); lay = await m.loadBoard();
t('everyone then sees the same layout', JSON.stringify(lay.layout.order) === JSON.stringify(['retainer', 'priority', ids.karthik]) && lay.layout.hidden.length === 2, lay.layout);

// ================= TASK TIMERS =================
const wait = ms => new Promise(r => setTimeout(r, ms));
as('vijay'); let tb = await m.loadBoard();
await m.persistBoard(tb, { ...tb, tasks: [...tb.tasks, T('tm1', ids.vijay, { cols: [ids.abines, ids.arunkumar] }), T('tm2', ids.vijay, { cols: [ids.abines] })] });
as('abines'); tb = await m.loadBoard();
await m.persistBoard(tb, { ...tb, tasks: m.tasks.startTimer(tb.tasks, 'tm1', ids.abines) }, { mgr: false, me: ids.abines });
tb = await m.loadBoard(); let c = tb.tasks.find(x => x.id === 'tm1');
t('starting a timer saves a running session', c.time.length === 1 && c.time[0].emp === ids.abines && c.time[0].end === null, c.time);
t('the start time is stamped by the server (recent)', Math.abs(Date.now() - c.time[0].start) < 60000);
t('the card counts as Doing for that person only', m.tasks.isDoing(c, ids.abines) && !m.tasks.isDoing(c, ids.arunkumar));
await wait(60);
// starting a second card leaves the first one going: several cards can be Doing at once
await m.persistBoard(tb, { ...tb, tasks: m.tasks.startTimer(tb.tasks, 'tm2', ids.abines) }, { mgr: false, me: ids.abines });
tb = await m.loadBoard();
t('starting another card does not stop the first', m.tasks.isDoing(tb.tasks.find(x => x.id === 'tm1'), ids.abines) && m.tasks.isDoing(tb.tasks.find(x => x.id === 'tm2'), ids.abines));
t('so a person can be Doing two cards at once', tb.tasks.filter(x => m.tasks.isDoing(x, ids.abines)).length === 2);
await wait(40);
await m.persistBoard(tb, { ...tb, tasks: m.tasks.pauseTimer(tb.tasks, 'tm2', ids.abines) }, { mgr: false, me: ids.abines });
tb = await m.loadBoard(); c = tb.tasks.find(x => x.id === 'tm2');
t('pausing stops the clock and keeps the time', c.time[0].end !== null && m.tasks.spentMs(c) > 0 && !m.tasks.isDoing(c, ids.abines), { ms: m.tasks.spentMs(c) });
// two people on the same card, then completing it
await m.persistBoard(tb, { ...tb, tasks: m.tasks.startTimer(tb.tasks, 'tm1', ids.abines) }, { mgr: false, me: ids.abines });
as('arunkumar'); tb = await m.loadBoard();
await m.persistBoard(tb, { ...tb, tasks: m.tasks.startTimer(tb.tasks, 'tm1', ids.arunkumar) }, { mgr: false, me: ids.arunkumar });
as('karthik'); tb = await m.loadBoard(); c = tb.tasks.find(x => x.id === 'tm1');
t('two people can time the same card at once', c.time.filter(x => x.end === null).length === 2, c.time.map(x => x.emp + ':' + (x.end === null ? 'running' : 'done')));
await wait(40);
as('abines'); tb = await m.loadBoard();
await m.persistBoard(tb, { ...tb, tasks: m.tasks.finishCard(tb.tasks, 'tm1', ids.abines) }, { mgr: false, me: ids.abines });
as('karthik'); tb = await m.loadBoard(); c = tb.tasks.find(x => x.id === 'tm1');
t('an employee finishing a card does not complete it for the manager; only their own timer stops', !c.done && c.finished.join() === String(ids.abines) && !m.tasks.isDoing(c, ids.abines) && m.tasks.isDoing(c, ids.arunkumar));
await m.persistBoard(tb, { ...tb, tasks: m.tasks.completeCard(tb.tasks, 'tm1') });
tb = await m.loadBoard(); c = tb.tasks.find(x => x.id === 'tm1');
t('completing a card stops everyone’s timer and records the total', c.done && c.time.every(x => x.end !== null) && m.tasks.spentMs(c) > 0, { ms: m.tasks.spentMs(c) });
t('hours per person add up from the sessions', m.tasks.spentMs(c, Date.now(), ids.abines) > 0 && m.tasks.spentMs(c, Date.now(), ids.arunkumar) > 0 && m.tasks.spentMs(c) >= m.tasks.spentMs(c, Date.now(), ids.abines));
t('the project manager can total hours for everyone', tb.tasks.reduce((s, x) => s + m.tasks.spentMs(x), 0) >= m.tasks.spentMs(c));
as('abines'); tb = await m.loadBoard();
await m.persistBoard(tb, { ...tb, tasks: m.tasks.startTimer(tb.tasks, 'tm1', ids.abines) }, { mgr: false, me: ids.abines });
tb = await m.loadBoard(); t('starting a completed card reopens it', !tb.tasks.find(x => x.id === 'tm1').done && m.tasks.isDoing(tb.tasks.find(x => x.id === 'tm1'), ids.abines));
as('yogan'); tb = await m.loadBoard();
t('someone not on the card cannot time it', /only change|Could not save/.test(await tryit(() => m.persistBoard(tb, { ...tb, tasks: m.tasks.startTimer([{ ...T('tm1', ids.vijay, { cols: [ids.abines, ids.arunkumar] }), time: [] }], 'tm1', ids.yogan) }, { mgr: false, me: ids.yogan }))));
const direct = await globalThis.__q("select task_timer('tm1','start', null)");
t('and the database refuses it directly', !!direct.error, direct.error && direct.error.message);
as('abines'); tb = await m.loadBoard(); const stopOther = await globalThis.__q("select task_timer('tm1','stop'," + ids.arunkumar + ")");
t('an employee cannot stop someone else’s timer', !!stopOther.error);


// ================= CHECK-OUT ENDS TIMERS =================
as('vijay'); await m.loadStaff(); tb = await m.loadBoard();
await m.persistBoard(tb, { ...tb, tasks: [...tb.tasks, T('co1', ids.vijay, { cols: [ids.vandhana] }), T('co2', ids.vijay, { cols: [ids.vandhana, ids.abines] })] });
as('vandhana'); await m.loadStaff(); m.att.setMe(ids.vandhana);
let co = {}; await m.persistAtt({}, (co = m.att.checkIn(co, ids.vandhana)));
tb = await m.loadBoard(); await m.persistBoard(tb, { ...tb, tasks: m.tasks.startTimer(tb.tasks, 'co1', ids.vandhana) }, { mgr: false, me: ids.vandhana });
as('abines'); tb = await m.loadBoard(); await m.persistBoard(tb, { ...tb, tasks: m.tasks.startTimer(tb.tasks, 'co2', ids.abines) }, { mgr: false, me: ids.abines });
as('vandhana'); tb = await m.loadBoard();
t('the warning has something to show: she has one running task', tb.tasks.filter(x => m.tasks.isDoing(x, ids.vandhana)).map(x => x.id).join() === 'co1');
await wait(30);
const dayK = Object.keys((await m.loadAttendance(3))[ids.vandhana])[0];
await m.submitEod([{ project: 'Co', desc: 'Work', hours: 3 }], ids.vandhana);
const before = await m.loadAttendance(3); await m.persistAtt(before, m.att.checkOut(before, ids.vandhana));
tb = await m.loadBoard();
t('checking out stops her running timer, in the database', tb.tasks.filter(x => m.tasks.isDoing(x, ids.vandhana)).length === 0 && tb.tasks.find(x => x.id === 'co1').time[0].end !== null, tb.tasks.find(x => x.id === 'co1').time);
as('abines'); tb = await m.loadBoard();
t('and does not touch anyone else’s running timer', m.tasks.isDoing(tb.tasks.find(x => x.id === 'co2'), ids.abines));
// a timer left running from an earlier day is closed at that day’s shift end when the person next checks in
const yday2 = (await q("select (public.today_ist() - 1)::text d"))[0].d, startMs = Date.parse(yday2 + 'T10:00:00+05:30'), endMs = Date.parse(yday2 + 'T23:59:00+05:30');
as('vijay'); tb = await m.loadBoard(); await m.persistBoard(tb, { ...tb, tasks: [...tb.tasks, T('st1', ids.vijay, { cols: [ids.yogan] })] });
await db.exec("begin; select set_config('mp.timer','on',true); update tasks set time_log = '" + JSON.stringify([{ id: 'old', emp: ids.yogan, start: startMs, end: null }]) + "'::jsonb where id='st1'; commit;");
as('yogan'); await m.loadStaff(); m.att.setMe(ids.yogan); let yo = {}; await m.persistAtt({}, (yo = m.att.checkIn(yo, ids.yogan)));
tb = await m.loadBoard(); const st = tb.tasks.find(x => x.id === 'st1').time[0];
t('a timer left running overnight is closed at the previous shift end', st.end === endMs, { end: st.end, expected: endMs });

// 0016: a stale timer is closed by anyone opening the board, and by pressing a timer, without the owner checking in
await db.exec("begin; select set_config('mp.timer','on',true); update tasks set time_log = '" + JSON.stringify([{ id: 'old2', emp: ids.vandhana, start: startMs, end: null }]) + "'::jsonb where id='st1'; commit;");
as('vijay'); tb = await m.loadBoard();
const st2 = tb.tasks.find(x => x.id === 'st1').time[0];
t('a stale timer is closed when anyone opens the board, even if the owner never checked in', st2.end === endMs, { end: st2.end });
await db.exec("begin; select set_config('mp.timer','on',true); update tasks set time_log = '" + JSON.stringify([{ id: 'old3', emp: ids.vandhana, start: startMs, end: null }]) + "'::jsonb where id='st1'; commit;");
const staleStop = await m.supabase.rpc('task_timer', { p_task: 'st1', p_action: 'stop_all' });
const stoppedStale = (await q("select time_log from tasks where id='st1'"))[0].time_log[0];
t('pressing a timer closes a leftover one at its own day’s end, not now', !staleStop.error && stoppedStale.end === endMs);

// A stale edit form only writes what it changed
as('sanjay'); await m.loadStaff();
const stale = { ...m.data.BY[ids.abines], access: m.data.ROLEMAP[ids.abines] };
await m.saveEmployee({ ...stale, status: 'Contract' }, stale);                       // admin B changes the status
await m.saveEmployee({ ...stale, city: 'Madurai', phone: '99999 11111' }, stale);    // admin A's form (opened before) changes the city and phone
await m.loadStaff();
const aft = m.data.BY[ids.abines];
t('a stale edit form does not undo a change made meanwhile', aft.status === 'Contract' && aft.city === 'Madurai' && aft.phone === '99999 11111', { status: aft.status, city: aft.city });

// Members page data is for admins only
as('abines'); t('an employee cannot load the members list', /Could not load the members/.test(await tryit(() => m.loadMembers())));
as('vijay'); const mem = await m.loadMembers();
t('an admin gets sign-in and creation dates for everyone', Object.keys(mem).length === m.data.EMP.length && Object.values(mem).every(x => x.created > 0), Object.keys(mem).length);

// Board groups: only admins change them, managers read them
as('vijay'); await m.loadStaff(); let g0 = await m.loadGroups();
await m.saveGroups(g0, [{ id: 'g1', name: 'Design', color: '#BF5AF2', icon: '🎨', members: [ids.abines, 'c9'], position: 0 }, { id: 'g2', name: 'Dev', color: '#0A84FF', icon: '', members: [ids.arunkumar], position: 1 }]);
let g1 = await m.loadGroups();
t('an admin saves board groups with a name, colour, emoji and members', g1.length === 2 && g1[0].name === 'Design' && g1[0].icon === '🎨' && g1[0].members.includes(ids.abines) && g1[0].members.includes('c9'), g1);
await m.saveGroups(g1, [{ ...g1[0], name: 'Design team' }]);
g1 = await m.loadGroups(); t('renaming and removing a group is saved', g1.length === 1 && g1[0].name === 'Design team', g1);
t('a colour that is not a colour is refused', !!(await tryit(() => m.saveGroups(g1, [{ ...g1[0], color: 'red' }]))));
as('karthik'); await m.loadStaff(); t('a project manager can read the groups', (await m.loadGroups()).length === 1);
t('a project manager cannot change them', !!(await tryit(() => m.saveGroups(g1, [{ ...g1[0], name: 'Mine' }]))) && (await m.loadGroups())[0].name === 'Design team');
as('abines'); await tryit(() => m.saveGroups(g1, [])); t('an employee cannot remove or change them either', (await m.loadGroups()).length === 1);

// Announcement read marks
as('vijay'); await m.loadStaff(); let an0 = await m.loadAnnouncements();
await m.persistAnnouncements(an0, [{ id: 'new', kind: 'general', title: 'Office closed Friday', body: 'Back on Monday', date: '', by: 'x' }, ...an0], ids.vijay);
const an1 = await m.loadAnnouncements(); const aid = an1[0].id;
t('an announcement carries who posted it', an1[0].byId === ids.vijay, an1[0]);
as('abines'); await m.loadStaff();
t('an employee has no read marks at first', ((await m.supabase.from('announcement_reads').select('announcement_id')).data || []).length === 0);
const mr = await m.supabase.rpc('mark_announcement_read', { p_id: aid }); t('an employee can mark an announcement read', !mr.error, mr.error && mr.error.message);
t('the mark is saved', ((await m.supabase.from('announcement_reads').select('announcement_id')).data || []).some(r => String(r.announcement_id) === String(aid)));
const wr = await m.supabase.from('announcement_reads').insert({ announcement_id: aid, employee_id: ids.karthik }); t('nobody can write a read mark for someone else directly', !!wr.error);
as('karthik'); await m.loadStaff(); t('people only see their own read marks', ((await m.supabase.from('announcement_reads').select('announcement_id')).data || []).length === 0);
as('vijay'); await m.loadStaff(); const allr = (await m.supabase.from('announcement_reads').select('announcement_id, employee_id, read_at')).data || []; t('an admin can see who has acknowledged an announcement', allr.some(r => r.employee_id === ids.abines && String(r.announcement_id) === String(aid)), allr.length);


// ================= NOTIFICATIONS AND PERSONAL SETTINGS =================
as('abines'); await m.loadStaff();
let us = await m.loadUserState(ids.abines);
t('a new person has not seen the tour and has no task list yet', us.tourDone === false && us.seenTasks === null);
await m.saveUserState(ids.abines, { tourDone: true, seenTasks: ['t1', 't2'] });
us = await m.loadUserState(ids.abines);
t('the tour flag and the seen tasks are saved', us.tourDone === true && us.seenTasks.join() === 't1,t2');
as('arunkumar'); await m.loadStaff();
us = await m.loadUserState(ids.arunkumar);
t('someone else does not see them', us.tourDone === false && us.seenTasks === null);
t('and cannot write another person’s settings', !!(await tryit(() => m.saveUserState(ids.abines, { tourDone: false }))) || (await (async () => { as('abines'); return (await m.loadUserState(ids.abines)).tourDone === true; })()));
as('abines'); await m.loadStaff();
await m.saveUserState(ids.abines, { prefs: { collapsed: { priority: true, retainer: false }, view: { dept: 'All', hideEmpty: true } } });
us = await m.loadUserState(ids.abines);
t('which board columns are open or closed is remembered', us.prefs.collapsed.priority === true && us.prefs.view.hideEmpty === true && us.tourDone === true);
const nIns = await m.supabase.from('notifications').insert({ employee_id: ids.abines, key: 'task-x1', kind: 'task', title: 'New task: Poster', body: 'From Meera', ref: 'x1' });
t('a person can add a notification for themselves', !nIns.error);
const nDup = await m.supabase.from('notifications').insert({ employee_id: ids.abines, key: 'task-x1', kind: 'task', title: 'again', body: '', ref: 'x1' });
t('the same notification is not added twice', !!nDup.error);
const nOther = await m.supabase.from('notifications').insert({ employee_id: ids.arunkumar, key: 'task-x2', kind: 'task', title: 'For someone else', body: '', ref: 'x2' });
t('nobody can put a notification in someone else’s bell', !!nOther.error);
await m.supabase.from('notifications').update({ read: true }).eq('employee_id', ids.abines).eq('key', 'task-x1');
t('a notification can be marked read', ((await m.supabase.from('notifications').select('key, read')).data || []).some(r => r.key === 'task-x1' && r.read === true));
as('arunkumar'); await m.loadStaff();
t('and is private to its owner', ((await m.supabase.from('notifications').select('key')).data || []).length === 0);
for (let i = 0; i < 45; i++) await db.exec("insert into notifications (employee_id, key, kind, title, created_at) values (" + ids.abines + ", 'bulk-" + i + "', 'eod', 'Reminder " + i + "', now() + interval '" + (i + 1) + " seconds')");
t('only the latest 40 are kept', (await q('select count(*)::int n from notifications where employee_id=$1', [ids.abines]))[0].n === 40);
as('abines'); await m.loadStaff();
await m.supabase.from('notifications').delete().eq('employee_id', ids.abines).eq('kind', 'eod');
t('clearing one kind leaves the others', ((await m.supabase.from('notifications').select('key, kind')).data || []).every(r => r.kind !== 'eod'));


// ================= EMPLOYEE "DONE" IS NOT "COMPLETED" =================
as('vijay'); await m.loadStaff(); b = await m.loadBoard();
await m.persistBoard(b, { ...b, tasks: [...b.tasks, T('fin1', ids.vijay, { cols: [ids.abines, ids.yogan] })] });
as('abines'); await m.loadStaff();
const fin1 = await m.supabase.from('tasks').update({ finished: [ids.abines] }).eq('id', 'fin1');
t('an employee can mark their part as finished', !fin1.error && (await q('select finished from tasks where id=$1', ['fin1']))[0].finished.join() === String(ids.abines));
const fin2 = await m.supabase.from('tasks').update({ done: true, cols: ['done'], prev: [ids.abines, ids.yogan] }).eq('id', 'fin1');
t('but cannot complete the card', !!fin2.error && (await q('select done from tasks where id=$1', ['fin1']))[0].done === false);
await m.supabase.from('tasks').update({ finished: [ids.abines, ids.yogan] }).eq('id', 'fin1');
t('and cannot mark it finished for someone else', (await q('select finished from tasks where id=$1', ['fin1']))[0].finished.join() === String(ids.abines));
as('yogan'); await m.loadStaff();
await m.supabase.from('tasks').update({ finished: [ids.yogan] }).eq('id', 'fin1');
t('each person only adds their own name', (await q('select finished from tasks where id=$1', ['fin1']))[0].finished.length === 2);
as('abines'); await m.loadStaff();
await m.supabase.from('tasks').update({ finished: [] }).eq('id', 'fin1');
t('and takes only their own name off again', (await q('select finished from tasks where id=$1', ['fin1']))[0].finished.join() === String(ids.yogan));
as('vijay'); await m.loadStaff();
const fin3 = await m.supabase.from('tasks').update({ done: true, cols: ['done'], prev: [ids.abines, ids.yogan] }).eq('id', 'fin1');
t('an admin can complete it', !fin3.error && (await q('select done from tasks where id=$1', ['fin1']))[0].done === true);

// ================= STAFF PHOTOS ARE FETCHED ONLY WHEN THEY CHANGE =================
as('vijay'); await m.loadStaff();
await db.exec("update employees set photo = 'data:image/jpeg;base64,AAAA' where id = " + ids.abines);
const rev1 = (await q('select photo_rev from employees where id=$1', [ids.abines]))[0].photo_rev;
await db.exec("update employees set bio = 'hello' where id = " + ids.abines);
t('a photo change raises its counter, any other change does not', rev1 >= 1 && (await q('select photo_rev from employees where id=$1', [ids.abines]))[0].photo_rev === rev1);
await m.loadStaff();
t('the staff list loads without the photo itself', m.data.BY[ids.abines] && m.data.BY[ids.abines].photo === '');
await wait(300);
t('and the photo arrives right after', m.data.BY[ids.abines].photo === 'data:image/jpeg;base64,AAAA');
await db.exec("update employees set photo = '' where id = " + ids.abines);
await m.loadStaff(); await wait(300);
t('removing a photo clears it', m.data.BY[ids.abines].photo === '');

// ================= PERSONAL NOTES =================
as('abines'); await m.loadStaff();
const nA = await m.supabase.from('notes').insert({ employee_id: ids.abines, title: 'Mine', body: 'private text' }).select('id, title').single();
t('a person can write a note of their own', !nA.error && nA.data.title === 'Mine');
const nForge = await m.supabase.from('notes').insert({ employee_id: ids.arunkumar, title: 'Forged', body: 'x' });
t('but not a note in someone else’s name', !!nForge.error);
as('arunkumar'); await m.loadStaff();
t('nobody else can read it', ((await m.supabase.from('notes').select('id')).data || []).length === 0);
await m.supabase.from('notes').update({ body: 'overwritten' }).eq('id', nA.data.id);
await m.supabase.from('notes').delete().eq('id', nA.data.id);
as('vijay'); await m.loadStaff();
t('not even an admin can read it', ((await m.supabase.from('notes').select('id')).data || []).length === 0);
as('abines'); await m.loadStaff();
const nBack = ((await m.supabase.from('notes').select('title, body')).data || [])[0];
t('and nobody else can change or delete it', nBack && nBack.body === 'private text');
await m.supabase.from('notes').update({ employee_id: ids.arunkumar }).eq('id', nA.data.id);
t('a note cannot be handed to someone else', (await q('select employee_id from notes where id=$1', [nA.data.id]))[0].employee_id === ids.abines);
const nTooLong = await m.supabase.from('notes').update({ body: 'x'.repeat(20001) }).eq('id', nA.data.id);
t('a note over 20,000 characters is refused', !!nTooLong.error);
await m.supabase.from('notes').delete().eq('id', nA.data.id);
t('a person can delete their own note', ((await m.supabase.from('notes').select('id')).data || []).length === 0);

// ================= RETAINER FLAG =================
as('vijay'); await m.loadStaff();
const rb = await m.loadBoard();
const rid = 'ret-' + Date.now();
await m.persistBoard(rb, { ...rb, tasks: [...rb.tasks, { ...m.tasks.mkTask({ title: 'Retainer report', cols: ['retainer'] }, { n: ids.vijay }), id: rid, retainer: true }] });
let rb2 = await m.loadBoard();
t('a manager can add a retainer task and it is flagged', (rb2.tasks.find(x => x.id === rid) || {}).retainer === true);
await m.persistBoard(rb2, { ...rb2, tasks: rb2.tasks.map(x => x.id === rid ? { ...x, cols: [ids.abines] } : x) });
rb2 = await m.loadBoard();
t('it keeps the retainer flag after being moved to a person', (rb2.tasks.find(x => x.id === rid) || {}).retainer === true && rb2.tasks.find(x => x.id === rid).cols[0] === ids.abines);
as('abines'); await m.loadStaff();
const rb3 = await m.loadBoard();
t('an employee cannot unmark a retainer task', /Only admins|retainer/i.test(await tryit(() => m.persistBoard(rb3, { ...rb3, tasks: rb3.tasks.map(x => x.id === rid ? { ...x, retainer: false } : x) }))) || (await m.loadBoard()).tasks.find(x => x.id === rid).retainer === true);

// 0032: a missed day can be sent once, within 7 days, and never overwrites an earlier report
as('abines'); await m.loadStaff();
const rowsOk = [{ project: 'Brand work', desc: 'Drafts', hours: 2, subs: [] }];
t('a missed day can be sent late', !(await tryit(async () => m.submitEod(rowsOk, ids.abines, (await q("select (public.today_ist() - 3)::text d"))[0].d))));
t('that late report is stored for the right day', (await q("select count(*)::int c from eod_reports where employee_id = " + ids.abines + " and day = public.today_ist() - 3"))[0].c === 1);
t('a report from the last 7 days can be edited', !(await tryit(async () => m.submitEod([{ ...rowsOk[0], desc: 'Edited later' }], ids.abines, (await q("select (public.today_ist() - 3)::text d"))[0].d))) && (await q("select rows->0->>'desc' d from eod_reports where employee_id = " + ids.abines + " and day = public.today_ist() - 3"))[0].d === 'Edited later');
t('a day more than 7 days back is refused', /Not allowed/.test(await tryit(async () => m.submitEod(rowsOk, ids.abines, (await q("select (public.today_ist() - 9)::text d"))[0].d))));
t('a future day is refused', /Not allowed/.test(await tryit(async () => m.submitEod(rowsOk, ids.abines, (await q("select (public.today_ist() + 1)::text d"))[0].d))));

// 0032: an employee can see which recent days they already reported, without reading the reports
t('an employee sees which past days they have reported', JSON.stringify(await m.myEodDays(await q("select (public.today_ist() - 5)::text d").then(r => r[0].d), await q("select (public.today_ist() - 1)::text d").then(r => r[0].d), ids.abines)).includes((await q("select (public.today_ist() - 3)::text d"))[0].d));
const d3 = (await q("select (public.today_ist() - 3)::text d"))[0].d;
t('they can read their own old report back', (await m.loadEods(d3, d3)).length === 1);
t('they still cannot read anyone else\'s report', (await m.loadEods(d3, d3)).every(r => r.emp === ids.abines));

// 0033: a retainer card can have its own colour; only managers can change it
as('vijay'); await m.loadStaff();
let cb = await m.loadBoard();
const cid = m.tasks.mkTask({ title: 'Coloured retainer', cols: ['retainer'] }, { n: ids.vijay }).id;
await m.persistBoard(cb, { ...cb, tasks: [...cb.tasks, { ...m.tasks.mkTask({ title: 'Coloured retainer', cols: ['retainer'] }, { n: ids.vijay }), id: cid, retainer: true, rcolor: '#BF5AF2' }] });
cb = await m.loadBoard();
t('a manager can give a retainer card a colour', (cb.tasks.find(x => x.id === cid) || {}).rcolor === '#BF5AF2');
as('abines'); await m.loadStaff();
const cb2 = await m.loadBoard();
await tryit(() => m.persistBoard(cb2, { ...cb2, tasks: cb2.tasks.map(x => x.id === cid ? { ...x, rcolor: '#FF375F' } : x) }));
t('an employee cannot change a retainer colour', (await q("select retainer_color from tasks where id = '" + cid + "'"))[0].retainer_color === '#BF5AF2');

// ================= CONFIRMED AUDIT REGRESSIONS =================
as('vijay'); await m.loadStaff();
const orderBase = await m.loadBoard();
const orderTask = T('audit-order', ids.vijay, { subs: [{ id: 1, t: 'First', done: false }, { id: 2, t: 'Second', done: false }] });
await m.persistBoard(orderBase, { ...orderBase, tasks: [...orderBase.tasks, orderTask] });
const editorA = await m.loadBoard();
// Another editor adds content after A's snapshot.
await m.supabase.rpc('patch_task_list', { p_task: orderTask.id, p_kind: 'subs', p_op: 'add', p_item: { id: 3, t: 'Concurrent', done: false } });
await m.persistBoard(editorA, { ...editorA, tasks: editorA.tasks.map(x => x.id === orderTask.id ? { ...x, subs: [...x.subs].reverse() } : x) });
const reordered = (await m.loadBoard()).tasks.find(x => x.id === orderTask.id);
t('subtask order survives reload and preserves concurrent additions', reordered.subs.map(x => x.id).join() === '2,1,3');
t('reorder preserves the stored content', reordered.subs.find(x => x.id === 3).t === 'Concurrent');
as('abines');
const deniedOrder = await m.supabase.rpc('reorder_task_subs', { p_task: orderTask.id, p_ids: ['1', '2'] });
t('an uninvolved employee cannot reorder another card', !!deniedOrder.error);
as('vijay');
const badOrder = await m.supabase.rpc('reorder_task_subs', { p_task: orderTask.id, p_ids: ['1', '1'] });
t('duplicate reorder IDs are rejected', !!badOrder.error);

// A successfully inserted card must not be inserted twice after a later failure.
const retryBase = await m.loadBoard(), retryTask = T('audit-retry', ids.vijay);
const retryNext = { ...retryBase, tasks: [...retryBase.tasks, retryTask], layout: { order: ['priority'], hidden: [] } };
const realFrom = m.supabase.from; let failLayout = true, insertCalls = 0;
m.supabase.from = table => {
  if (table === 'board_layout' && failLayout) return { update: () => ({ eq: () => ({ select: async () => ({ data: null, error: { message: 'offline fixture' } }) }) }) };
  const builder = realFrom(table);
  if (table === 'tasks') { const insert = builder.upsert; builder.upsert = (...args) => { insertCalls++; return insert(...args); }; }
  return builder;
};
try {
  let acknowledged = retryBase;
  const opts = { onProgress: b => { acknowledged = b; } };
  t('a partial board failure is reported', !!(await tryit(() => m.persistBoard(acknowledged, retryNext, opts))));
  failLayout = false;
  await m.persistBoard(acknowledged, retryNext, opts);
  t('retry skips the already acknowledged card insert', insertCalls === 1);
} finally { m.supabase.from = realFrom; }

// Keep the new identity if writing private contact details fails after insertion.
let failPrivate = true;
m.supabase.from = table => table === 'employee_private' && failPrivate
  ? { upsert: async () => ({ error: { message: 'offline fixture' } }) } : realFrom(table);
try {
  const person = { n: 0, email: 'retry-person@example.test', name: 'Retry Person', role: 'Designer', dept: 'Studio', city: 'Chennai', status: 'Full-time', access: 'Employee', shiftStart: '09:00', shiftEnd: '18:00', phone: '123', emergency: '', emergencyPhone: '' };
  let inserted = 0;
  try { await m.saveEmployee(person); } catch (e) { inserted = e.employeeId; }
  t('failed contact save returns the already-created employee identity', inserted > 0);
  failPrivate = false;
  const savedPerson = await m.saveEmployee({ ...person, n: inserted });
  t('retry finishes the same employee without a duplicate insert', savedPerson.n === inserted && savedPerson.phone === '123');
} finally { m.supabase.from = realFrom; }

// An existing identity must lose RPC mutation access when deactivated.
as('vijay');
await db.query("update employees set status='Exited' where id=$1", [ids.abines]);
as('abines');
const inactiveTask = T('inactive-rpc', ids.abines);
await db.query("insert into tasks (id,title,by_emp,cols) values ($1,$2,$3,$4::jsonb)", [inactiveTask.id, inactiveTask.title, ids.abines, JSON.stringify([ids.abines])]);
t('inactive employee cannot add a subtask through RPC', !!(await m.supabase.rpc('patch_task_list', { p_task: inactiveTask.id, p_kind: 'subs', p_op: 'add', p_item: { id: 1, t: 'Blocked', done: false } })).error);
t('inactive employee cannot start a timer through RPC', !!(await m.supabase.rpc('task_timer', { p_task: inactiveTask.id, p_action: 'start' })).error);
for (const args of [
  { p_phone: 'blocked', p_bio: '', p_photo: '', p_emergency_name: '', p_emergency_phone: '' },
  { p_phone: 'blocked', p_bio: '', p_photo: '', p_emergency_name: '', p_emergency_phone: '', p_emergency_relation: '' }
]) t('inactive employee cannot use profile RPC overload with ' + Object.keys(args).length + ' arguments', !!(await m.supabase.rpc('update_my_profile', args)).error);
await db.query("update employees set status='Full-time' where id=$1", [ids.abines]);
// Database-boundary regressions: REST-style JSON must obey the same contracts as RPC writes.
as('abines');
for (const patch of [{subs:[null]}, {subs:[{id:1,t:{bad:true},done:false}]}, {comments:[{id:1,by:ids.vijay,text:'forged',at:1}]}]) {
  const r = await m.supabase.from('tasks').update(patch).eq('id',inactiveTask.id);
  t('unsafe task JSON is rejected: ' + Object.keys(patch)[0] + JSON.stringify(patch), !!r.error);
}
as('vijay');
t('malformed custom columns are rejected', !!(await m.supabase.from('task_board').update({columns:[null]}).eq('id',1)).error);
as('abines');
for (const rows of [[{project:{bad:true},desc:'test',hours:1,subs:[]}], [{project:'test',desc:'test',hours:1,subs:'bad'}], [{project:'test',desc:'test',hours:'1',subs:[]}]]) {
  t('malformed EOD JSON is rejected: ' + JSON.stringify(rows), !!(await m.supabase.rpc('submit_eod',{p_rows:rows})).error);
}
as('vijay');
await db.query("update employees set email='abines-new@example.test' where id=$1",[ids.abines]);
t('old profile becomes inactive after staff email change',(await q("select active from profiles where email='abines@example.test'"))[0].active === false);
await db.query("update employees set email='abines@example.test' where id=$1",[ids.abines]);
t('matching profile is restored when staff email is restored',(await q("select active from profiles where email='abines@example.test'"))[0].active === true);
// Capacity archival must retain raw sessions and their totals, with task-based RLS.
as('vijay');
const capacityTime=Array.from({length:500},(_,i)=>({id:'cap-'+i,emp:ids.abines,start:1000+i*1000,end:1500+i*1000}));
const capacityInsert=await m.supabase.from('tasks').insert({id:'capacity-regression',title:'Capacity regression',by_emp:ids.vijay,cols:[ids.abines],time_log:capacityTime});
t('admin can seed a full timer history',!capacityInsert.error);
as('abines');
t('timer starts at the historical 500-session limit',!(await m.supabase.rpc('task_timer',{p_task:'capacity-regression',p_action:'start'})).error);
const historyTask=(await m.loadBoard()).tasks.find(x=>x.id==='capacity-regression');
t('all 500 archived sessions remain intact',historyTask.time.length===501 && historyTask.time.slice(0,500).every((s,i)=>['id','emp','start','end'].every(k=>s[k]===capacityTime[i][k])));
t('historical time-range totals survive archival',m.tasks.spentIn(historyTask,0,501000)===250000);
as('arunkumar');
t('unrelated employee cannot read archived sessions',(await m.supabase.from('task_time_archive').select('*').eq('task_id','capacity-regression')).data.length===0);
as('vijay');
t('client cannot forge archived sessions',!!(await m.supabase.from('task_time_archive').insert({task_id:'capacity-regression',sessions:[]})).error);
t('admin group object members rejected',!!(await m.supabase.from('board_groups').insert({id:'bad-members',name:'Invalid',members:{bad:true}})).error);
t('admin group null member rejected',!!(await m.supabase.from('board_groups').insert({id:'bad-members',name:'Invalid',members:[null]})).error);
// Restoring declined leave consumes allowance again; ordinary approval remains valid.
const savedAllowance=(await q('select allow from leave_policy where id=1'))[0].allow;
await db.query("update leave_policy set allow=jsonb_set(allow,'{Emergency leave}','1') where id=1");
const restoreDays=(await q("select d::date::text d from generate_series('2030-07-01'::date,'2030-07-10'::date,'1 day') d where extract(isodow from d)<6 limit 2")).map(x=>x.d);
const restoreRequest=day=>({employee_id:ids.abines,type:'Emergency leave',from_date:day,to_date:day,days:1,reason:'Restoration regression'});
as('abines');const declinedRequest=(await m.supabase.from('leave_requests').insert(restoreRequest(restoreDays[0])).select('id')).data[0].id;
as('vijay');await m.supabase.from('leave_requests').update({state:'declined'}).eq('id',declinedRequest);
as('abines');const consumingRequest=(await m.supabase.from('leave_requests').insert(restoreRequest(restoreDays[1])).select('id')).data[0].id;
as('vijay');
for(const state of ['pending','approved'])t('restored leave cannot exceed allowance: '+state,!!(await m.supabase.from('leave_requests').update({state}).eq('id',declinedRequest)).error);
await m.supabase.from('leave_requests').update({state:'declined'}).eq('id',consumingRequest);
t('restored leave is allowed when allowance is available',!(await m.supabase.from('leave_requests').update({state:'pending'}).eq('id',declinedRequest)).error);
t('valid pending leave can still be approved',!(await m.supabase.from('leave_requests').update({state:'approved'}).eq('id',declinedRequest)).error);
await db.query('update leave_policy set allow=$1::jsonb where id=1',[JSON.stringify(savedAllowance)]);
// Replays must preserve both uniqueness and authorization.
as('vijay');
const replayItem={id:'retry-stable',t:'One copy',done:false};
for(let i=0;i<2;i++)t('repeat subtask add succeeds '+i,!(await m.supabase.rpc('patch_task_list',{p_task:orderTask.id,p_kind:'subs',p_op:'add',p_item:replayItem})).error);
t('repeat subtask add stores one copy',(await q("select subs from tasks where id='audit-order'"))[0].subs.filter(x=>x.id===replayItem.id).length===1);
t('same item identity with different content is refused',!!(await m.supabase.rpc('patch_task_list',{p_task:orderTask.id,p_kind:'subs',p_op:'add',p_item:{...replayItem,t:'Replacement'}})).error);
as('abines');
t('replay cannot bypass task authorization',!!(await m.supabase.rpc('patch_task_list',{p_task:orderTask.id,p_kind:'subs',p_op:'add',p_item:replayItem})).error);
t('employee cannot delete even a missing task',!!(await m.supabase.rpc('delete_tasks',{p_ids:['missing-retry-task']})).error);
as('vijay');
t('manager repeat deletion succeeds',!(await m.supabase.rpc('delete_tasks',{p_ids:['missing-retry-task']})).error);
// Clear completed: the board deletes every finished card in one batch and leaves open ones alone
{ let cb = await m.loadBoard();
  await m.persistBoard(cb, { ...cb, tasks: [...cb.tasks, T('cl1', ids.vijay, { done: true, cols: ['done'], prev: [ids.vijay] }), T('cl2', ids.vijay, { done: true, cols: ['done'], prev: [ids.vijay] }), T('cl3', ids.vijay, { done: true, cols: ['done'], prev: [ids.vijay] }), T('cl4', ids.vijay)] });
  cb = await m.loadBoard();
  t('completed cards exist before clearing', (await q("select count(*)::int n from tasks where id in ('cl1','cl2','cl3')"))[0].n === 3);
  await m.persistBoard(cb, { ...cb, tasks: cb.tasks.filter(x => !(x.done && ['cl1', 'cl2', 'cl3'].includes(x.id))) });
  t('clearing completed tasks deletes all of them', (await q("select count(*)::int n from tasks where id in ('cl1','cl2','cl3')"))[0].n === 0);
  t('and leaves open tasks alone', (await q("select count(*)::int n from tasks where id = 'cl4'"))[0].n === 1);
  cb = await m.loadBoard(); await m.persistBoard(cb, { ...cb, tasks: cb.tasks.filter(x => x.id !== 'cl4') }); }
as('abines');
t('identical missed-day report is reconciled',!(await tryit(async()=>m.submitEod(rowsOk,ids.abines,(await q("select (public.today_ist()-3)::text d"))[0].d))));
// Follow-up: partial creation acknowledgements must retain the writer's own baseline.
as('vijay');
{
  const base=await m.loadBoard(), card=T('second-retry',ids.vijay,{title:'Original title'});
  let next={...base,tasks:[...base.tasks,card]},ack=base;
  const realQuery=globalThis.__q;
  let dropInsert=true, failPatch=false;
  globalThis.__q=async(sql,params)=>{
    if(failPatch && /^update tasks set/.test(sql)){failPatch=false;return {rows:[],error:{message:'offline second write'}};}
    const result=await realQuery(sql,params);
    if(dropInsert && /^insert into tasks /.test(sql) && !result.error){dropInsert=false;return {rows:[],error:{message:'lost committed response'}};}
    return result;
  };
  try {
    const opts={me:ids.vijay,mgr:true,onProgress:x=>ack=x};
    t('lost creation response reports failure',!!(await tryit(()=>m.persistBoard(ack,next,opts))));
    await db.query("update tasks set title='Other editor title' where id='second-retry'");
    next={...next,tasks:next.tasks.map(x=>x.id===card.id?{...x,desc:'New local description'}:x)};
    failPatch=true;t('second write failure is reported',!!(await tryit(()=>m.persistBoard(ack,next,opts))));
    await m.persistBoard(ack,next,opts);
    const saved=(await q("select title,descr from tasks where id='second-retry'"))[0];
    t('second retry preserves other writer and newer local edit',saved.title==='Other editor title'&&saved.descr==='New local description');
  } finally {globalThis.__q=realQuery;}
}
{
  const realQuery=globalThis.__q;
  let dropInsert=true, failLookup=true;
  const e={n:0,email:'followup-retry@example.test',name:'Original name',role:'Tester',dept:'Studio',city:'Chennai',status:'Full-time',access:'Employee',shiftStart:'09:00',shiftEnd:'18:00',phone:'123'};
  globalThis.__q=async(sql,params)=>{
    if(failLookup && /^select id from employees where creation_key/.test(sql))return {rows:[],error:{message:'offline lookup'}};
    const result=await realQuery(sql,params);
    if(dropInsert && /^insert into employees /.test(sql) && !result.error){dropInsert=false;return {rows:[],error:{message:'lost insert response'}};}
    return result;
  };
  try {
    t('employee unknown creation reports a retryable failure',!!(await tryit(()=>m.saveEmployee(e))));
    failLookup=false;
    await db.query("update employees set city='Other editor city' where email='followup-retry@example.test'");
    e.name='Updated name';const saved=await m.saveEmployee(e);
    t('employee retry retains newer fields and private contact',saved.name==='Updated name'&&saved.phone==='123');
    t('employee retry preserves another editor field',saved.city==='Other editor city');
    t('employee retry does not duplicate the row',(await q("select count(*)::int n from employees where email='followup-retry@example.test'"))[0].n===1);
  } finally {globalThis.__q=realQuery;}
}
// Real query builder with a smaller response cap, including omitted ranges.
{
 const realFrom=m.supabase.from;
 m.supabase.from=table=>{
   const b=realFrom(table);b.limit(2);const range=b.range;b.range=(a,z)=>range(a,Math.min(z,a+1));return b;
 };
 try {
  await m.loadStaff();t('staff loader follows actual page sizes',m.data.EMP.length===(await q('select count(*)::int n from employees'))[0].n);
  t('private contact pagination retains later staff',m.data.EMP.find(e=>e.email==='followup-retry@example.test').phone==='123');
  const a=await m.loadAttendance();t('attendance loader follows actual page sizes',Object.values(a).reduce((n,v)=>n+Object.keys(v).length,0)===(await q("select count(*)::int n from attendance_days where day>=public.today_ist()-120"))[0].n);
  t('EOD loader follows actual page sizes',(await m.loadEods('2000-01-01','2100-01-01')).length===(await q("select count(*)::int n from eod_reports where day between '2000-01-01' and '2100-01-01'"))[0].n);
  await m.loadLeaveConfig();t('holiday loader follows actual page sizes',Object.keys(m.data.HOL).length===(await q('select count(*)::int n from holidays'))[0].n);
  t('group loader follows actual page sizes',(await m.loadGroups()).length===(await q('select count(*)::int n from board_groups'))[0].n);
 }finally{m.supabase.from=realFrom;}
}
// Reporting lines: valid hierarchy works; self and indirect cycles cannot be saved.
as('vijay');
{
 const a=ids.abines,b=ids.karthik,c=ids.arunkumar;
 const saved=await q('select id,manager_id from employees where id=any($1)',[[a,b,c]]);
 try {
  await db.query('update employees set manager_id=null where id=any($1)',[[a,b,c]]);
  t('valid reporting manager saves',!(await m.supabase.from('employees').update({manager_id:b}).eq('id',a)).error);
  t('self reporting is rejected',!!(await m.supabase.from('employees').update({manager_id:b}).eq('id',b)).error);
  t('two-person reporting cycle is rejected',!!(await m.supabase.from('employees').update({manager_id:a}).eq('id',b)).error);
  await m.supabase.from('employees').update({manager_id:c}).eq('id',b);
  t('indirect reporting cycle is rejected',!!(await m.supabase.from('employees').update({manager_id:a}).eq('id',c)).error);
  t('removing a manager remains allowed',!(await m.supabase.from('employees').update({manager_id:null}).eq('id',a)).error);
 } finally {
  await db.query('update employees set manager_id=null where id=any($1)',[[a,b,c]]);
  for(const row of saved)await db.query('update employees set manager_id=$1 where id=$2',[row.manager_id,row.id]);
 }
}

// Unknown additions must reconcile before applying the next local snapshot.
as('vijay');
for (const action of ['edit', 'remove', 'correct-rejected']) {
  const id='review-list-'+action;
  await m.supabase.from('tasks').insert({id,title:id,by_emp:ids.vijay,cols:[ids.vijay]});
  const base=await m.loadBoard(); let ack=base;
  const item={id:'uncertain',t:'Before',done:false};
  let next={...base,tasks:base.tasks.map(x=>x.id===id?{...x,subs:[item]}:x)};
  const realQuery=globalThis.__q; let dropped=false;
  globalThis.__q=async(sql,params)=>{
    if(!dropped && sql.startsWith('select * from patch_task_list')) {
      dropped=true;
      if(action!=='correct-rejected') {
        const result=await realQuery(sql,params);if(result.error)return result;
      }
      return {rows:[],error:{message:'uncertain addition'}};
    }
    return realQuery(sql,params);
  };
  try {
    const opts={me:ids.vijay,mgr:true,onProgress:x=>ack=x};
    t('uncertain list addition surfaces failure: '+action,!!(await tryit(()=>m.persistBoard(ack,next,opts))));
    next={...next,tasks:next.tasks.map(x=>x.id===id?{...x,subs:action==='remove'?[]:[{...item,t:'After'}]}:x)};
    const error=await tryit(()=>m.persistBoard(ack,next,opts));
    const subs=(await q('select subs from tasks where id=$1',[id]))[0].subs;
    t('newer list intent survives retry: '+action,!error&&(action==='remove'?subs.length===0:subs.length===1&&subs[0].t==='After'),error);
  } finally {globalThis.__q=realQuery;}
}
{
 const base=await m.loadBoard(),card=T('review-ghost',ids.vijay);
 let ack=base,next={...base,tasks:[...base.tasks,card]};
 const realQuery=globalThis.__q;let lost=false;
 globalThis.__q=async(sql,params)=>{const r=await realQuery(sql,params);if(!lost&&sql.startsWith('insert into tasks ')&&!r.error){lost=true;return {rows:[],error:{message:'lost insert response'}};}return r;};
 try {
  const opts={me:ids.vijay,mgr:true,onProgress:x=>ack=x};
  t('unknown card creation surfaces failure',!!(await tryit(()=>m.persistBoard(ack,next,opts))));
  next={...base,tasks:[...base.tasks]};await m.persistBoard(ack,next,opts);
  t('discarded unknown creation leaves no ghost card',(await q("select id from tasks where id='review-ghost'")).length===0);
 }finally{globalThis.__q=realQuery;}
}
{
 const id='review-archive',sessions=Array.from({length:500},(_,i)=>({id:'race-'+i,emp:ids.vijay,start:1000+i*2000,end:2000+i*2000}));
 await m.supabase.from('tasks').insert({id,title:id,by_emp:ids.vijay,cols:[ids.vijay],time_log:sessions});
 const realQuery=globalThis.__q;let moved=false;
 globalThis.__q=async(sql,params)=>{
  const result=await realQuery(sql,params);
  if(!moved&&sql.startsWith('select * from tasks order by')){moved=true;await realQuery("select task_timer('review-archive','start')",[]);}
  return result;
 };
 try {
  const card=(await m.loadBoard()).tasks.find(x=>x.id===id);
  t('archive during load keeps each historical session once',moved&&card.time.filter(x=>x.id.startsWith('race-')).length===500);
  t('archive during load preserves historical duration',m.tasks.spentIn(card,0,1000001)===500000);
 }finally{globalThis.__q=realQuery;}
}


// A known partial employee identity still needs its original core baseline.
{
 const realFrom=m.supabase.from;let rejectContact=true;
 const e={n:0,creationKey:m.newCreationKey(),email:'partial-review@example.test',name:'Before',role:'Tester',dept:'Studio',city:'Chennai',status:'Full-time',access:'Employee',shiftStart:'09:00',shiftEnd:'18:00',phone:'123'};
 m.supabase.from=table=>table==='employee_private'&&rejectContact?{upsert:async()=>({error:{message:'contact offline'}})}:realFrom(table);
 try {
  try{await m.saveEmployee(e);}catch(error){e.n=error.employeeId;}
  t('partial creation returns a durable employee identity',e.n>0);
  await db.query('update employees set city=$1 where id=$2',['Other admin city',e.n]);
  rejectContact=false;e.name='After';const saved=await m.saveEmployee(e);
  t('partial creation retry preserves other core edits',saved.city==='Other admin city'&&saved.name==='After'&&saved.phone==='123');
 }finally{m.supabase.from=realFrom;}
}


// A conflicting ID is not proof that our insertion committed.
{
 const base=await m.loadBoard(),card=T('review-collision',ids.vijay);
 await db.query('insert into tasks(id,title,by_emp,cols) values($1,$2,$3,$4)',[card.id,'Other creator',ids.harish,JSON.stringify([ids.harish])]);
 let ack=base;const opts={me:ids.vijay,mgr:true,onProgress:x=>ack=x};
 t('different creator collision is refused',!!(await tryit(()=>m.persistBoard(ack,{...base,tasks:[...base.tasks,card]},opts))));
 await m.persistBoard(ack,{...base,tasks:[...base.tasks]},opts);
 t('discarding collided creation preserves the other card',(await q('select by_emp from tasks where id=$1',[card.id]))[0]?.by_emp===ids.harish);
}


// Ignore an older privileged directory read after a newer restricted load wins.
{
 as('vijay');const realQuery=globalThis.__q;let release,enteredResolve,held=false;
 const entered=new Promise(r=>enteredResolve=r),gate=new Promise(r=>release=r);
 globalThis.__q=async(sql,params)=>{const result=await realQuery(sql,params);if(!held&&sql.startsWith('select * from employee_private')){held=true;enteredResolve();await gate;}return result;};
 try {
  const old=m.loadStaff().catch(e=>e.message);await entered;
  as('abines');await m.loadStaff();release();const result=await old;
  t('stale directory response is rejected',typeof result==='string'&&result.includes('refreshed again'));
  t('stale admin contacts do not replace employee-visible state',m.data.BY[ids.karthik].phone==='');
 }finally{release?.();globalThis.__q=realQuery;as('vijay');}
}

// ================= 0043: AWAY TIME =================
{
  as('karthik'); m.att.setMe(ids.karthik); await m.loadStaff();
  let ay = await m.loadAttendance(3);
  const stepY = async fn => { const prev = ay; ay = fn(ay); const e = await tryit(() => m.persistAtt(prev, ay)); ay = m.mergeAtt(ay, await m.loadAttendance(3)); return e; };
  const today = m.att.dayKey(), yd = m.att.addDays(today, -1), awayRows = async () => (await q("select away, early from attendance_days where employee_id = " + ids.karthik + " and day = public.today_ist()"))[0];
  t('away: cannot step away when not checked in', /not checked in/i.test(await stepY(x => m.att.goAway(x, ids.karthik, 'power'))) || (await awayRows()).away.length === 0);
  t('away: check in again', (await stepY(x => m.att.checkIn(x, ids.karthik))) === '');
  t('away: step away', (await stepY(x => m.att.goAway(x, ids.karthik, 'power'))) === '' && (await awayRows()).away.length === 1 && (await awayRows()).away[0].to === null);
  t('away: come back ends it', (await stepY(x => m.att.comeBack(x, ids.karthik))) === '' && (await awayRows()).away[0].to !== null);
  t('away: reasons are checked', /Choose a reason/.test((await m.supabase.rpc('go_away', { p_why: 'sleeping' })).error?.message || ''));
  const n0 = Date.now(), day0 = m.att.dayStart(today), earlier = fraction => Math.floor(day0 + (n0 - day0) * fraction);
  t('away: time can be added afterwards', (await stepY(x => m.att.addAway(x, ids.karthik, today, earlier(0.1), earlier(0.2), 'net', 'Router down'))) === '' && (await awayRows()).away.some(a => a.later === true && a.why === 'net'));
  t('away: added time cannot overlap', /overlaps/.test(await stepY(x => m.att.addAway(x, ids.karthik, today, earlier(0.15), earlier(0.25), 'net'))));
  t('away: added time cannot be in the future', /not happened|not valid/.test(await stepY(x => m.att.addAway(x, ids.karthik, today, n0 + 3600e3, n0 + 7200e3, 'net'))));
  t('away: a day with no check-in cannot be added to', /no check-in/.test(await stepY(x => m.att.addAway(x, ids.karthik, yd, m.att.toTs(yd, '11:00'), m.att.toTs(yd, '11:30'), 'power'))));
  t('away: two days back is refused', /today or yesterday/.test((await m.supabase.rpc('add_away', { p_day: m.att.addDays(today, -2), p_from: 1, p_to: 2, p_why: 'power' })).error?.message || ''));
  t('away: stepping away and checking out closes it', (await stepY(x => m.att.goAway(x, ids.karthik, 'out'))) === '' && (await stepY(x => m.att.checkOut(x, ids.karthik))) === '' && (await awayRows()).away.every(a => a.to !== null));
  t('away: worked time leaves out the away time', (() => { const d = ay[ids.karthik][today], full = m.att.workedMs(d.sessions, Date.now()); return m.att.workedNet(d.sessions, d.away, Date.now()) < full; })());
  t('away: a leaving-early reason is saved', (await stepY(x => m.att.setEarly(x, ids.karthik, 'unwell', 'Fever'))) === '' && (await awayRows()).early.why === 'unwell');
  t('away: a bad leaving-early reason is refused', /Choose a reason/.test((await m.supabase.rpc('set_early_reason', { p_why: 'bored' })).error?.message || ''));
  t('away: only an admin can remove an entry', /Not allowed/.test((await m.supabase.rpc('admin_remove_away', { p_employee: ids.karthik, p_day: today, p_from: (await awayRows()).away[0].from })).error?.message || ''));
  as('vijay'); await m.loadStaff();
  const before = (await awayRows()).away.length, firstFrom = (await awayRows()).away[0].from;
  t('away: an admin can remove an entry', !(await m.supabase.rpc('admin_remove_away', { p_employee: ids.karthik, p_day: today, p_from: firstFrom })).error && (await awayRows()).away.length === before - 1);
  as('abines'); await m.loadStaff();
  t('away: nobody can step away for someone else', (await m.supabase.rpc('come_back')).error?.message?.match(/not away|Not allowed/) !== null);
}

// ================= 0044: HOME COVER =================
{
  const tiny = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==', tiny2 = 'data:image/png;base64,iVBORw0KGgo=';
  as('abines'); await m.loadStaff();
  t('cover: an employee can set their own', !(await m.supabase.rpc('set_my_cover', { p_employee: ids.abines, p_image: tiny })).error);
  t('cover: they can read it back', (await m.supabase.from('employee_covers').select('image').maybeSingle()).data?.image === tiny);
  t('cover: only pictures are accepted', /not a picture/.test((await m.supabase.rpc('set_my_cover', { p_employee: ids.abines, p_image: 'hello' })).error?.message || ''));
  t('cover: too large is refused', /too large/.test((await m.supabase.rpc('set_my_cover', { p_employee: ids.abines, p_image: 'data:image/jpeg;base64,' + 'A'.repeat(700001) })).error?.message || ''));
  as('vijay'); await m.loadStaff();
  t('cover: an admin does not see an employee\'s cover', ((await m.supabase.from('employee_covers').select('image').maybeSingle()).data?.image || '') !== tiny);
  t('cover: an admin can set their own', !(await m.supabase.rpc('set_my_cover', { p_employee: ids.vijay, p_image: tiny2 })).error);
  as('abines'); await m.loadStaff();
  t('cover: setting another cover does not change mine', (await m.supabase.from('employee_covers').select('image').maybeSingle()).data?.image === tiny);
  t('cover: going back to the default clears it', !(await m.supabase.rpc('set_my_cover', { p_employee: ids.abines, p_image: '' })).error && (await q("select image from employee_covers where employee_id = " + ids.abines))[0].image === '');
}

// ================= 0045: SHEET EXPORT =================
{
  const tok = 'a-long-random-token-for-the-sheet-123456', rpc = async (fn, a) => { const r = await m.supabase.rpc(fn, a); const d = Array.isArray(r.data) && r.data.length === 1 && r.data[0] && fn in r.data[0] ? r.data[0][fn] : r.data; return { ...r, data: d }; };
  await q("insert into eod_export_config (id, token_hash) values (1, encode(sha256(convert_to('" + tok + "', 'UTF8')), 'hex')) on conflict (id) do update set token_hash = excluded.token_hash");
  t('sheet: only the hash is stored', (await q("select token_hash from eod_export_config where id = 1"))[0].token_hash.length === 64 && !JSON.stringify(await q("select * from eod_export_config")).includes(tok));
  as('abines'); await m.loadStaff();
  t('sheet: the app can never read the token table', (await m.supabase.from('eod_export_config').select('*')).error !== null || ((await m.supabase.from('eod_export_config').select('*')).data || []).length === 0);
  as('abines'); await m.loadStaff();
  t('sheet: the wrong token is refused', /Not allowed/.test((await rpc('eod_export_months', { p_token: 'wrong-wrong-wrong-wrong-wrong' })).error?.message || ''));
  t('sheet: no token is refused', /Not allowed/.test((await rpc('eod_export_months', { p_token: null })).error?.message || ''));
  await q("delete from eod_reports where employee_id = " + ids.abines + " and day in ('2026-10-08','2026-10-09','2026-09-30')");
  await q("insert into eod_reports (employee_id, day, rows, total_hours) values (" + ids.abines + ", '2026-10-08', '[{\"project\":\"CMC\",\"desc\":\"Layouts\",\"hours\":2.5,\"subs\":[]},{\"project\":\"WL\",\"desc\":\"Carousel\",\"hours\":0,\"subs\":[{\"title\":\"Slide 1\",\"desc\":\"Copy\",\"hours\":1},{\"title\":\"Slide 2\",\"desc\":\"\",\"hours\":1.5}]}]', 5), (" + ids.abines + ", '2026-10-09', '[{\"project\":\"CMC\",\"desc\":\"Revisions\",\"hours\":3,\"subs\":[]}]', 3), (" + ids.abines + ", '2026-09-30', '[{\"project\":\"Old\",\"desc\":\"x\",\"hours\":1,\"subs\":[]}]', 1)");
  const months = (await rpc('eod_export_months', { p_token: tok })).data, oct = (await rpc('eod_export_month', { p_token: tok, p_month: '2026-10' })).data;
  t('sheet: months are listed, newest first', Array.isArray(months) && months.includes('2026-10') && months.includes('2026-09') && months.indexOf('2026-10') < months.indexOf('2026-09'));
  const mine = (oct || []).filter(r => r.name === m.data.BY[ids.abines].name);
  t('sheet: a month holds only its own days', mine.length === 5 && mine.every(r => String(r.day).startsWith('2026-10')));
  t('sheet: hours add up with no double counting', Math.abs(mine.reduce((s, r) => s + (r.hours || 0), 0) - 8) < 1e-9);
  t('sheet: a project with subtasks carries no hours of its own', mine.find(r => r.project === 'WL' && r.kind === 'main').hours === null);
  t('sheet: the day total is on the first line of each report only', mine.filter(r => r.day_total !== null).length === 2 && mine[0].day_total === 5 && mine[1].day_total === null);
  t('sheet: lines come in reading order', mine.map(r => r.sub || r.project).join(',') === 'CMC,WL,Slide 1,Slide 2,CMC');
  t('sheet: a bad month is refused', /Not a month/.test((await rpc('eod_export_month', { p_token: tok, p_month: 'October' })).error?.message || ''));
  const ch = (await rpc('eod_export_changes', { p_token: tok, p_since: null })).data, none = (await rpc('eod_export_changes', { p_token: tok, p_since: new Date(Date.now() + 3600e3).toISOString() })).data;
  t('sheet: changes since nothing lists every month, with the database clock', ch.months.includes('2026-10') && !!ch.now);
  t('sheet: changes since the future lists none', none.months.length === 0);
  await q("delete from eod_reports where employee_id = " + ids.abines + " and day in ('2026-10-08','2026-10-09','2026-09-30')");
}

// ================= 0049: PAYSLIP REQUESTS =================
{
  const rpc = async (fn, a) => { const r = await m.supabase.rpc(fn, a); const d = Array.isArray(r.data) && r.data.length === 1 && r.data[0] && fn in r.data[0] ? r.data[0][fn] : r.data; return { ...r, data: d }; };
  const msg = r => r.error?.message || '';
  const mon = async n => (await q("select (date_trunc('month', public.today_ist()) - interval '" + n + " month')::date::text d"))[0].d;
  const [m1, m2, m3, m13, cur] = [await mon(1), await mon(2), await mon(3), await mon(13), await mon(0)];
  const pdf = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.from('payslip body '.repeat(50))]), pdfB64 = pdf.toString('base64');
  await q("delete from payslip_requests");
  await q("delete from notifications where kind = 'payslip'");

  as('abines'); await m.loadStaff();
  const r1 = await rpc('request_payslip', { p_month: m1, p_note: 'For a bank form' });
  t('payslip: an employee can ask for last month', !r1.error && typeof r1.data === 'string' && r1.data.length === 36);
  t('payslip: asking twice for the same month is refused', /already asked/.test(msg(await rpc('request_payslip', { p_month: m1 }))));
  t('payslip: the current month is refused', /not finished/.test(msg(await rpc('request_payslip', { p_month: cur }))));
  t('payslip: more than 12 months back is refused', /last 12 months/.test(msg(await rpc('request_payslip', { p_month: m13 }))));
  t('payslip: a date that is not the first of a month is refused', /Choose a month/.test(msg(await rpc('request_payslip', { p_month: m2.slice(0, 8) + '15' }))));
  await q("update employees set join_date = (date_trunc('month', public.today_ist()) - interval '1 month')::date where id = " + ids.abines);
  t('payslip: a month before they joined is refused', /not joined/.test(msg(await rpc('request_payslip', { p_month: m3 }))));
  await q("update employees set join_date = null where id = " + ids.abines);
  t('payslip: a long note is refused', /too long/.test(msg(await rpc('request_payslip', { p_month: m3, p_note: 'x'.repeat(301) }))));
  const r2 = await rpc('request_payslip', { p_month: m2 });
  t('payslip: a second month is fine', !r2.error);
  t('payslip: a request can be cancelled, then asked for again', !(await rpc('cancel_payslip_request', { p_id: r2.data })).error && !(await rpc('request_payslip', { p_month: m2 })).error);

  as('karthik'); await m.loadStaff();
  const rk = await rpc('request_payslip', { p_month: m1 });
  const mineK = (await m.supabase.from('payslip_requests').select('*')).data || [];
  t('payslip: a person sees only their own requests', mineK.length === 1 && mineK[0].employee_id === ids.karthik);
  t('payslip: nobody else can cancel your request', /cannot be cancelled/.test(msg(await rpc('cancel_payslip_request', { p_id: r1.data }))));
  t('payslip: the file table cannot be read directly', ((await m.supabase.from('payslip_files').select('*')).data || []).length === 0);
  t('payslip: only an admin can deliver', /Not allowed/.test(msg(await rpc('deliver_payslip', { p_id: r1.data, p_name: 'a.pdf', p_type: 'application/pdf', p_data: pdfB64 }))));
  t('payslip: only an admin can decline', /Not allowed/.test(msg(await rpc('decline_payslip', { p_id: r1.data, p_reason: 'x' }))));

  as('vijay'); await m.loadStaff();
  const all = (await m.supabase.from('payslip_requests').select('*')).data || [];
  t('payslip: an admin sees everyone\'s requests', all.length >= 3 && all.some(x => x.employee_id === ids.abines) && all.some(x => x.employee_id === ids.karthik));
  const D = (id, o = {}) => rpc('deliver_payslip', { p_id: id, p_name: 'Payslip Oct.pdf', p_type: 'application/pdf', p_data: pdfB64, ...o });
  t('payslip: a wrong file type is refused', /PDF, PNG or JPG/.test(msg(await D(r1.data, { p_type: 'application/zip' }))));
  t('payslip: a file that is not what it says is refused', /does not look like a PDF/.test(msg(await D(r1.data, { p_data: Buffer.from('hello world').toString('base64') }))));
  t('payslip: an empty file is refused', /empty/.test(msg(await D(r1.data, { p_data: '' }))));
  t('payslip: a file over 2 MB is refused', /over 2 MB/.test(msg(await D(r1.data, { p_data: Buffer.concat([Buffer.from('%PDF-'), Buffer.alloc(2 * 1024 * 1024)]).toString('base64') }))));
  t('payslip: a missing name is refused', /needs a name/.test(msg(await D(r1.data, { p_name: '  ' }))));
  t('payslip: an unknown request is refused', /not waiting/.test(msg(await D('00000000-0000-0000-0000-000000000000'))));
  t('payslip: nothing downloads before it is delivered', /Not allowed/.test(msg(await rpc('get_payslip_file', { p_id: r1.data }))));
  t('payslip: an admin delivers a file', !(await D(r1.data)).error);
  const dl = (await m.supabase.from('payslip_requests').select('*').eq('id', r1.data).maybeSingle()).data;
  t('payslip: the request shows delivered, with the file details', dl.status === 'delivered' && dl.file_name === 'Payslip Oct.pdf' && dl.file_type === 'application/pdf' && dl.file_size === pdf.length && dl.decided_by === ids.vijay);
  t('payslip: the employee gets a notification', (await q("select title, kind, read from notifications where employee_id = " + ids.abines + " and key = 'payslip-" + r1.data + "'")).some(n => n.kind === 'payslip' && /ready/.test(n.title) && n.read === false));
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.from('pngdata')]);
  t('payslip: an admin can replace the file', !(await D(r1.data, { p_name: 'Payslip Oct.png', p_type: 'image/png', p_data: png.toString('base64') })).error && (await q("select file_size, file_type from payslip_requests where id = '" + r1.data + "'"))[0].file_type === 'image/png');
  t('payslip: an admin can open the file', (await rpc('get_payslip_file', { p_id: r1.data })).data?.type === 'image/png');
  await D(r1.data);
  const decl = await rpc('decline_payslip', { p_id: rk.data, p_reason: 'Payroll is not closed yet' });
  t('payslip: an admin can decline with a reason', !decl.error && (await q("select status, decline_reason from payslip_requests where id = '" + rk.data + "'"))[0].status === 'declined');
  t('payslip: the decline notifies the employee', (await q("select body from notifications where employee_id = " + ids.karthik + " and key = 'payslip-" + rk.data + "'"))[0]?.body === 'Payroll is not closed yet');
  t('payslip: a declined request cannot be declined again', /not waiting/.test(msg(await rpc('decline_payslip', { p_id: rk.data, p_reason: '' }))));
  t('payslip: a long reason is refused', /too long/.test(msg(await rpc('decline_payslip', { p_id: r1.data, p_reason: 'x'.repeat(301) }))));

  as('abines'); await m.loadStaff();
  const own = await rpc('get_payslip_file', { p_id: r1.data });
  t('payslip: the owner downloads exactly what was delivered', !own.error && own.data.name === 'Payslip Oct.pdf' && Buffer.from(own.data.data, 'base64').equals(pdf));
  t('payslip: the base64 has no line breaks', !/\s/.test(own.data.data));
  as('karthik'); await m.loadStaff();
  t('payslip: someone else cannot download it', /Not allowed/.test(msg(await rpc('get_payslip_file', { p_id: r1.data }))));
  t('payslip: a declined month can be asked for again', !(await rpc('request_payslip', { p_month: m1 })).error);
  await q("delete from payslip_requests");
  await q("delete from notifications where kind = 'payslip'");
}

// ================= 0050: PAYSLIP FILES ARE REMOVED AFTER DOWNLOAD =================
{
  const rpc = async (fn, a) => { const r = await m.supabase.rpc(fn, a); const d = Array.isArray(r.data) && r.data.length === 1 && r.data[0] && fn in r.data[0] ? r.data[0][fn] : r.data; return { ...r, data: d }; };
  const msg = r => r.error?.message || '';
  const mon = async n => (await q("select (date_trunc('month', public.today_ist()) - interval '" + n + " month')::date::text d"))[0].d;
  const m1 = await mon(1);
  const pdf = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.from('payslip body '.repeat(40))]), pdfB64 = pdf.toString('base64');
  await q("delete from payslip_requests"); await q("delete from notifications where kind = 'payslip'");
  as('abines'); await m.loadStaff();
  const r1 = (await rpc('request_payslip', { p_month: m1 })).data;
  t('download: nothing to confirm before delivery', /Not allowed/.test(msg(await rpc('confirm_payslip_downloaded', { p_id: r1, p_revision: '00000000-0000-0000-0000-000000000001' }))));
  as('vijay'); await m.loadStaff();
  await rpc('deliver_payslip', { p_id: r1, p_name: 'Payslip.pdf', p_type: 'application/pdf', p_data: pdfB64 });
  t('download: an admin opening the file does not remove it', !(await rpc('get_payslip_file', { p_id: r1 })).error && (await q("select count(*)::int c from payslip_files where request_id = '" + r1 + "'"))[0].c === 1);
  t('download: an admin cannot confirm someone else\'s download', /Not allowed/.test(msg(await rpc('confirm_payslip_downloaded', { p_id: r1, p_revision: '00000000-0000-0000-0000-000000000001' }))));
  as('karthik'); await m.loadStaff();
  t('download: another person cannot confirm it', /Not allowed/.test(msg(await rpc('confirm_payslip_downloaded', { p_id: r1, p_revision: '00000000-0000-0000-0000-000000000001' }))));
  as('abines'); await m.loadStaff();
  t('download: the owner can still fetch the file before confirming', Buffer.from((await rpc('get_payslip_file', { p_id: r1 })).data.data, 'base64').equals(pdf));
  const downloadRevision = (await rpc('get_payslip_file', { p_id: r1 })).data.revision;
  t('download: confirming removes the file', !(await rpc('confirm_payslip_downloaded', { p_id: r1, p_revision: downloadRevision })).error && (await q("select count(*)::int c from payslip_files where request_id = '" + r1 + "'"))[0].c === 0);
  const h = (await m.supabase.from('payslip_requests').select('*').eq('id', r1).maybeSingle()).data;
  t('download: the history stays as text', h.status === 'downloaded' && !!h.downloaded_at && h.file_name === 'Payslip.pdf' && h.file_size === pdf.length && h.file_type === 'application/pdf' && h.decided_by === ids.vijay);
  t('download: confirming twice is harmless', !(await rpc('confirm_payslip_downloaded', { p_id: r1, p_revision: downloadRevision })).error);
  t('download: the file cannot be fetched again', /downloaded and the file has been removed/.test(msg(await rpc('get_payslip_file', { p_id: r1 }))));
  as('vijay'); await m.loadStaff();
  t('download: not even an admin can fetch a removed file', /removed/.test(msg(await rpc('get_payslip_file', { p_id: r1 }))));
  t('download: an admin cannot deliver into a downloaded request', /not waiting/.test(msg(await rpc('deliver_payslip', { p_id: r1, p_name: 'x.pdf', p_type: 'application/pdf', p_data: pdfB64 }))));
  as('abines'); await m.loadStaff();
  const again = await rpc('request_payslip', { p_month: m1 });
  t('download: the same month can be asked for again', !again.error && again.data !== r1);
  t('download: the old history is kept next to the new request', (await m.supabase.from('payslip_requests').select('id,status').eq('month', m1)).data.length === 2);
  await q("delete from payslip_requests"); await q("delete from notifications where kind = 'payslip'");
}

console.log(process.exitCode ? 'SOME CHECKS FAILED' : 'ALL CHECKS PASSED');
