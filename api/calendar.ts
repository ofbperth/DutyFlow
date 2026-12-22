import { generateICalendarFeed } from '../src/icsCalendar.js';
import type { Shift, ShiftTemplate, DoctorGroup } from '../src/types.js';

const PROJECT_ID = 'dutyflow-502613';
const API_KEY = 'AIzaSyB16RVqxpat9jjQFVTBcvu7NgEziJR4094';
const FIRESTORE_BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents`;

type CalendarShift = Pick<Shift, 'id' | 'status' | 'userId' | 'templateId' | 'date' | 'targetGroupId'>;
type CalendarTemplate = Pick<ShiftTemplate, 'id' | 'name' | 'startTime' | 'endTime' | 'groupId'>;
type CalendarGroup = Pick<DoctorGroup, 'id' | 'name'>;
type QueryRow = { document?: { name: string; fields?: Record<string, { stringValue?: string }> } };

// Only request fields consumed by the feed. Never fetch shift notes or snapshots.
async function queryRows<T>(collection: string, fields: (keyof T & string)[], userId?: string): Promise<T[]> {
  const filters = userId ? [['userId', userId], ['status', 'published']].map(([fieldPath, stringValue]) => ({
    fieldFilter: { field: { fieldPath }, op: 'EQUAL', value: { stringValue } }
  })) : undefined;

  const response = await fetch(`${FIRESTORE_BASE}:runQuery?key=${API_KEY}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Referer: 'https://dutyflow-502613.firebaseapp.com/',
      Origin: 'https://dutyflow-502613.firebaseapp.com'
    },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: collection }],
        select: { fields: fields.map(fieldPath => ({ fieldPath })) },
        where: filters && { compositeFilter: { op: 'AND', filters } }
      }
    })
  });
  if (!response.ok) throw new Error('Calendar data unavailable');
  const rows: QueryRow[] = await response.json();
  return rows.flatMap(({ document }) => {
    if (!document) return [];
    const row: Record<string, string> = { id: document.name.split('/').pop()! };
    for (const field of fields) {
      const value = document.fields?.[field]?.stringValue;
      if (value !== undefined) row[field] = value;
    }
    return [row as T];
  });
}

export default async function handler(req: any, res: any) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
  if (req.query && 'debug' in req.query) return res.status(404).send('Not found');

  const raw = req.query?.userId ?? req.url?.split('?')[0].split('/').pop();
  const userId = typeof raw === 'string' ? raw.replace(/\.ics$/, '').trim() : '';
  if (!userId || userId.length > 128 || /[\r\n/]/.test(userId)) {
    return res.status(400).send('Invalid calendar identifier');
  }

  try {
    const shifts = await queryRows<CalendarShift>('shifts',
      ['userId', 'status', 'date', 'templateId', 'targetGroupId'], userId);
    const [templates, groups] = shifts.length ? await Promise.all([
      queryRows<CalendarTemplate>('shiftTemplates', ['name', 'startTime', 'endTime', 'groupId']),
      queryRows<CalendarGroup>('doctorGroups', ['name'])
    ]) : [[], []];
    const ics = generateICalendarFeed({ id: userId }, shifts, templates, groups);
    res.setHeader('Content-Type', 'text/calendar; charset=utf-8');
    res.setHeader('Content-Disposition', `inline; filename="dutyflow-${encodeURIComponent(userId)}.ics"`);
    return res.status(200).send(ics);
  } catch {
    // An empty calendar on a database error could remove existing subscribed events.
    return res.status(503).send('Calendar temporarily unavailable');
  }
}
