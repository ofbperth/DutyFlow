import assert from 'node:assert/strict';
import { runner } from './test-framework.ts';
import { bangkokDate, durationMinutes, expiredSnapshot, expiresOn, monthGrid, moveMonth, personalMonth, publishShift } from '../src/personalCalendar.ts';
import type { Shift, ShiftTemplate } from '../src/types.ts';

const draft: Shift = { id: 'a', date: '2026-12-31', templateId: 't', userId: 'me', status: 'draft', assignedBy: 's' };
const template: ShiftTemplate = { id: 't', groupId: 'g', name: 'Night', color: '#abcdef', startTime: '19:30', endTime: '07:00' };
const published = publishShift(draft, template, [{ id: 'g', name: 'ICU', color: '#000' }], '2026-12-01');

runner.describe('Personal calendar', () => {
  runner.it('uses full calendar months, including six-row months and leap days', () => {
    assert.equal(monthGrid('2024-02').filter(Boolean).length, 29);
    assert.equal(monthGrid('2026-08').length, 42);
    assert.equal(monthGrid('2026-12')[1], '2026-12-01');
    assert.equal(moveMonth('2027-01', -1), '2026-12');
    assert.equal(moveMonth('2026-12', 1), '2027-01');
  });
  runner.it('shows only this user’s published shifts in the selected month', () => {
    const shifts = [draft, published, { ...published, userId: 'other' }, { ...published, date: '2027-01-01' }];
    const result = personalMonth(shifts, 'me', '2026-12', '2026-12-10', [], []);
    assert.equal(result.length, 1);
    assert.equal(result[0].minutes, 690);
    assert.equal(draft.status, 'draft');
  });
  runner.it('keeps published names, times and groups after template edits or removal', () => {
    const changed = { ...template, name: 'Changed', startTime: '01:00' };
    for (const templates of [[], [changed]]) {
      const [s] = personalMonth([published], 'me', '2026-12', '2027-01-01', templates, []);
      assert.equal(s.group, 'ICU');
      assert.equal(s.name, 'Night');
      assert.equal(s.startTime, '19:30');
      assert.equal(s.legacy, false);
    }
  });
  runner.it('distinguishes legacy data from a snapshot and missing hours from zero', () => {
    const legacy = { ...draft, status: 'published' as const };
    const [s] = personalMonth([legacy], 'me', '2026-12', '2027-01-01', [], []);
    assert.ok(s.legacy);
    assert.equal(s.minutes, null);
    assert.equal(durationMinutes('08:00', '08:00'), 1440);
    assert.equal(durationMinutes('08:00', '16:30'), 510);
  });
  runner.it('expires at Bangkok midnight on the anniversary, without deleting the underlying shift', () => {
    const before = bangkokDate(new Date('2027-12-30T16:59:59Z'));
    const after = bangkokDate(new Date('2027-12-30T17:00:00Z'));
    assert.equal(expiredSnapshot(published, before), false);
    assert.equal(expiredSnapshot(published, after), true);
    assert.equal(expiredSnapshot(draft, after), false);
    assert.equal(personalMonth([published], 'me', '2026-12', after, [template], []).length, 0);
    assert.equal(expiresOn('2024-02-29'), '2025-02-28');
    const old = publishShift(draft, template, [], after);
    assert.equal(old.status, 'published');
    assert.equal(old.snapshot, undefined);
  });
});
