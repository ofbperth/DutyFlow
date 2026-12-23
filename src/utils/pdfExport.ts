import jsPDF from 'jspdf';
import { User, Shift, ShiftTemplate, SchedulePeriod, DoctorGroup, GroupRotationAssignment, CROSS_GROUP_RULES } from '../types';

export interface ExportPDFParams {
  currentUser: User;
  users: User[];
  templates: ShiftTemplate[];
  shifts: Shift[];
  groups: DoctorGroup[];
  rotationAssignments: GroupRotationAssignment[];
  schedulePeriod: SchedulePeriod | null;
  datesArray: string[];
  exportGroupId?: string;
  save?: boolean;
}

/**
 * Maps shift template to a safe ASCII short code for jsPDF rendering.
 */
export const getShiftShortCode = (template?: ShiftTemplate): string => {
  if (!template) return '';
  const id = template.id || '';
  const name = template.name || '';

  if (id === 'temp-group-weekday' || name.includes('ธรรมดา') || name.toLowerCase().includes('weekday')) {
    return 'WD';
  }
  if (id === 'temp-group-holiday' || name.includes('หยุด') || name.toLowerCase().includes('holiday')) {
    return 'HD';
  }
  if (name.includes('เช้า') || name.toLowerCase().includes('morning')) return 'M';
  if (name.includes('บ่าย') || name.toLowerCase().includes('afternoon')) return 'A';
  if (name.includes('ดึก') || name.toLowerCase().includes('night')) return 'N';
  if (name.includes('1650')) return '1650';
  if (name.includes('สระบุรี')) return 'SRB';

  const asciiName = name.replace(/[^\x00-\x7F]/g, '').trim();
  if (asciiName.length > 0) {
    return asciiName.substring(0, 3).toUpperCase();
  }
  return 'SFT';
};

/**
 * Formats user name safely for jsPDF Helvetica standard font.
 */
export const getSafeUserName = (user: User): string => {
  const name = user.name || '';
  const asciiName = name.replace(/[^\x00-\x7F]/g, '').trim();
  if (asciiName.length >= 2) {
    return asciiName.substring(0, 16);
  }
  if (user.email) {
    const handle = user.email.split('@')[0];
    return `Dr. ${handle.charAt(0).toUpperCase() + handle.slice(1)}`.substring(0, 16);
  }
  return `Staff ${user.id.substring(0, 4)}`;
};

export const isShiftInExportScope = (
  shift: Shift,
  template: ShiftTemplate | undefined,
  currentUserId: string,
  homeGroupId: string
): boolean => {
  // An explicit target always wins. Falling back to the template's group is
  // only valid for legacy shifts that have no targetGroupId.
  const effectiveTargetGroupId = shift.targetGroupId ?? template?.groupId;
  const isImplicitSharedShift = !shift.targetGroupId && (template?.groupId === 'group-universal' || template?.isPooled);
  const isHomeGroupShift = effectiveTargetGroupId === homeGroupId || isImplicitSharedShift;

  if (isHomeGroupShift) return true;
  if (shift.userId !== currentUserId || !effectiveTargetGroupId) return false;

  const permittedCrossGroups = Object.entries(CROSS_GROUP_RULES)
    .filter(([, allowed]) => allowed.includes(homeGroupId))
    .map(([targetId]) => targetId);
  return permittedCrossGroups.includes(effectiveTargetGroupId);
};

