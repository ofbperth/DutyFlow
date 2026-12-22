// Run against a fresh Firestore emulator with firestore.rules loaded. Never use a live project.
import assert from 'node:assert/strict';
import { initializeApp } from 'firebase/app';
import { connectFirestoreEmulator, getFirestore, doc, getDoc, setDoc, updateDoc, writeBatch, setLogLevel, terminate } from 'firebase/firestore';
import { CROSS_GROUP_RULES } from '../src/types';
import calendar from '../api/calendar';
import { collection, getDocs } from 'firebase/firestore';

setLogLevel('silent');
const projectId = 'demo-dutyflow';
const host = '127.0.0.1';
const port = 18263;
function client(uid: string) {
  const db = getFirestore(initializeApp({ projectId }, uid));
  connectFirestoreEmulator(db, host, port, { mockUserToken: { sub: uid, email: uid + '@example.org' } });
  return db;
}
type Db = ReturnType<typeof client>;
const admin = client('admin'), alice = client('alice'), bob = client('bob'), source = client('source'), target = client('target');
const guest = getFirestore(initializeApp({ projectId }, 'guest'));
connectFirestoreEmulator(guest, host, port);
const denied = (operation: Promise<unknown>) => assert.rejects(operation, { code: 'permission-denied' });
const ccu = 'group-ccu', icu = 'group-icu8n';
function rotate(db: Db, uid: string, groupId: string) {
  const id = 'rot-' + uid + '-current';
  const batch = writeBatch(db);
  batch.set(doc(db, 'rotationAssignments', id), { id, userId: uid, groupId, periodId: 'current', displayOrder: 0 }, { merge: true });
  batch.update(doc(db, 'users', uid), { homeGroupId: groupId, rotationId: id });
  return batch.commit();
}
function assign(db: Db, assignedBy: string, id: string, targetGroupId: string, templateId = targetGroupId) {
  return setDoc(doc(db, 'shifts', id), { id, userId: 'alice', assignedBy, templateId, targetGroupId, status: 'draft' });
}
async function run() {
  const seed = await fetch('http://' + host + ':' + port + '/v1/projects/' + projectId + '/databases/(default)/documents/users/admin', {
    method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields: { role: { stringValue: 'admin' } } })
  });
  assert.ok(seed.ok);
  const groups = new Set([...Object.keys(CROSS_GROUP_RULES), ...Object.values(CROSS_GROUP_RULES).flat()]);
  for (const id of groups) {
    await setDoc(doc(admin, 'doctorGroups', id), { id });
    await setDoc(doc(admin, 'shiftTemplates', id), { groupId: id });
  }
  for (const [db, id] of [[alice, 'alice'], [bob, 'bob'], [source, 'source'], [target, 'target']] as const) {
    await setDoc(doc(db, 'users', id), { id, role: 'user', isVirtual: false });
    await denied(updateDoc(doc(db, 'users', id), { role: 'scheduler' }));
  }
  await rotate(alice, 'alice', ccu);
  await denied(rotate(alice, 'bob', icu));
  await denied(rotate(alice, 'alice', 'unassigned'));
  await denied(updateDoc(doc(alice, 'users', 'alice'), { homeGroupId: icu }));
  await denied(assign(alice, 'alice', 'no', ccu));
  for (const id of ['source', 'target']) await updateDoc(doc(admin, 'users', id), { role: 'scheduler' });
  await rotate(source, 'source', ccu);
  await rotate(target, 'target', icu);
  await assign(source, 'source', 'own', ccu);
  await denied(getDoc(doc(guest, 'shifts', 'own')));
  await denied(getDocs(collection(guest, 'shifts')));
  assert.equal((await getDoc(doc(alice, 'shifts', 'own'))).data()?.status, 'draft');
  await setDoc(doc(admin, 'shifts', 'public'), {
    id: 'public', status: 'published', userId: 'alice', date: '2026-12-22', templateId: ccu, notes: 'PRIVATE_TEST'
  });
  await setDoc(doc(admin, 'shifts', 'other'), {
    id: 'other', status: 'published', userId: 'bob', date: '2026-12-23', templateId: ccu
  });
  await updateDoc(doc(admin, 'shiftTemplates', ccu), { name: 'Night', startTime: '18:00', endTime: '08:00' });
  assert.ok((await getDoc(doc(guest, 'shifts', 'public'))).exists());
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async (_url, options) => originalFetch(
      'http://' + host + ':' + port + '/v1/projects/' + projectId + '/databases/(default)/documents:runQuery', options);
    const feed = await calendar({ query: { userId: 'alice.ics' } }, {
      setHeader() {}, status(code: number) { assert.equal(code, 200); return this; }, send(body: string) { return body; }
    });
    assert.match(feed, /UID:public@dutyflow.com/);
    assert.match(feed, /DTEND;TZID=Asia\/Bangkok:20261223T080000/);
    assert.doesNotMatch(feed, /PRIVATE_TEST|UID:own@|UID:other@/);
  } finally {
    globalThis.fetch = originalFetch;
  }
  console.log('PASS guest draft protection, published query and iCalendar feed');
  await denied(assign(target, 'target', 'reverse', ccu));
  await denied(assign(source, 'source', 'mismatch', ccu, 'group-icu3'));
  await rotate(source, 'source', 'group-rcu');
  await denied(assign(source, 'source', 'old', ccu));
  for (const [to, homes] of Object.entries(CROSS_GROUP_RULES)) {
    for (const from of homes) {
      await rotate(alice, 'alice', from);
      await rotate(source, 'source', from);
      await rotate(target, 'target', to);
      const key = from + '-' + to;
      await assign(source, 'source', key, to);
      await assign(target, 'target', key + '-second', to);
      await updateDoc(doc(target, 'shifts', key), { status: 'published', snapshot: { name: 'Night' } });
      await denied(updateDoc(doc(target, 'shifts', key), { userId: 'bob' }));
      await rotate(alice, 'alice', to);
      await denied(assign(source, 'source', key + '-reverse', from));
    }
  }
  console.log('PASS roles, rotations, cross-group assignments');
  const offered = doc(admin, 'shifts', 'a'), returned = doc(admin, 'shifts', 'b');
  await setDoc(offered, { id: 'a', userId: 'alice', status: 'published' });
  await setDoc(returned, { id: 'b', userId: 'bob', status: 'published' });
  const request = { id: 'trade', requestingUserId: 'alice', targetUserId: 'bob', requestingShiftId: 'a', targetShiftId: 'b', status: 'pending' };
  await denied(setDoc(doc(bob, 'shiftSwaps', 'trade'), request));
  await setDoc(doc(alice, 'shiftSwaps', 'trade'), request);
  await denied(updateDoc(doc(alice, 'shiftSwaps', 'trade'), { status: 'completed' }));
  await denied(updateDoc(doc(bob, 'shiftSwaps', 'trade'), { status: 'completed' }));
  function accept(partial = false, extra = {}) {
    const batch = writeBatch(bob);
    batch.update(doc(bob, 'shiftSwaps', 'trade'), { status: 'completed' });
    batch.update(doc(bob, 'shifts', 'a'), { userId: 'bob', lastSwapId: 'trade', ...extra });
    if (!partial) batch.update(doc(bob, 'shifts', 'b'), { userId: 'alice', lastSwapId: 'trade' });
    return batch.commit();
  }
  await denied(accept(true));
  await denied(accept(false, { notes: 'edited' }));
  assert.equal((await getDoc(offered)).data()?.userId, 'alice');
  await accept();
  assert.equal((await getDoc(returned)).data()?.userId, 'alice');
  await denied(accept());
  await setDoc(doc(alice, 'shiftSwaps', 'cover'), { ...request, id: 'cover', requestingShiftId: 'b', targetShiftId: null });
  const cover = writeBatch(bob);
  cover.update(doc(bob, 'shiftSwaps', 'cover'), { status: 'completed' });
  cover.update(doc(bob, 'shifts', 'b'), { userId: 'bob', lastSwapId: 'cover' });
  await cover.commit();
  assert.equal((await getDoc(returned)).data()?.userId, 'bob');
  console.log('PASS two-sided trade, coverage, atomicity and replay checks');
}
try {
  await run();
} finally {
  await Promise.all([admin, alice, bob, source, target, guest].map(db => terminate(db)));
}
