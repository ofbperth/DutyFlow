import React, { useState } from 'react';
import { Check, MoreVertical } from 'lucide-react';
import { FourWeekCalendarViewProps, ShiftAssignment } from '../types';

const dayLabel = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Date(date + 'T00:00:00').toLocaleDateString('en-GB', options);

export default function FourWeekCalendarView({
  dates, assignments, currentUserId, onSelectDate, selectedDate, onDropShift,
  copiedRosterDate, selectedDates = [], onToggleSelectDate, onContextMenuDate, holidays = []
}: FourWeekCalendarViewProps) {
  const [dragOverDate, setDragOverDate] = useState<string | null>(null);
  const [highlightMine, setHighlightMine] = useState(false);
  const today = new Date();
  const byDate = new Map<string, ShiftAssignment[]>();
  const isMine = (assignment: ShiftAssignment) =>
    Boolean(assignment.isCurrentUser || assignment.userId === currentUserId);

  for (const assignment of assignments) {
    const day = byDate.get(assignment.date);
    if (day) day.push(assignment);
    else byDate.set(assignment.date, [assignment]);
  }

  const handleCellClick = (dateStr: string, e: React.MouseEvent) => {
    // If Shift or Ctrl/Cmd key is pressed or onToggleSelectDate is supplied and we're in multi-select mode
    if ((e.shiftKey || e.ctrlKey || e.metaKey) && onToggleSelectDate) {
      onToggleSelectDate(dateStr);
    } else {
      onSelectDate(dateStr);
    }
  };

  const handleDragOverCell = (dateStr: string, e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    if (dragOverDate !== dateStr) {
      setDragOverDate(dateStr);
    }
  };

  const handleDragLeaveCell = (dateStr: string, e: React.DragEvent) => {
    e.preventDefault();
    if (dragOverDate === dateStr) {
      setDragOverDate(null);
    }
  };

  const handleDropOnCell = (dateStr: string, e: React.DragEvent) => {
    e.preventDefault();
    setDragOverDate(null);
    const shiftTypeId = e.dataTransfer.getData('text/plain') || e.dataTransfer.getData('shiftTypeId');
    if (shiftTypeId && onDropShift) {
      onDropShift(shiftTypeId, dateStr);
    }
  };

  return (
    <section aria-label="Calendar" className="min-w-0 space-y-3" id="four-week-calendar-view">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">
          {dates.length > 0 && [dates[0], dates[dates.length - 1]].map(date =>
            dayLabel(date, { day: 'numeric', month: 'short', year: 'numeric' })
          ).join(' – ')}
        </h2>
        <label className="duty-control flex cursor-pointer items-center gap-2">
          <input type="checkbox" className="size-4 accent-amber-400" checked={highlightMine}
            onChange={event => setHighlightMine(event.target.checked)} />
          Highlight only my shifts
        </label>
      </div>
      {copiedRosterDate && <p className="text-sm text-amber-200" role="status">Roster copied · {copiedRosterDate}</p>}
      <div className="overflow-x-auto rounded-xl border border-slate-700">
        <div className="grid min-w-[980px] grid-cols-7 gap-px bg-slate-700" id="calendar-28-day-grid">
          {dates.slice(0, 7).map(date => (
            <span key={date} className="bg-slate-800 py-2 text-center text-sm text-slate-300">
              {dayLabel(date, { weekday: 'short' })}
            </span>
          ))}
          {dates.map(date => {
            const day = byDate.get(date) ?? [];
            const sorted = [...day].sort((a, b) =>
              Number(isMine(b)) - Number(isMine(a)) ||
              (a.startTime ?? '').localeCompare(b.startTime ?? '') ||
              a.shiftTypeName.localeCompare(b.shiftTypeName) ||
              a.userName.localeCompare(b.userName)
            );
            // Reserve space for personal shifts and show distinct shifts before extra staff.
            const visible = new Set(sorted.filter(isMine));
            const types = new Set([...visible].map(item => item.shiftTypeId));
            for (const item of sorted) {
              if (visible.size >= 3) break;
              if (!types.has(item.shiftTypeId)) {
                visible.add(item);
                types.add(item.shiftTypeId);
              }
            }
            for (const item of sorted) {
              if (visible.size >= 3) break;
              visible.add(item);
            }
            const preview = [...visible]
              .sort((a, b) => (a.startTime ?? '').localeCompare(b.startTime ?? ''));
            const hiddenCount = day.length - preview.length;
            const isToday = new Date(date + 'T00:00:00').toDateString() === today.toDateString();
            const holiday = holidays.find(item => item.date === date);
            const isBatchSelected = selectedDates.includes(date);
            const isWeekend = [0, 6].includes(new Date(date + 'T00:00:00').getDay());
            return (
              <article
                key={date}
                data-date={date}
                className={`relative min-h-36 min-w-0 p-1.5 hover:bg-slate-800 focus-within:z-10 ${
                  dragOverDate === date || selectedDate === date || isBatchSelected
                    ? 'bg-emerald-950 ring-2 ring-inset ring-emerald-400'
                    : holiday || isWeekend ? 'bg-slate-800/90' : 'bg-slate-900'
                }`}
                onDragOver={onDropShift ? event => handleDragOverCell(date, event) : undefined}
                onDragLeave={onDropShift ? event => handleDragLeaveCell(date, event) : undefined}
                onDrop={onDropShift ? event => handleDropOnCell(date, event) : undefined}
                onContextMenu={onContextMenuDate ? event => {
                  event.preventDefault();
                  onContextMenuDate(date, event);
                } : undefined}
              >
                <button
                  type="button"
                  className="absolute inset-0 w-full cursor-pointer focus-visible:outline-offset-[-2px]"
                  aria-label={`View roster for ${dayLabel(date, { dateStyle: 'full' })}, ${day.length} shifts${isBatchSelected ? ', selected for batch' : ''}`}
                  onClick={event => handleCellClick(date, event)}
                />
                <div className="pointer-events-none relative flex items-center justify-between gap-2">
                  <span aria-current={isToday ? 'date' : undefined}
                    className={`grid size-7 place-items-center rounded-full text-sm font-semibold ${isToday ? 'bg-emerald-300 text-slate-950' : 'text-slate-100'}`}>
                    {dayLabel(date, { day: 'numeric' })}
                  </span>
                  {isBatchSelected && <Check size={14} aria-hidden="true" />}
                  {onContextMenuDate && (
                    <button type="button" aria-label={`Actions for ${date}`} className="pointer-events-auto grid size-8 place-items-center rounded-md text-slate-400 hover:bg-slate-700" onClick={event => onContextMenuDate(date, event)}>
                      <MoreVertical size={16} />
                    </button>
                  )}
                </div>
                <div className="pointer-events-none relative mt-1 space-y-1">
                  {holiday && <p className="text-xs text-amber-200 [overflow-wrap:anywhere]">{holiday.name}</p>}
                  {preview.map(assignment => {
                    const mine = isMine(assignment);
                    const color = mine ? '#fbbf24' : highlightMine ? null : assignment.color;
                    return (
                      <div key={assignment.id}
                        className={`flex items-center gap-1 rounded border-l-[3px] px-1.5 py-0.5 text-sm leading-5 ${
                          mine ? 'bg-amber-400/15 font-semibold text-amber-200' :
                          highlightMine ? 'text-slate-300' : 'text-slate-100'
                        }`}
                        style={{
                          borderColor: color || 'transparent',
                          backgroundColor: !mine && color ? `color-mix(in srgb, ${color} 20%, transparent)` : undefined
                        }}>
                        <span className="max-w-[45%] truncate font-medium">{assignment.shiftTypeName}</span>
                        <span className="truncate">{mine ? 'You' : assignment.userName}</span>
                        {assignment.status === 'draft' && <span className="ml-auto text-xs">Draft</span>}
                      </div>
                    );
                  })}
                  {!day.length && <p className="text-xs text-slate-400">No shifts</p>}
                  {hiddenCount > 0 && <p className="text-xs font-semibold text-emerald-300">View {hiddenCount} more</p>}
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}
