// 这里负责和后端打交道。页面传进来的表单数据在这里打包，接口返回的数据也在这里换成页面用的格式。
import { time } from './rules.js';

const statuses = {
  BOOKED: 'booked',
  CHECKED_IN: 'checked',
  ENDED: 'ended',
  CANCELLED: 'cancelled',
  RELEASED: 'released',
};
// 接口给的是日期加时刻。页面画时间格只用分钟数，比如 14:30 就是 870。
const minutes = (iso) => Number(iso.slice(11, 13)) * 60 + Number(iso.slice(14, 16));
// 接口使用没有时区后缀的北京时间，避免浏览器按本机时区解释。
const instant = (iso) => (iso ? Date.parse(iso + '+08:00') : null);
const period = (q) => ({
  start: q.day + 'T' + time(q.start),
  end: q.day + 'T' + time(q.end),
  attendees: q.size || 1,
});

// 房间图片按容量选用示意图。同样是小会议室，再按编号奇偶分配两张不同的图。
export function pickPhoto(room) {
  const cap = Number(room.capacity) || 0;
  if (cap <= 6) return Number(room.id) % 2 === 0 ? 5 : 1;
  if (cap <= 10) return 0;
  if (cap <= 14) return 2;
  if (cap <= 22) return 3;
  return 4;
}

// 按钮的 data-id 读出来是字符串，房间编号也转成字符串，后面才能直接比较。
export function readRoom(room) {
  return {
    ...room,
    id: String(room.id),
    building: room.building || room.location,
    photo: pickPhoto(room),
    busy: [],
  };
}

// 日历保留每格的状态供查房用。画占用条时，把挨着的占用格连起来，免得一场会画成好几段。
export function readCalendar({ room, slots }) {
  const result = readRoom(room);
  result.states = new Map();
  for (const slot of slots) {
    const start = minutes(slot.start),
      end = minutes(slot.end);
    result.states.set(start, slot.state);
    if (slot.state !== 'OCCUPIED') continue;
    const previous = result.busy.at(-1);
    if (previous?.end === start) previous.end = end;
    else result.busy.push({ start, end });
  }
  return result;
}

// 把后端的 subject、attendees 等字段换成表单里用的 title、size，保留后端给的操作权限。
export function readBooking(row) {
  return {
    id: String(row.id),
    roomId: String(row.roomId),
    roomNo: row.roomNo,
    roomName: row.roomName,
    roomLocation: row.roomLocation,
    title: row.subject,
    size: row.attendees,
    day: row.start.slice(0, 10),
    start: minutes(row.start),
    end: minutes(row.end),
    status: statuses[row.status],
    reason: row.reason,
    checkedAt: instant(row.checkedInAt),
    releasedAt: instant(row.releasedAt),
    cancelledAt: instant(row.cancelledAt),
    checkInOpensAt: instant(row.checkInOpensAt),
    checkInDeadlineAt: instant(row.checkInDeadlineAt),
    canCancel: row.canCancel === true,
    canCheckIn: row.canCheckIn === true,
  };
}

