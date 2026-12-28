import { time } from './rules.js';

const statuses = {
  BOOKED: 'booked',
  CHECKED_IN: 'checked',
  ENDED: 'ended',
  CANCELLED: 'cancelled',
  RELEASED: 'released',
};
const minutes = (iso) => Number(iso.slice(11, 13)) * 60 + Number(iso.slice(14, 16));
// 接口使用没有时区后缀的北京时间，避免浏览器按本机时区解释。
const instant = (iso) => (iso ? Date.parse(iso + '+08:00') : null);
const period = (q) => ({
  start: q.day + 'T' + time(q.start),
  end: q.day + 'T' + time(q.end),
  attendees: q.size || 1,
});

export function pickPhoto(room) {
  const cap = Number(room.capacity) || 0;
  if (cap <= 6) return Number(room.id) % 2 === 0 ? 5 : 1;
  if (cap <= 10) return 0;
  if (cap <= 14) return 2;
  if (cap <= 22) return 3;
  return 4;
}

export function readRoom(room) {
  return {
    ...room,
    id: String(room.id),
    building: room.building || room.location,
    photo: pickPhoto(room),
    busy: [],
  };
}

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

export function createApi(send = fetch) {
  let offset = 0;
  let hasBookingClock = false;
  const now = () => Date.now() + offset;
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
      throw new Error(
        method === 'GET' ? '连接服务失败，请稍后重试。' : '请求结果未知，请先刷新核对，再决定是否重试。',
      );
    }
    const bookingTime = response.headers.get('X-Booking-Time');
    if (bookingTime || !hasBookingClock) {
      const serverTime = Date.parse(bookingTime || response.headers.get('date'));
      if (Number.isFinite(serverTime)) {
        offset = serverTime - Date.now();
        hasBookingClock = Boolean(bookingTime);
      }
    }
    if (response.status === 204) return;
    const body = await response.json().catch(() => null);
    if (!response.ok) {
      const error = new Error(body?.message || '服务暂不可用，请检查 Spring Boot 是否已启动。');
      error.status = response.status;
      error.code = response.status === 401 && path !== 'auth/login' ? 'AUTH' : body?.code;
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
    for (const item of criteria.needs) params.append('equipment', item);
    return (await request('rooms?' + params)).items;
  }
  return {
    now,
    me: () => request('auth/me'),
    admin: (path, method, data) => request('admin/' + path, method, data),
    login: (username, password) => request('auth/login', 'POST', { username, password }),
    logout: () => request('auth/logout', 'POST'),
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
        const choices = new Map(items.map((item) => [String(item.room.id), item.reason]));
        for (const room of rooms) {
          room.matches = choices.has(room.id);
          room.reason = choices.get(room.id);
        }
      }
      return {
        now: now(),
        user: { ...actor, id: String(actor.id), name: actor.displayName || actor.username },
        rooms,
        mine: bookings.map(readBooking),
      };
    },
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
