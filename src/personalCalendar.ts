import type { DoctorGroup, Shift, ShiftTemplate } from './types';

export function bangkokDate(now = new Date()) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Bangkok' }).format(now);
}

export function expiresOn(date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return '';
  const [year, month, day] = date.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year + 1, month, 0)).getUTCDate();
  return new Date(Date.UTC(year + 1, month - 1, Math.min(day, lastDay))).toISOString().slice(0, 10);
}

export function publishShift(shift: Shift, template: ShiftTemplate, groups: DoctorGroup[], today: string): Shift {
  if (!template || template.id !== shift.templateId) throw new Error('Missing shift template. Refresh and try again.');
  const published: Shift = { ...shift, status: 'published' };
  if (expiresOn(shift.date) > today) published.snapshot = shiftDetails(shift, template, groups);
  else delete published.snapshot;
  return published;
}

export function expiredSnapshot(shift: Shift, today: string) {
  const expiry = shift.snapshot && expiresOn(shift.date);
  return Boolean(expiry && expiry <= today);
}

export function moveMonth(month: string, delta: number) {
  const [year, number] = month.split('-').map(Number);
  return new Date(Date.UTC(year, number - 1 + delta, 1)).toISOString().slice(0, 7);
}

// Monday-first calendar. Out-of-month cells are inert, never counted in totals.
export function monthGrid(month: string) {
  const first = new Date(month + '-01T00:00:00Z');
  const offset = (first.getUTCDay() + 6) % 7;
  const count = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return Array.from({ length: Math.ceil((offset + count) / 7) * 7 }, (_, i) => {
    const day = i - offset + 1;
    return day < 1 || day > count ? '' : month + '-' + String(day).padStart(2, '0');
  });
}

export function shiftDetails(shift: Shift, template: ShiftTemplate, groups: DoctorGroup[]) {
  return {
    name: template.name,
    startTime: template.startTime,
    endTime: template.endTime,
    color: template.color || '#34d399',
    group: groups.find(g => g.id === (shift.targetGroupId || template.groupId))?.name || '',
  };
}

export function durationMinutes(start: string, end: string) {
  const parse = (time: string) => {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return NaN;
    return Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
  };
  const diff = parse(end) - parse(start);
  return Number.isFinite(diff) ? (diff <= 0 ? diff + 1440 : diff) : null;
}

export function personalMonth(shifts: Shift[], userId: string, month: string, today: string,
  templates: ShiftTemplate[], groups: DoctorGroup[]) {
  const byId = new Map(templates.map(t => [t.id, t]));
  return shifts.filter(s => s.userId === userId && s.status === 'published' &&
    s.date.startsWith(month + '-') && expiresOn(s.date) > today)
    .map(shift => {
      const template = byId.get(shift.templateId);
      const detail = shift.snapshot ?? (template ? shiftDetails(shift, template, groups) : {
        name: 'Shift', startTime: '', endTime: '', group: '', color: '#94a3b8'
      });
      return { ...detail, date: shift.date, id: shift.id, notes: shift.notes,
        legacy: !shift.snapshot, minutes: durationMinutes(detail.startTime, detail.endTime) };
    })
    .sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime));
}