// 平时用浏览器的 fetch 发请求。测试可以换成模拟函数，不必真的启动服务器。
export function createApi(send = fetch) {
  let offset = 0;
  let hasBookingClock = false;
  const now = () => Date.now() + offset;
  // 登录、查房和预订都从这里发请求。浏览器会带上本站的会话 Cookie，超时和报错也在这里统一处理。
  async function request(path, method = 'GET', data) {
    const headers = { Accept: 'application/json' };
    if (method !== 'GET') headers['X-Requested-With'] = 'XMLHttpRequest';
    if (data) headers['Content-Type'] = 'application/json';
    let response;
    try {
      response = await send('/api/' + path, {
        method,
        headers,
        credentials: 'same-origin',
        cache: 'no-store',
        body: data ? JSON.stringify(data) : undefined,
        signal: AbortSignal.timeout(12000),
      });
    } catch {
      // 点了确认后突然断网，后端可能已经存好了，只是页面没收到回复。所以先查记录再重试。
      throw new Error(
        method === 'GET' ? '连接服务失败，请稍后重试。' : '请求结果未知，请先刷新核对，再决定是否重试。',
      );
    }
    // 电脑时间可能快几分钟。优先用服务端的业务时间算出差值，让倒计时更接近实际签到时间。
    const bookingTime = response.headers.get('X-Booking-Time');
    if (bookingTime || !hasBookingClock) {
      const serverTime = Date.parse(bookingTime || response.headers.get('date'));
      if (Number.isFinite(serverTime)) {
        offset = serverTime - Date.now();
        hasBookingClock = Boolean(bookingTime);
      }
    }
    // 取消成功等操作只返回 204，没有正文，直接结束就行。
    if (response.status === 204) return;
    const body = await response.json().catch(() => null);
    if (!response.ok) {
      const error = new Error(body?.message || '服务暂不可用，请检查 Spring Boot 是否已启动。');
      error.status = response.status;
      error.code = response.status === 401 && path !== 'auth/login' ? 'AUTH' : body?.code;
      // 409 有好几种原因。只有时段冲突才把备选房间交给 app.js，让用户挑一间重试。
      if (body?.code === 'TIME_CONFLICT') {
        error.code = 'CONFLICT';
        error.alternatives = (body.alternatives || []).map((item) => ({
          ...readRoom(item.room),
          reason: item.reason,
        }));
      }
      throw error;
    }
    if (body == null) throw new Error('接口未返回有效数据，请检查同源部署。');
    return body;
  }
  async function search(criteria) {
    const params = new URLSearchParams(period(criteria));
    // 选了两件设备就传两次 equipment，后端会同时检查这两个要求。
    for (const item of criteria.needs) params.append('equipment', item);
    return (await request('rooms?' + params)).items;
  }
  return {
    now,
    me: () => request('auth/me'),
    credit: () => request('credit/me'),
    admin: (path, method, data) => request('admin/' + path, method, data),
    login: (username, password) => request('auth/login', 'POST', { username, password }),
    logout: () => request('auth/logout', 'POST'),
    // 先确认当前账号，再同时查当天日历和本人的预订。指定了时段，才额外查整段都能订的房间。
    async snapshot(day, criteria = {}) {
      const actor = await request('auth/me');
      const filtered = criteria.start != null;
      const [calendar, bookings, items] = await Promise.all([
        request('rooms/calendar?date=' + encodeURIComponent(day)),
        request('bookings'),
        filtered ? search({ ...criteria, day }) : null,
      ]);
      const rooms = calendar.map(readCalendar);
      if (items) {
        // 用房间编号把查房结果和全天日历对上。保留完整日历，另外标出哪些房间符合本次筛选。
        const choices = new Map(items.map((item) => [String(item.room.id), item.reason]));
        for (const room of rooms) {
          room.matches = choices.has(room.id);
          room.reason = choices.get(room.id);
        }
      }
      return {
        now: now(),
        user: {
          ...actor,
          id: String(actor.id),
          name: actor.displayName || actor.username,
          creditScore: actor.creditScore ?? 100,
          creditRestricted: actor.creditRestricted === true || (actor.creditScore ?? 100) < 60,
        },
        rooms,
        mine: bookings.map(readBooking),
      };
    },
    // 把草稿发给 POST /api/bookings。申请人由后端根据登录会话确定，页面不用传用户编号。
    async reserve(q) {
      const body = { roomId: Number(q.roomId), subject: q.title, ...period(q), equipment: q.needs, requestId: q.requestId };
      return readBooking(await request('bookings', 'POST', body));
    },
    change(id, action) {
      const route = action === 'checkin' ? 'check-in' : 'cancel';
      return request('bookings/' + encodeURIComponent(id) + '/' + route, 'POST');
    },
  };
}
export const apiService = createApi();
