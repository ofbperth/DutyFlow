import assert from 'node:assert/strict';
import { runner } from './test-framework.ts';
import handler from '../api/calendar';
import { generateICalendarFeed } from '../src/icsCalendar';

function response() {
  return {
    code: 0,
    setHeader() {},
    status(code: number) { this.code = code; return this; },
    send(body: string) { return body; }
  };
}

runner.describe('Public iCalendar', () => {
  runner.it('exports only the owner’s published events without notes', () => {
    const event = { id: 'a', userId: 'staff', templateId: 't', date: '2026-12-31', status: 'published' as const, notes: 'PRIVATE_NOTE' };
    const feed = generateICalendarFeed({ id: 'staff', name: 'Demo' }, [
      event, { ...event, id: 'b', status: 'draft' }, { ...event, id: 'c', userId: 'other' },
      { ...event, id: 'd', status: undefined }
    ], [{ id: 't', name: 'Night', groupId: 'g', startTime: '17:00', endTime: '08:00' }], [{ id: 'g', name: 'CCU' }]);
    assert.equal(feed.match(/BEGIN:VEVENT/g)?.length, 1);
    assert.match(feed, /UID:a@dutyflow.com/);
    assert.match(feed, /LOCATION:CCU/);
    assert.match(feed, /DTEND;TZID=Asia\/Bangkok:20270101T080000/);
    assert.doesNotMatch(feed, /PRIVATE_NOTE|Notes:/);
  });
  runner.it('blocks debug before fetching any documents', async () => {
    const saved = globalThis.fetch;
    let fetched = false;
    try {
      globalThis.fetch = async () => { fetched = true; throw new Error('unexpected'); };
      const res = response();
      await handler({ query: { userId: 'demo.ics', debug: 'true' } }, res);
      assert.equal(res.code, 404);
      assert.equal(fetched, false);
    } finally { globalThis.fetch = saved; }
  });
  runner.it('keeps subscription paths and filters by exact owner and published status', async () => {
    const saved = globalThis.fetch;
    try {
      globalThis.fetch = async (_, init) => {
        const q = JSON.parse(String(init?.body)).structuredQuery;
        assert.deepEqual(q.where.compositeFilter.filters.map(({ fieldFilter: f }: any) =>
          [f.field.fieldPath, f.op, f.value.stringValue]), [['userId', 'EQUAL', 'Demo'], ['status', 'EQUAL', 'published']]);
        assert.ok(!JSON.stringify(q.select).includes('notes'));
        return Response.json([{ readTime: '2026-12-01' }]);
      };
      const res = response();
      const feed = await handler({ url: '/api/calendar/Demo.ics' }, res);
      assert.equal(res.code, 200);
      assert.match(feed, /BEGIN:VCALENDAR/);
      assert.doesNotMatch(feed, /BEGIN:VEVENT/);
      globalThis.fetch = async () => { throw new Error('PRIVATE_FAILURE'); };
      const body = await handler({ query: { userId: 'Demo' } }, res);
      assert.equal(res.code, 503);
      assert.doesNotMatch(body, /PRIVATE_FAILURE|stack|BEGIN:VCALENDAR/);
    } finally { globalThis.fetch = saved; }
  });
});
