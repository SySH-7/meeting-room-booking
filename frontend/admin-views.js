import { esc, icon, button } from './views.js';

export const pages = {
  stats: ['统计看板', 'layout-grid'], bookings: ['全部预订', 'calendar-days'],
  rooms: ['会议室管理', 'door-open'], users: ['用户管理', 'users-round'], logs: ['操作日志', 'list'],
};
const actions = {
  CREATE: '提交预订', CANCEL: '本人取消', ADMIN_CANCEL: '管理员代取消', CHECK_IN: '签到',
  RELEASE: '超时释放', COMPLETE: '会议结束', CREATE_ROOM: '新增会议室', UPDATE_ROOM: '修改会议室',
  CREATE_USER: '创建账号', UPDATE_USER: '调整账号',
};
const statuses = { BOOKED: '已预订', CHECKED_IN: '已签到', CANCELLED: '已取消', RELEASED: '已释放', ENDED: '已结束' };
const roles = { USER: '普通用户', ADMIN: '管理员' };
const types = { BOOKING: '预订', USER: '账号', ROOM: '会议室' };
const format = (iso) => iso?.replace('T', ' ').slice(0, 19) || '—';
const minutes = (ms) => Number((ms / 60000).toFixed(2));
const badge = (label, tone = '') => `<span class="state ${tone}">${esc(label)}</span>`;
const enabled = (row) => row.enabled ? badge('已启用', 'ok') : badge('已停用');
const option = (value, name, selected) =>
  `<option value="${esc(value)}" ${String(value) === String(selected) ? 'selected' : ''}>${esc(name)}</option>`;
const options = (items, selected) => Object.entries(items).map(([v, n]) => option(v, n, selected)).join('');
const field = (name, label, value, attrs = '') =>
  `<label>${label}<input name="${name}" value="${esc(value)}" ${attrs}></label>`;

export function filters(page, q, rooms = []) {
  const dates = field('from', page === 'logs' ? '操作开始日期' : '会议开始日期', q.from, 'type="date" required')
    + field('to', '截止日期', q.to, 'type="date" required');
  const room = `<label>会议室<select name="roomId"><option value="">全部会议室</option>
    ${rooms.map(r => option(r.id, r.roomNo + ' · ' + r.name, q.roomId)).join('')}</select></label>`;
  let fields;
  if (page === 'logs') {
    fields = dates + `<label>操作类型<select name="action">${options({ '': '全部操作', ...actions }, q.action)}</select></label>`
      + field('bookingId', '预订编号', q.bookingId, 'type="number" min="1" placeholder="输入编号"');
  } else if (page === 'stats' || page === 'bookings') {
    fields = dates + room;
    if (page === 'bookings') fields += field('applicant', '申请人', q.applicant, 'placeholder="账号或姓名"')
      + `<label>预订状态<select name="status">${options({ '': '全部状态', ...statuses }, q.status)}</select></label>`;
  } else {
    fields = field('keyword', page === 'rooms' ? '编号、名称或位置' : '登录名或显示名', q.keyword, 'type="search"')
      + `<label>状态<select name="enabled">${options({ '': '全部状态', true: '已启用', false: '已停用' }, q.enabled)}</select></label>`;
  }
  return `<form id="query">${fields}<button class="primary">${icon('search')}查询</button>
    <button class="outline" type="button" data-action="reset">重置</button></form>`;
}

export function dashboard(rows, rooms) {
  const metrics = [
    ['total', '预订总数', 'calendar-days', '笔', ''],
    ['cancelled', '取消数', 'calendar-x-2', '笔', 'CANCELLED'],
    ['released', '未签到释放', 'refresh-cw', '笔', 'RELEASED'],
    ['releasedMillis', '释放时长', 'clock-3', '分钟', 'RELEASED'],
  ];
  const max = Math.max(1, ...rows.map(r => r.total));
  const names = new Map(rooms.map(r => [r.id, r]));
  return `<div class="metrics">${metrics.map(([key, label, image, unit, status]) => {
    const sum = rows.reduce((n, row) => n + row[key], 0);
    return `<button data-action="drill" data-status="${status}" title="查看对应预订">
      <span>${icon(image)}${label}${icon('arrow-up-right')}</span>
      <strong>${key === 'releasedMillis' ? minutes(sum) : sum} <small>${unit}</small></strong></button>`;
  }).join('')}</div>
  <div class="chart">
    <div class="chart-head"><h2>各会议室预订对比</h2>
      <div class="key"><span>其他预订</span><span>已取消</span><span>已释放</span></div>
    </div>
    ${rows.map(row => {
      const room = names.get(row.roomId);
      const values = [row.total - row.cancelled - row.released, row.cancelled, row.released];
      return `<button data-action="drill" data-room="${row.roomId}" class="bar-row">
        <span>${esc(room?.name || '#' + row.roomId)}<small>${esc(room?.roomNo)}</small></span>
        <span class="bar">${values.map(n => `<i style="width:${100 * n / max}%"></i>`).join('')}</span>
        <span>${row.total} 笔<small>取消 ${row.cancelled} · 释放 ${row.released}</small></span>${icon('chevron-right')}</button>`;
    }).join('') || '<p>暂无会议室</p>'}
  </div>`;
}

