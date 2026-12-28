import test from 'node:test';
import assert from 'node:assert/strict';
import { createApi } from '../api-service.js';
import { dashboard, listing, filters, detail, editor } from '../admin-views.js';

test('管理端共享会话，PUT 带写请求头，保留 401 和 403 供页面跳转', async () => {
  const api = createApi(async (path, init) => {
    assert.equal(init.credentials, 'same-origin');
    if (path === '/api/auth/me') return Response.json({}, {status:401});
    assert.equal(path, '/api/admin/users/3');
    assert.equal(init.method, 'PUT');
    assert.equal(init.headers['X-Requested-With'], 'XMLHttpRequest');
    return Response.json({code:'FORBIDDEN'}, {status:403});
  });
  await assert.rejects(api.me(), {status:401});
  await assert.rejects(api.admin('users/3', 'PUT', {enabled:false, role:'USER'}), {status:403});
});

test('账号与日志筛选无需房间目录，筛选值和日志原因按纯文本显示', () => {
  assert.match(filters('users', {keyword:'<script>'}), /&lt;script&gt;/);
  assert.match(filters('logs', {}), /预订编号/);
  const html = listing('logs', [{action:'RELEASE',targetType:'BOOKING',reason:'<img onerror=1>'}]);
  assert.match(html, /系统任务/);
  assert.doesNotMatch(html, /<img/);
  assert.doesNotMatch(editor('users', {id:1,username:'<svg>'}), /<svg>/);
});

test('先累计释放时长再转分钟，释放指标与房间可下钻，空范围显示零', () => {
  const data = [1,2].map(roomId => ({roomId,total:2,cancelled:1,released:1,releasedMillis:3150000}));
  const html = dashboard(data, []);
  assert.match(html, /105 <small>分钟/);
  assert.equal(html.match(/data-status="RELEASED"/g).length, 2);
  assert.match(html, /data-room="2"/);
  assert.equal(dashboard([], []).match(/<strong>0 /g).length, 4);
});

test('详情只在后端允许时显示代取消，延迟释放不产生负时长', () => {
  const booking = {subject:'<b>测试',status:'RELEASED',releasedAt:'2030-01-01T16:01',end:'2030-01-01T16:00'};
  assert.match(detail({booking}), /0 分钟/);
  assert.doesNotMatch(detail({booking}), /name="reason"|<b>测试/);
  assert.match(detail({booking:{...booking,canCancel:true}}), /name="reason"/);
});
