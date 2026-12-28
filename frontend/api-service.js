import { time } from './rules.js';

const statuses = {
  BOOKED: 'booked', CHECKED_IN: 'checked', ENDED: 'ended', CANCELLED: 'cancelled', RELEASED: 'released',
};

async function request(path, method = 'GET', payload) {
  const headers = method === 'GET' ? {} : { 'X-Requested-With': 'XMLHttpRequest' };
  if (payload !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch('/api/' + path, { method, headers, body: JSON.stringify(payload) });
  if (response.ok) return response;
  const problem = await response.json().catch(() => ({}));
  const error = new Error(problem.message || '请求失败，请稍后重试');
  error.code = response.status === 401 ? 'AUTH' : problem.code;
  if (problem.code === 'TIME_CONFLICT') {
    error.code = 'CONFLICT';
    error.alternatives = (problem.alternatives || []).map((choice) => roomView(choice.room));
  }
  throw error;
}

const json = async (...args) => (await request(...args)).json();
const minutes = (value) => Number(value.slice(11, 13)) * 60 + Number(value.slice(14, 16));
const timestamp = (value) => value == null ? null : Date.parse(value + '+08:00');

function roomView(room, slots = [], photo = 0) {
  // 日历以半小时返回占用状态。合并相邻的占用格，沿用原来的连续时段显示。
  const busy = [];
  for (const slot of slots) {
    if (slot.state !== 'OCCUPIED') continue;
    const start = minutes(slot.start), end = minutes(slot.end);
    const last = busy.at(-1);
    if (last?.end === start) last.end = end;
    else busy.push({ start, end });
  }
  return {
    id: String(room.id), code: room.roomNo, name: room.name, location: room.location,
    building: room.building || '', floor: room.floor, capacity: room.capacity, equipment: room.equipment,
    enabled: room.enabled, photo: photo % 6, busy,
  };
}

function bookingView(booking) {
  return {
    id: String(booking.id), roomId: String(booking.roomId), title: booking.subject, size: booking.attendees,
    day: booking.start.slice(0, 10), start: minutes(booking.start), end: minutes(booking.end),
    status: statuses[booking.status], checkedAt: timestamp(booking.checkedInAt),
    releasedAt: timestamp(booking.releasedAt), reason: booking.reason,
    checkInOpensAt: timestamp(booking.checkInOpensAt), checkInDeadlineAt: timestamp(booking.checkInDeadlineAt),
    canCancel: booking.canCancel, canCheckIn: booking.canCheckIn,
  };
}

export const apiService = {
  demo: false,
  login: (username, password) => json('auth/login', 'POST', { username, password }),
  async logout() {
    try { await request('auth/logout', 'POST'); }
    catch (error) { if (error.code !== 'AUTH') throw error; }
  },
  async snapshot(day) {
    try {
      const account = await json('auth/me');
      const [calendar, mine] = await Promise.all([
        request('rooms/calendar?' + new URLSearchParams({ date: day })), json('bookings'),
      ]);
      const rooms = (await calendar.json()).map(({ room, slots }, index) => roomView(room, slots, index));
      return {
        now: Date.parse(calendar.headers.get('X-Booking-Time')) || Date.now(),
        user: { id: String(account.id), name: account.displayName || account.username, role: account.role },
        rooms, mine: mine.map(bookingView),
      };
    } catch (error) {
      if (error.code !== 'AUTH') throw error;
      return { now: Date.now(), user: null, rooms: [], mine: [] };
    }
  },
  async reserve(input) {
    const at = (minutes) => input.day + 'T' + time(minutes) + ':00';
    return bookingView(await json('bookings', 'POST', {
      roomId: input.roomId, subject: input.title, attendees: input.size, equipment: input.needs,
      start: at(input.start), end: at(input.end), requestId: input.requestId,
    }));
  },
  async change(id, action) {
    await request('bookings/' + encodeURIComponent(id) + (action === 'checkin' ? '/check-in' : '/cancel'), 'POST');
  },
};
