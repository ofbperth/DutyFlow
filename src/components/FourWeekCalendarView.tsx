import React, { useState } from 'react';
import { Check, MoreVertical } from 'lucide-react';
import { FourWeekCalendarViewProps, ShiftAssignment } from '../types';

const dayLabel = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Date(date + 'T00:00:00').toLocaleDateString('en-GB', options);

export default function FourWeekCalendarView({
  dates, assignments, currentUserId, onSelectDate, selectedDate, onDropShift, rotationGroup, selfScheduling,
  copiedRosterDate, selectedDates = [], onToggleSelectDate, onContextMenuDate, holidays = []
}: FourWeekCalendarViewProps) {
  const [dragOverDate, setDragOverDate] = useState<string | null>(null);
  const [highlightMine, setHighlightMine] = useState(false);
  const today = new Date();
  const byDate = new Map<string, ShiftAssignment[]>();
  const legend = new Map<string, string>();
  const isMine = (assignment: ShiftAssignment) =>
    Boolean(assignment.isCurrentUser || assignment.userId === currentUserId);

  for (const assignment of assignments) {
    if (dates.includes(assignment.date)) legend.set(assignment.shiftTypeName, assignment.color);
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
    <section aria-label="Calendar" className="min-w-0 space-y-2 max-md:-mx-3 lg:space-y-3" id="four-week-calendar-view">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="hidden text-lg font-semibold lg:block">
          {dates.length > 0 && [dates[0], dates[dates.length - 1]].map(date =>
            dayLabel(date, { day: 'numeric', month: 'short', year: 'numeric' })
          ).join(' – ')}
        </h2>
        <h2 className="text-base font-semibold lg:hidden">
          {dates.length > 0 && new Intl.DateTimeFormat('en-GB', { month: 'short', year: 'numeric' })
            .formatRange(new Date(dates[0] + 'T00:00:00'), new Date(dates[dates.length - 1] + 'T00:00:00'))}
        </h2>
        {selfScheduling ? <span className="text-xs text-slate-300">Tap a date to add a shift</span> :
        <label className="flex min-h-10 cursor-pointer items-center gap-2 text-xs lg:text-sm">
          <input type="checkbox" className="h-5 w-9 cursor-pointer appearance-none rounded-full bg-slate-600 p-[3px] before:block before:size-3.5 before:rounded-full before:bg-white checked:bg-amber-300 checked:before:translate-x-4 checked:before:bg-slate-900" checked={highlightMine}
            onChange={event => setHighlightMine(event.target.checked)} />
          Highlight only my shifts
        </label>}
      </div>
      {copiedRosterDate && <p className="text-sm text-amber-200" role="status">Roster copied · {copiedRosterDate}</p>}
      <div className="lg:overflow-x-auto lg:rounded-xl lg:border lg:border-slate-700">
        <div className="grid grid-cols-7 gap-[3px] lg:min-w-[980px] lg:gap-px lg:bg-slate-700" id="calendar-28-day-grid">
          {dates.slice(0, 7).map(date => (
            <span key={date} className="pb-1 text-center text-xs text-slate-300 lg:bg-slate-800 lg:py-2 lg:text-sm">
              {dayLabel(date, { weekday: 'short' })}
            </span>
          ))}
          {dates.map((date, index) => {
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
            const weekLength = Math.min(7, dates.length - index);
            return (
              <article
                key={date}
                data-date={date}
                className={`relative min-h-28 min-w-0 pt-1 hover:bg-slate-800 focus-within:z-10 max-lg:rounded-md lg:min-h-36 lg:p-1.5 ${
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
                  aria-label={`View roster for ${dayLabel(date, { dateStyle: 'full' })}, ${day.length} shifts${isBatchSelected ? ', selected for batch' : ''}${sorted.some(isMine) ? ', includes your shifts' : ''}`}
                  onClick={event => handleCellClick(date, event)}
                />
                <div className="pointer-events-none relative flex items-center justify-center lg:justify-between lg:gap-2">
                  <span aria-current={isToday ? 'date' : undefined}
                    className={`grid h-5 w-7 place-items-center rounded-full text-[13px] font-semibold lg:h-7 lg:text-sm ${isToday ? 'bg-emerald-300 text-slate-950' : 'text-slate-100'}`}>
                    {dayLabel(date, { day: 'numeric' })}
                  </span>
                  {isBatchSelected && <Check size={14} aria-hidden="true" />}
                  {onContextMenuDate && (
                    <button type="button" aria-label={`Actions for ${date}`} className="pointer-events-auto hidden size-8 place-items-center rounded-md text-slate-400 hover:bg-slate-700 lg:grid" onClick={event => onContextMenuDate(date, event)}>
                      <MoreVertical size={16} />
                    </button>
                  )}
                </div>
                {rotationGroup && (
                  <div className="pointer-events-none relative mt-0.5 h-[17px] lg:hidden">
                    {index % 7 === 0 && (
                      <div className="absolute z-[1] truncate rounded px-1 text-[11px] font-semibold leading-[17px] text-white"
                        style={{
                          width: `calc(${weekLength * 100}% + ${(weekLength - 1) * 3}px)`,
                          backgroundColor: highlightMine ? '#354355' : `color-mix(in srgb, ${rotationGroup.color || '#8064db'} 60%, #101722)`
                        }}>
                        {rotationGroup.name}
                      </div>
                    )}
                  </div>
                )}
                <div className="pointer-events-none relative mt-0.5 space-y-0.5 lg:mt-1 lg:space-y-1">
                  {holiday && <p className="text-xs text-amber-200 [overflow-wrap:anywhere] max-lg:truncate">{holiday.name}</p>}
                  {preview.map(assignment => {
                    const mine = isMine(assignment);
                    const color = mine ? '#fbbf24' : highlightMine ? null : assignment.color;
                    return (
                      <React.Fragment key={assignment.id}>
                        <div className="truncate rounded bg-slate-700 px-0.5 text-[12px] font-medium leading-[17px] text-slate-300 max-[360px]:text-[11px] lg:hidden"
                          style={color ? { backgroundColor: mine ? '#ffcf67' : `color-mix(in srgb, ${color} 45%, white)`, color: '#101722' } : undefined}>
                          {assignment.status === 'draft' && '*'}
                          {mine ? assignment.shiftTypeName : assignment.userName}
                        </div>
                        <div
                          className={`hidden items-center gap-1 rounded border-l-[3px] px-1.5 py-0.5 text-sm leading-5 lg:flex ${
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
                      </React.Fragment>
                    );
                  })}
                  {!day.length && <p className="hidden text-xs text-slate-400 lg:block">No shifts</p>}
                  {hiddenCount > 0 && <p className="text-center text-xs font-semibold text-emerald-300 lg:text-left">
                    <span className="lg:hidden">+{hiddenCount}</span>
                    <span className="hidden lg:inline">View {hiddenCount} more</span>
                  </p>}
                </div>
              </article>
            );
          })}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-300 lg:hidden">
        {!highlightMine && [...legend].map(([name, color]) => (
          <span key={name} className="flex min-w-0 items-center gap-1 [overflow-wrap:anywhere]">
            <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: `color-mix(in srgb, ${color} 45%, white)` }} />
            {name}
          </span>
        ))}
        <span className="flex items-center gap-1"><span className="size-2 rounded-full bg-[#ffcf67]" />My shifts</span>
        {assignments.some(item => item.status === 'draft') && <span>* Draft</span>}
        {!selfScheduling && <span className="ml-auto text-slate-400">Tap a day for details</span>}
      </div>
    </section>
  );
}
