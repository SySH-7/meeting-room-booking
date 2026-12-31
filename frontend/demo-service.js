// 浏览器模拟数据，限本地演示。正式环境须替换整个服务，权限和并发由 Spring Boot 保证。
import {
  features,
  slots,
  policy,
  creditPolicy,
  isLateCancel,
  today,
  shiftDay,
  stamp,
  reconcile,
  cancellable,
  checkable,
  isActive,
  eligible,
  timeError,
  overlaps,
} from './rules.js';

// 预订存在 localStorage，同一浏览器的同源标签页可以共享。当前登录人放在各自的 sessionStorage 里。
const KEY = 'huixu.demo.v1';
const CREDIT_KEY = KEY + '.credit';
const SESSION = KEY + '.viewer';
const users = [
  { id: 'demo1', name: '陈林' },
  { id: 'demo2', name: '李悦' },
];
const rooms = [
  ['A201', '松风', '知行楼', 2, 10, [0, 1, 2, 4]],
  ['A203', '青岚', '知行楼', 2, 4, [1, 4]],
  ['B301', '云杉', '博学楼', 3, 12, [0, 1, 2, 4, 5]],
  ['B402', '远山', '博学楼', 4, 16, [2, 3, 4, 5]],
  ['C101', '林海', '格物楼', 1, 30, [0, 1, 4, 5]],
  ['C303', '听雨', '格物楼', 3, 6, [1, 3, 4]],
].map(([id, name, building, floor, capacity, items], photo) => ({
  id,
  name,
  building,
  floor,
  capacity,
  photo,
  enabled: photo !== 5,
  equipment: items.map((i) => features[i]),
}));

