import { apiService } from './api-service.js';
const offline = new URLSearchParams(location.search).get('demo') === '1';
const service = offline ? (await import('./demo-service.js')).demoService : apiService;
const nowMs = service.now ?? Date.now;
import {
  today,
  shiftDay,
  stamp,
  policy,
  slots,
  time,
  features,
  recommend,
  timeError,
  available,
  checkable,
} from './rules.js';
import {
  icon,
  esc,
  button,
  timeOptions,
  monthView,
  toolbar,
  results,
  details,
  roomHead,
  safeRoom,
  formatDuration,
  checkInHint,
  filterChips,
  records,
  recordActions,
  recordStatus,
} from './views.js';

const $ = (selector) => document.querySelector(selector);
const panel = $('#panel'),
  popup = $('#popup'),
  main = $('#main');
const initialFilters = {
  start: null,
  end: null,
  size: 0,
  needs: [],
  building: '',
  query: '',
  onlyFav: false,
};
const s = {
  ...initialFilters,
  day: today(),
  month: today().slice(0, 7),
  page: 'rooms',
  view: 'list',
  recDay: '',
  recStatus: '',
  favs: [],
  rooms: [],
  mine: [],
};
let afterLogin,
  draft,
  toastId,
  version = 0;
const findRoom = (id) => s.rooms.find((r) => r.id === id);
const findBooking = (id) => s.mine.find((b) => b.id === id);
const favKey = () => (offline ? 'huixu.favorites.' : 'huixu.live.favorites.') + (s.user?.id || 'guest');
const slotEnd = slots.slice(1).concat(policy.close);
const pastCutoff = (day, now = s.now ?? nowMs()) => {
  const cur = today(now);
  if (day < cur) return policy.close;
  if (day === cur) return Math.floor((now - stamp(day, 0)) / 60000);
  return -1;
};
const printClock = (ms) =>
  new Date(ms).toLocaleTimeString('zh-CN', {
    timeZone: 'Asia/Shanghai',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
function notify(text) {
  $('#toast').textContent = text;
  clearTimeout(toastId);
  toastId = setTimeout(() => ($('#toast').textContent = ''), 3600);
}
function dialog(el, title, content) {
  el.innerHTML = `<div class="dialog-header"><h2 id="${el.id}Title">${title}</h2>${button('close', 'x', '关闭')}</div><div class="dialog-body">${content}</div>`;
  if (!el.open) el.showModal();
  el.scrollTop = 0;
}
function closePanel() {
  panel.close();
  popup.close();
}
function showError(el, message) {
  el.textContent = message;
  el.scrollIntoView({ block: 'nearest' });
}
function showMonth() {
  $('#month').innerHTML = monthView(s.month, s.day, s.now);
}
function syncFilterDirty() {
  const findBtn = $('#filters .find');
  if (!findBtn) return;
  const start = $('#from')?.value ? Number($('#from').value) : null;
  const end = $('#to')?.value ? Number($('#to').value) : null;
  const size = Number($('#people')?.value) || 0;
  const needs = [...document.querySelectorAll('[name=gear]:checked')].map((i) => i.value);
  const sameNeeds =
    needs.length === s.needs.length && needs.every((item) => s.needs.includes(item));
  const dirty = start !== s.start || end !== s.end || size !== s.size || !sameNeeds;
  findBtn.classList.toggle('is-dirty', dirty);
}
function setRange() {
  const cutoff = pastCutoff(s.day);
  $('#from').innerHTML = timeOptions(slots, s.start, '开始时间', cutoff);
  $('#to').innerHTML = timeOptions(
    slotEnd.filter((v) => v > (s.start ?? -1)),
    s.end,
    '结束时间',
  );
  $('#people').value = s.size || '';
  const devices = offline ? features : [...new Set(s.rooms.flatMap((r) => r.equipment).concat(s.needs))];
  $('#equipment').innerHTML = devices
    .map(
      (f) =>
        `<label><input type="checkbox" name="gear" value="${esc(f)}" ${s.needs.includes(f) ? 'checked' : ''}>${esc(f)}</label>`,
    )
    .join('');
  syncFilterDirty();
}
function list() {
  const { output, count } = results(s);
  const scroll = $('.calendar-wrap')?.scrollLeft || 0;
  const activeBar = $('#active-filters');
  if (activeBar) activeBar.innerHTML = filterChips(s);
  $('#results').innerHTML = output;
  $('#count').textContent = '共 ' + count + ' 间';
  if ($('.calendar-wrap')) $('.calendar-wrap').scrollLeft = scroll;
}
function updateNavBadge() {
  const btn = $('nav [data-do="mine"]');
  if (!btn) return;
  const pending = s.mine.filter((b) => checkable(b, s.now ?? nowMs())).length;
  btn.innerHTML =
    icon('calendar-check-2') +
    '我的预订' +
    (pending ? `<span class="nav-badge" aria-label="有 ${pending} 笔待签到">待签到 ${pending}</span>` : '');
}
function render() {
  document.body.classList.remove('signed-out');
  $('#admin-link').hidden = offline || !s.user?.admin;
  $('.demo').textContent = offline ? '本地演示' : s.user?.admin ? '管理员' : '普通用户';
  document.body.classList.toggle('mine', s.page === 'mine');
  $('#identity').innerHTML = s.user
    ? `<span class="avatar">${esc(s.user.name.split('_').at(-1).slice(0, 1).toUpperCase())}</span><span class="account-name">${esc(s.user.name)}</span>${icon('chevron-down')}`
    : `${icon('user-round')}登录`;
  $('nav [data-do="home"]').setAttribute('aria-current', s.page === 'rooms' ? 'page' : 'false');
  $('nav [data-do="mine"]').setAttribute('aria-current', s.page === 'mine' ? 'page' : 'false');
  updateNavBadge();
  if (s.page === 'mine') {
    main.innerHTML = records(s);
    return;
  }
  main.innerHTML = toolbar(s);
  showMonth();
  list();
}
function signedOut(message = '') {
  ++version;
  closePanel();
  popup.replaceChildren();
  panel.replaceChildren();
  delete panel.dataset.record;
  draft = afterLogin = null;
  Object.assign(s, initialFilters, {
    user: null,
    mine: [],
    rooms: [],
    page: 'rooms',
    favs: [],
    recDay: '',
    recStatus: '',
  });
  main.replaceChildren();
  $('#identity').replaceChildren();
  document.body.className = 'signed-out';
  const form = $('#sign-in');
  form.reset();
  const pw = form.elements.password;
  if (pw) pw.type = 'password';
  const toggleBtn = form.querySelector('.toggle-pw');
  if (toggleBtn) {
    toggleBtn.innerHTML = icon('eye');
    toggleBtn.setAttribute('aria-pressed', 'false');
    toggleBtn.setAttribute('aria-label', '显示密码');
    toggleBtn.title = '显示密码';
  }
  form.querySelector('.error').textContent = message;
  const submit = form.querySelector('button[type="submit"]');
  if (submit) {
    submit.disabled = false;
    submit.textContent = '登录';
  }
  setRange();
}
function handleError(error) {
  if (!offline && error.code === 'AUTH') signedOut(s.user ? '登录已过期，请重新登录。' : '');
  else if (document.body.classList.contains('signed-out')) signedOut(error.message);
  else notify(error.message);
}
async function refresh(changes = {}) {
  const token = ++version;
  const previous = s.user?.id;
  const next = { ...s, ...changes };
  const data = await service.snapshot(next.day, next);
  if (token !== version) return false;
  if (previous && previous !== data.user?.id) {
    signedOut('当前账号已切换，请重新登录。');
    return false;
  }
  Object.assign(s, changes, data);
  if (!s.user) s.page = 'rooms';
  if (!previous) setRange();
  s.favs = JSON.parse(localStorage.getItem(favKey()) || '[]');
  render();
  return true;
}
async function go(day) {
  const changes = { day, month: day.slice(0, 7) };
  const expired = s.start != null && stamp(day, s.start) <= nowMs();
  if (expired) Object.assign(changes, { start: null, end: null });
  const applied = await refresh(changes);
  if (applied) setRange();
  return applied;
}
function reset() {
  ++version;
  Object.assign(s, initialFilters);
  document.body.classList.remove('filters-open');
  setRange();
  $('.filters-error')?.remove();
  render();
}
async function applyFilters() {
  $('.filters-error')?.remove();
  const start = $('#from').value ? Number($('#from').value) : null;
  const end = $('#to').value ? Number($('#to').value) : null;
  if (start != null || end != null) {
    const msg =
      end == null || start == null
        ? '请选择完整的起止时间'
        : timeError({ day: s.day, start, end }, nowMs());
    if (msg) {
      $('.range').insertAdjacentHTML(
        'afterend',
        '<p class="error filters-error" role="alert">' + msg + '</p>',
      );
      return;
    }
  }
  const changes = {
    start,
    end,
    size: Number($('#people').value),
    needs: [...document.querySelectorAll('[name=gear]:checked')].map((i) => i.value),
  };
  await refresh(changes);
  syncFilterDirty();
  document.body.classList.remove('filters-open');
  $('.mobile-filter')?.setAttribute('aria-expanded', 'false');
  window.scrollTo(0, 0);
}
function auth(resume) {
  if (!offline) return signedOut('请重新登录。');
  afterLogin = resume;
  dialog(
    popup,
    '登录会序',
    `<form id="login" method="post">
    <label>账号<input autocomplete="username" name="account" placeholder="输入演示账号" required autofocus></label>
    <label>密码<div class="password-field"><input autocomplete="current-password" name="password" type="password" placeholder="输入演示密码" required><button type="button" class="plain toggle-pw" data-do="toggle-password" aria-label="显示密码" aria-pressed="false" title="显示密码">${icon('eye')}</button></div></label>
    <p role="alert" class="error"></p>
    <button class="primary full" type="submit">登录</button>
    <div class="demo-accounts"><strong>本地演示账号</strong><p>密码均为 demo，请勿输入真实凭据。</p><div class="line"><button type="button" data-do="demo" data-id="demo1" class="outline">陈林 · demo1</button><button type="button" data-do="demo" data-id="demo2" class="outline">李悦 · demo2</button></div></div>
    </form>`,
  );
}
function mine() {
  if (!s.user) return auth(mine);
  closePanel();
  Object.assign(s, { page: 'mine', recDay: '', recStatus: '' });
  document.body.classList.remove('filters-open');
  window.scrollTo(0, 0);
  return refresh();
}
function account() {
  if (!s.user) return auth();
  dialog(
    popup,
    '当前账号',
    `<p>${esc(s.user.name)}　${s.user.admin ? '管理员' : '普通用户'} · ${esc(s.user.id)}</p><p class="muted">${offline ? '本地演示数据仅保存在当前浏览器中。' : '退出后需重新登录才能访问会议室和个人预订。'}</p><button class="outline full" data-do="logout">${icon('log-out')}退出登录</button>`,
  );
}
function help() {
  dialog(
    popup,
    '预订说明',
    `<h3>如何预订</h3><p>选择日期，点击可订时段或「预订」。指定时间、人数和设备后查找，可优先看到最多三间合适的会议室。</p><h3>取消与签到</h3><p>开始前且未签到时可取消。请在开始前 10 分钟至开始后 15 分钟内签到，超时将释放时段。</p><h3>时间和数据</h3><p>时间按北京时间显示，会议室图片仅作示意。${offline ? '当前为离线演示，预订仅保存在本浏览器。' : '可用性以服务端提交结果为准。'}</p>`,
  );
}

async function newDraft(id, start, copy) {
  delete panel.dataset.record;
  let r = findRoom(id);
  if (!r?.enabled) return notify('这间会议室已停用');
  const now = nowMs();

  let day = s.day;
  let at = start ?? s.start;
  if (copy) {
    day = today(now);
    at = null;
    if (day !== s.day) r = (await service.snapshot(day)).rooms.find((room) => room.id === id);
  }
  function firstFree() {
    return slots.find((t) => stamp(day, t) > now && available(r, { start: t, end: t + policy.step }));
  }
  if (at == null) at = firstFree();
  if (at == null || stamp(day, at) <= now) {
    return dialog(
      panel,
      '当天已无可订时段',
      roomHead(r) +
        '<p>请在列表或日历中切换日期，重新选择空闲时段。</p><button class="primary full" data-do="tomorrow" data-id="' +
        shiftDay(day < today(now) ? today(now) : day, 1) +
        '">查看下一天</button>',
    );
  }
  const end = !copy && s.start === at ? s.end : at + policy.step;
  draft = {
    roomId: id,
    day,
    start: at,
    end,
    title: copy?.title || '',
    size: copy?.size || s.size || 1,
    needs: copy ? [] : s.needs.slice(),
    requestId: crypto.randomUUID(),
  };
  bookingScreen();
}
function durationBar(start, end) {
  const current = end - start;
  const presets = [
    [30, '30 分钟'],
    [60, '1 小时'],
    [90, '1.5 小时'],
    [120, '2 小时'],
  ];
  return `<div class="duration-bar"><span class="duration-text">${icon('clock-3')}共 ${formatDuration(current)}</span><div class="duration-chips">${presets
    .map(
      ([m, label]) =>
        `<button type="button" data-do="duration" data-id="${m}" aria-pressed="${current === m}" ${start + m > policy.close ? 'disabled' : ''}>${label}</button>`,
    )
    .join('')}</div></div>`;
}
function bookingScreen() {
  const d = draft,
    r = findRoom(d.roomId);
  const cutoff = pastCutoff(d.day, nowMs());
  dialog(
    panel,
    '预订会议室',
    `${roomHead(r)}
    <form id="booking">
      <label>会议主题<input type="text" name="title" maxlength="${offline ? 60 : 120}" placeholder="请输入会议主题" value="${esc(d.title)}" required></label>
      <label>预订日期<input type="date" name="day" min="${today(nowMs())}" value="${d.day}" required></label>
      <div class="pair"><label>开始时间<select name="start">${timeOptions(slots, d.start, '', cutoff)}</select></label>
      <label>结束时间<select name="end">${timeOptions(
        slotEnd.filter((t) => t > d.start),
        d.end,
      )}</select></label></div>
      <div id="durationBox">${durationBar(d.start, d.end)}</div>
      <label>参会人数（最多 ${r.capacity} 人）<input type="number" name="size" min="1" max="${r.capacity}" value="${d.size}" required></label>
      <p class="muted">北京时间 · 请在会议开始后 15 分钟内完成签到。</p>
      <p class="error" role="alert"></p><div id="options"></div>
      <button class="primary full" type="submit">${s.user ? '确认预订' : '登录后继续'}</button>
    </form>`,
  );
}
async function submitBooking(form) {
  const data = new FormData(form);
  Object.assign(draft, {
    title: data.get('title').trim(),
    day: data.get('day'),
    start: +data.get('start'),
    end: +data.get('end'),
    size: +data.get('size'),
  });
  const err = form.querySelector('.error');
  const msg = timeError(draft, nowMs());
  if (!draft.title || msg) return showError(err, !draft.title ? '请填写会议主题' : msg);
  if (!s.user)
    return auth(() => {
      bookingScreen();
      notify('登录成功，请确认预订信息');
    });
  const submit = form.querySelector('button[type="submit"]');
  if (submit.disabled) return;
  submit.disabled = true;
  submit.textContent = '提交中…';
  const req = { ...draft };
  try {
    const saved = await service.reserve(req);
    if (!panel.open || !form.isConnected) {
      await refresh();
      return notify('已预订 ' + saved.id);
    }
    try {
      if (await go(req.day)) record(saved.id, true);
    } catch (error) {
      closePanel();
      if (error.code === 'AUTH') return handleError(error);
      notify('预订已成功，编号 ' + saved.id + '。刷新失败，请稍后查看我的预订。');
    }
  } catch (e) {
    if (e.code === 'AUTH') return auth(bookingScreen);
    if (e.code !== 'CONFLICT') return showError(err, e.message);
    const alternatives = e.alternatives ?? recommend((await service.snapshot(req.day)).rooms, req);
    if (!(await refresh()) || !form.isConnected) return;
    err.textContent = '';
    form.dataset.conflicted = '1';
    submit.disabled = true;
    submit.textContent = alternatives.length ? '请先选择上方替代房间或调整时间' : '请先调整预订时间后再确认';
    form.querySelector('#options').innerHTML =
      `<div class="conflict-banner" role="alert">${icon('circle-alert')}<div><strong>该时段已被抢订</strong><p>已为你保留会议主题、时间和人数，可直接切换下方可用房间，或修改时间。</p></div></div>` +
      (alternatives.length
        ? '<h3>同一时段的其他会议室</h3>' +
          alternatives
            .map((r) => {
              const reason = r.reason || `可坐 ${r.capacity} 人，余 ${r.capacity - req.size} 座`;
              const loc = (r.location || r.building || '') + (r.roomNo ? ' ' + r.roomNo : '');
              const eq = r.equipment?.length ? ' · ' + r.equipment.join('、') : '';
              return `<button type="button" class="alt" data-do="alternative" data-id="${esc(r.id)}"><span class="alt-copy"><strong>${esc(r.name)}</strong><small>${esc(loc)}${esc(eq)}</small><em class="alt-reason">${esc(reason)}</em></span><span class="alt-go">选这间${icon('arrow-right')}</span></button>`;
            })
            .join('')
        : '<p class="muted">同一时段没有满足条件的其他会议室，请调整预订时间。</p>');
    form.querySelector('#options').scrollIntoView({ block: 'nearest' });
  } finally {
    if (!form.dataset.conflicted) {
      submit.disabled = false;
      submit.textContent = s.user ? '确认预订' : '登录后继续';
    }
  }
}
function record(id, success = false) {
  const b = findBooking(id);
  if (!b) return notify('未找到预订记录');
  const r = safeRoom(s, b);
  const opens = b.checkInOpensAt ? printClock(b.checkInOpensAt) : offline ? time(b.start - policy.early) : null;
  const deadline = b.checkInDeadlineAt ? printClock(b.checkInDeadlineAt) : offline ? time(b.start + policy.late) : null;
  const hint = checkInHint(b, s.now);
  dialog(
    panel,
    success ? '预订成功' : '预订详情',
    `${roomHead(r)}
    <div class="line subject"><h3>${esc(b.title)}</h3>${recordStatus(b)}</div>
    ${hint ? `<div class="checkin-pill detail-pill${hint.urgent ? ' urgent' : ''}">${icon('clock-3')}${esc(hint.text)}</div>` : ''}
    <dl>${[
      ['预订编号', b.id],
      ['日期', b.day],
      ['会议时间', time(b.start) + '–' + time(b.end)],
      ['参会人数', b.size + ' 人'],
      ['预订人', s.user.name],
      ['签到时间', b.checkedAt && printClock(b.checkedAt)],
      ['取消时间', b.cancelledAt && printClock(b.cancelledAt)],
      ['释放时间', b.releasedAt && printClock(b.releasedAt)],
      ['原因', b.reason],
    ]
      .filter(([, value]) => value)
      .map(([key, v]) => `<dt>${key}</dt><dd>${esc(v)}</dd>`)
      .join('')}</dl>
    ${b.status === 'booked' && opens && deadline ? `<p class="muted">签到时间为 ${opens} 至 ${deadline} 前，超时将自动释放。</p>` : ''}
    <div class="record-actions">${recordActions(b, s.now)}${success ? '<button class="primary" data-do="mine">查看我的预订</button>' : ''}</div>`,
  );
  panel.dataset.record = id;
}
function cancel(id) {
  const b = findBooking(id);
  dialog(
    popup,
    '取消这笔预订？',
    `<p>${esc(b.title)}<br>${b.day}　${time(b.start)}–${time(b.end)}</p><p class="muted">取消后将立即释放时段。若要改期，请重新预订，新时段不会自动保留。</p><div class="record-actions"><button data-do="close" class="outline">保留预订</button><button data-do="confirm-cancel" data-id="${esc(id)}" class="primary">确认取消</button></div>`,
  );
}
async function changeBooking(id, action) {
  try {
    await service.change(id, action);
    closePanel();
    notify(action === 'checkin' ? '签到成功' : '已取消预订，时段已释放');
  } catch (e) {
    closePanel();
    if (e.code === 'AUTH') return handleError(e);
    notify(e.message);
  }
  await refresh();
}
const actions = {
  home: () => {
    closePanel();
    s.page = 'rooms';
    window.scrollTo(0, 0);
    return refresh();
  },
  mine,
  account,
  help,
  reset,
  cancel,
  filters: () => {
    const expanded = document.body.classList.toggle('filters-open');
    $('.mobile-filter').setAttribute('aria-expanded', expanded);
    window.scrollTo(0, 0);
    if (expanded) $('#month [aria-pressed=true]')?.focus({ preventScroll: true });
  },
  'prev-month': () => {
    s.month = shiftDay(s.month + '-01', -1).slice(0, 7);
    showMonth();
  },
  'next-month': () => {
    s.month = shiftDay(s.month + '-01', 32).slice(0, 7);
    showMonth();
  },
  tomorrow: (day) => {
    closePanel();
    s.page = 'rooms';
    return go(day);
  },
  date: go,
  prev: () => go(shiftDay(s.day, -1)),
  next: () => go(shiftDay(s.day, 1)),
  today: () => go(today()),
  less: () => {
    $('#people').value = Math.max(0, Number($('#people').value) - 1) || '';
    syncFilterDirty();
  },
  more: () => {
    $('#people').value = Math.min(999, Number($('#people').value) + 1);
    syncFilterDirty();
  },
  'clear-filter': async (key, btn) => {
    const val = btn.dataset.val;
    if (key === 'query') {
      s.query = '';
      if ($('#query')) $('#query').value = '';
      list();
      return;
    }
    if (key === 'building') {
      s.building = '';
      if ($('#building')) $('#building').value = '';
      list();
      return;
    }
    if (key === 'onlyFav') {
      s.onlyFav = false;
      render();
      return;
    }
    const changes = {};
    if (key === 'time') Object.assign(changes, { start: null, end: null });
    if (key === 'size') changes.size = 0;
    if (key === 'need') changes.needs = s.needs.filter((item) => item !== val);
    await refresh(changes);
    setRange();
  },
  'rec-status': (id) => {
    s.recStatus = id;
    render();
  },
  duration: (mins, btn) => {
    const form = btn.closest('form');
    const start = +form.elements.start.value;
    const targetEnd = Math.min(start + Number(mins), policy.close);
    form.elements.end.value = String(targetEnd);
    form.querySelector('#durationBox').innerHTML = durationBar(start, targetEnd);
    clearBookingConflict(form);
  },
  'toggle-password': (_, btn) => {
    const input = btn.closest('.password-field')?.querySelector('input');
    if (!input) return;
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    btn.innerHTML = icon(show ? 'eye-off' : 'eye');
    btn.setAttribute('aria-pressed', String(show));
    btn.setAttribute('aria-label', show ? '隐藏密码' : '显示密码');
    btn.title = show ? '隐藏密码' : '显示密码';
    input.focus();
  },
  view: (id) => {
    s.view = id;
    render();
  },
  favorite: (id) => {
    s.favs = s.favs.includes(id) ? s.favs.filter((v) => v !== id) : s.favs.concat(id);
    localStorage.setItem(favKey(), JSON.stringify(s.favs));
    list();
  },
  'favorite-filter': () => {
    s.onlyFav = !s.onlyFav;
    render();
  },
  details: (id) => {
    delete panel.dataset.record;
    dialog(panel, '会议室详情', details(findRoom(id), s));
  },
  close: (_, b) => b.closest('dialog').close(),
  slot: (id, b) => newDraft(id, +b.dataset.time),
  book: (id) => newDraft(id),
  alternative: (id) => {
    draft.roomId = id;
    draft.requestId = crypto.randomUUID();
    bookingScreen();
  },
  again: (id) => newDraft(findBooking(id).roomId, undefined, findBooking(id)),
  record: (id) => record(id),
  checkin: (id) => changeBooking(id, 'checkin'),
  'confirm-cancel': (id) => changeBooking(id, 'cancel'),
  'all-records': () => {
    s.recDay = s.recStatus = '';
    render();
  },
  demo: (id) => {
    const f = $('#login');
    f.elements.account.value = id;
    f.elements.password.value = 'demo';
    f.requestSubmit();
  },
  logout: async () => {
    await service.logout();
    if (!offline) {
      signedOut();
      return;
    }
    closePanel();
    panel.replaceChildren();
    popup.replaceChildren();
    draft = afterLogin = null;
    s.page = 'rooms';
    s.onlyFav = false;
    await refresh();
    notify('已退出登录');
  },
};
document.addEventListener('click', async (event) => {
  const btn = event.target.closest('button[data-do]');
  if (!btn) {
    if (event.target.matches('dialog')) {
      const { left, right, top, bottom } = event.target.getBoundingClientRect();
      if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom)
        event.target.close();
    }
    return;
  }
  try {
    await actions[btn.dataset.do](btn.dataset.id, btn);
  } catch (error) {
    handleError(error);
  }
});
function clearBookingConflict(form) {
  if (!form) return;
  const opt = form.querySelector('#options');
  if (opt) opt.innerHTML = '';
  const err = form.querySelector('.error');
  if (err) err.textContent = '';
  if (form.dataset.conflicted) {
    delete form.dataset.conflicted;
    const submit = form.querySelector('button[type="submit"]');
    if (submit) {
      submit.disabled = false;
      submit.textContent = s.user ? '确认预订' : '登录后继续';
    }
  }
  if (draft) draft.requestId = crypto.randomUUID();
}
document.addEventListener('input', (e) => {
  const el = e.target;
  if (el.id === 'query') {
    s.query = el.value;
    list();
  }
  if (el.closest('#filters')) syncFilterDirty();
  if (el.closest('#booking')) clearBookingConflict(el.closest('#booking'));
});
document.addEventListener('change', (e) => {
  const el = e.target;
  if (el.id === 'building') {
    s.building = el.value;
    list();
  }
  if (el.id === 'recDay' || el.id === 'recStatus') {
    s[el.id] = el.value;
    render();
  }
  if (el.id === 'from') {
    const t = el.value === '' ? null : Number(el.value);
    $('#to').innerHTML = timeOptions(
      slotEnd.filter((v) => v > (t ?? -1)),
      t == null ? null : Math.min(t + 60, policy.close),
      '结束时间',
    );
  }
  if (el.closest('#filters')) syncFilterDirty();
  if (el.closest('#booking')) {
    const form = el.closest('#booking');
    if (el.name === 'day') {
      const cutoff = pastCutoff(el.value, nowMs());
      let curStart = +form.elements.start.value;
      if (cutoff >= 0 && curStart <= cutoff) {
        curStart = slots.find((t) => t > cutoff) ?? slots.at(-1);
      }
      form.elements.start.innerHTML = timeOptions(slots, curStart, '', cutoff);
      const endValues = slotEnd.filter((v) => v > curStart);
      const curEnd = Math.max(+form.elements.end.value, endValues[0]);
      form.elements.end.innerHTML = timeOptions(endValues, curEnd);
      form.querySelector('#durationBox').innerHTML = durationBar(curStart, curEnd);
    }
    if (el.name === 'start') {
      const startVal = +el.value;
      const values = slotEnd.filter((v) => v > startVal);
      const nextEnd = Math.max(+form.elements.end.value, values[0]);
      form.elements.end.innerHTML = timeOptions(values, nextEnd);
      form.querySelector('#durationBox').innerHTML = durationBar(startVal, nextEnd);
    }
    if (el.name === 'end') {
      form.querySelector('#durationBox').innerHTML = durationBar(+form.elements.start.value, +el.value);
    }
    clearBookingConflict(form);
  }
});
document.addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.target;
  try {
    if (form.id === 'filters') await applyFilters();
    if (form.id === 'sign-in') {
      const submit = form.querySelector('button[type="submit"]');
      if (submit.disabled) return;
      submit.disabled = true;
      submit.textContent = '登录中…';
      form.querySelector('.error').textContent = '';
      try {
        await service.login(form.elements.account.value.trim(), form.elements.password.value);
        form.reset();
        await go(today(nowMs()));
      } finally {
        submit.disabled = false;
        submit.textContent = '登录';
      }
    }
    if (form.id === 'booking') await submitBooking(form);
    if (form.id === 'login') {
      const submit = form.querySelector('button[type="submit"]');
      if (submit.disabled) return;
      submit.disabled = true;
      submit.textContent = '登录中…';
      try {
        const { account, password } = form.elements;
        await service.login(account.value.trim(), password.value);
        popup.close();
        await refresh();
        if (afterLogin) await afterLogin();
        else notify('已登录');
        afterLogin = null;
      } finally {
        submit.disabled = false;
        submit.textContent = '登录';
      }
    }
  } catch (error) {
    if (error.code === 'AUTH') return handleError(error);
    const el = form.querySelector('.error');
    if (el) showError(el, error.message);
    else notify(error.message);
  }
});
// 每间会议室只有一个时段进入 Tab 顺序，可用方向键选取其他空档。
document.addEventListener('keydown', (e) => {
  if (
    e.key === 'Escape' &&
    !popup.open &&
    !panel.open &&
    document.body.classList.contains('filters-open')
  ) {
    actions.filters();
    $('.mobile-filter').focus();
    return;
  }
  if (!e.target.matches('.slot.free')) return;
  const row = [...e.target.parentElement.querySelectorAll('.slot.free')];
  const i = row.indexOf(e.target);
  const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: row.length - 1 }[e.key];
  if (!row[next]) return;
  e.preventDefault();
  e.target.tabIndex = -1;
  row[next].tabIndex = 0;
  row[next].focus();
});
function updateClock() {
  if (document.hidden || (!s.user && !offline) || document.body.classList.contains('signed-out')) return;
  const now = nowMs();

  if (s.start != null && stamp(s.day, s.start) <= now) {
    go(s.day).catch(handleError);
    return;
  }
  const token = version;
  service
    .snapshot(s.day, s)
    .then((data) => {
      if (token !== version) return;
      if (!offline && s.user?.id !== data.user.id) return signedOut('当前账号已切换，请重新登录。');
      if (panel.open && panel.dataset.record && panel.querySelector('dl')) {
        const curr = findBooking(panel.dataset.record);
        const latest = data.mine.find((b) => b.id === panel.dataset.record);
        if (
          curr &&
          (curr.status !== latest?.status ||
            curr.canCancel !== latest?.canCancel ||
            checkable(curr, s.now) !== checkable(latest ?? curr, now) ||
            (s.now < stamp(curr.day, curr.start) && now >= stamp(curr.day, curr.start)))
        ) {
          Object.assign(s, data);
          record(curr.id);
        }
      }
      Object.assign(s, data);
      updateNavBadge();
      if (panel.open && panel.dataset.record && panel.querySelector('.checkin-pill.urgent')) {
        record(panel.dataset.record);
      }
      if (s.page === 'mine') {
        if (!document.activeElement?.matches('input,select')) main.innerHTML = records(s);
      } else if (!document.activeElement?.closest('#results')) list();
    })
    .catch((error) => {
      if (token === version) handleError(error);
    });
}
for (const el of document.querySelectorAll('[data-icon]')) el.outerHTML = icon(el.dataset.icon);
$('a.brand').addEventListener('click', (e) => {
  e.preventDefault();
  actions.home().catch(handleError);
});
setRange();
refresh().catch(handleError);
window.addEventListener('storage', updateClock);
document.addEventListener('visibilitychange', updateClock);
setInterval(updateClock, 30000);
