import { useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ChevronDown, X } from 'lucide-react';
import type { DoctorGroup, Shift, ShiftTemplate } from '../types';
import { bangkokDate, expiresOn, monthGrid, moveMonth, personalMonth } from '../personalCalendar';

interface Props {
  userId: string;
  shifts: Shift[];
  templates: ShiftTemplate[];
  groups: DoctorGroup[];
}

const label = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Date(date + 'T12:00:00').toLocaleDateString('en-GB', options);

export default function PersonalCalendar({ userId, shifts, templates, groups }: Props) {
  const [today, setToday] = useState(() => bangkokDate());
  const current = today.slice(0, 7);
  const [month, setMonth] = useState(current);
  const [selected, setSelected] = useState('');
  const touch = useRef<{ x: number; y: number } | null>(null);
  const sheet = useRef<HTMLDialogElement>(null);
  const first = moveMonth(current, -12);
  const earliest = monthGrid(first).some(date => date && expiresOn(date) > today) ? first : moveMonth(first, 1);
  const visible = month < earliest ? earliest : month;
  const days = monthGrid(visible);
  const entries = personalMonth(shifts, userId, visible, today, templates, groups);
  const minutes = entries.reduce((total, s) => total + (s.minutes ?? 0), 0);
  const hasUnknownTime = entries.some(s => s.minutes === null);
  const details = entries.filter(s => s.date === selected);

  useEffect(() => {
    const refresh = () => setToday(bangkokDate());
    const midnight = new Date(today + 'T00:00:00+07:00').getTime() + 86400000;
    const timer = window.setTimeout(refresh, Math.max(1, midnight - Date.now() + 50));
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [today]);

  function navigate(target: string) {
    if (/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(target) && target >= earliest) {
      setMonth(target);
      setSelected('');
    }
  }

  return (
    <section aria-label="My published shifts" className="mx-auto max-w-6xl max-sm:-mx-1">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <label className="relative flex items-center gap-1 rounded-lg focus-within:ring-2 focus-within:ring-emerald-400">
          <span className="text-lg font-bold tracking-tight sm:text-2xl" aria-live="polite">
            {label(visible + '-01', { month: 'long', year: 'numeric' })}
          </span>
          <ChevronDown size={16} />
          <input type="month" min={earliest} value={visible} aria-label="Choose month and year"
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            onClick={event => {
              const picker = event.currentTarget;
              if (picker.type === 'month' && picker.showPicker) {
                try { picker.showPicker(); } catch { picker.focus(); }
              }
            }}
            onChange={event => navigate(event.target.value)} />
        </label>
        <div className="flex items-center gap-1">
          <button className="duty-control" onClick={() => navigate(current)}>Today</button>
          <button className="duty-control duty-icon" aria-label="Previous month" disabled={visible <= earliest}
            onClick={() => navigate(moveMonth(visible, -1))}><ChevronLeft size={19} /></button>
          <button className="duty-control duty-icon" aria-label="Next month"
            onClick={() => navigate(moveMonth(visible, 1))}><ChevronRight size={19} /></button>
        </div>
      </header>
      <p className="my-3 flex flex-wrap items-center gap-x-2 text-sm tabular-nums text-slate-300" aria-live="polite">
        <span className="font-semibold text-emerald-300">My shifts</span>
        <span>{entries.length} published</span>·
        <span>{hasUnknownTime ? 'Hours unavailable' : Math.floor(minutes / 60) + ' h' + (minutes % 60 ? ' ' + minutes % 60 + ' min' : '')}</span>
      </p>
      <div className="grid touch-pan-y grid-cols-7 gap-[3px] sm:gap-1" data-testid="personal-month"
        onTouchStart={event => {
          const point = event.touches[0];
          touch.current = event.touches.length === 1 ? { x: point.clientX, y: point.clientY } : null;
        }}
        onTouchCancel={() => { touch.current = null; }}
        onTouchEnd={event => {
          const origin = touch.current;
          touch.current = null;
          if (!origin) return;
          const point = event.changedTouches[0];
          const dx = point.clientX - origin.x;
          if (Math.abs(dx) > 50 && Math.abs(dx) > 1.5 * Math.abs(point.clientY - origin.y)) {
            navigate(moveMonth(visible, dx < 0 ? 1 : -1));
          }
        }}>
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(day =>
          <span key={day} className="pb-1 text-center text-xs font-medium text-slate-400 sm:text-sm">{day}</span>)}
        {days.map((date, i) => {
          if (!date) return <div key={i} aria-hidden="true" className="rounded-md bg-slate-900/40" />;
          const roster = entries.filter(s => s.date === date);
          const expired = expiresOn(date) <= today;
          return (
            <button type="button" key={date} data-date={date} disabled={expired}
              aria-current={date === today ? 'date' : undefined}
              aria-label={label(date, { dateStyle: 'full' }) + (expired ? ', history expired' : ', ' + (roster.map(s => s.name).join(', ') || 'No shifts'))}
              onClick={() => { setSelected(date); sheet.current?.showModal(); }}
              className={`flex min-h-[clamp(76px,13svh,132px)] min-w-0 flex-col items-center gap-1 rounded-md pt-1 pb-2 hover:ring-1 hover:ring-emerald-400 disabled:opacity-35 sm:p-2 ${i % 7 >= 5 ? 'bg-slate-800' : 'bg-slate-900'}`}>
              <span className={`grid h-6 w-7 place-items-center rounded-full text-[13px] font-semibold sm:text-sm ${date === today ? 'bg-emerald-300 text-slate-950' : ''}`}>{Number(date.slice(-2))}</span>
              {roster.slice(0, 3).map(s => (
                <span key={s.id} className="w-full truncate rounded px-0.5 text-left text-xs font-semibold leading-5 text-slate-950 sm:px-2 sm:py-1 sm:text-sm"
                  style={{ backgroundColor: `color-mix(in srgb, ${s.color} 48%, white)` }}>
                  {s.name}
                  <span className="hidden truncate text-xs font-medium lg:block">{s.startTime && s.startTime + ' – ' + s.endTime}</span>
                </span>
              ))}
              {roster.length > 3 && <span className="text-xs text-emerald-300">+{roster.length - 3}</span>}
            </button>
          );
        })}
      </div>
      <div className="mt-3 space-y-1 text-xs text-slate-400">
        {!entries.length && <p>No published shifts for this month.</p>}
        <p>One year of history · Overnight shifts count toward their start date.</p>
        {entries.some(s => s.legacy) && <p>Older shifts without snapshots use current template details when available.</p>}
      </div>
      <dialog ref={sheet} aria-labelledby="personal-date" onClose={() => setSelected('')}
        onClick={event => { if (event.target === sheet.current) sheet.current.close(); }}
        className="mx-auto mt-auto max-h-[85dvh] w-full max-w-md rounded-t-2xl bg-slate-900 text-white backdrop:bg-black/60 sm:my-auto sm:rounded-2xl">
        <div className="p-5">
          <div className="flex items-center justify-between gap-2">
            <h2 id="personal-date" className="text-lg font-semibold">{selected && label(selected, { dateStyle: 'full' })}</h2>
            <button aria-label="Close" className="duty-control duty-icon" onClick={() => sheet.current?.close()}><X size={18} /></button>
          </div>
          {!details.length && <p className="pt-4 text-slate-400">No published shifts.</p>}
          {details.map(s => (
            <article key={s.id} className="mt-4 space-y-1 border-l-4 pl-3 [overflow-wrap:anywhere]" style={{ borderColor: s.color }}>
              <h3 className="font-semibold">{s.name}</h3>
              <p>{s.minutes === null ? 'Time unavailable' : s.startTime + ' – ' + s.endTime + (s.endTime <= s.startTime ? ' (+1 day)' : '')}</p>
              {s.group && <p className="text-sm text-emerald-300">{s.group}</p>}
              {s.notes && <p className="whitespace-pre-wrap text-sm text-slate-300">{s.notes}</p>}
              {s.legacy && <p className="text-xs text-slate-400">No publication snapshot · {s.minutes === null ? 'Missing details' : 'Current template'}</p>}
            </article>
          ))}
        </div>
      </dialog>
    </section>
  );
}
