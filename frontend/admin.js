import { apiService as api } from './api-service.js';
import { today, shiftDay } from './rules.js';
import { icon } from './views.js';
import { pages, filters, dashboard, listing, editor, detail, creditEditor, dialog } from './admin-views.js';

const $ = selector => document.querySelector(selector);
const panel = $('#panel');
let actor, catalog, page, rows, version = 0;
const queries = {};

function defaults() {
  const day = today(api.now());
  return { from: shiftDay(day, -6), to: shiftDay(day, 7) };
}

function errorMessage(error) {
  if (error.status === 401 || error.status === 403) {
    document.body.replaceChildren();
    location.replace('/');
    return '';
  }
  return error.message;
}

function notice(message, failed = false) {
  const node = $('#notice');
  if (!node) return;
  node.classList.toggle('error', failed);
  node.textContent = message;
}

function navigate(next) {
  if (location.hash === '#' + next) load();
  else location.hash = next;
}

async function load(success = '') {
  // 切换页面或快速筛选时，旧响应不能覆盖后一次查询。
  const request = ++version;
  panel.close();
  page = Object.hasOwn(pages, location.hash.slice(1)) ? location.hash.slice(1) : 'stats';
  const q = queries[page] ??= ['rooms','users'].includes(page) ? {} : defaults();
  for (const link of document.querySelectorAll('nav a')) {
    link.setAttribute('aria-current', link.hash === '#' + page ? 'page' : 'false');
  }
  $('h1').textContent = pages[page][0];
  $('#tools').innerHTML = `<button class="outline" data-action="refresh">${icon('refresh-cw')}刷新</button>`;
  $('#results').replaceChildren();
  $('#filters').replaceChildren();
  notice('正在加载…');
  try {
    const params = new URLSearchParams(Object.entries(q).filter(([,v]) => v !== ''));
    const [data, rooms] = await Promise.all([
      page === 'rooms' ? null : api.admin(page === 'users' ? page : page + '?' + params),
      ['logs','users','credits'].includes(page) ? null : api.admin('rooms'),
    ]);
    if (request !== version) return;
    catalog = rooms;
    $('#filters').innerHTML = filters(page, q, catalog?.rooms);
    if (page === 'stats') {
      $('#results').innerHTML = dashboard(data, catalog.rooms);
      notice('按北京时间的计划开始日统计。点击指标或会议室查看明细。');
      return;
    }
    rows = data || catalog.rooms;
    if (page === 'rooms' || page === 'users') {
      const term = q.keyword?.trim().toLowerCase() || '';
      rows = rows.filter(row => {
        const values = page === 'rooms' ? [row.roomNo,row.name,row.location,row.building] : [row.username,row.displayName];
        const creditOk = page !== 'users' || !q.credit
          || (q.credit === 'restricted' ? (row.creditScore ?? 100) < 60 : (row.creditScore ?? 100) >= 60);
        return (!q.enabled || String(row.enabled) === q.enabled)
          && creditOk
          && values.some(value => value?.toLowerCase().includes(term));
      });
      $('#tools').insertAdjacentHTML('beforeend',
        `<button class="primary" data-action="add">${icon('plus')}${page === 'rooms' ? '新增会议室' : '创建账号'}</button>`);
    }
    $('#results').innerHTML = listing(page, rows);
    notice([success, '共 ' + rows.length + ' 条记录'].filter(Boolean).join(' · '));
  } catch (error) {
    if (request !== version) return;
    if (catalog || ['logs', 'users', 'credits'].includes(page)) $('#filters').innerHTML = filters(page, q, catalog?.rooms);
    notice(errorMessage(error), true);
  }
}

async function openCreditPanel(userId) {
  const current = page;
  panel.innerHTML = dialog('信用积分与违约管理', '<p class="muted">正在加载用户信用明细…</p>');
  panel.showModal();
  panel.scrollTop = 0;
  try {
    const summary = await api.admin('users/' + userId + '/credits');
    if (page !== current || !panel.open) return;
    panel.innerHTML = dialog('信用积分与违约管理', creditEditor(summary), '保存信用调整');
    const form = panel.querySelector('form');
    form.onclick = e => {
      const preset = e.target.closest('[data-preset-score]');
      if (!preset) return;
      form.elements.targetScore.value = preset.dataset.presetScore;
      form.elements.reason.focus();
    };
    form.onsubmit = async event => {
      event.preventDefault();
      const save = form.querySelector('[type=submit]');
      if (!save || save.disabled) return;
      const fields = new FormData(form);
      const input = {
        targetScore: Number(fields.get('targetScore')),
        reason: String(fields.get('reason') || '').trim(),
      };
      save.disabled = true;
      save.textContent = '提交中…';
      try {
        await api.admin('users/' + userId + '/credit', 'POST', input);
        if (page === current && panel.contains(form)) await load('已调整用户信用分');
      } catch (error) {
        form.querySelector('.error').textContent = errorMessage(error);
        save.disabled = false;
        save.textContent = '保存信用调整';
      }
    };
  } catch (error) {
    panel.close();
    notice(errorMessage(error), true);
  }
}