// 仅生成匿名占用区段，其他人的主题和身份不进入日历。
const schedules = [
  [
    [9, 10.5],
    [13, 14],
    [15.5, 17],
    [19, 20],
  ],
  [
    [8.5, 9.5],
    [11, 12.5],
    [14, 15],
    [17, 18.5],
  ],
  [
    [10, 12],
    [13.5, 15],
    [18, 19.5],
  ],
  [
    [8, 9],
    [11.5, 13],
    [16, 17.5],
  ],
  [
    [9, 11],
    [14.5, 16.5],
    [19, 21],
  ],
  [],
];
function fixed(room, day) {
  if (!room.enabled) return [];
  const offset = ((new Date(day).getUTCDate() % 4) - 1) * 0.5;
  return schedules[room.photo].map(([s, e]) => ({
    start: Math.max(8, s + offset) * 60,
    end: (e + offset) * 60,
  }));
}
// 第一次打开才准备示例预订。以后直接读上次保存的内容，刷新页面也能接着演示。
function read() {
  const saved = localStorage.getItem(KEY);
  if (saved) return JSON.parse(saved);
  const now = Date.now(),
    day = today(now);
  const rows = [
    {
      owner: 'demo1',
      roomId: 'A201',
      id: 'HX1001',
      day: shiftDay(day, 1),
      start: 690,
      end: 750,
      title: '设计组周会',
      size: 6,
      status: 'booked',
    },
    {
      owner: 'demo1',
      roomId: 'B301',
      id: 'HX1002',
      day: shiftDay(day, -2),
      start: 16 * 60,
      end: 17 * 60,
      title: '项目进度讨论',
      size: 8,
      status: 'ended',
      checkedAt: stamp(shiftDay(day, -2), 16 * 60),
    },
    {
      owner: 'demo1',
      roomId: 'A203',
      id: 'HX1003',
      day: shiftDay(day, -1),
      start: 16 * 60,
      end: 17 * 60,
      title: '需求评审',
      size: 3,
      status: 'cancelled',
      reason: '本人取消',
    },
  ];
  // 预置一条在签到窗口内的样例，便于两位同学演示。
  const start = slots.find(
    (t) => now >= stamp(day, t - policy.early) && now < stamp(day, t + policy.late),
  );
  const room = rooms.find(
    (r) => r.enabled && !fixed(r, day).some((b) => overlaps(b, { start, end: start + 30 })),
  );
  if (start != null && room)
    rows.push({
      owner: 'demo1',
      roomId: room.id,
      id: 'HX1004',
      day,
      start,
      end: start + 30,
      title: '产品例会',
      size: 3,
      status: 'booked',
    });
  localStorage.setItem(KEY, JSON.stringify(rows));
  return rows;
}
function fail(message, code = 'INVALID') {
  throw Object.assign(new Error(message), { code });
}
function viewer() {
  return users.find((u) => u.id === sessionStorage.getItem(SESSION));
}
function requireUser() {
  const u = viewer();
  if (!u) fail('请先登录', 'AUTH');
  return u;
}
// 把预设的占用时间和演示时新订的时段合在一起。取消或释放的记录不再占用房间。
function timetable(day, rows) {
  return rooms.map((room) => ({
    ...room,
    busy: fixed(room, day)
      .concat(
        rows
          .filter((b) => b.roomId === room.id && b.day === day && isActive(b))
          .map(({ start, end }) => ({ start, end })),
      )
      .sort((a, b) => a.start - b.start),
  }));
}
function readCreditStore() {
  const saved = localStorage.getItem(CREDIT_KEY);
  if (saved) return JSON.parse(saved);
  return { scores: { demo1: creditPolicy.initial, demo2: creditPolicy.initial }, logs: [] };
}
function saveCreditStore(store) {
  localStorage.setItem(CREDIT_KEY, JSON.stringify(store));
}
function applyDemoCredit(userId, changeType, delta, reason, bookingId, now) {
  const store = readCreditStore();
  const current = store.scores[userId] ?? creditPolicy.initial;
  const next = Math.max(creditPolicy.min, Math.min(creditPolicy.max, current + delta));
  const actual = next - current;
  const violation = changeType === 'NO_SHOW' || changeType === 'LATE_CANCEL';
  if (actual === 0 && !violation) return current;
  store.scores[userId] = next;
  store.logs.unshift({
    id: store.logs.length + 1,
    userId,
    username: userId,
    displayName: users.find((u) => u.id === userId)?.name || userId,
    bookingId: bookingId || null,
    operator: null,
    changeType,
    delta: actual,
    balanceAfter: next,
    reason,
    occurredAt: new Date(now + 8 * 3600000).toISOString().slice(0, 19),
  });
  saveCreditStore(store);
  return next;
}
function userWithCredit(u) {
  if (!u) return null;
  const score = readCreditStore().scores[u.id] ?? creditPolicy.initial;
  return { ...u, creditScore: score, creditRestricted: score < creditPolicy.threshold };
}
// 支持浏览器锁时，让几个标签页排队改同一份数据。正式环境的并发检查由后端和数据库完成。
function update(operation) {
  const run = () => {
    const now = Date.now();
    const raw = read();
    const data = raw.map((b) => {
      const next = reconcile(b, now);
      if (b.status === 'booked' && next.status === 'released') {
        applyDemoCredit(b.owner, 'NO_SHOW', creditPolicy.noShow, `超时未签到自动释放（#${b.id}）`, b.id, now);
      }
      return next;
    });
    const result = operation(data, userWithCredit(requireUser()), now);
    localStorage.setItem(KEY, JSON.stringify(data));
    return result;
  };
  return navigator.locks ? navigator.locks.request(KEY, run) : Promise.resolve().then(run);
}
export const demoService = {
  demo: true,
  async login(id, password) {
    const user = users.find((u) => u.id === id);
    if (!user || password !== 'demo') fail('演示账号或密码不正确');
    sessionStorage.setItem(SESSION, user.id);
  },
  async logout() {
    sessionStorage.removeItem(SESSION);
  },
  async credit() {
    const user = userWithCredit(requireUser());
    const store = readCreditStore();
    const records = store.logs.filter((r) => r.userId === user.id);
    const violationCount = records.filter((r) => r.changeType === 'NO_SHOW' || r.changeType === 'LATE_CANCEL').length;
    return {
      userId: user.id,
      username: user.id,
      displayName: user.name,
      creditScore: user.creditScore,
      threshold: creditPolicy.threshold,
      restricted: user.creditRestricted,
      violationCount,
      records,
    };
  },
  // 和线上一样，日历能看占用情况，个人列表只显示当前账号的预订。
  async snapshot(day) {
    const now = Date.now(),
      user = userWithCredit(viewer()),
      rows = read().map((b) => reconcile(b, now));
    return {
      now,
      user,
      rooms: timetable(day, rows),
      mine: user ? rows.filter((b) => b.owner === user.id) : [],
    };
  },
  async reserve(request) {
    return update((data, user, now) => {
      if (!request.requestId) fail('缺少请求编号');
      // 同一个人拿同一个请求编号重试，直接把上次的结果给他，避免多出一笔预订。
      const previous = data.find((b) => b.requestId === request.requestId && b.owner === user.id);
      if (previous) return previous;
      if (user.creditScore < creditPolicy.threshold) {
        fail(`当前信用分 ${user.creditScore} 分，低于 ${creditPolicy.threshold} 分暂限制发起新预订`, 'CREDIT_RESTRICTED');
      }
      const { day, start, end, size, title, roomId, requestId } = request;
      const room = timetable(day, data).find((r) => r.id === roomId);
      const error = timeError(request, now);
      if (error) fail(error);
      if (!title?.trim() || title.trim().length > 60) fail('请输入 1 至 60 字的会议主题');
      if (!Number.isInteger(size) || size < 1) fail('参会人数应为正整数');
      if (!room?.enabled || !eligible(room, request)) fail('会议室已停用或不满足条件，请重新选房');
      if (room.busy.some((b) => overlaps(request, b))) fail('该时段已被预订', 'CONFLICT');
      const booking = {
        id: 'HX' + String(data.length + 1101),
        requestId,
        owner: user.id,
        roomId,
        day,
        start,
        end,
        size,
        title: title.trim(),
        createdAt: now,
        status: 'booked',
      };
      data.push(booking);
      return booking;
    });
  },
  async change(id, action) {
    return update((data, user, now) => {
      const row = data.find((b) => b.id === id && b.owner === user.id);
      if (!row) fail('无法访问此记录');
      if (action === 'checkin' && checkable(row, now)) {
        Object.assign(row, { status: 'checked', checkedAt: now });
        applyDemoCredit(user.id, 'CHECK_IN_REWARD', creditPolicy.checkInReward, `按时签到奖励（#${row.id}）`, row.id, now);
      } else if (action === 'cancel' && cancellable(row, now)) {
        const late = isLateCancel(row, now);
        Object.assign(row, { status: 'cancelled', reason: '本人取消' });
        if (late) {
          applyDemoCredit(user.id, 'LATE_CANCEL', creditPolicy.lateCancel, `距开会不足 30 分钟临近取消（#${row.id}）`, row.id, now);
        }
      } else fail('记录状态已变化，请刷新后重试');
      return row;
    });
  },
};