// Keep Latin text searchable. Use browser shaping for Thai vowels and tone marks.
const drawText = (doc: jsPDF, text: string, x: number, y: number, width: number, center = false) => {
  const canvas = /[^\x20-\x7E]/.test(text) && typeof document !== 'undefined'
    ? document.createElement('canvas') : null;
  const ctx = canvas?.getContext('2d');
  if (canvas && ctx) {
    const scale = 16;
    const size = doc.getFontSize() * 25.4 / 72 * scale;
    const font = `${doc.getFont().fontStyle === 'bold' ? 'bold ' : ''}${size}px Tahoma, "Noto Sans Thai", sans-serif`;
    ctx.font = font;
    canvas.width = Math.ceil(ctx.measureText(text).width) + 8;
    canvas.height = Math.ceil(size * 2);
    ctx.font = font;
    ctx.fillStyle = doc.getTextColor();
    ctx.fillText(text, 4, size * 1.3);
    const w = Math.min(width, canvas.width / scale);
    doc.addImage(canvas, 'PNG', x + (center ? (width - w) / 2 : 0), y - size * 1.3 / scale,
      w, canvas.height / scale, undefined, 'FAST');
    return;
  }
  const printable = text.replace(/[^\x20-\x7E]/g, '?');
  const natural = doc.getTextWidth(printable);
  doc.text(printable, x + (center ? Math.max(0, width - natural) / 2 : 0), y,
    { horizontalScale: Math.min(1, width / natural) });
};

type Duty = { name: string; label: string };

