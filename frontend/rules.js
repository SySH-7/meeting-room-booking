// 与后端 Rules.java 一致。真实记录的操作权限优先使用接口返回值。
// 这里用从零点起算的分钟数。480 是早上 8 点，1320 是晚上 10 点，每格 30 分钟。
export const policy = { open: 480, close: 1320, step: 30, early: 10, late: 15 };
export const creditPolicy = {
  initial: 100,
  min: 0,
  max: 100,
  threshold: 60,
  noShow: -20,
  lateCancel: -10,
  checkInReward: 5,
  lateCancelMinutes: 30,
};
export const creditTypeNames = {
  NO_SHOW: '超时未签到',
  LATE_CANCEL: '临近取消',
  CHECK_IN_REWARD: '按时签到奖励',
  ADMIN_ADJUST: '管理员调整',
};
export const creditLevel = (score = creditPolicy.initial) =>
  score < creditPolicy.threshold ? 'restricted' : score < 80 ? 'warn' : 'good';
export const isLateCancel = (b, now) => {
  const startAt = stamp(b.day, b.start);
  return b.status === 'booked' && now < startAt && startAt - now <= creditPolicy.lateCancelMinutes * 60000;
};
export const features = ['投影仪', '白板', '视频会议', '显示屏', '无线网络', '麦克风'];
export const statusNames = {
  booked: '已预订',
  checked: '已签到',
  ended: '已结束',
  cancelled: '已取消',
  released: '已释放',
};
// 一天共 28 个可选的开始时刻。最后一格从 21:30 开始，22:00 只能当结束时间。
export const slots = Array.from(
  { length: (policy.close - policy.open) / policy.step },
  (_, i) => policy.open + i * policy.step,
);
export const pad = (n) => String(n).padStart(2, '0');
export const time = (t) => pad(Math.floor(t / 60)) + ':' + pad(t % 60);
export const dayString = (d) => d.toISOString().slice(0, 10);
export const shiftDay = (day, n) => dayString(new Date(Date.parse(day) + 86400000 * n));
// 把日期和分钟数合成北京时间的时间戳，才能跟当前时刻直接比较。
export const stamp = (day, minutes) => Date.parse(day + 'T00:00:00+08:00') + minutes * 60000;
export const today = (now = Date.now()) => dayString(new Date(now + 8 * 3600000));
// 上一场 10 点结束，下一场 10 点开始，两场刚好接上。这里用小于号，时间挨着也能订。
export const overlaps = (a, b) => a.start < b.end && b.start < a.end;
export const isActive = (b) => ['booked', 'checked'].includes(b.status);
// 后端说不能签时，false 也得保留。只有没给结果才自己算。比如 14:00 开会，13:50 能签，14:15 就不能签了。
export const checkable = (b, now) =>
  b.canCheckIn ??
  (b.status === 'booked' &&
    now >= stamp(b.day, b.start - policy.early) &&
    now < stamp(b.day, b.start + policy.late));
export const cancellable = (b, now) =>
  b.canCancel ?? (b.status === 'booked' && now < stamp(b.day, b.start));
// 离线演示没有后台定时任务，读写记录时顺便算一下，哪些该释放、哪些已结束。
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
// 先查日期，再查时间是否对齐半小时、有没有超过闭馆时间。返回空字符串表示检查通过。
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
// 订两小时需要连续四格都空着。中间只要有一格被占，就不能订这一整段。
export function available(room, range) {
  if (room.states) {
    for (let t = range.start; t < range.end; t += policy.step)
      if (room.states.get(t) !== 'FREE') return false;
  }
  return room.enabled && !room.busy.some((b) => overlaps(range, b));
}
// 勾了投影仪和白板，就要两样都有，少一样也不行。
export function eligible(room, criteria) {
  return room.capacity >= criteria.size && criteria.needs.every((name) => room.equipment.includes(name));
}
// 先排除不合适的房间。8 人开会时，10 座比 30 座更合适。同容量按房间编号排，最多推荐三间。
export function recommend(rooms, criteria) {
  return rooms
    .filter((r) => eligible(r, criteria) && available(r, criteria))
    .sort((a, b) => a.capacity - b.capacity || (a.roomNo ?? a.id).localeCompare(b.roomNo ?? b.id))
    .slice(0, 3);
}