function table(headers, rows) {
  if (!rows.length) return '<p class="no-rows">没有符合条件的记录，请调整筛选条件。</p>';
  return `<table><thead><tr>${headers.map(h => `<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>
    ${rows.map(cols => `<tr>${cols.map((cell, i) => `<td data-label="${headers[i]}"><div>${cell}</div></td>`).join('')}</tr>`).join('')}
    </tbody></table>`;
}
const edit = (id) => `<button class="outline" data-action="edit" data-id="${id}">编辑</button>`;
export function listing(page, rows) {
  if (page === 'rooms') return table(['会议室', '位置', '容量', '设备', '状态', '操作'], rows.map(r => [
    `<b>${esc(r.name)}</b><small>${esc(r.roomNo)}</small>`, esc(r.location), r.capacity + ' 人',
    esc(r.equipment.join('、') || '—'), enabled(r), edit(r.id),
  ]));
  if (page === 'users') return table(['登录名', '显示名', '角色', '状态', '操作'], rows.map(u => [
    esc(u.username), esc(u.displayName), roles[u.role], enabled(u), edit(u.id),
  ]));
  if (page === 'logs') return table(['操作时间', '操作者', '操作类型', '对象', '结果', '说明'], rows.map(e => [
    format(e.time), esc(e.actor ?? '系统任务'), esc(actions[e.action] ?? e.action),
    esc(types[e.targetType] ?? e.targetType) + (e.targetId ? ' #' + e.targetId : ''),
    e.result === 'SUCCESS' ? badge('成功', 'ok') : badge('失败', 'failed'), esc(e.reason || '—'),
  ]));
  return table(['预订编号', '会议主题', '会议室', '计划时段', '申请人', '状态', '操作'], rows.map(({booking: b, displayName, username}) => [
    '#' + b.id, esc(b.subject), esc(b.roomName), `${b.start.slice(0,10)}<small>${b.start.slice(11,16)}–${b.end.slice(11,16)}</small>`,
    `${esc(displayName)}<small>${esc(username)}</small>`, badge(statuses[b.status], b.status === 'BOOKED' ? 'used' : b.status === 'CHECKED_IN' ? 'ok' : ''),
    `<button class="outline" data-action="detail" data-id="${b.id}">查看详情</button>`,
  ]));
}

export function editor(page, row, catalog) {
  if (page === 'users') {
    const identity = row.id ? `<h3>${esc(row.displayName)} · ${esc(row.username)}</h3>
      <p>调整角色或状态后，该账号需要重新登录。</p>` :
      field('username', '登录名', '', 'required pattern="[A-Za-z0-9_.\\-]{1,64}" placeholder="字母、数字、点、下划线或短横线" autocomplete="off"')
      + field('displayName', '显示名', '', 'required maxlength="80"')
      + field('password', '初始密码', '', 'type="password" required minlength="8" maxlength="72" autocomplete="new-password" placeholder="至少 8 个字符，最多 72 字节"');
    return identity + `<label>角色<select name="role">${options(roles, row.role)}</select></label>`;
  }
  const selected = catalog.assignments[row.id] || [];
  return field('roomNo', '会议室编号', row.roomNo, 'required pattern="[A-Za-z0-9_.\\-]{1,32}" placeholder="例如 A-201"')
    + field('name', '会议室名称', row.name, 'required maxlength="100"')
    + field('location', '位置', row.location, 'required maxlength="160"')
    + `<div class="pair">${field('building', '楼宇（选填）', row.building, 'maxlength="80"')}
      ${field('floor', '楼层（选填）', row.floor, 'type="number" min="-32768" max="32767"')}</div>`
    + field('capacity', '容纳人数', row.capacity, 'required type="number" min="1" max="65535"')
    + `<fieldset><legend>配备设备</legend>${catalog.devices.map(d =>
      `<label class="check"><input type="checkbox" name="equipmentIds" value="${d.id}" ${selected.includes(d.id) ? 'checked' : ''}>${esc(d.name)}</label>`
    ).join('') || '设备字典为空'}</fieldset>`;
}

export function detail({booking: b, username, displayName, cancelledBy}) {
  const info = [
    ['会议室', b.roomName], ['申请人', displayName + ' · ' + username], ['人数', b.attendees + ' 人'],
    ['开始时间', format(b.start)], ['结束时间', format(b.end)], ['状态', statuses[b.status]],
    ['签到时间', b.checkedInAt && format(b.checkedInAt)], ['取消人', cancelledBy],
    ['取消时间', b.cancelledAt && format(b.cancelledAt)], ['释放时间', b.releasedAt && format(b.releasedAt)],
    ['释放时长', b.releasedAt && minutes(Math.max(0, Date.parse(b.end + '+08:00') - Date.parse(b.releasedAt + '+08:00'))) + ' 分钟'],
    ['原因', b.reason],
  ];
  return `<h3>${esc(b.subject)}</h3><dl>${info.filter(([,v]) => v).map(([k,v]) =>
    `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>`
    + (b.canCancel ? field('reason', '代取消原因', '', 'required maxlength="255" placeholder="填写后将向申请人展示"') : '');
}

export function dialog(title, content, submit) {
  return `<div class="dialog-header"><h2 id="panelTitle">${title}</h2>${button('close','x','关闭')}</div>
    <div class="dialog-body"><form method="dialog">${content}<p role="alert" class="error"></p>
      ${submit ? `<button class="primary full" type="submit">${submit}</button>` : ''}</form></div>`;
}