function drawDailyRoster(doc: jsPDF, group: string, period: string, dates: string[], duties: Map<string, Duty[]>) {
  const ink = '#13273E', blue = '#234A94', gray = '#41536A', rule = '#BECBD5';
  const labels = [...new Set([...duties.values()].flat().map(entry => entry.label))];
  const order = ['เช้า', 'บ่าย', 'ดึก', 'เวรวันธรรมดา', 'เวรวันหยุด'];
  const rank = (label: string) => order.includes(label) ? order.indexOf(label) : order.length;
  labels.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b, 'th'));
  // Keep columns wide enough to read even for groups with many custom templates.
  const combined = labels.length > 3;
  const columns = combined ? ['กะ / ผู้เข้าเวร'] : labels.length ? labels : ['ผู้เข้าเวร'];
  const tableWidth = 135.5, dateWidth = 33.5, colWidth = (tableWidth - dateWidth) / columns.length;
  const day = new Intl.DateTimeFormat('th-TH', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const weekday = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];
  const asDate = (iso: string) => new Date(iso + 'T00:00:00Z');
  const font = (size: number, color = ink, bold = true) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(size);
    doc.setTextColor(color);
  };
  const box = (x: number, y: number, w: number, h: number, color: string) => {
    doc.setFillColor(color);
    doc.rect(x, y, w, h, 'F');
  };
  const range = (first: string, last: string) => day.formatRange(asDate(first), asDate(last));
  const fullRange = dates.length ? new Intl.DateTimeFormat('th-TH', {
    dateStyle: 'medium', timeZone: 'UTC'
  }).formatRange(asDate(dates[0]), asDate(dates[dates.length - 1])) : '';
  const pageHeader = () => {
    box(10, 9, 2, 16, blue);
    font(11, blue);
    drawText(doc, `DutyFlow  /  ${group}  /  ${period}`, 16, 14, 175);
    font(21);
    drawText(doc, 'รายชื่อผู้เข้าเวรแยกตามกะ', 16, 24, 175);
    font(15);
    drawText(doc, fullRange, 194, 22, 93, true);
    box(10, 191, 277, .3, rule);
    font(10, gray);
    drawText(doc, '* เวรข้ามกลุ่ม     /     พื้นสีฟ้าแสดงวันเสาร์และอาทิตย์', 10, 199, 165);
    doc.text(`DutyFlow     /     ${new Date().toLocaleDateString('en-GB')}     /     ${doc.getNumberOfPages()}`, 287, 199, { align: 'right' });
  };

  // Wrap long names at spaces first, then at grapheme boundaries for unspaced Thai.
  const ctx = typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null;
  if (ctx) ctx.font = '48px Tahoma, "Noto Sans Thai", sans-serif';
  const segments = new Intl.Segmenter('th', { granularity: 'grapheme' });
  const wrap = (name: string) => {
    font(12, ink, false);
    const measure = (value: string) => ctx && /[^ -~]/.test(name)
      ? ctx.measureText(value).width * 25.4 / 288 : doc.getTextWidth(value);
    const lines: string[] = [];
    let line = '';
    for (const { segment } of segments.segment(name)) {
      if (line && measure(line + segment) > colWidth - 3) {
        const cut = line.lastIndexOf(' ');
        const split = cut > 0 && segment !== ' ' ? cut : line.length;
        lines.push(line.slice(0, split));
        line = line.slice(split).trimStart();
      }
      line = (line + segment).trimStart();
    }
    if (line) lines.push(line);
    return lines;
  };

  type Row = { date: string; cells: string[][]; height: number; continued: boolean };
  const rowsByDate: Row[] = [];
  for (const date of dates) {
    const entries = duties.get(date) ?? [];
    const cells = columns.map(label => entries.filter(e => combined || e.label === label)
      .flatMap(e => wrap(combined ? `${e.label} / ${e.name}` : e.name)));
    const count = Math.max(1, ...cells.map(cell => cell.length));
    // A 136 mm panel holds at most 22 lines with 6 mm leading.
    for (let offset = 0; offset < count; offset += 22) {
      const height = 2 + Math.min(22, count - offset) * 6;
      rowsByDate.push({ date, cells: cells.map(c => c.slice(offset, offset + 22)), height, continued: offset > 0 });
    }
  }
  const panels: Row[][] = [];
  for (const row of rowsByDate) {
    const panel = panels.at(-1);
    if (!panel || panel.length === 14 || panel.reduce((h, r) => h + r.height, row.height) > 136) {
      panels.push([row]);
    } else {
      panel.push(row);
    }
  }
  if (!panels.length) panels.push([]);
  // Spend spare height on padding without shrinking the type on busy days.
  for (const panel of panels) {
    const spare = 136 - panel.reduce((h, row) => h + row.height, 0);
    const padding = Math.min(1.7, spare / Math.max(1, panel.length));
    for (const row of panel) row.height += padding;
  }
  panels.forEach((rows, index) => {
    if (index % 2 === 0) {
      if (index) doc.addPage();
      pageHeader();
    }
    const x = index % 2 ? 151.5 : 10;
    font(13, blue);
    if (rows.length) drawText(doc, range(rows[0].date, rows[rows.length - 1].date), x, 35, tableWidth);
    box(x, 40, tableWidth, 11, blue);
    font(12, '#ffffff');
    drawText(doc, 'วันที่', x, 47, dateWidth, true);
    columns.forEach((label, i) => drawText(doc, label, x + dateWidth + i * colWidth + 1, 47, colWidth - 2, true));
    let y = 51;
    for (const { date, cells, height, continued } of rows) {
      const d = asDate(date), dow = d.getUTCDay();
      const weekend = dow === 0 || dow === 6;
      if (weekend) box(x, y, tableWidth, height, '#E5EFFD');
      box(x, y + height - .25, tableWidth, .25, rule);
      if (dow === 0 && y > 51) box(x, y, tableWidth, .45, blue);
      const baseline = y + 5.3 + (height - 2) % 6 / 2;
      font(10, weekend ? blue : gray);
      drawText(doc, continued ? 'ต่อ' : weekday[dow], x + 1, baseline, 9, true);
      font(11.5);
      drawText(doc, day.format(d), x + 11, baseline, dateWidth - 12);
      font(12, ink, false);
      cells.forEach((lines, i) => {
        const left = x + dateWidth + i * colWidth;
        box(left, y, .25, height, rule);
        lines.forEach((line, j) => drawText(doc, line, left + 1.5, baseline + j * 6, colWidth - 3, true));
      });
      y += height;
    }
  });
}

/**
 * Exports the selected group for an admin, or the viewer's scoped schedule.
 */
