import { canSchedule, isRotationGroup } from './rosterPermissions';
import { getAllowedTargetGroupIdsForHomeGroup, type DoctorGroup, type GroupRotationAssignment, type Shift, type ShiftTemplate, type User } from './types';

export type ScheduleMode = 'myself' | 'rotation' | 'all';

interface ScopeInput {
  mode: ScheduleMode;
  groupId?: string;
  currentUser: User;
  users: User[];
  templates: ShiftTemplate[];
  allShifts: Shift[];
  groups: DoctorGroup[];
  rotationAssignments: GroupRotationAssignment[];
  startDate: string;
  endDate: string;
}

export function buildScheduleScope(input: ScopeInput) {
  const { groups, currentUser, users, rotationAssignments, allShifts, templates, startDate, endDate } = input;
  const home = new Map(rotationAssignments.map(a => [a.userId, a.groupId]));
  const byTemplate = new Map(templates.map(t => [t.id, t]));
  const admin = currentUser.role === 'admin';
  const self = admin && input.mode === 'myself';
  const all = admin && input.mode === 'all' && !input.groupId;
  const groupId = admin && input.mode === 'all' ? input.groupId : home.get(currentUser.id);
  const rotation = groups.find(g => g.id === groupId && !g.isUniversal && isRotationGroup(g.id));
  const targets = new Set(getAllowedTargetGroupIdsForHomeGroup(rotation?.id ?? '', groups));

  function canManageAssignment(userId: string, template: ShiftTemplate) {
    if (all) return true;
    if (self) return userId === currentUser.id && (template.isPooled || targets.has(template.groupId));
    if (!rotation || (!admin && currentUser.role !== 'scheduler')) return false;
    if (admin && (template.isPooled || template.groupId === 'group-universal' || template.groupId === 'group-pooled')) {
      return home.get(userId) === rotation.id && (template.isPooled || targets.has(template.groupId));
    }
    return canSchedule(rotation.id, home.get(userId), template.groupId);
  }

  function canManageShift(shift: Shift) {
    if (shift.date < startDate || shift.date > endDate) return false;
    if (all) return true;
    if (self) return shift.userId === currentUser.id;
    const template = byTemplate.get(shift.templateId);
    return !!template && (shift.targetGroupId ?? template.groupId) === template.groupId &&
      canManageAssignment(shift.userId, template);
  }

  const shifts = allShifts.filter(canManageShift);
  const schedulableUsers = self ? [currentUser] : all ? users :
    users.filter(u => rotation && canSchedule(rotation.id, home.get(u.id), rotation.id));
  const filteredTemplates = templates.filter(t => all || schedulableUsers.some(u => canManageAssignment(u.id, t)));
  const filteredDoctors = schedulableUsers;
  const displayedGroupsWithUsers = all
    ? groups.map(group => ({ group, users: users.filter(u => home.get(u.id) === group.id) }))
    : rotation ? [{ group: rotation, users: filteredDoctors }] : [];
  const unassignedUsers = all ? users.filter(u => !groups.some(g => g.id === home.get(u.id))) :
    self && !rotation ? [currentUser] : [];

  return { shifts, filteredTemplates, schedulableUsers, filteredDoctors, canManageAssignment,
    canManageShift, displayedGroupsWithUsers, unassignedUsers };
}
