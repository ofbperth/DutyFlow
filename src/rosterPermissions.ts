import { CROSS_GROUP_RULES, type Shift, type ShiftSwap, type ShiftTemplate } from './types';
import { durationMinutes } from './personalCalendar';

export function isRotationGroup(id?: string): boolean {
  return !!id && !['unassigned', 'group-universal', 'group-pooled'].includes(id);
}

// Staff movement is directional. Either end may manage that specific assignment.
export function canSchedule(scope?: string, home?: string, target?: string) {
  if (!isRotationGroup(scope) || !isRotationGroup(home) || !isRotationGroup(target)) return false;
  return (scope === home || scope === target) &&
    (home === target || !!CROSS_GROUP_RULES[target!]?.includes(home!));
}

export function eligibleSwap(swap: ShiftSwap, viewer: string, offered?: Shift, returned?: Shift) {
  return swap.status === 'pending' && swap.targetUserId === viewer && swap.requestingUserId !== viewer &&
    offered?.id === swap.requestingShiftId && offered?.userId === swap.requestingUserId &&
    offered.status === 'published' &&
    (swap.targetShiftId === null || (returned?.id === swap.targetShiftId &&
      returned?.userId === viewer && returned.status === 'published'));
}

export function hasTradeConflict(incoming: Shift, recipient: string, outgoingId: string | null,
  roster: Shift[], templates: ShiftTemplate[]) {
  function interval(s: Shift) {
    const t = s.snapshot ?? templates.find(template => template.id === s.templateId);
    if (!t) return null;
    const minutes = durationMinutes(t.startTime, t.endTime === '24:00' ? '00:00' : t.endTime);
    if (minutes === null) return null;
    const start = Date.parse(s.date + 'T' + t.startTime + ':00+07:00');
    return { start, end: start + minutes * 60000 };
  }
  const a = interval(incoming);
  return roster.some(s => {
    if (s.userId !== recipient || s.id === outgoingId || s.id === incoming.id) return false;
    const b = interval(s);
    return a && b ? a.start < b.end && b.start < a.end : s.date === incoming.date;
  });
}
