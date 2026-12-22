import { canSchedule } from '../rosterPermissions';
import { useMatrixWindow } from './MatrixControls';
import React, { useState } from 'react';
import {
  Calendar,
  Layers,
  Sparkles,
  ChevronLeft,
  ChevronRight,
  Plus,
  Trash2,
  FileDown,
  Users,
  Check,
  AlertTriangle,
  Info,
  ExternalLink,
  RefreshCw,
  BarChart3,
  FileText,
  Filter
} from 'lucide-react';
import { User, Shift, ShiftTemplate, Availability, Holiday, SchedulePeriod, DoctorGroup, GroupRotationAssignment, CROSS_GROUP_RULES, getAllowedTargetGroupIdsForHomeGroup, ViewMode, ShiftAssignment } from '../types';
import FourWeekCalendarView from './FourWeekCalendarView';
import BatchAssignModal from './BatchAssignModal';
import DayInspectorPanel from './DayInspectorPanel';
import AssignShiftModal from './AssignShiftModal';
import { exportScheduleToPDF } from '../utils/pdfExport';
import { publishDraft, saveShift, deleteShift, checkDoubleShift, saveDoctorGroup, deleteDoctorGroup, updateUserGroupAssignment } from '../firebase';

interface SchedulerDashboardProps {
  currentUser: User;
  users: User[];
  templates: ShiftTemplate[];
  shifts: Shift[];
  availabilities: Availability[];
  holidays: Holiday[];
  schedulePeriod: SchedulePeriod | null;
  groups: DoctorGroup[];
  rotationAssignments: GroupRotationAssignment[];
  onRefresh: () => Promise<void>;
}