function openPanel(id) {
  const current = page;
  const booking = current === 'bookings';
  const room = current === 'rooms';
  const row = id ? rows.find(item => (item.booking || item).id === id) : {};
  let title, content, submit;
  if (booking) {
    title = '预订详情 #' + id;
    content = detail(row);
    if (row.booking.canCancel) submit = '确认代取消';
  } else {
    title = room ? (id ? '编辑会议室' : '新增会议室') : (id ? '调整账号' : '创建账号');
    content = editor(current, row, catalog);
    if (id || room) {
      content += `<label>状态<select name="enabled"><option value="true">启用</option>
        <option value="false" ${row.enabled === false ? 'selected' : ''}>停用</option></select></label>`;
    }
    submit = id ? '保存修改' : title;
  }
  panel.innerHTML = dialog(title, content, submit);
  const form = panel.querySelector('form');
  form.onsubmit = async event => {
    event.preventDefault();
    const save = form.querySelector('[type=submit]');
    if (!save || save.disabled) return;
    const fields = new FormData(form);
    const input = Object.fromEntries(fields);
    if (room) {
      input.equipmentIds = fields.getAll('equipmentIds').map(Number);
      input.floor = input.floor === '' ? null : Number(input.floor);
      input.capacity = Number(input.capacity);
    }
    if ('enabled' in input) input.enabled = input.enabled === 'true';
    if (booking && !confirm('确认取消预订 #' + id + ' 并释放时段？申请人可以看到原因。')) return;
    if (!room && !booking && id === actor.id && (input.role !== 'ADMIN' || !input.enabled)
        && !confirm('保存后你将退出当前管理员账号，是否继续？')) return;
    const path = booking ? 'bookings/' + id + '/cancel' : id ? current + '/' + id : current;
    save.disabled = true;
    save.textContent = '提交中…';
    try {
      await api.admin(path, booking || !id ? 'POST' : 'PUT', input);
      if (page === current && panel.contains(form)) await load(booking ? '已取消预订' : '已保存');
    } catch (error) {
      form.querySelector('.error').textContent = errorMessage(error);
      save.disabled = false;
      save.textContent = submit;
    }
  };
  panel.showModal();
  panel.scrollTop = 0;
}

$('#filters').onsubmit = event => {
  event.preventDefault();
  const q = Object.fromEntries(new FormData(event.target));
  if (q.from && q.from > q.to) return notice('开始日期不能晚于结束日期', true);
  queries[page] = q;
  load();
};
$('#content').onclick = event => {
  const target = event.target.closest('[data-action]');
  if (!target) return;
  const { action, room, status, id } = target.dataset;
  if (action === 'reset') delete queries[page];
  if (action === 'reset' || action === 'refresh') return load();
  if (action === 'drill') {
    queries.bookings = { ...queries.stats, status: status || '' };
    if (room) queries.bookings.roomId = room;
    return navigate('bookings');
  }
  if (action === 'credit') return openCreditPanel(Number(id));
  openPanel(Number(id));
};
panel.onclick = event => {
  if (event.target.closest('[data-do="close"]')) panel.close();
};
panel.onclose = () => panel.replaceChildren();
$('#logout').onclick = async () => {
  try {
    await api.logout();
    location.replace('/');
  } catch (error) {
    notice(errorMessage(error), true);
  }
};

async function start() {
  try {
    actor = await api.me();
    if (!actor.admin) return location.replace('/');
    $('#operator').textContent = actor.displayName;
    $('nav').innerHTML = Object.entries(pages).map(([key,[label,image]]) =>
      `<a href="#${key}">${icon(image)}${label}</a>`).join('');
    window.addEventListener('hashchange', () => load());
    await load();
  } catch (error) {
    notice(errorMessage(error), true);
  }
}
// 从历史缓存恢复或切回标签页时，先复核会话再继续使用。
window.addEventListener('pageshow', e => { if (e.persisted) location.reload(); });
document.addEventListener('visibilitychange', async () => {
  if (document.hidden || !actor) return;
  try {
    const current = await api.me();
    if (!current.admin || current.id !== actor.id) location.replace('/');
  } catch (error) {
    notice(errorMessage(error), true);
  }
});
start();
