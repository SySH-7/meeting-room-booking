import test from 'node:test';
import assert from 'node:assert/strict';
import { createApi, readCalendar, readBooking, pickPhoto } from '../api-service.js';
import { available, cancellable, checkable } from '../rules.js';

const room = {
  id: 7,
  roomNo: 'A201',
  name: '松风会议室',
  location: '一层',
  capacity: 10,
  enabled: true,
  equipment: ['投影仪', '白板'],
};
const request = {
  roomId: '7',
  day: '2030-01-01',
  start: 540,
  end: 600,
  size: 8,
  title: '项目例会',
  needs: ['投影仪', '白板'],
  requestId: 'test-reserve-18',
};
const result = {
  id: 18,
  roomId: 7,
  subject: '项目例会',
  start: '2030-01-01T09:00:00',
  end: '2030-01-01T10:00:00',
  attendees: 8,
  status: 'BOOKED',
  canCancel: false,
  canCheckIn: true,
};

test('按后端约定提交白名单字段，成功返回真实编号', async () => {
  const api = createApi(async (path, options) => {
    assert.equal(path, '/api/bookings');
    assert.equal(options.credentials, 'same-origin');
    assert.equal(options.method, 'POST');
    assert.equal(options.headers['X-Requested-With'], 'XMLHttpRequest');
    assert.deepEqual(JSON.parse(options.body), {
      roomId: 7,
      subject: '项目例会',
      start: '2030-01-01T09:00',
      end: '2030-01-01T10:00',
      attendees: 8,
      equipment: request.needs,
      requestId: request.requestId,
    });
    return Response.json(result, { status: 201 });
  });
  assert.equal((await api.reserve(request)).id, '18');
});
test('日历仅开放 FREE，合并连续占用，区分房间主键和编号', () => {
  const row = readCalendar({
    room,
    slots: ['EXPIRED', 'OCCUPIED', 'OCCUPIED', 'FREE']
      .map((state, i) => ({
        state,
        start: ['08:00', '08:30', '09:00', '09:30'][i],
        end: ['08:30', '09:00', '09:30', '10:00'][i],
      }))
      .map((s) => ({ ...s, start: request.day + 'T' + s.start, end: request.day + 'T' + s.end })),
  });
  assert.equal(row.id, '7');
  assert.equal(row.roomNo, 'A201');
  assert.deepEqual(row.busy, [{ start: 510, end: 570 }]);
  assert.equal(available(row, { start: 480, end: 510 }), false);
  assert.equal(available(row, { start: 570, end: 600 }), true);
  assert.equal(available(row, { start: 600, end: 630 }), false);
});
test('取消签到权限由接口给出，时间按北京时间解释', () => {
  const row = readBooking(result);
  assert.equal(checkable(row, 0), true);
  assert.equal(cancellable(row, 0), false);
  const checked = readBooking({
    ...result,
    status: 'CHECKED_IN',
    checkedInAt: '2030-01-01T09:01:02.123456',
  });
  assert.equal(checked.status, 'checked');
  assert.equal(new Date(checked.checkedAt).toISOString(), '2030-01-01T01:01:02.123Z');
});
test('冲突保留服务端建议及推荐理由，空结果也不自动换房', async () => {
  for (const alternatives of [[], [{ room, reason: '余 2 座，配有投影仪' }]]) {
    const api = createApi(async () =>
      Response.json({ code: 'TIME_CONFLICT', message: '已占用', alternatives }, { status: 409 }),
    );
    await assert.rejects(
      api.reserve(request),
      (e) =>
        e.code === 'CONFLICT' &&
        e.alternatives.length === alternatives.length &&
        (alternatives.length === 0 || e.alternatives[0].reason === '余 2 座，配有投影仪'),
    );
  }
});
test('按会议室容量匹配示意图片，避免小房配大厅图', () => {
  assert.equal(pickPhoto({ id: 1, capacity: 6 }), 1);
  assert.equal(pickPhoto({ id: 2, capacity: 10 }), 0);
  assert.equal(pickPhoto({ id: 3, capacity: 12 }), 2);
  assert.equal(pickPhoto({ id: 4, capacity: 30 }), 4);
  assert.equal(pickPhoto({ id: 5, capacity: 20 }), 3);
});
test('未登录和登录失败分别提示，204 无需解析', async () => {
  const api = createApi(async (path) =>
    path.endsWith('logout') || path.endsWith('cancel')
      ? new Response(null, { status: 204 })
      : Response.json({ code: 'LOGIN_FAILED', message: '请登录' }, { status: 401 }),
  );
  await assert.rejects(api.snapshot(request.day), { code: 'AUTH' });
  await assert.rejects(api.login('a', 'wrong'), { code: 'LOGIN_FAILED' });
  assert.equal(await api.change('18', 'cancel'), undefined);
  assert.equal(await api.logout(), undefined);
});
test('查房保留重复设备参数，按服务端匹配结果显示', async () => {
  const api = createApi(async (path) => {
    if (path === '/api/auth/me') return Response.json({ id: 1, username: 'tester', role: 'USER' });
    if (path.startsWith('/api/rooms/calendar')) return Response.json([{ room, slots: [] }]);
    if (path === '/api/bookings') return Response.json([]);
    const url = new URL(path, 'http://localhost');
    assert.deepEqual(url.searchParams.getAll('equipment'), request.needs);
    return Response.json({ items: [{ room, reason: '余 2 座' }] });
  });
  const { rooms } = await api.snapshot(request.day, request);
  assert.equal(rooms[0].reason, '余 2 座');
  assert.equal(rooms[0].matches, true);
});