export default function SchedulerDashboard({
  currentUser,
  users,
  templates,
  shifts,
  availabilities,
  holidays,
  schedulePeriod,
  groups,
  rotationAssignments,
  onRefresh
}: SchedulerDashboardProps) {

  const [currentDate, setCurrentDate] = useState<Date>(new Date(2026, 6, 1)); // Default to July 2026
  
  // Modal states for Rotations & Shift Assignments
  const [assignModalData, setAssignModalData] = useState<{ isOpen: boolean; selectedDate: string; shiftTypeId: string } | null>(null);

  // Modal State for Click-to-Assign
  const [assigningCell, setAssigningCell] = useState<{ userId: string; dateStr: string } | null>(null);
  const [activeShiftMenu, setActiveShiftMenu] = useState<Shift | null>(null);
  const [activeShiftNotes, setActiveShiftNotes] = useState<string>('');

  // Status message
  const [statusMsg, setStatusMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Dragging states
  const [draggedTemplateId, setDraggedTemplateId] = useState<string | null>(null);

  // Loading states for actions & buttons
  const [isPublishing, setIsPublishing] = useState(false);
  const [isExportingPDF, setIsExportingPDF] = useState(false);
  const [exportGroupId, setExportGroupId] = useState('');
  const isAdmin = currentUser.role === 'admin';
  const selectedExportGroup = groups.find(group => group.id === exportGroupId);
  const [isAssigningShiftKey, setIsAssigningShiftKey] = useState<string | null>(null); // format: `${userId}_${dateStr}`
  const [isRemovingShiftId, setIsRemovingShiftId] = useState<string | null>(null);

  // Confirmation/Warning States to avoid iframe window.confirm blocking
  const [showRemoveConfirm, setShowRemoveConfirm] = useState(false);
  const [conflictCell, setConflictCell] = useState<{ userId: string; dateStr: string; templateId: string } | null>(null);
  const [showPublishConfirm, setShowPublishConfirm] = useState(false);
  const [draftCountToPublish, setDraftCountToPublish] = useState(0);

  // Inline assignment state
  const [addingToGroupId, setAddingToGroupId] = useState<string | null>(null);

  // Filter state
  const [showOnlyInvolved, setShowOnlyInvolved] = useState(true);

  // 4-Week Calendar View state
  const [viewMode, setViewMode] = useState<ViewMode>('calendar');
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  // Adaptive Controls State
  const [copiedRosterDate, setCopiedRosterDate] = useState<string | null>(null);
  const [selectedDates, setSelectedDates] = useState<string[]>([]);
  const [showBatchModal, setShowBatchModal] = useState<boolean>(false);

  React.useEffect(() => {
    if (assigningCell || activeShiftMenu || conflictCell || showPublishConfirm || assignModalData) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = 'unset';
    }
    return () => { document.body.style.overflow = 'unset'; };
  }, [assigningCell, activeShiftMenu, conflictCell, showPublishConfirm, assignModalData]);


  const handleOpenShiftMenu = (shift: Shift | null) => {
    setActiveShiftMenu(shift);
    setActiveShiftNotes(shift?.notes || '');
    setShowRemoveConfirm(false);
  };

  const handleSaveNote = async () => {
    if (!activeShiftMenu) return;
    if (!canManageShift(activeShiftMenu)) {
      triggerStatus('This shift is outside your scheduling permissions.', 'error');
      return;
    }
    try {
      const updatedShift = { ...activeShiftMenu, notes: activeShiftNotes };
      await saveShift(updatedShift);
      await onRefresh();
      triggerStatus('Shift note saved.');
      setActiveShiftMenu(updatedShift);
    } catch (err: any) {
      triggerStatus(err.message || 'Failed to save note', 'error');
    }
  };

  const triggerStatus = (text: string, type: 'success' | 'error' = 'success') => {
    setStatusMsg({ type, text });
    setTimeout(() => setStatusMsg(null), 4000);
  };

  // Date Calculation Helpers
  const parseLocalDate = (dateStr: string) => {
    const [y, m, d] = dateStr.split('-').map(Number);
    return new Date(y, m - 1, d);
  };

  const formatDateLocal = (date: Date) => {
    const yyyy = date.getFullYear();
    const mm = String(date.getMonth() + 1).padStart(2, '0');
    const dd = String(date.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  };

  const getDatesInRange = (startStr: string, endStr: string) => {
    const dates: string[] = [];
    const start = parseLocalDate(startStr);
    const end = parseLocalDate(endStr);
    
    let current = new Date(start.getTime());
    while (current <= end) {
      dates.push(formatDateLocal(current));
      current.setDate(current.getDate() + 1);
    }
    return dates;
  };

  const activePeriod = schedulePeriod || {
    id: 'current',
    title: 'July 2026 Rotation Cycle',
    startDate: '2026-07-01',
    endDate: '2026-07-14'
  };

  const datesArray = getDatesInRange(activePeriod.startDate, activePeriod.endDate);
  const matrix = useMatrixWindow(datesArray);




  // HTML5 Drag & Drop handlers
  const handleDragStartTemplate = (templateId: string, e?: React.DragEvent) => {
    setDraggedTemplateId(templateId);
    if (e && e.dataTransfer) {
      e.dataTransfer.setData('text/plain', templateId);
      e.dataTransfer.setData('shiftTypeId', templateId);
    }
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
  };

  const handleDrop = async (userId: string, dateStr: string) => {
    if (!draggedTemplateId) return;
    await assignShift(userId, dateStr, draggedTemplateId);
    setDraggedTemplateId(null);
  };

  // Calendar Cell Drag & Drop Shift Handler
  const handleCalendarDropShift = async (templateId: string, dateStr: string) => {
    if (!templateId || templateId.trim() === '') {
      triggerStatus('Invalid shift template dropped.', 'error');
      return;
    }
    setAssignModalData({
      isOpen: true,
      selectedDate: dateStr,
      shiftTypeId: templateId
    });
  };

  // Multi-Select Date Selection Toggle
  const handleToggleSelectDate = (dateStr: string) => {
    setSelectedDates(prev =>
      prev.includes(dateStr) ? prev.filter(d => d !== dateStr) : [...prev, dateStr]
    );
  };

  // Multi-Select Batch Assignment Execution
  const handleBatchAssignShifts = async (dates: string[], templateId: string, userId?: string) => {
    if (!dates || dates.length === 0) return;
    const temp = templates.find(t => t.id === templateId);
    const targetUser = userId || currentUser.id;
    if (!temp || !canManageAssignment(targetUser, temp)) {
      triggerStatus('Choose a permitted staff and shift combination for your rotation.', 'error');
      return;
    }

    try {
      const promises = dates.map(d => {
        const newShift: Shift = {
          id: `batch-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
          userId: targetUser,
          date: d,
          templateId,
          status: 'draft',
          assignedBy: currentUser.id,
          targetGroupId: temp?.groupId || 'group-universal'
        };
        return saveShift(newShift);
      });

      await Promise.all(promises);
      await onRefresh();
      setSelectedDates([]);
      triggerStatus(`Successfully assigned ${temp?.name || 'shift'} to ${dates.length} dates.`);
    } catch (err: any) {
      triggerStatus(err.message || 'Failed to execute batch assign', 'error');
    }
  };

  // Copy Day Roster
  const handleCopyDayRoster = (sourceDate: string) => {
    const dayShifts = shifts.filter(s => s.date === sourceDate);
    setCopiedRosterDate(sourceDate);
    triggerStatus(`Copied day roster from ${sourceDate} (${dayShifts.length} shifts).`);
  };

  // Paste Day Roster
  const handlePasteDayRoster = async (targetDate: string) => {
    if (!copiedRosterDate) {
      triggerStatus('No copied roster available to paste.', 'error');
      return;
    }
    if (targetDate === copiedRosterDate) {
      triggerStatus('Cannot paste day roster onto the same source date.', 'error');
      return;
    }

    const sourceShifts = shifts.filter(s => s.date === copiedRosterDate && canManageShift(s));
    if (sourceShifts.length === 0) {
      triggerStatus('No shifts from your group are available to paste.', 'error');
      return;
    }
    try {
      const promises = sourceShifts.map(s => {
        const newShift: Shift = {
          id: `pasted-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
          userId: s.userId,
          date: targetDate,
          templateId: s.templateId,
          status: 'draft',
          assignedBy: currentUser.id,
          ...(s.notes !== undefined && { notes: s.notes }),
          ...(s.targetGroupId !== undefined && { targetGroupId: s.targetGroupId })
        };
        return saveShift(newShift);
      });

      await Promise.all(promises);
      await onRefresh();
      triggerStatus(`Pasted roster onto ${targetDate} (${sourceShifts.length} shifts).`);
    } catch (err: any) {
      triggerStatus(err.message || 'Failed to paste day roster', 'error');
    }
  };

  // Clear Day Roster
  const handleClearDayRoster = async (dateStr: string) => {
    const targetShifts = shifts.filter(s => s.date === dateStr && canManageShift(s));
    if (targetShifts.length === 0) {
      triggerStatus(`No shifts to clear on ${dateStr}.`);
      return;
    }

    try {
      const promises = targetShifts.map(s => deleteShift(s.id));
      await Promise.all(promises);
      await onRefresh();
      triggerStatus(`Cleared all ${targetShifts.length} shift(s) on ${dateStr}.`);
    } catch (err: any) {
      triggerStatus(err.message || 'Failed to clear day roster', 'error');
    }
  };

  // Core Shift Assignment Logic
  const assignShift = async (userId: string, dateStr: string, templateId: string, force = false) => {
    const selectedTemplate = templates.find(t => t.id === templateId);
    if (!selectedTemplate || !canManageAssignment(userId, selectedTemplate)) {
      triggerStatus('Choose a permitted staff and shift combination for your rotation.', 'error');
      return;
    }

    // Check Double Shift
    if (checkDoubleShift(shifts, userId, dateStr, templateId, templates)) {
      const u = users.find(u => u.id === userId);
      triggerStatus(`Double shift is prohibited in this hospital. Dr. ${u?.name} is already assigned to a shift on ${dateStr}.`, 'error');
      return;
    }

    // Check availability conflicts
    const avail = availabilities.find(a => a.userId === userId && a.date === dateStr);
    if (avail && avail.status === 'unavailable' && !force) {
      setConflictCell({ userId, dateStr, templateId });
      return;
    }

    setIsAssigningShiftKey(`${userId}_${dateStr}`);
    try {
      const temp = selectedTemplate;
      const shiftId = `shift-${Date.now()}`;
      const newShift: Shift = {
        id: shiftId,
        userId,
        date: dateStr,
        templateId,
        status: 'draft', // Created as Draft by default
        assignedBy: currentUser.id,
        targetGroupId: temp?.groupId || 'group-universal'
      };

      await saveShift(newShift);
      await onRefresh();
      triggerStatus('Shift assigned to draft successfully.');
    } catch (err: any) {
      triggerStatus(err.message || 'Failed to assign shift', 'error');
    } finally {
      setIsAssigningShiftKey(null);
    }
  };

  // Remove shift
  const handleRemoveShift = async (shift: Shift) => {
    if (!canManageShift(shift)) {
      triggerStatus('This shift is outside your scheduling permissions.', 'error');
      return;
    }
    setIsRemovingShiftId(shift.id);
    try {
      await deleteShift(shift.id);
      handleOpenShiftMenu(null);
      await onRefresh();
      triggerStatus('Shift assignment removed.');
    } catch (err: any) {
      triggerStatus(err.message || 'Failed to remove shift', 'error');
    } finally {
      setIsRemovingShiftId(null);
    }
  };

  // Publish Schedule Trigger
  const handlePublishAll = () => {
    const draftShifts = shifts.filter(
      s => s.status === 'draft' &&
           s.date >= activePeriod.startDate &&
           s.date <= activePeriod.endDate &&
           canManageShift(s)
    );

    if (draftShifts.length === 0) {
      triggerStatus('No draft shifts found to publish for this rotation.', 'error');
      return;
    }

    setDraftCountToPublish(draftShifts.length);
    setShowPublishConfirm(true);
  };

  // Actual Publishing workflow run inside non-blocking modal confirmation
  const executePublishAll = async () => {
    const draftShifts = shifts.filter(
      s => s.status === 'draft' &&
           s.date >= activePeriod.startDate &&
           s.date <= activePeriod.endDate &&
           canManageShift(s)
    );


    if (draftShifts.length === 0) return;

    setIsPublishing(true);
    try {
      const results = await Promise.allSettled(draftShifts.map(publishDraft));

      await onRefresh();
      const failed = results.filter(result => result.status === 'rejected');
      if (failed.length) {
        triggerStatus(`${failed.length} shifts failed to publish. ${failed[0].reason?.message || 'Check the remaining drafts.'}`, 'error');
        return;
      }
      triggerStatus(`Successfully published ${draftShifts.length} shifts!`);
    } catch (err: any) {
      triggerStatus(err.message || 'Failed to publish shifts', 'error');
    } finally {
      setIsPublishing(false);
    }
  };

  // Export to PDF
  const handleExportPDF = () => {
    if (isAdmin && !selectedExportGroup) return;
    setIsExportingPDF(true);
    try {
      exportScheduleToPDF({
        currentUser,
        users,
        templates,
        shifts,
        groups,
        rotationAssignments,
        schedulePeriod: activePeriod,
        datesArray,
        exportGroupId: isAdmin ? selectedExportGroup?.id : undefined
      });
      triggerStatus('PDF exported successfully!');
    } catch (err: any) {
      console.error('PDF Export Error:', err);
      triggerStatus(err.message || 'Failed to generate PDF document.', 'error');
    } finally {
      setIsExportingPDF(false);
    }
  };


  // Group data
  const unassignedUsers = users.filter(u => {
    const assignment = rotationAssignments.find(a => a.userId === u.id);
    if (!assignment) return true;
    if (assignment.groupId === '' || assignment.groupId === 'unassigned') return true;
    const groupExists = groups.some(g => g.id === assignment.groupId);
    return !groupExists;
  });

  const groupsWithUsers = groups.map(g => {
    const homeUsers = users.filter(u => {
      const assignment = rotationAssignments.find(a => a.userId === u.id);
      return assignment && assignment.groupId === g.id;
    });

    const allowedHomeGroupsForTarget = CROSS_GROUP_RULES[g.id] || [];
    const outerUsers = users.filter(u => {
      const assignment = rotationAssignments.find(a => a.userId === u.id);
      const homeGroupId = assignment?.groupId;
      if (!homeGroupId || homeGroupId === g.id) return false;
      if (!allowedHomeGroupsForTarget.includes(homeGroupId)) return false;

      return shifts.some(s => {
        if (s.userId !== u.id || !datesArray.includes(s.date)) return false;
        const targetId = s.targetGroupId || templates.find(t => t.id === s.templateId)?.groupId;
        return targetId === g.id;
      });
    });

    return {
      group: g,
      users: [...homeUsers, ...outerUsers]
    };
  });

  const myInvolvedGroupIds = new Set(
    rotationAssignments.filter(a => a.userId === currentUser.id).map(a => a.groupId)
  );

  const isUserUnassigned = unassignedUsers.some(u => u.id === currentUser.id);
  const shouldShowUnassigned = isAdmin && (!showOnlyInvolved || isUserUnassigned);

  const rotationByUser = new Map(rotationAssignments.map(a => [a.userId, a.groupId]));
  const myGroupId = rotationByUser.get(currentUser.id);
  const isGroupScopedScheduler = currentUser.role === 'scheduler';
  const canManageAssignment = (userId: string, template: ShiftTemplate) =>
    isAdmin || (isGroupScopedScheduler && canSchedule(myGroupId, rotationByUser.get(userId), template.groupId));
  const canManageShift = (shift: Shift) => {
    if (isAdmin) return true;
    const template = templates.find(t => t.id === shift.templateId);
    return !!template && (shift.targetGroupId ?? template.groupId) === template.groupId &&
      canManageAssignment(shift.userId, template);
  };
  const schedulableUsers = isGroupScopedScheduler
    ? users.filter(user => canSchedule(myGroupId, rotationByUser.get(user.id), myGroupId))
    : users;
  const displayedGroupsWithUsers = isGroupScopedScheduler
    ? groups.filter(g => g.id === myGroupId).map(group => ({ group, users: schedulableUsers }))
    : groupsWithUsers.filter(g => !showOnlyInvolved || myInvolvedGroupIds.has(g.group.id));

  let filteredDoctors: User[] = [];
  if (isGroupScopedScheduler) {
    filteredDoctors = schedulableUsers;
  } else if (myGroupId) {
    const homeUsers = users.filter(u => {
      const assignment = rotationAssignments.find(a => a.userId === u.id);
      return assignment && assignment.groupId === myGroupId;
    });

    const allowedHomeGroupsForTarget = CROSS_GROUP_RULES[myGroupId] || [];
    const outerUsers = users.filter(u => {
      const assignment = rotationAssignments.find(a => a.userId === u.id);
      const homeGroupId = assignment?.groupId;
      if (!homeGroupId || homeGroupId === myGroupId) return false;
      if (!allowedHomeGroupsForTarget.includes(homeGroupId)) return false;

      return shifts.some(s => {
        if (s.userId !== u.id || !datesArray.includes(s.date)) return false;
        const targetId = s.targetGroupId || templates.find(t => t.id === s.templateId)?.groupId;
        return targetId === myGroupId;
      });
    });

    const combined = [...homeUsers, ...outerUsers];
    filteredDoctors = combined.filter((u, index, self) => self.findIndex(x => x.id === u.id) === index);
  } else {
    const groupDoctors = displayedGroupsWithUsers.flatMap(g => g.users);
    const uniqueGroupDoctors = groupDoctors.filter((u, index, self) => self.findIndex(x => x.id === u.id) === index);
    filteredDoctors = uniqueGroupDoctors.length > 0 ? uniqueGroupDoctors : users;
  }

  const filteredTemplates = templates.filter(t => {
    if (!myGroupId) return !isGroupScopedScheduler;
    if (isGroupScopedScheduler) return canSchedule(myGroupId, myGroupId, t.groupId);
    const allowedGroupIds = getAllowedTargetGroupIdsForHomeGroup(myGroupId, groups);

    const isAllowedForGroup =
      !!t.isPooled ||
      allowedGroupIds.includes(t.groupId);
    
    const hasAssignedShift = shifts.some(
      s => s.templateId === t.id && datesArray.includes(s.date) && filteredDoctors.some(d => d.id === s.userId)
    );

    return isAllowedForGroup || hasAssignedShift;
  });


  const renderUserRow = (u: User, currentGroup?: DoctorGroup) => {
    const isCurrentUser = u.id === currentUser.id;
    const userShifts = shifts.filter(s => s.userId === u.id && datesArray.includes(s.date));
    const userAssignment = rotationAssignments.find(a => a.userId === u.id);
    const userHomeGroup = groups.find(g => g.id === userAssignment?.groupId);
    const isOuterDoctor = userHomeGroup && currentGroup && userHomeGroup.id !== currentGroup.id;
    const shiftTypeCounts: Record<string, number> = {};

    userShifts.forEach(s => {
      const t = templates.find(t => t.id === s.templateId);
      if (t) {
        const name = `${t.name} (${t.startTime}-${t.endTime})`;
        shiftTypeCounts[name] = (shiftTypeCounts[name] || 0) + 1;
      }
    });
    const totalShiftsCount = userShifts.length;
    const shiftTypeBreakdownTooltip = Object.entries(shiftTypeCounts)
      .map(([name, count]) => `${name}: ${count}`)
      .join('\n');

    return (
    <tr key={`${currentGroup?.id || 'unassigned'}-${u.id}`} className={`hover:bg-white/5 ${isCurrentUser ? 'bg-amber-500/5' : ''}`}>
      <th scope="row" className="duty-matrix-staff p-3 sticky left-0 bg-slate-900 border-r border-white/10 font-medium text-slate-300 z-10">
        <div className="text-sm font-semibold text-slate-100 flex items-center flex-wrap gap-1 [overflow-wrap:anywhere]">
          <span>{u.name}</span>
          {isCurrentUser && (
            <span className="text-[9px] font-bold bg-amber-500/20 text-amber-400 border border-amber-500/30 px-1 rounded uppercase tracking-wider">(YOU)</span>
          )}
          {isOuterDoctor && (
            <span className="text-[9px] font-bold bg-purple-500/20 text-purple-300 border border-purple-500/30 px-1.5 py-0.5 rounded" title={`Staff home group is ${userHomeGroup.name}`}>
              จาก {userHomeGroup.name}
            </span>
          )}
        </div>
        <div className="text-[9px] font-mono mt-0.5 flex items-center gap-1 text-slate-400 uppercase tracking-widest">
          {u.isVirtual ? (
            <span className="text-amber-400 font-semibold bg-amber-500/10 border border-amber-500/20 px-1 rounded">VIRTUAL</span>
          ) : (
            <span className="text-blue-400 font-semibold bg-blue-500/10 border border-blue-500/20 px-1 rounded">ACTIVE</span>
          )}
        </div>
        <div className="mt-1 flex flex-wrap gap-1" title={shiftTypeBreakdownTooltip}>
          <span className="text-[9px] font-mono font-semibold bg-purple-500/10 text-purple-400 border border-purple-500/20 px-1 rounded">Total: {totalShiftsCount}</span>
          <span className="text-[9px] font-mono font-semibold bg-slate-500/10 text-slate-300 border border-slate-500/20 px-1 rounded cursor-help">Details</span>
        </div>
      </th>

      {matrix.visibleDates.map(dateStr => {
        const shift = shifts.find(s => s.userId === u.id && s.date === dateStr);
        const avail = availabilities.find(a => a.userId === u.id && a.date === dateStr);
        let cellBorder = 'border-r border-white/5';
        let availTooltip = '';
        if (avail) {
          if (avail.status === 'unavailable') {
            cellBorder = 'border-r border-rose-500/20 bg-rose-500/10';
            availTooltip = `Unavailable${avail.notes ? `: ${avail.notes}` : ''}`;
          } else if (avail.status === 'preferred') {
            cellBorder = 'border-r border-blue-500/20 bg-blue-500/10';
            availTooltip = `Preferred Shift${avail.notes ? `: ${avail.notes}` : ''}`;
          }
        }
        const isAssigningThisCell = isAssigningShiftKey === `${u.id}_${dateStr}`;
        const isRemovingThisShift = shift && isRemovingShiftId === shift.id;
        return (
          <td
            key={dateStr}
            data-highlighted={matrix.highlightedDate === dateStr}
            onDragOver={handleDragOver}
            onDrop={() => handleDrop(u.id, dateStr)}
            className={`p-1.5 text-center relative ${cellBorder}`}
            style={{ height: '54px' }}
            title={availTooltip || undefined}
          >
            {avail && avail.status === 'preferred' && (
              <div className="absolute top-1 right-1 text-blue-400 z-20 pointer-events-none" title={availTooltip}>
                <Sparkles className="h-3 w-3 fill-blue-400/40" />
              </div>
            )}
            {isAssigningThisCell || isRemovingThisShift ? (
              <div className="w-full h-full flex items-center justify-center">
                <RefreshCw className="h-4 w-4 animate-spin text-blue-400" />
              </div>
            ) : shift ? (
              (() => {
                const temp = templates.find(t => t.id === shift.templateId);
                const targetGroupId = shift.targetGroupId || temp?.groupId;
                const targetGroup = groups.find(g => g.id === targetGroupId);
                const isCrossGroupShift = targetGroupId && targetGroupId !== 'group-universal' && targetGroupId !== 'group-pooled' && userHomeGroup && targetGroupId !== userHomeGroup.id;
                return (
                  <button type="button"
                    onClick={() => canManageShift(shift) ? handleOpenShiftMenu(shift) : setSelectedDate(dateStr)}
                    aria-label={`${u.name}, ${temp?.name || 'Shift'}, ${dateStr}`}
                    className="duty-shift-card group relative rounded-lg p-2 text-left transition-colors hover:brightness-110 hover:border-white/40 cursor-pointer shadow-sm border flex flex-col justify-between"
                    style={{ backgroundColor: (temp?.color || '#333') + '20', borderColor: temp?.color || '#555', color: '#fff' }}
                    title={`${temp?.name || 'Shift'} (${temp?.startTime} - ${temp?.endTime}) - Group: ${targetGroup?.name || 'General'}`}
                  >
                    <div className="font-semibold flex items-center justify-between gap-1 text-sm leading-snug">
                      <div className="flex items-center gap-1 min-w-0">
                        <span className="h-1.5 w-1.5 rounded-full shrink-0" style={{ backgroundColor: temp?.color }} />
                        <span className="[overflow-wrap:anywhere]">{temp?.name || 'Shift'}</span>
                      </div>
                      {shift.notes && <FileText className="h-3 w-3 opacity-80 shrink-0" />}
                    </div>
                    <div className="text-xs text-slate-200 mt-0.5 tabular-nums">
                      {temp?.startTime} - {temp?.endTime}
                    </div>
                    <div className="mt-1">
                      <span className={`inline-block px-1 py-0.25 rounded text-xs font-semibold border ${
                        shift.status === 'published' ? 'bg-blue-500/20 text-blue-300 border-blue-500/30' : 'bg-amber-500/20 text-amber-300 border-amber-500/30'
                      }`}>
                        {shift.status}
                      </span>
                    </div>
                    {isCrossGroupShift && targetGroup && (
                      <div className="mt-1 text-xs font-semibold px-1 py-0.5 rounded bg-purple-500/30 text-purple-200 border border-purple-400/40 inline-flex items-center gap-0.5 self-start">
                        <span>🏷️</span>
                        <span>{targetGroup.name}</span>
                      </div>
                    )}
                  </button>
                );
              })()
            ) : (
              <button
                onClick={() => setAssigningCell({ userId: u.id, dateStr })}
                className="w-full h-full min-h-10 text-slate-400 hover:text-white hover:bg-white/5 flex items-center justify-center rounded-lg text-xs"
                aria-label={`Assign shift to ${u.name} on ${dateStr}`}
              >
                <Plus className="h-4 w-4" />
              </button>
            )}
            {!shift && !isAssigningThisCell && avail && (
              <div className={`absolute top-1 right-1 h-1.5 w-1.5 rounded-full ${avail.status === 'unavailable' ? 'bg-rose-500' : 'bg-emerald-500'}`} title={`Staff preference: ${availTooltip}`} />
            )}
          </td>
        );
      })}
    </tr>
  );
  };

  return (
    <div className="space-y-6 font-sans max-w-7xl mx-auto px-2 md:px-0 py-4" id="scheduler-dashboard-root">
      {/* Alert Banner */}
      {statusMsg && (
        <div className={`p-4 rounded-xl border text-xs flex items-center gap-2 animate-fade-in ${
          statusMsg.type === 'success'
            ? 'bg-teal-500/10 border-teal-500/30 text-teal-400'
            : 'bg-rose-500/10 border-rose-500/30 text-rose-400'
        }`} id="scheduler-status-alert">
          {statusMsg.type === 'success' ? <Check className="h-4 w-4" /> : <AlertTriangle className="h-4 w-4" />}
          <span>{statusMsg.text}</span>
        </div>
      )}

      {/* Header */}
      <div className="flex items-center justify-between mb-2 px-2">
        <h1 className="text-xl font-extrabold text-white font-display">Rotation Schedules</h1>
      </div>

      {/* Controller bar */}
      <div className="glass border border-white/10 rounded-3xl p-5 shadow-lg flex flex-col md:flex-row md:items-center justify-between gap-4" id="scheduler-controls">
        <div className="flex flex-wrap items-center gap-4">
          {/* Custom Rotation Period selector */}
          <div>
            <label className="block text-[10px] font-mono text-emerald-400 uppercase tracking-widest mb-1 font-semibold">Active Rotation Period</label>
            <div className="flex flex-col bg-white/5 border border-emerald-500/20 rounded-xl px-4 py-1.5 min-w-[200px]">
              <span className="text-xs font-bold text-slate-100 font-display">
                {activePeriod.title}
              </span>
              <span className="text-[10px] text-slate-400 font-mono">
                {activePeriod.startDate} to {activePeriod.endDate}
              </span>
            </div>
          </div>

          {/* Toggle Involved Groups Button */}
          {isAdmin && <button
            type="button"
            onClick={() => setShowOnlyInvolved(!showOnlyInvolved)}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none ${
              showOnlyInvolved
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/50 shadow-lg shadow-emerald-500/10 hover:bg-emerald-500/30'
                : 'bg-white/5 text-slate-400 border border-white/10 hover:bg-white/10 hover:text-white'
            }`}
            id="toggle-involved-groups-btn"
          >
            <Filter className="h-3.5 w-3.5" />
            <span>My Involved Groups Only</span>
            {showOnlyInvolved && (
              <span className="bg-emerald-500/30 text-emerald-300 text-[10px] px-1.5 py-0.5 rounded-full font-mono font-bold">
                ✓ Active
              </span>
            )}
          </button>}
        </div>

        {/* Action Buttons & View Switcher */}
        <div className="flex flex-wrap items-center gap-2">
          {/* View Switcher Toggle Buttons */}
          <div className="flex items-center bg-white/5 border border-white/10 p-1 rounded-xl" id="scheduler-view-switcher">
            <button
              type="button"
              aria-pressed={viewMode === 'calendar'}
              onClick={() => setViewMode('calendar')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                viewMode === 'calendar'
                  ? 'bg-emerald-500 text-white shadow-lg shadow-emerald-500/20'
                  : 'text-slate-400 hover:text-white'
              }`}
              id="scheduler-calendar-mode-btn"
            >
              Calendar
            </button>
            <button
              type="button"
              aria-pressed={viewMode === 'matrix'}
              onClick={() => setViewMode('matrix')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                viewMode === 'matrix'
                  ? 'bg-emerald-500 text-white shadow-lg shadow-emerald-500/20'
                  : 'text-slate-400 hover:text-white'
              }`}
              id="scheduler-matrix-mode-btn"
            >
              Matrix
            </button>
          </div>

          {/* Prominent Upper Panel Batch Assign Trigger */}
          <button
            type="button"
            onClick={() => setShowBatchModal(true)}
            className="flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-extrabold text-xs border border-slate-600 cursor-pointer transition-colors focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none"
            id="upper-panel-batch-assign-btn"
          >
            <Layers className="h-4 w-4" />
            <span>Batch Assign</span>
          </button>

          {isAdmin && (
            <select
              aria-label="PDF export group"
              value={selectedExportGroup?.id ?? ''}
              onChange={event => setExportGroupId(event.target.value)}
              className="max-w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-200 focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none"
            >
              <option value="">Select group for PDF</option>
              {groups.map(group => <option key={group.id} value={group.id}>{group.name}</option>)}
            </select>
          )}
          <button
            disabled={isExportingPDF || (isAdmin && !selectedExportGroup)}
            onClick={handleExportPDF}
            className="flex items-center gap-1.5 bg-white/5 hover:bg-white/10 text-slate-200 hover:text-white border border-white/10 px-4 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none"
            id="export-pdf-btn"
          >
            {isExportingPDF ? (
              <RefreshCw className="h-3.5 w-3.5 animate-spin text-slate-400" />
            ) : (
              <FileDown className="h-3.5 w-3.5" />
            )}
            {isExportingPDF ? 'Exporting PDF...' : 'Export Schedule (PDF)'}
          </button>

          {(currentUser.role === 'admin' || currentUser.role === 'scheduler') && (
            <>
              <button
                disabled={isPublishing}
                onClick={handlePublishAll}
                className="flex items-center gap-1.5 bg-blue-400 hover:bg-blue-300 active:bg-blue-500 disabled:bg-blue-950 disabled:text-blue-500 text-blue-950 px-4 py-2 rounded-xl text-xs font-bold shadow-lg shadow-blue-500/15 transition-colors cursor-pointer disabled:cursor-not-allowed focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none"
                id="publish-schedule-btn"
              >
                {isPublishing ? (
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                {isPublishing ? 'Publishing...' : 'Publish Drafts'}
              </button>
            </>
          )}
        </div>
      </div>

      {/* Workspace Grid Container */}
      <div className="min-w-0 space-y-3" id="scheduler-workspace">
        {/* Templates Sidebar */}
        <details className="glass rounded-xl p-3" id="templates-sidebar">
          <summary className="cursor-pointer text-sm font-semibold">Shift templates</summary>
          <div className="mt-3">
          <h2 className="text-xs font-mono text-slate-300 uppercase tracking-widest mb-3 flex items-center gap-2 font-semibold">
            Shift Templates
          </h2>
          <p className="text-[11px] text-slate-400 leading-normal mb-4">
            Drag templates from below onto a staff cell, or click on an empty cell in the scheduler matrix to assign duties.
          </p>

          <div className="space-y-4 max-h-80 xl:max-h-[600px] overflow-y-auto pr-1">
            {/* 1. General / Universal Templates */}
            {filteredTemplates.filter(t => !t.isPooled && t.groupId === 'group-universal').length > 0 && (
              <div>
                <h3 className="text-[10px] font-bold text-slate-400 mb-2 uppercase tracking-wider">General Templates</h3>
                <div className="space-y-1">
                  {filteredTemplates.filter(t => !t.isPooled && t.groupId === 'group-universal').map(t => (
                    <div
                      key={t.id}
                      draggable
                      onDragStart={() => handleDragStartTemplate(t.id)}
                      className="py-2 px-2.5 rounded-xl bg-white/5 border border-white/5 hover:border-blue-500/40 hover:bg-white/10 transition-colors cursor-grab active:cursor-grabbing flex items-center justify-between"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: t.color }} />
                          <span className="text-sm font-semibold text-slate-100 [overflow-wrap:anywhere]">{t.name}</span>
                        </div>
                        <div className="text-[10px] text-slate-400 font-mono mt-0.5 tabular-nums">{t.startTime} - {t.endTime}</div>
                      </div>
                      <div className="text-[9px] font-mono text-blue-400/80 uppercase tracking-widest font-bold">DRAG</div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 2. Group Specific Templates (Dynamically for all groups including สระบุรี, 1650, ICU, etc.) */}
            {groups.map(g => {
              const groupTemps = filteredTemplates.filter(t => !t.isPooled && t.groupId === g.id && t.groupId !== 'group-universal');
              if (groupTemps.length === 0) return null;
              return (
                <div key={g.id}>
                  <h3 className="text-[10px] font-bold mt-3 mb-2 uppercase flex items-center gap-1.5" style={{ color: g.color || '#a855f7' }}>
                    <span>🏷️</span> {g.name} Templates
                  </h3>
                  <div className="space-y-1">
                    {groupTemps.map(t => (
                      <div
                        key={t.id}
                        draggable
                        onDragStart={() => handleDragStartTemplate(t.id)}
                        className="py-2 px-2.5 rounded-xl bg-white/5 border border-white/5 hover:border-emerald-500/40 hover:bg-white/10 transition-colors cursor-grab active:cursor-grabbing flex items-center justify-between"
                      >
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: t.color || g.color }} />
                            <span className="text-sm font-semibold text-slate-100 [overflow-wrap:anywhere]">{t.name}</span>
                          </div>
                          <div className="text-[10px] text-slate-400 font-mono mt-0.5 tabular-nums">{t.startTime} - {t.endTime}</div>
                        </div>
                        <div className="text-[9px] font-mono text-emerald-400 uppercase tracking-widest font-bold">DRAG</div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}

            {/* 3. Special / Pooled Shifts */}
            {filteredTemplates.filter(t => t.isPooled || t.groupId === 'group-pooled').length > 0 && (
              <div>
                <h3 className="text-[10px] font-bold text-amber-400 mt-3 mb-2 uppercase flex items-center gap-1.5">
                  <span>✨</span> Special / Pooled Shifts
                </h3>
                <div className="space-y-1">
                  {filteredTemplates.filter(t => t.isPooled || t.groupId === 'group-pooled').map(t => (
                    <div
                      key={t.id}
                      draggable
                      onDragStart={() => handleDragStartTemplate(t.id)}
                      className="py-2 px-2.5 rounded-xl bg-white/5 border border-white/5 hover:border-amber-500/40 hover:bg-white/10 transition-colors cursor-grab active:cursor-grabbing flex items-center justify-between"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: t.color }} />
                          <span className="text-xs font-bold text-amber-200">{t.name}</span>
                        </div>
                        <div className="text-[10px] text-slate-400 font-mono mt-0.5 tabular-nums">{t.startTime} - {t.endTime}</div>
                      </div>
                      <div className="text-[9px] font-mono text-amber-400 uppercase tracking-widest font-bold">DRAG</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
          </div>
        </details>

        {/* Main Workspace Area (4-Week Calendar View vs Classic Matrix View) */}
        <div className="min-w-0">
          {viewMode === 'calendar' ? (
            <FourWeekCalendarView
              rotationGroup={groups.find(group => group.id !== 'unassigned' && myInvolvedGroupIds.has(group.id))}
              dates={datesArray}
              assignments={shifts
                .filter(s => {
                  if (isGroupScopedScheduler) return canManageShift(s);
                  if (showOnlyInvolved && myGroupId) {
                    if (s.userId === currentUser.id) return true;
                    const staffAssignment = rotationAssignments.find(a => a.userId === s.userId);
                    const staffHomeGroupId = staffAssignment?.groupId;
                    const template = templates.find(t => t.id === s.templateId);
                    const shiftTargetGroupId = s.targetGroupId || template?.groupId;

                    const isStaffInMyGroup = staffHomeGroupId === myGroupId;
                    const isTargetInMyGroup = shiftTargetGroupId === myGroupId;

                    if (!isStaffInMyGroup && !isTargetInMyGroup) {
                      return false;
                    }
                  }
                  return true;
                })
                .map(s => {
                  const user = users.find(u => u.id === s.userId);
                  const template = templates.find(t => t.id === s.templateId);
                  return {
                    id: s.id,
                    userId: s.userId,
                    userName: user?.name || 'Unknown Staff',
                    date: s.date,
                    shiftTypeId: s.templateId,
                    shiftTypeName: template?.name || 'Shift',
                    color: template?.color || '#3b82f6',
                    isCurrentUser: s.userId === currentUser.id,
                    startTime: template?.startTime,
                    endTime: template?.endTime,
                    status: s.status,
                    notes: s.notes,
                    targetGroupId: s.targetGroupId
                  };
                })}
              currentUserId={currentUser.id}
              onSelectDate={(date) => setSelectedDate(date)}
              selectedDate={selectedDate}
              onDropShift={handleCalendarDropShift}
              copiedRosterDate={copiedRosterDate}
              selectedDates={selectedDates}
              onToggleSelectDate={handleToggleSelectDate}
              onContextMenuDate={setSelectedDate}
              holidays={holidays}
            />
          ) : (
            <React.Fragment>
              {matrix.controls}
              {matrix.search && !(displayedGroupsWithUsers.some(({ users }) => users.some(u => matrix.matchesName(u.name))) || (shouldShowUnassigned && unassignedUsers.some(u => matrix.matchesName(u.name)))) && (
                <p role="status" className="mb-3 text-sm text-slate-300">No staff match your search.</p>
              )}
              <div tabIndex={0} role="region" aria-label="Staff schedule matrix" className="duty-matrix-scroll" id="schedule-matrix-container">
            <table className="duty-matrix">
              <thead>
                <tr className="bg-white/5 border-b border-white/10">
                  <th scope="col" className="duty-matrix-staff p-3 text-sm font-bold text-slate-200 sticky left-0 bg-slate-900 z-10 border-r border-white/10">
                    Clinical Staff
                  </th>
                  {matrix.visibleDates.map(dateStr => {
                    const isHoliday = holidays.some(h => h.date === dateStr);
                    const dateObj = parseLocalDate(dateStr);
                    const dayOfWeek = dateObj.toLocaleDateString('en-US', { weekday: 'short' });
                    const dayNum = dateObj.getDate();
                    const isWeekend = dayOfWeek === 'Sat' || dayOfWeek === 'Sun';

                    return (
                      <th
                        scope="col"
                        key={dateStr}
                        className={`p-2 text-center border-r border-white/10 duty-matrix-date ${
                          isHoliday || isWeekend
                            ? 'bg-blue-500/10 text-blue-400 font-semibold border-b border-blue-500/30'
                            : 'text-slate-400'
                        }`}
                      >
                        {matrix.dateHeading(dateStr, dayOfWeek, dayNum)}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5 bg-transparent">
                {displayedGroupsWithUsers.map(({ group, users: groupUsers }) => {
                  let totalGroupShifts = 0;
                  const shiftCounts: number[] = [];
                  
                  groupUsers.forEach(u => {
                    const uShifts = shifts.filter(s => s.userId === u.id && datesArray.includes(s.date));
                    totalGroupShifts += uShifts.length;
                    shiftCounts.push(uShifts.length);
                  });
                  
                  const avgShifts = groupUsers.length > 0 ? (totalGroupShifts / groupUsers.length).toFixed(1) : '0';
                  const maxShifts = shiftCounts.length > 0 ? Math.max(...shiftCounts) : 0;
                  const minShifts = shiftCounts.length > 0 ? Math.min(...shiftCounts) : 0;
                  const isBalanced = (maxShifts - minShifts) <= 1;

                  return (
                  <React.Fragment key={group.id}>
                    <tr className="bg-white/5">
                      <td colSpan={matrix.visibleDates.length + 1} className="p-2 z-0 border-r border-white/10" style={{ borderLeft: `4px solid ${group.color}` }}>
                        <div className="flex justify-between items-center w-full">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-slate-200">{group.name}</span>
                            {group.isUniversal && <span className="text-[9px] bg-purple-500/20 text-purple-300 px-1.5 py-0.5 rounded">Universal</span>}
                            <span className="text-[10px] text-slate-400 font-mono">
                              {groupUsers.length} doctors
                              {group.weekdayShiftTime ? ` | WD: ${group.weekdayShiftTime}` : ''}
                              {group.holidayShiftTime ? ` | Hol: ${group.holidayShiftTime}` : ''}
                            </span>
                          </div>
                          <div className="flex gap-2 mr-4 items-center">
                            <span className="text-[10px] text-emerald-400 font-mono font-semibold bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/20">Total Group Shifts: {totalGroupShifts} (Avg: {avgShifts})</span>
                            {groupUsers.length > 0 && (
                              <span className={`text-[10px] font-mono font-semibold px-2 py-0.5 rounded border ${isBalanced ? 'bg-teal-500/10 text-teal-400 border-teal-500/20' : 'bg-amber-500/10 text-amber-400 border-amber-500/20'}`}>
                                {isBalanced ? '✅ Equal Distribution' : '⚠️ Shift Imbalance'}
                              </span>
                            )}
                            {currentUser.role === 'admin' && !group.isUniversal && (
                              <div className="relative">
                                <button
                                  onClick={() => setAddingToGroupId(addingToGroupId === group.id ? null : group.id)}
                                  className="text-[10px] bg-blue-500/20 hover:bg-blue-500/30 text-blue-300 px-2 py-0.5 rounded border border-blue-500/30 transition-colors flex items-center gap-1"
                                >
                                  <Plus className="h-3 w-3" /> Add Doctor
                                </button>
                                {addingToGroupId === group.id && (
                                  <div className="absolute right-0 top-full mt-1 w-48 bg-slate-800 border border-white/10 rounded-lg shadow-xl z-50 p-2 max-h-60 overflow-y-auto">
                                    <div className="text-[9px] text-slate-400 font-bold uppercase mb-1">Select Doctor</div>
                                    {users.filter(u => !groupUsers.find(gu => gu.id === u.id)).map(u => (
                                      <button
                                        key={u.id}
                                        onClick={async () => {
                                          try {
                                            await updateUserGroupAssignment(u.id, activePeriod.id, group.id);
                                            await onRefresh();
                                            setAddingToGroupId(null);
                                            triggerStatus(`${u.name} added to ${group.name}`);
                                          } catch (err: any) {
                                            triggerStatus(err.message, 'error');
                                          }
                                        }}
                                        className="w-full text-left text-xs p-1.5 hover:bg-white/10 rounded text-slate-200"
                                      >
                                        {u.name}
                                      </button>
                                    ))}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                    </tr>
                    {groupUsers.length > 0 ? (
                      groupUsers.filter(u => matrix.matchesName(u.name)).sort((a, b) => (a.id === currentUser.id ? -1 : b.id === currentUser.id ? 1 : 0)).map(u => renderUserRow(u, group))
                    ) : (
                      <tr>
                        <td colSpan={matrix.visibleDates.length + 1} className="p-4 text-center border-b border-white/5 bg-white/[0.02]">
                          <div className="flex flex-col items-center justify-center gap-2 py-2">
                            <span className="text-xs text-slate-400">No doctors assigned to this group yet</span>
                            {isAdmin && !group.isUniversal && (
                              <button
                                onClick={() => setAddingToGroupId(addingToGroupId === group.id ? null : group.id)}
                                className="text-[10px] font-bold text-blue-400 bg-blue-500/10 hover:bg-blue-500/20 px-3 py-1.5 rounded-lg border border-blue-500/20 transition-colors"
                              >
                                + Add First Doctor to {group.name}
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                  );
                })}
                
                {shouldShowUnassigned && unassignedUsers.length > 0 && (
                  <React.Fragment>
                    <tr className="bg-white/5">
                      <td colSpan={matrix.visibleDates.length + 1} className="p-2 z-0 border-r border-white/10">
                        <span className="font-bold text-slate-400">Unassigned / General</span>
                      </td>
                    </tr>
                    {unassignedUsers.filter(u => matrix.matchesName(u.name)).sort((a, b) => (a.id === currentUser.id ? -1 : b.id === currentUser.id ? 1 : 0)).map(u => renderUserRow(u))}
                  </React.Fragment>
                )}
              </tbody>
            </table>
          </div>

          {/* Doctor Shift Summary / Workload Breakdown Table */}
          <div className="glass border border-white/10 rounded-2xl p-5 shadow-lg space-y-4" id="doctor-shift-breakdown-card">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-white/10 pb-3">
              <div>
                <h3 className="text-sm font-bold text-slate-100 font-display flex items-center gap-2">
                  <BarChart3 className="h-4 w-4 text-emerald-400" />
                  Doctor Workload &amp; Shift Breakdown
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Shift count per doctor categorized by shift type for {activePeriod.title} ({activePeriod.startDate} to {activePeriod.endDate})
                </p>
              </div>
              <div className="text-[11px] font-mono text-slate-400 bg-white/5 border border-white/10 px-3 py-1 rounded-lg self-start sm:self-auto">
                {(() => {
                  const myGroup = myGroupId ? groups.find(g => g.id === myGroupId) : null;
                  return myGroup
                    ? <><span className="font-bold" style={{ color: myGroup.color }}>{myGroup.name}</span> · </>
                    : null;
                })()}
                Staff: <span className="text-white font-bold">{filteredDoctors.length}</span>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-white/5 text-slate-300 font-semibold border-b border-white/10">
                    <th className="py-2.5 px-3">Doctor / Staff Member</th>
                    {filteredTemplates.map(t => (
                      <th key={t.id} className="py-2.5 px-3 text-center">
                        <div className="flex items-center justify-center gap-1.5">
                          <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: t.color }} />
                          <span>{t.name}</span>
                        </div>
                      </th>
                    ))}
                    <th className="py-2.5 px-3 text-center font-bold text-emerald-400">Total Shifts</th>
                    <th className="py-2.5 px-3 text-center">Status (Published / Draft)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {filteredDoctors.map(doctor => {
                    const doctorShifts = shifts.filter(s => s.userId === doctor.id && datesArray.includes(s.date));
                    const totalCount = doctorShifts.length;
                    const publishedCount = doctorShifts.filter(s => s.status === 'published').length;
                    const draftCount = doctorShifts.filter(s => s.status === 'draft').length;
                    const doctorHomeGroupId = rotationAssignments.find(a => a.userId === doctor.id)?.groupId;
                    const isOuterDoctor = !!myGroupId && doctorHomeGroupId !== myGroupId;

                    return (
                      <tr key={doctor.id} className="hover:bg-white/5 transition-colors">
                        <td className="py-3 px-3">
                          <div className="font-bold text-slate-200">{doctor.name}</div>
                          <div className="text-[10px] text-slate-400 font-mono flex items-center gap-1 mt-0.5">
                            <span>{doctor.email || 'Virtual Staff'}</span>
                            {doctor.isVirtual ? (
                              <span className="text-[9px] bg-amber-500/10 text-amber-400 border border-amber-500/20 px-1 rounded">VIRTUAL</span>
                            ) : (
                              <span className="text-[9px] bg-blue-500/10 text-blue-400 border border-blue-500/20 px-1 rounded font-semibold">ACTIVE</span>
                            )}
                            {isOuterDoctor && (
                              <span className="text-[9px] bg-purple-500/10 text-purple-400 border border-purple-500/20 px-1 rounded font-semibold">CROSS-GROUP</span>
                            )}
                          </div>
                        </td>
                        {filteredTemplates.map(t => {
                          const count = doctorShifts.filter(s => s.templateId === t.id).length;
                          return (
                            <td key={t.id} className="py-3 px-3 text-center tabular-nums">
                              {count > 0 ? (
                                <span className="inline-flex items-center justify-center font-bold px-2.5 py-0.5 rounded-md bg-white/10 text-slate-200 border border-white/10">
                                  {count}
                                </span>
                              ) : (
                                <span className="text-slate-600 font-mono text-[11px]">-</span>
                              )}
                            </td>
                          );
                        })}
                        <td className="py-3 px-3 text-center font-extrabold text-slate-100 tabular-nums">
                          <span className="bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 px-2.5 py-1 rounded-lg">
                            {totalCount}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-center text-[11px] tabular-nums">
                          <span className="text-blue-400 font-semibold">{publishedCount} published</span>
                          {draftCount > 0 && (
                            <span className="text-amber-400 font-semibold ml-1.5">({draftCount} draft)</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {filteredDoctors.length === 0 && (
                    <tr>
                      <td colSpan={filteredTemplates.length + 3} className="text-center py-6 text-slate-500 text-xs">
                        No staff members found for the selected department filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </React.Fragment>
      )}
    </div>
  </div>

      {/* Assigning Cell Modal Backdrop (R4) */}
      {assigningCell && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm overflow-y-auto" id="assigning-modal">
          <div className="relative m-auto max-h-[90vh] overflow-y-auto bg-slate-900 border border-white/10 rounded-3xl p-5 max-w-sm w-full space-y-4 shadow-2xl">
            <div>
              <h3 className="text-sm font-bold text-white font-display">Assign Shift Assignment</h3>
              <p className="text-xs text-slate-400 mt-1">Select a template to assign to {users.find(u => u.id === assigningCell.userId)?.name} on {assigningCell.dateStr}.</p>
            </div>

            <div className="space-y-2 max-h-60 overflow-y-auto">
              {templates.filter(t => {
                const userAssignment = rotationAssignments.find(a => a.userId === assigningCell.userId);
                const userGroupId = userAssignment?.groupId;
                if (isGroupScopedScheduler) return canManageAssignment(assigningCell.userId, t);
                if (!userGroupId) return true;
                
                const allowedGroupIds = getAllowedTargetGroupIdsForHomeGroup(userGroupId, groups);

                return (
                  !!t.isPooled ||
                  allowedGroupIds.includes(t.groupId)
                );
              }).map(t => (
                <button
                  key={t.id}
                  onClick={async () => {
                    await assignShift(assigningCell.userId, assigningCell.dateStr, t.id);
                    setAssigningCell(null);
                  }}
                  className="w-full text-left p-3 rounded-xl border border-white/10 hover:border-blue-500/60 bg-white/5 hover:bg-white/10 transition-all flex items-center justify-between focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none"
                >
                  <div>
                    <span className="text-xs font-bold text-slate-200 block">{t.name}</span>
                    <span className="text-[10px] text-slate-400 font-mono mt-0.5 block">{t.startTime} - {t.endTime}</span>
                  </div>
                  <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: t.color }} />
                </button>
              ))}
              {templates.length === 0 && (
                <div className="text-center text-xs text-slate-500 py-4">No shift templates found.</div>
              )}
            </div>

            <div className="flex justify-end pt-2">
              <button
                onClick={() => setAssigningCell(null)}
                className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-slate-300 text-xs font-semibold focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Shift detail modal backdrop (R4) */}
      {activeShiftMenu && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm overflow-y-auto" id="shift-detail-modal">
          <div className="relative m-auto max-h-[90vh] overflow-y-auto bg-slate-900 border border-white/10 rounded-3xl p-5 max-w-sm w-full space-y-4 shadow-2xl">
            <div>
              <span className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-[9px] font-mono font-semibold uppercase tracking-wider ${
                activeShiftMenu.status === 'published' ? 'bg-blue-500/10 text-blue-400 border border-blue-500/20' : 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
              }`}>
                {activeShiftMenu.status} shift
              </span>
              <h3 className="text-sm font-bold text-white mt-2 font-display">
                Shift: {templates.find(t => t.id === activeShiftMenu.templateId)?.name}
              </h3>
              <p className="text-xs text-slate-400 mt-1">
                Assigned to: {users.find(u => u.id === activeShiftMenu.userId)?.name}
              </p>
              <p className="text-xs text-slate-400 font-mono mt-1">
                Date: {activeShiftMenu.date}
              </p>
              <div className="mt-4">
                <label className="block text-[10px] font-mono uppercase tracking-wider text-slate-400 mb-1">SHIFT NOTES</label>
                <textarea
                  value={activeShiftNotes}
                  onChange={(e) => setActiveShiftNotes(e.target.value)}
                  placeholder="e.g. Covering for Dr. Smith"
                  className="w-full text-xs rounded-lg border border-white/10 bg-white/5 p-2.5 text-white placeholder-slate-500 focus:outline-none focus:border-blue-500 resize-none h-20"
                />
                <button
                  onClick={handleSaveNote}
                  className="mt-2 w-full px-4 py-2 rounded-xl bg-blue-500 hover:bg-blue-400 text-white text-xs font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none"
                >
                  Save Note
                </button>
              </div>
            </div>

            {showRemoveConfirm ? (
              <div className="bg-rose-500/10 border border-rose-500/20 rounded-xl p-3 text-xs space-y-2 mt-2">
                <p className="text-rose-300 font-semibold">Are you sure you want to delete this assignment?</p>
                <div className="flex gap-2">
                  <button
                    disabled={isRemovingShiftId === activeShiftMenu.id}
                    onClick={() => handleRemoveShift(activeShiftMenu)}
                    className="px-3 py-1.5 rounded-lg bg-rose-400 hover:bg-rose-300 text-rose-950 font-bold text-[11px] disabled:opacity-50 transition-colors cursor-pointer focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none"
                  >
                    Yes, Remove
                  </button>
                  <button
                    onClick={() => setShowRemoveConfirm(false)}
                    className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-slate-300 font-semibold text-[11px] focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none"
                  >
                    No, Cancel
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex justify-between items-center pt-2">
                <button
                  onClick={() => setShowRemoveConfirm(true)}
                  className="flex items-center gap-1.5 text-xs text-rose-400 hover:text-rose-300 font-semibold py-2 focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none"
                >
                  <Trash2 className="h-4 w-4" />
                  Remove Assignment
                </button>

                <button
                  onClick={() => handleOpenShiftMenu(null)}
                  className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-slate-300 text-xs font-semibold focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none"
                >
                  Close
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Conflict Warning Modal Backdrop (R4) */}
      {conflictCell && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm overflow-y-auto" id="conflict-modal">
          <div className="relative m-auto max-h-[90vh] overflow-y-auto bg-slate-900 border border-amber-500/30 rounded-3xl p-5 max-w-sm w-full space-y-4 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="p-2 bg-amber-500/10 border border-amber-500/30 text-amber-400 rounded-xl shrink-0">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-white font-display">Availability Conflict</h3>
                <p className="text-xs text-slate-300 mt-2">
                  <strong>{users.find(u => u.id === conflictCell.userId)?.name}</strong> has submitted <strong>"Unavailable"</strong> on <strong>{conflictCell.dateStr}</strong>.
                </p>
                <p className="text-xs text-slate-400 mt-2">
                  Would you like to force schedule this shift anyway?
                </p>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setConflictCell(null)}
                className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-slate-300 text-xs font-semibold focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none"
              >
                No, Cancel
              </button>
              <button
                onClick={async () => {
                  const { userId, dateStr, templateId } = conflictCell;
                  setConflictCell(null);
                  await assignShift(userId, dateStr, templateId, true);
                }}
                className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold font-semibold focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none"
              >
                Yes, Force Schedule
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Publish Confirmation Modal Backdrop (R4) */}
      {showPublishConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm overflow-y-auto" id="publish-confirm-modal">
          <div className="relative m-auto max-h-[90vh] overflow-y-auto bg-slate-900 border border-blue-500/30 rounded-3xl p-5 max-w-sm w-full space-y-4 shadow-2xl">
            <div className="flex items-start gap-3">
              <div className="p-2 bg-blue-500/10 border border-blue-500/30 text-blue-400 rounded-xl shrink-0">
                <Sparkles className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-white font-display">Publish Schedule</h3>
                <p className="text-xs text-slate-300 mt-2">
                  Are you sure you want to publish <strong>{draftCountToPublish}</strong> draft shifts?
                </p>
                <p className="text-xs text-slate-400 mt-1">
                  Real users will have these shifts finalized and available in their calendar feed.
                </p>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => {
                  setShowPublishConfirm(false);
                  setDraftCountToPublish(0);
                }}
                className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-slate-300 text-xs font-semibold focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none"
              >
                Cancel
              </button>
              <button
                disabled={isPublishing}
                onClick={async () => {
                  setShowPublishConfirm(false);
                  setDraftCountToPublish(0);
                  await executePublishAll();
                }}
                className="px-4 py-2 rounded-xl bg-blue-400 hover:bg-blue-300 text-blue-950 text-xs font-bold transition-colors shadow-lg shadow-blue-500/20 disabled:opacity-50 cursor-pointer focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:outline-none"
              >
                {isPublishing ? 'Publishing...' : 'Yes, Publish Schedule'}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Day Inspector Panel */}
      <DayInspectorPanel
        selectedDate={selectedDate}
        canEditAssignment={id => shifts.some(s => s.id === id && canManageShift(s))}
        assignments={shifts.map(s => {
          const user = users.find(u => u.id === s.userId);
          const template = templates.find(t => t.id === s.templateId);
          return {
            id: s.id,
            userId: s.userId,
            userName: user?.name || 'Unknown Staff',
            date: s.date,
            shiftTypeId: s.templateId,
            shiftTypeName: template?.name || 'Shift',
            color: template?.color || '#3b82f6',
            isCurrentUser: s.userId === currentUser.id,
            startTime: template?.startTime,
            endTime: template?.endTime,
            status: s.status,
            notes: s.notes,
            targetGroupId: s.targetGroupId
          };
        })}
        users={users}
        templates={templates}
        groups={groups}
        holidays={holidays}
        isOpen={Boolean(selectedDate)}
        onClose={() => setSelectedDate(null)}
        isScheduler={true}
        onAddAssignment={(dateStr) => {
          setAssignModalData({
            isOpen: true,
            selectedDate: dateStr,
            shiftTypeId: filteredTemplates[0]?.id || ''
          });
        }}
        onEditAssignment={async (assignmentId, notes) => {
          const targetShift = shifts.find(s => s.id === assignmentId);
          if (targetShift && canManageShift(targetShift)) {
            try {
              await saveShift({ ...targetShift, notes: notes || '' });
              await onRefresh();
              triggerStatus('Shift note updated successfully.');
            } catch (err: any) {
              triggerStatus(err.message || 'Failed to update note', 'error');
            }
          } else if (targetShift) {
            triggerStatus('This shift is outside your scheduling permissions.', 'error');
          }
        }}
        onRemoveAssignment={async (assignmentId) => {
          const targetShift = shifts.find(s => s.id === assignmentId);
          if (targetShift && canManageShift(targetShift)) {
            try {
              await deleteShift(targetShift.id);
              await onRefresh();
              triggerStatus('Shift assignment removed.');
            } catch (err: any) {
              triggerStatus(err.message || 'Failed to remove assignment', 'error');
            }
          } else if (targetShift) {
            triggerStatus('This shift is outside your scheduling permissions.', 'error');
          }
        }}
      />

      {/* Direct Drag & Drop Staff Selector Modal (R1 & Front Z-Index) */}
      <AssignShiftModal
        isOpen={Boolean(assignModalData?.isOpen)}
        onClose={() => setAssignModalData(null)}
        selectedDate={assignModalData?.selectedDate || null}
        shiftTypeId={assignModalData?.shiftTypeId || null}
        templates={filteredTemplates}
        users={schedulableUsers}
        canAssign={canManageAssignment}
        groups={groups}
        rotationAssignments={rotationAssignments}
        onAssign={async (userId, dateStr, templateId) => {
          await assignShift(userId, dateStr, templateId);
        }}
      />

      {/* Batch Assignment Modal (Front Z-Index) */}
      <BatchAssignModal
        selectedDates={selectedDates}
        templates={filteredTemplates}
        users={schedulableUsers}
        canAssign={canManageAssignment}
        isOpen={showBatchModal}
        onClose={() => setShowBatchModal(false)}
        onAssign={handleBatchAssignShifts}
      />
    </div>
  );
}
