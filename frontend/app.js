// 查房从 applyFilters 开始，接着由 refresh 取数据、render 更新页面。预订从 newDraft 填表，到 submitBooking 提交。
import { apiService } from './api-service.js';
// 平时直接连 Spring Boot。只有网址带 ?demo=1 时，才加载浏览器里的模拟数据。
const offline = new URLSearchParams(location.search).get('demo') === '1';
const service = offline ? (await import('./demo-service.js')).demoService : apiService;
const nowMs = service.now ?? Date.now;
import {
  today,
  shiftDay,
  stamp,
  policy,
  creditPolicy,
  creditTypeNames,
  creditLevel,
  isLateCancel,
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
// s 记住页面当前的样子。比如选了哪天、查到了哪些房间、自己有哪些预订。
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
// draft 单独存正在填写的预订。刷新房间列表时，用户填到一半的内容还能保留。
let afterLogin,
  draft,
  toastId,
  version = 0;
const findRoom = (id) => s.rooms.find((r) => r.id === id);
const findBooking = (id) => s.mine.find((b) => b.id === id);
// 同一台电脑可能轮流登录不同账号，收藏要按账号分开存，演示数据也单独放。
const favKey = () => (offline ? 'huixu.favorites.' : 'huixu.live.favorites.') + (s.user?.id || 'guest');
const slotEnd = slots.slice(1).concat(policy.close);
// 用分钟数划掉已经过去的时段。昨天全部过期，明天还没开始，所以返回 -1。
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
// 把表单里的值和上一次查房的条件对比。条件改过还没查，就让按钮醒目一点。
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
  // 把已勾选的设备也算进去。即使这次没有房间配备它，用户仍能看到并取消勾选。
  const devices = offline ? features : [...new Set(s.rooms.flatMap((r) => r.equipment).concat(s.needs))];
  $('#equipment').innerHTML = devices
    .map(
      (f) =>
        `<label><input type="checkbox" name="gear" value="${esc(f)}" ${s.needs.includes(f) ? 'checked' : ''}>${esc(f)}</label>`,
    )
    .join('');
  syncFilterDirty();
}
// 只更新查房结果。比如用户已横向滚到下午，刷新后还要停在原处。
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
function renderCreditPill() {
  const pill = $('#credit-pill');
  if (!pill) return;
  if (!s.user) {
    pill.hidden = true;
    return;
  }
  const score = s.user.creditScore ?? creditPolicy.initial;
  const level = creditLevel(score);
  pill.hidden = false;
  pill.className = 'credit-pill ' + level;
  pill.innerHTML =
    icon(level === 'restricted' ? 'circle-alert' : 'circle-check') +
    `<span>信用 ${score} 分${level === 'restricted' ? ' · 受限' : ''}</span>`;
}
// 顶栏、菜单和内容都跟着 s 更新。看个人记录时，就不用再画查房列表了。
function render() {
  document.body.classList.remove('signed-out');
  $('#admin-link').hidden = offline || !s.user?.admin;
  $('.demo').textContent = offline ? '本地演示' : s.user?.admin ? '管理员' : '普通用户';
  document.body.classList.toggle('mine', s.page === 'mine');
  renderCreditPill();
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
// 退出时清掉个人记录和弹窗，并让之前发出去的查询失效，防止旧数据又出现在页面上。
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
  if ($('#credit-pill')) $('#credit-pill').hidden = true;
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
// 比如先点周一再点周二，周一的结果可能更晚回来。每次查询都记个序号，只显示最新那次。
async function refresh(changes = {}) {
  const token = ++version;
  const previous = s.user?.id;
  const next = { ...s, ...changes };
  const data = await service.snapshot(next.day, next);
  if (token !== version) return false;
  // 别的标签页可能换了账号。发现身份变了，先清空原页面，再让用户登录。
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
// 没选时间可以先浏览房间。只要填了开始或结束时间，就得把另一项也填上。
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
// 离线演示允许先选房再登录。resume 记下登录后要接着做的事。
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
  const score = s.user.creditScore ?? creditPolicy.initial;
  const level = creditLevel(score);
  const statusText = level === 'restricted' ? '已限制发起新预订' : level === 'warn' ? '信用预警' : '信用良好';
  dialog(
    popup,
    '当前账号',
    `<p>${esc(s.user.name)}　${s.user.admin ? '管理员' : '普通用户'} · ${esc(s.user.id)}</p>
    <div class="credit-mini ${level}"><span>当前信用分：<strong>${score}</strong> / ${creditPolicy.max}（${statusText}）</span><button type="button" class="outline" data-do="credit">信用明细</button></div>
    <p class="muted">${offline ? '本地演示数据仅保存在当前浏览器中。' : '退出后需重新登录才能访问会议室和个人预订。'}</p>
    <button class="outline full" data-do="logout">${icon('log-out')}退出登录</button>`,
  );
}
async function credit() {
  if (!s.user) return auth(credit);
  popup.close();
  delete panel.dataset.record;
  dialog(panel, '我的信用积分与违约记录', '<p class="muted">正在加载信用记录…</p>');
  const data = await service.credit();
  const score = data.creditScore ?? creditPolicy.initial;
  const level = creditLevel(score);
  const levelText = level === 'restricted' ? '已限制预订' : level === 'warn' ? '信用预警' : '信用良好';
  const rowsHtml = data.records?.length
    ? `<ul class="credit-list">${data.records
        .map((r) => {
          const sign = r.delta > 0 ? '+' : '';
          const tone = r.delta > 0 ? 'pos' : r.delta < 0 ? 'neg' : 'zero';
          const when = r.occurredAt ? r.occurredAt.replace('T', ' ').slice(0, 16) : '';
          return `<li><div class="credit-item-head"><strong>${esc(creditTypeNames[r.changeType] || r.changeType)}</strong><span class="credit-delta ${tone}">${sign}${r.delta} 分</span></div><p class="credit-item-reason">${esc(r.reason)}${r.bookingId ? ` · 预订 #${esc(r.bookingId)}` : ''}</p><div class="credit-item-meta"><span>${esc(when)}</span><span>余额 ${r.balanceAfter} 分${r.operator ? ' · 操作人 ' + esc(r.operator) : ''}</span></div></li>`;
        })
        .join('')}</ul>`
    : '<p class="muted">暂无信用变动或违约记录，继续保持良好履约习惯！</p>';
  dialog(
    panel,
    '我的信用积分与违约记录',
    `<div class="credit-card ${level}">
      <div class="credit-score-main"><strong>${score}</strong><small>/ ${creditPolicy.max} 分</small></div>
      <div class="credit-score-meta">
        <span class="credit-badge ${level}">${levelText}</span>
        <span>累计违约 ${data.violationCount ?? 0} 次 · 预订门槛 ${data.threshold ?? creditPolicy.threshold} 分</span>
      </div>
    </div>
    ${data.restricted ? `<div class="conflict-banner" role="alert">${icon('circle-alert')}<div><strong>当前账号已限制发起新预订</strong><p>信用分低于 ${data.threshold ?? creditPolicy.threshold} 分无法新建预订，请联系管理员核实后恢复积分。</p></div></div>` : ''}
    <div class="credit-rules">
      <h3>信用积分规则</h3>
      <ul>
        <li>初始信用 <b>100 分</b>（上限 100 分，下限 0 分）</li>
        <li>超时未签到自动释放：<b>-20 分</b>（计 1 次违约）</li>
        <li>开会前 30 分钟内本人取消：<b>-10 分</b>（计 1 次违约）</li>
        <li>按时完成会议签到：<b>+5 分</b>（不超过 100 分）</li>
        <li>信用分低于 <b>60 分</b> 禁止发起新预订，管理员可核实并调整恢复</li>
      </ul>
    </div>
    <h3>变动与违约明细</h3>
    ${rowsHtml}`,
  );
}
function help() {
  dialog(
    popup,
    '预订说明',
    `<h3>如何预订</h3><p>选择日期，点击可订时段或「预订」。指定时间、人数和设备后查找，可优先看到最多三间合适的会议室。</p><h3>取消与签到</h3><p>开始前且未签到时可取消。请在开始前 10 分钟至开始后 15 分钟内签到，超时将释放时段。</p><h3>信用积分与违约</h3><p>初始 100 分：超时未签到扣 20 分，开会前 30 分钟内取消扣 10 分，按时签到奖 5 分；低于 60 分暂限制发起新预订，可联系管理员恢复。</p><h3>时间和数据</h3><p>时间按北京时间显示，会议室图片仅作示意。${offline ? '当前为离线演示，预订仅保存在本浏览器。' : '可用性以服务端提交结果为准。'}</p>`,
  );
}

// 列表点“预订”、日历点空档和“再次预订”都从这里打开表单，此时还没有占用房间。
async function newDraft(id, start, copy) {
  delete panel.dataset.record;
  let r = findRoom(id);
  if (!r?.enabled) return notify('这间会议室已停用');
  const now = nowMs();

  let day = s.day;
  let at = start ?? s.start;
  // 再次预订沿用房间、主题和人数。时间从今天的空档里找，旧单的设备要求不带过来。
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
    // 同一份内容重试时沿用这个请求编号，后端就能认出重复请求。成功后才会拿到预订编号。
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
// 每次打开或换房，都从草稿把表单填回去，再按当前房间的容量限制人数。
function bookingScreen() {
  const d = draft,
    r = findRoom(d.roomId);
  const cutoff = pastCutoff(d.day, nowMs());
  const restricted = s.user && (s.user.creditScore ?? creditPolicy.initial) < creditPolicy.threshold;
  dialog(
    panel,
    '预订会议室',
    `${roomHead(r)}
    ${restricted ? `<div class="conflict-banner" role="alert">${icon('circle-alert')}<div><strong>当前信用分 ${s.user.creditScore} 分，已限制发起新预订</strong><p>信用分低于 ${creditPolicy.threshold} 分无法提交预订，请联系管理员核实恢复。</p></div></div>` : ''}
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
// 先把表单内容存进草稿。就算提交时被别人抢先，换房也不用重新输入主题和人数。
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
  // 先挡住本页面的连续点击。两个人同时抢同一间房，最终由后端加锁检查。
  if (submit.disabled) return;
  submit.disabled = true;
  submit.textContent = '提交中…';
  // 记住本次实际提交的内容。等接口返回时，用户可能已经关掉表单或开始填下一笔。
  const req = { ...draft };
  try {
    const saved = await service.reserve(req);
    if (!panel.open || !form.isConnected) {
      await refresh();
      return notify('已预订 ' + saved.id);
    }
    // 走到这里预订已经成功。即使接下来刷新失败，也要把编号告诉用户，避免重复下单。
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
    // 优先用服务端给的备选。空数组表示确实没有房间，只有没给备选数据时才在本地重算。
    const alternatives = e.alternatives ?? recommend((await service.snapshot(req.day)).rooms, req);
    if (!(await refresh()) || !form.isConnected) return;
    err.textContent = '';
    // 先禁用确认按钮，避免原样再提交。换房或修改条件后才能再次确认。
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
  const late = isLateCancel(b, s.now ?? nowMs());
  dialog(
    popup,
    '取消这笔预订？',
    `<p>${esc(b.title)}<br>${b.day}　${time(b.start)}–${time(b.end)}</p>
    ${late ? `<div class="late-warn" role="alert">${icon('circle-alert')}<span>距会议开始不足 ${creditPolicy.lateCancelMinutes} 分钟，此时取消属于临近取消，将扣除 ${Math.abs(creditPolicy.lateCancel)} 信用分。</span></div>` : ''}
    <p class="muted">取消后将立即释放时段。若要改期，请重新预订，新时段不会自动保留。</p><div class="record-actions"><button data-do="close" class="outline">保留预订</button><button data-do="confirm-cancel" data-id="${esc(id)}" class="primary">确认取消</button></div>`,
  );
}
// 签到和取消都要先等服务端确认，再关掉弹窗、显示操作结果。
async function changeBooking(id, action) {
  const prevScore = s.user?.creditScore ?? creditPolicy.initial;
  const target = findBooking(id);
  const wasLate = action === 'cancel' && target && isLateCancel(target, s.now ?? nowMs());
  try {
    await service.change(id, action);
    closePanel();
    if (action === 'checkin') {
      notify(prevScore < creditPolicy.max ? `签到成功，信用分 +${Math.min(creditPolicy.checkInReward, creditPolicy.max - prevScore)}` : '签到成功');
    } else {
      notify(wasLate ? `已取消预订（临近取消扣除 ${Math.abs(creditPolicy.lateCancel)} 信用分）` : '已取消预订，时段已释放');
    }
  } catch (e) {
    closePanel();
    if (e.code === 'AUTH') return handleError(e);
    notify(e.message);
  }
  // 操作失败也要重新查。比如签到时刚好过了截止时间，后台可能已经释放了房间。
  await refresh();
}
// 按钮上的 data-do 决定调用哪一项，data-id 告诉它具体是哪间房或哪笔预订。
const actions = {
  home: () => {
    closePanel();
    s.page = 'rooms';
    window.scrollTo(0, 0);
    return refresh();
  },
  mine,
  account,
  credit,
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
  // 关键词、位置和收藏可以直接在当前列表里筛。时段、人数或设备变了，要重新查房。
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
  // 点“选这间”只把草稿换到新房间，换一个请求编号。用户再次确认后才真正发请求。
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
// 列表会反复重画，所以统一在页面上接收点击。点到按钮里的图标，也能往上找到按钮。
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
// 表单一改，之前的备选房间就可能不合适了。清掉旧提示，同时给新内容换个请求编号。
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
  // 改开始时间时，结束时间只能往后选。默认留一小时，最晚到闭馆。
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
// 拦住浏览器默认的整页跳转，根据表单的 id 分别处理查房、登录和预订。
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
// 定期查一下预订有没有变化。真正的超时释放由后端执行，关掉网页也照常处理。
function updateClock() {
  if (document.hidden || (!s.user && !offline) || document.body.classList.contains('signed-out')) return;
  const now = nowMs();

  if (s.start != null && stamp(s.day, s.start) <= now) {
    go(s.day).catch(handleError);
    return;
  }
  // 后台刷新期间如果用户又选了日期，就丢掉这次旧结果。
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
      renderCreditPill();
      updateNavBadge();
      if (panel.open && panel.dataset.record && panel.querySelector('.checkin-pill.urgent')) {
        record(panel.dataset.record);
      }
      // 用户正在输入或用键盘选时段时，先别替换那块内容，否则光标和焦点会丢。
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
// 先填好筛选框，再向服务端查当前账号和房间。切回标签页或每隔 30 秒都会尝试更新。
setRange();
refresh().catch(handleError);
window.addEventListener('storage', updateClock);
document.addEventListener('visibilitychange', updateClock);
setInterval(updateClock, 30000);