export const exportScheduleToPDF = ({
  currentUser,
  users,
  templates,
  shifts,
  groups,
  rotationAssignments,
  schedulePeriod,
  datesArray,
  exportGroupId,
  save = true
}: ExportPDFParams): void => {
  const periodId = schedulePeriod?.id || 'current';
  const periodTitle = schedulePeriod?.title || 'Schedule Period';

  const selectedGroup = currentUser.role === 'admin'
    ? groups.find(group => group.id === exportGroupId)
    : undefined;
  if (exportGroupId && !selectedGroup) {
    throw new Error('Select a valid group to export.');
  }

  const getRotationGroupId = (userId: string) => rotationAssignments.find(
    a => a.userId === userId && (a.periodId === periodId || !a.periodId)
  )?.groupId;
  const scopeGroupId = selectedGroup?.id ?? getRotationGroupId(currentUser.id) ?? '';
  const groupName = groups.find(group => group.id === scopeGroupId)?.name ?? 'Duty Schedule';

  const getTargetGroupId = (shift: Shift) =>
    shift.targetGroupId ?? templates.find(template => template.id === shift.templateId)?.groupId;
  const periodShifts = shifts.filter(shift => datesArray.includes(shift.date));
  const groupShifts = selectedGroup ? periodShifts.filter(shift => {
    const targetGroupId = getTargetGroupId(shift);
    return targetGroupId === selectedGroup.id ||
      (targetGroupId === 'group-universal' && getRotationGroupId(shift.userId) === selectedGroup.id);
  }) : null;
  if (groupShifts?.length === 0) {
    throw new Error('No shifts found for this group in the active rotation.');
  }

  const homeGroupUsers = users.filter(user => getRotationGroupId(user.id) === scopeGroupId);
  const allowedHomeGroupsForTarget = CROSS_GROUP_RULES[scopeGroupId] || [];
  const crossGroupStaff = users.filter(user => {
    if (groupShifts) return groupShifts.some(shift => shift.userId === user.id);
    const homeGroupId = getRotationGroupId(user.id);
    return !!homeGroupId && homeGroupId !== scopeGroupId &&
      allowedHomeGroupsForTarget.includes(homeGroupId) &&
      periodShifts.some(shift => shift.userId === user.id && getTargetGroupId(shift) === scopeGroupId);
  });

  const exportUsersMap = new Map([...homeGroupUsers, ...crossGroupStaff].map(user => [user.id, user]));
  if (!selectedGroup && !exportUsersMap.has(currentUser.id)) {
    exportUsersMap.set(currentUser.id, currentUser);
  }
  if (groupShifts && !groupShifts.some(shift => exportUsersMap.has(shift.userId))) {
    throw new Error('No staff records found for this group’s shifts.');
  }
  const standard = new Map([['morning', 'เช้า'], ['afternoon', 'บ่าย'], ['night', 'ดึก']]);
  const entriesByDate = new Map<string, Duty[]>();
  for (const shift of groupShifts ?? periodShifts) {
    const staff = exportUsersMap.get(shift.userId);
    if (!staff) continue;
    const template = templates.find(item => item.id === shift.templateId);
    if (!groupShifts && !isShiftInExportScope(shift, template, currentUser.id, scopeGroupId)) continue;

    const staffGroupId = getRotationGroupId(staff.id);
    const isCrossGroup = selectedGroup
      ? staffGroupId && staffGroupId !== selectedGroup.id && selectedGroup.id !== 'group-universal'
      : shift.targetGroupId && shift.targetGroupId !== scopeGroupId;
    const templateName = template?.name.trim() || shift.templateId || 'ไม่ระบุกะ';
    const entry = {
      name: (staff.name?.trim().replace(/\s+/g, ' ') || getSafeUserName(staff)) + (isCrossGroup ? '*' : ''),
      label: standard.get(templateName.toLowerCase()) ?? templateName
    };
    const dayEntries = entriesByDate.get(shift.date) ?? [];
    dayEntries.push(entry);
    entriesByDate.set(shift.date, dayEntries);
  }

  const JsPDFDoc = (jsPDF as any).jsPDF || jsPDF;
  const doc: jsPDF = new JsPDFDoc('landscape');
  drawDailyRoster(doc, groupName, periodTitle, [...new Set(datesArray)].sort(), entriesByDate);

  const cleanTitle = periodTitle.replace(/\s+/g, '_');
  const cleanGroup = groupName.replace(/\s+/g, '_');
  if (save) {
    doc.save(`DutyFlow_Schedule_${cleanGroup}_${cleanTitle}.pdf`);
  }
};
