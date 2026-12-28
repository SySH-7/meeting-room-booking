import test from 'node:test';
import assert from 'node:assert/strict';
import { demoService as service } from '../demo-service.js';
import { today, shiftDay } from '../rules.js';

// 隔离浏览器存储，只测试演示服务行为。此处不模拟数据库事务。
function storage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
  };
}
const day = shiftDay(today(), 3);
const request = {
  day,
  roomId: 'A203',
  start: 1200,
  end: 1230,
  needs: ['白板'],
  size: 4,
  title: '联调会议',
  requestId: 'demo-request',
};
test.beforeEach(() => {
  // 跨标签页互斥在真实浏览器里验证，此处使用无 Web Locks 的单进程分支。
  Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true });
  for (const key of ['sessionStorage', 'localStorage'])
    Object.defineProperty(globalThis, key, { value: storage(), configurable: true });
});

test('未登录、错误密码、人数超限、房间停用均被拒绝', async () => {
  await assert.rejects(service.reserve(request), { code: 'AUTH' });
  await assert.rejects(service.login('demo2', 'wrong'), /不正确/);
  await service.login('demo2', 'demo');
  await assert.rejects(service.reserve({ ...request, size: 5 }), /不满足/);
  await assert.rejects(service.reserve({ ...request, roomId: 'C303' }), /停用/);
  assert.deepEqual((await service.snapshot(day)).mine, []);
});

test('重复提交不重复写入，用户切换隔离详情，取消后可重新预订', async () => {
  await service.login('demo1', 'demo');
  const b = await service.reserve(request);
  assert.equal((await service.reserve(request)).id, b.id);
  assert.equal((await service.snapshot(day)).mine.filter((v) => v.id === b.id).length, 1);
  await service.logout();
  await service.login('demo2', 'demo');
  const data = await service.snapshot(day);
  assert.deepEqual(data.mine, []);
  assert.ok(!JSON.stringify(data.rooms).includes(request.title));
  await assert.rejects(service.change(b.id, 'cancel'), /无法访问/);
  await assert.rejects(service.reserve(request), { code: 'CONFLICT' });
  await service.login('demo1', 'demo');
  await service.change(b.id, 'cancel');
  await assert.rejects(service.change(b.id, 'cancel'), /状态/);
  await service.login('demo2', 'demo');
  assert.notEqual((await service.reserve(request)).id, b.id);
});
