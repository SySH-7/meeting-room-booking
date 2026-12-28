// 与后端 Rules.java 一致。真实记录的操作权限优先使用接口返回值。
export const policy = { open: 480, close: 1320, step: 30, early: 10, late: 15 };
export const features = ['投影仪', '白板', '视频会议', '显示屏', '无线网络', '麦克风'];
export const statusNames = {
  booked: '已预订',
  checked: '已签到',
  ended: '已结束',
  cancelled: '已取消',
  released: '已释放',
};
export const slots = Array.from(
  { length: (policy.close - policy.open) / policy.step },
  (_, i) => policy.open + i * policy.step,
);
export const pad = (n) => String(n).padStart(2, '0');
export const time = (t) => pad(Math.floor(t / 60)) + ':' + pad(t % 60);
export const dayString = (d) => d.toISOString().slice(0, 10);
export const shiftDay = (day, n) => dayString(new Date(Date.parse(day) + 86400000 * n));
export const stamp = (day, minutes) => Date.parse(day + 'T00:00:00+08:00') + minutes * 60000;
export const today = (now = Date.now()) => dayString(new Date(now + 8 * 3600000));
export const overlaps = (a, b) => a.start < b.end && b.start < a.end;
export const isActive = (b) => ['booked', 'checked'].includes(b.status);
export const checkable = (b, now) =>
  b.canCheckIn ??
  (b.status === 'booked' &&
    now >= stamp(b.day, b.start - policy.early) &&
    now < stamp(b.day, b.start + policy.late));
export const cancellable = (b, now) =>
  b.canCancel ?? (b.status === 'booked' && now < stamp(b.day, b.start));
export function reconcile(b, now) {
  if (b.status === 'booked' && now >= stamp(b.day, b.start + policy.late)) {
    return {
      ...b,
      status: 'released',
      releasedAt: stamp(b.day, b.start + policy.late),
      reason: '开始后 15 分钟内未签到，系统已释放时段',
    };
  }
  if (b.status === 'checked' && now >= stamp(b.day, b.end)) return { ...b, status: 'ended' };
  return b;
}
export function timeError({ day, start, end }, now) {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(day) ||
    !Number.isFinite(Date.parse(day)) ||
    dayString(new Date(day)) !== day
  )
    return '请选择有效的预订日期';
  if (
    !slots.includes(start) ||
    end <= start ||
    end > policy.close ||
    end % policy.step !== 0 ||
    !Number.isInteger(end)
  )
    return '请选择开放时间内连续的半小时时段';
  if (stamp(day, start) <= now) return '开始时间已过，请重新选择';
  return '';
}
export function available(room, range) {
  if (room.states) {
    for (let t = range.start; t < range.end; t += policy.step)
      if (room.states.get(t) !== 'FREE') return false;
  }
  return room.enabled && !room.busy.some((b) => overlaps(range, b));
}
export function eligible(room, criteria) {
  return room.capacity >= criteria.size && criteria.needs.every((name) => room.equipment.includes(name));
}
export function recommend(rooms, criteria) {
  return rooms
    .filter((r) => eligible(r, criteria) && available(r, criteria))
    .sort((a, b) => a.capacity - b.capacity || (a.roomNo ?? a.id).localeCompare(b.roomNo ?? b.id))
    .slice(0, 3);
}
