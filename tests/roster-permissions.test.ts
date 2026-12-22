import assert from 'node:assert/strict';
import { runner } from './test-framework.ts';
import { canSchedule, eligibleSwap, hasTradeConflict } from '../src/rosterPermissions.ts';
import { CROSS_GROUP_RULES, type Shift, type ShiftSwap } from '../src/types.ts';

const a: Shift = { id: 'a', userId: 'alice', assignedBy: 'manager', date: '2026-12-31', status: 'published', templateId: 'night',
  snapshot: { startTime: '17:00', endTime: '07:00', group: 'CCU', color: '#123456', name: 'Night' } };
const b: Shift = { ...a, userId: 'bob', id: 'b', date: '2027-01-01', snapshot: { ...a.snapshot!, startTime: '06:00', endTime: '12:00' } };
const request: ShiftSwap = { id: 'trade', requestingShiftId: 'a', targetShiftId: 'b', targetUserId: 'bob',
  requestingUserId: 'alice', status: 'pending', createdAt: '2026-12-01' };

runner.describe('Rotation permissions and trades', () => {
  runner.it('permits both schedulers for each configured direction only', () => {
    for (const [target, homes] of Object.entries(CROSS_GROUP_RULES)) {
      for (const home of homes) {
        assert.ok(canSchedule(home, home, target));
        assert.ok(canSchedule(target, home, target));
        assert.ok(!canSchedule('other', home, target));
        assert.ok(!canSchedule(home, target, home));
        assert.ok(!canSchedule(target, target, home));
        assert.ok(canSchedule(home, home, home));
      }
    }
  });
  runner.it('does not treat missing, pooled or unassigned groups as a scheduling scope', () => {
    for (const group of [undefined, '', 'unassigned', 'group-pooled', 'group-universal']) {
      assert.ok(!canSchedule(group, group, group));
    }
  });
  runner.it('requires recipient consent and current ownership of published shifts', () => {
    assert.ok(eligibleSwap(request, 'bob', a, b));
    assert.ok(!eligibleSwap(request, 'alice', a, b));
    assert.ok(!eligibleSwap(request, 'bob', a));
    assert.ok(!eligibleSwap(request, 'bob', a, { ...b, status: 'draft' }));
    assert.ok(!eligibleSwap(request, 'bob', { ...a, userId: 'other' }, b));
    assert.ok(!eligibleSwap({ ...request, status: 'completed' }, 'bob', a, b));
    assert.ok(eligibleSwap({ ...request, targetShiftId: null }, 'bob', a));
  });
  runner.it('checks overnight conflicts and ignores the exchanged shift', () => {
    assert.ok(hasTradeConflict(a, 'bob', null, [b], []));
    assert.ok(!hasTradeConflict(a, 'bob', b.id, [b], []));
    assert.ok(!hasTradeConflict(a, 'bob', null, [{ ...b, snapshot: { ...b.snapshot!, startTime: '07:00' } }], []));
  });
});
