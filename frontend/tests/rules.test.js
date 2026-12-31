import test from 'node:test';
import assert from 'node:assert/strict';
import {
  overlaps,
  stamp,
  timeError,
  today,
  shiftDay,
  recommend,
  checkable,
  cancellable,
  reconcile,
  isActive,
  isLateCancel,
  creditLevel,
} from '../rules.js';

const day = '2026-12-31';
const booking = { day, start: 840, end: 960, status: 'booked' };
const clock = (t) => stamp(day, t);
test('以北京时间跨年，日期加减正确', () => {
  assert.equal(today(Date.parse('2026-12-31T16:00:00Z')), '2027-01-01');
  assert.equal(shiftDay(day, 1), '2027-01-01');
  assert.equal(shiftDay('2028-03-01', -1), '2028-02-29');
});
test('相同、相交和包含均冲突，首尾相接可以预订', () => {
  for (const [start, end] of [
    [840, 960],
    [810, 870],
    [930, 990],
    [870, 900],
    [810, 990],
  ]) {
    assert.equal(overlaps(booking, { start, end }), true);
  }
  for (const range of [
    { start: 810, end: 840 },
    { start: 960, end: 990 },
  ])
    assert.equal(overlaps(booking, range), false);
});
test('预订限于合法日期、开放时间和未过期的完整时段', () => {
  for (const [start, end] of [
    [450, 510],
    [480, 480],
    [540, 510],
    [480, 495],
    [485, 540],
    [1290, 1350],
  ]) {
    assert.ok(timeError({ day, start, end }, clock(420)));
  }
  assert.ok(timeError({ ...booking, day: '2026-02-30' }, clock(420)));
  assert.ok(timeError(booking, clock(840) + 1));
  assert.ok(timeError(booking, clock(840)));
  assert.equal(timeError(booking, clock(840) - 1), '');
  assert.equal(timeError({ day, start: 1290, end: 1320 }, clock(480)), '');
});
test('8 人投影仪需求排除容量不足、缺设备、停用和部分占用的房间', () => {
  const room = (id, capacity, opts = {}) => ({
    id,
    capacity,
    equipment: ['投影仪'],
    busy: [],
    enabled: true,
    ...opts,
  });
  const rooms = [
    room('C', 30),
    room('B', 10),
    room('A', 6),
    room('D', 8, { enabled: false }),
    room('E', 8, { equipment: [] }),
  ];
  const criteria = { ...booking, size: 8, needs: ['投影仪'] };
  const picks = () => recommend(rooms, criteria).map((r) => r.id);
  assert.deepEqual(picks(), ['B', 'C']);
  rooms[1].busy = [{ start: 930, end: 990 }];
  assert.deepEqual(picks(), ['C']);
  rooms.push(room('H', 12), room('G', 12), room('F', 12));
  assert.deepEqual(picks(), ['F', 'G', 'H']);
});
test('签到含 13:50，不含 14:15。开始后不能取消', () => {
  assert.equal(checkable(booking, clock(830) - 1), false);
  assert.equal(checkable(booking, clock(830)), true);
  assert.equal(checkable(booking, clock(855) - 1), true);
  assert.equal(checkable(booking, clock(855)), false);
  assert.equal(cancellable(booking, clock(840) - 1), true);
  assert.equal(cancellable(booking, clock(840)), false);
});
test('未签到仅释放一次，保留原计划与释放时间', () => {
  assert.equal(reconcile(booking, clock(855) - 1).status, 'booked');
  const result = reconcile(booking, clock(855));
  assert.equal(result.status, 'released');
  assert.equal(result.releasedAt, clock(855));
  assert.equal(result.end, 960);
  assert.equal(isActive(result), false);
  assert.equal(reconcile(result, clock(900)), result);
});
test('已签到持续占用直至结束，已取消不可恢复', () => {
  const signed = { ...booking, status: 'checked' };
  assert.equal(reconcile(signed, clock(959)), signed);
  assert.equal(cancellable(signed, clock(835)), false);
  assert.equal(checkable(signed, clock(840)), false);
  assert.equal(reconcile(signed, clock(960)).status, 'ended');
  const cancelled = { ...booking, status: 'cancelled' };
  assert.equal(reconcile(cancelled, clock(960)), cancelled);
  assert.equal(checkable(cancelled, clock(840)), false);
});
test('信用分分级与开会前 30 分钟临近取消判定准确', () => {
  assert.equal(isLateCancel(booking, clock(810) - 1), false);
  assert.equal(isLateCancel(booking, clock(810)), true);
  assert.equal(isLateCancel(booking, clock(840) - 1), true);
  assert.equal(isLateCancel(booking, clock(840)), false);
  assert.equal(creditLevel(100), 'good');
  assert.equal(creditLevel(75), 'warn');
  assert.equal(creditLevel(59), 'restricted');
});
