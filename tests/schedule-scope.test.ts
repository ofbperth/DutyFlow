import assert from 'node:assert/strict';
import { runner } from './test-framework.ts';
import { buildScheduleScope } from '../src/scheduleScope.ts';
import type { Shift, User } from '../src/types.ts';

const users: User[] = ['me', 'peer', 'other'].map(id => ({
  id, name: id, email: '', role: id === 'me' ? 'admin' : 'user', isVirtual: false, createdAt: ''
}));
const groups = ['group-ccu', 'group-icu8n', 'group-rcu'].map(id => ({ id, name: id, color: '' }));
const templates = [...groups, { id: 'group-pooled', name: 'Pool', color: '' }]
  .map(g => ({ ...g, groupId: g.id, startTime: '08:00', endTime: '16:00' }));
const rotationAssignments = users.map(({ id }, i) => ({
  id, userId: id, periodId: 'current', groupId: groups[i === 2 ? 2 : 0].id
}));
const allShifts: Shift[] = ['me', 'peer', 'other', 'me'].map((userId, i) => ({
  id: String(i), userId, assignedBy: 'me', templateId: templates[i].id,
  date: i === 3 ? '2026-12-31' : '2026-12-01', status: 'draft'
}));
const base = { users, groups, currentUser: users[0], rotationAssignments, allShifts, templates,
  startDate: '2026-12-01', endDate: '2026-12-28' };

runner.describe('Schedule scope', () => {
  runner.it('limits myself to personal shifts and eligible templates in the period', () => {
    const scope = buildScheduleScope({ ...base, mode: 'myself' });
    assert.deepEqual(scope.shifts, [allShifts[0]]);
    assert.deepEqual(scope.filteredDoctors, [users[0]]);
    assert.deepEqual(scope.filteredTemplates, [templates[0], templates[1], templates[3]]);
    assert.equal(scope.canManageAssignment('peer', templates[0]), false);
  });
  runner.it('preserves directional cross-group scheduling for both rotations', () => {
    const home = buildScheduleScope({ ...base, mode: 'rotation' });
    assert.deepEqual(home.shifts, allShifts.slice(0, 2));
    const target = buildScheduleScope({ ...base, mode: 'all', groupId: 'group-icu8n' });
    assert.deepEqual(target.shifts, [allShifts[1]]);
    assert.equal(target.canManageAssignment('peer', templates[3]), false);
    assert.deepEqual(buildScheduleScope({ ...base, mode: 'all' }).shifts, allShifts.slice(0, 3));
  });
  runner.it('ignores an unrestricted mode for schedulers and fails closed on missing rotations', () => {
    const currentUser: User = { ...users[0], role: 'scheduler' };
    assert.deepEqual(buildScheduleScope({ ...base, mode: 'all', currentUser }).shifts, allShifts.slice(0, 2));
    assert.deepEqual(buildScheduleScope({ ...base, mode: 'all', groupId: 'gone' }).shifts, []);
    assert.deepEqual(buildScheduleScope({ ...base, mode: 'rotation', rotationAssignments: [] }).shifts, []);
    assert.deepEqual(buildScheduleScope({ ...base, mode: 'myself', rotationAssignments: [] }).filteredTemplates, [templates[3]]);
  });
});
