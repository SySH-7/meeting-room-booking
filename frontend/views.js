// 这个文件把房间、预订和筛选条件拼成页面内容。画面上的按钮交给 app.js 处理。
import {
  features,
  slots,
  policy,
  statusNames,
  today,
  time,
  stamp,
  shiftDay,
  overlaps,
  available,
  eligible,
  recommend,
  checkable,
  cancellable,
  isActive,
} from './rules.js';

// 会议主题里可能有 < 或引号。先转义，浏览器就会把它们当普通文字显示。
export const esc = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
export const icon = (name) =>
  `<svg aria-hidden="true" class="icon"><use href="./assets/icons.svg#${name}"></use></svg>`;
export const button = (act, img, label, extra = '') =>
  `<button type="button" class="plain" data-do="${act}" title="${label}" aria-label="${label}" ${extra}>${icon(img)}</button>`;
const option = (id, text, active, disabled = false) =>
  `<option value="${esc(id)}" ${active ? 'selected' : ''} ${disabled ? 'disabled' : ''}>${esc(text)}</option>`;
export const timeOptions = (times, current, hint = '', minTime = -1) =>
  (hint ? option('', hint, current == null) : '') +
  times
    .map((t) => {
      const expired = minTime >= 0 && t <= minTime;
      return option(t, expired ? time(t) + '（已过）' : time(t), current === t, expired && current !== t);
    })
    .join('');
export const dateText = (day) => `${Number(day.slice(5, 7))}月${Number(day.slice(-2))}日`;
const week = '日一二三四五六';
const weekday = (day) => '星期' + week[new Date(day).getUTCDay()];
export const photo = (r) =>
  `<span class="photo" style="--x:${(r.photo % 2) * 100}%;--y:${Math.floor(r.photo / 2) * 50}%" role="img" aria-label="${esc(r.name)}会议室示意图"></span>`;
const location = (r) => esc(r.location || r.building || '未知位置') + (r.roomNo || r.id ? ' ' + esc(r.roomNo ?? r.id) : '');
const roomName = (r) => esc(r.name) + (r.roomNo ? '' : '会议室');
// 历史预订对应的房间可能已经查不到了。这时从预订记录里取房间名和位置，详情仍能打开。
export const safeRoom = (s, b) =>
  s.rooms.find((r) => r.id === b.roomId) ?? {
    id: b.roomId,
    roomNo: b.roomNo ?? '#' + b.roomId,
    name: b.roomName || '会议室 #' + b.roomId,
    building: b.roomLocation || '未知位置',
    location: b.roomLocation || '未知位置',
    capacity: b.size || 0,
    photo: 0,
    equipment: [],
    enabled: false,
  };
export function formatDuration(mins) {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (!h) return `${m} 分钟`;
  return m ? `${h} 小时 ${m} 分钟` : `${h} 小时`;
}
const clockText = (ms) =>
  new Date(ms).toLocaleTimeString('zh-CN', {
    timeZone: 'Asia/Shanghai',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
// 先看现在能不能签到。还没开放时，只在当天临近签到的两小时内提醒用户。
export function checkInHint(b, now) {
  if (b.status !== 'booked') return null;
  const opens = b.checkInOpensAt ?? stamp(b.day, b.start - policy.early);
  const deadline = b.checkInDeadlineAt ?? stamp(b.day, b.start + policy.late);
  if (checkable(b, now)) {
    const left = Math.max(1, Math.ceil((deadline - now) / 60000));
    return { urgent: true, text: `可签到 · 距自动释放剩 ${left} 分钟` };
  }
  if (now < opens && b.day === today(now) && opens - now <= 2 * 3600000) {
    return { urgent: false, text: `将于 ${clockText(opens)} 开放签到` };
  }
  return null;
}
// 把已经用来查房的条件做成小标签，点掉一个就只取消那一项。
export function filterChips(s) {
  const chips = [];
  if (s.start != null && s.end != null)
    chips.push({ key: 'time', val: '', label: `时段 ${time(s.start)}–${time(s.end)}` });
  if (s.size > 0) chips.push({ key: 'size', val: '', label: `至少 ${s.size} 人` });
  for (const item of s.needs) chips.push({ key: 'need', val: item, label: item });
  if (s.building) chips.push({ key: 'building', val: '', label: `位置 ${s.building}` });
  if (s.onlyFav) chips.push({ key: 'onlyFav', val: '', label: '仅看收藏' });
  if (s.query.trim()) chips.push({ key: 'query', val: '', label: `关键词「${s.query.trim()}」` });
  if (!chips.length) return '';
  return `<div class="chips-bar" aria-label="当前已选筛选条件"><span class="chips-label">当前筛选</span>${chips
    .map(
      (c) =>
        `<button type="button" class="chip" data-do="clear-filter" data-id="${esc(c.key)}" data-val="${esc(c.val)}" title="移除此筛选">${esc(c.label)}${icon('x')}</button>`,
    )
    .join('')}<button type="button" class="chips-clear" data-do="reset">清除全部</button></div>`;
}
const gearIcons = ['projector', 'presentation', 'video', 'monitor', 'wifi', 'mic-vocal'];
export function monthView(month, day, now) {
  const first = month + '-01',
    last = shiftDay(first, 32).slice(0, 7) + '-01';
  // 日历从周一开始排。月初前面空下的几格，用上个月的日期补齐。
  const begin = -(new Date(first).getUTCDay() + 6) % 7;
  let html = `<div class="line"><h2>${month.slice(0, 4)}年 ${+month.slice(-2)}月</h2><div>${button('prev-month', 'chevron-left', '上个月')}${button('next-month', 'chevron-right', '下个月')}</div></div><div class="month-grid">${[...'一二三四五六日'].map((w) => '<span>' + w + '</span>').join('')}`;
  const count = Math.ceil(((Date.parse(last) - Date.parse(first)) / 86400000 - begin) / 7) * 7;
  for (let i = 0; i < count; i++) {
    const d = shiftDay(first, begin + i);
    html += `<button data-do="date" data-id="${d}" class="${d === today(now) ? 'today' : ''} ${d.startsWith(month) ? '' : 'adjacent'}" aria-label="${d}" aria-pressed="${d === day}">${Number(d.slice(-2))}</button>`;
  }
  return html + '</div>';
}
export function toolbar(s) {
  return `<div class="toolbar">
    <div class="day-title"><h1>${dateText(s.day)}</h1><span>${weekday(s.day)}</span>
      <div class="arrows">${button('prev', 'chevron-left', '前一天')}${button('next', 'chevron-right', '后一天')}</div>
      <button class="today-btn" data-do="today">今天</button>
    </div>
    <div class="tools">
      <label class="search">${icon('search')}<input id="query" type="search" aria-label="搜索会议室" placeholder="搜索名称或位置" value="${esc(s.query)}"></label>
      <button class="mobile-filter" data-do="filters" aria-controls="side" aria-expanded="${document.body.classList.contains('filters-open')}">${icon('sliders-horizontal')}${s.size || s.needs.length || s.start ? '已筛选' : '筛选'}</button>
      <div class="toggle">${[
        ['list', 'list', '列表'],
        ['calendar', 'calendar-days', '日历'],
      ]
        .map(
          ([key, img, name]) =>
            `<button data-do="view" data-id="${key}" aria-pressed="${s.view === key}">${icon(img)}${name}</button>`,
        )
        .join('')}</div>
    </div></div>
    <div class="line subbar"><div class="quick">
      <label class="building">${icon('building-2')}<select aria-label="位置" id="building">${option('', '全部位置', !s.building) + [...new Set(s.rooms.map((r) => r.building))].map((b) => option(b, b, s.building === b)).join('')}</select>${icon('chevron-down')}</label>
      <button data-do="favorite-filter" aria-pressed="${s.onlyFav}">${icon('heart')}仅看收藏</button>
      <span id="count" aria-live="polite"></span>
    </div><div class="legend"><span class="l-free">可预订</span><span class="l-mine">我的预订</span><span class="l-busy">已占用</span><span class="l-past">已过期</span></div></div>
    <div id="active-filters"></div>
    <div id="results"></div>`;
}
// 列表和日历共用同一条时间轴。big 控制是否把连续占用的几格画成一整条。
export function timeline(r, s, big = false) {
  if (!r.enabled) return '<div class="disabled-track">会议室已停用</div>';
  let focusable = true;
  // 先从我的预订里找出自己的时段，点它能看详情。别人的会议只显示占用时间。
  const myBookings = (s.mine || []).filter(
    (b) => b.roomId === r.id && b.day === s.day && isActive(b),
  );
  const mineAt = (t) => myBookings.find((b) => b.start <= t && t < b.end);
  const busyAt = (t) => r.busy.some((b) => overlaps(b, { start: t, end: t + policy.step }));
  const cells = slots
    .map((t, idx) => {
      const end = t + policy.step;
      const mine = mineAt(t);
      const busy = !mine && busyAt(t);
      const hourEnd = idx % 2 === 1 && idx < slots.length - 1 ? ' hour-end' : '';
      if (big && mine) {
        // 一场会只在第一格画一次，让它横跨后面的格子，避免把同一条记录画好几遍。
        if (mine.start !== t) return '';
        const count = Math.max(1, (mine.end - mine.start) / policy.step);
        return `<button type="button" data-do="record" data-id="${esc(mine.id)}" class="slot mine-slot group" style="grid-column:span ${count}" title="我的预订：${esc(mine.title)}（${time(mine.start)}–${time(mine.end)}）"><strong>${esc(mine.title)}</strong><small>${time(mine.start)}–${time(mine.end)}</small></button>`;
      }
      if (big && busy) {
        const prevT = t - policy.step;
        if (prevT >= policy.open && !mineAt(prevT) && busyAt(prevT)) return '';
        let spanEnd = end;
        while (spanEnd < policy.close && !mineAt(spanEnd) && busyAt(spanEnd)) spanEnd += policy.step;
        const count = (spanEnd - t) / policy.step;
        return `<span class="slot busy group" style="grid-column:span ${count}" title="${time(t)}–${time(spanEnd)} 已占用"><span>已占用</span>${count >= 3 ? `<small>${time(t)}–${time(spanEnd)}</small>` : `<small>${time(t)}</small>`}</span>`;
      }
      const reason = mine
        ? `我的预订：${mine.title}`
        : busy
          ? '已占用'
          : (r.states ? r.states.get(t) !== 'FREE' : stamp(s.day, t) <= s.now)
            ? '已过期'
            : '可预订';
      const index = focusable && reason === '可预订' ? 0 : -1;
      if (index === 0) focusable = false;
      const active = reason === '可预订';
      const selected = s.start != null && s.start <= t && t < s.end;
      const label = time(t) + '–' + time(end) + ' ' + reason;
      if (!big && mine) {
        return `<button type="button" data-do="record" data-id="${esc(mine.id)}" aria-label="${roomName(r)} ${esc(label)}" data-tip="${esc(label)}" class="slot mine-slot${hourEnd}"></button>`;
      }
      return `<button type="button" data-do="slot" data-id="${esc(r.id)}" data-time="${t}" aria-label="${roomName(r)} ${esc(label)}" tabindex="${index}" data-tip="${esc(label)}" class="slot ${active ? 'free' : busy ? 'busy' : 'past'} ${selected ? 'chosen' : ''}${hourEnd}" ${active ? '' : 'disabled'}><span>${active ? '+' : ''}</span></button>`;
    })
    .join('');
  let nowLine = '';
  if (s.day === today(s.now)) {
    const nowMin = (s.now - stamp(s.day, 0)) / 60000;
    if (nowMin >= policy.open && nowMin <= policy.close) {
      // 比如今天开放 14 小时，已经过了 7 小时，表示当前时刻的线就画在正中间。
      const pct = ((nowMin - policy.open) / (policy.close - policy.open)) * 100;
      nowLine = `<span class="now-line" style="left:${pct.toFixed(2)}%" title="当前时间 ${time(Math.floor(nowMin))}" aria-hidden="true"></span>`;
    }
  }
  const labels = (
    big ? slots.filter((_, i) => i % 2 === 0) : [480, 600, 720, 840, 960, 1080, 1200]
  ).concat(policy.close);
  return `<div class="timeline"><div class="track">${cells}${nowLine}</div><div class="ticks">${labels.map((t) => `<span style="left:${((t - policy.open) / (policy.close - policy.open)) * 100}%">${time(t)}</span>`).join('')}</div></div>`;
}
// 选了时段就看那一整段能不能订。没选时段时，今天显示的“空闲中”只代表此刻。
export function roomStatus(r, s) {
  if (!r.enabled) return '<span class="state">已停用</span>';
  if (s.start != null) return '<span class="state ok">时段可订</span>';
  if (s.day < today(s.now)) return '<span class="state">已过期</span>';
  if (s.day === today(s.now)) {
    const t = (s.now - stamp(s.day, 0)) / 60000;
    if (t >= policy.close) return '<span class="state">已闭馆</span>';
    if (t >= policy.open)
      return r.busy.some((b) => b.start <= t && t < b.end)
        ? '<span class="state used">使用中</span>'
        : '<span class="state ok">空闲中</span>';
  }
  return '<span class="state ok">开放预订</span>';
}
export const meta = (r) =>
  `<span>${icon('map-pin')}${location(r)}</span><span>${icon('users-round')}${r.capacity} 人</span>`;
function roomRow(r, s, rank) {
  const fav = s.favs.includes(r.id);
  const reasonText =
    rank >= 0
      ? `${r.reason && s.size ? esc(r.reason) : s.size ? '余 ' + (r.capacity - s.size) + ' 座' : '可容纳 ' + r.capacity + ' 人'}${!(r.reason && s.size) && s.needs.length ? '，配有' + s.needs.map(esc).join('、') : ''}`
      : '';
  return `<article class="room-row${rank >= 0 ? ' is-recommended' : ''}${rank === 0 ? ' is-top-pick' : ''}">
    <button class="image-btn" data-do="details" data-id="${esc(r.id)}" aria-label="查看${roomName(r)}详情">${photo(r)}</button>
    <div class="room-copy">
      <div class="room-top"><div class="room-id"><button class="rname" data-do="details" data-id="${esc(r.id)}">${roomName(r)}</button>
      ${roomStatus(r, s)}</div>
      <div class="row-actions">${button('favorite', 'heart', fav ? '取消收藏' : '收藏会议室', `data-id="${esc(r.id)}" aria-pressed="${fav}"`)}
      <button class="primary book" data-do="book" data-id="${esc(r.id)}" ${!r.enabled || s.day < today(s.now) ? 'disabled' : ''}>预订</button></div></div>
      <div class="meta">${meta(r)}<span class="equipment">${r.equipment.map(esc).join('、')}</span></div>
      ${rank >= 0 ? `<div class="reason"><span class="rec-badge">${icon('circle-check')}推荐 ${rank + 1}</span><span>${reasonText}</span></div>` : ''}
    </div>${timeline(r, s)}</article>`;
}
function calendar(rooms, s) {
  return `<div class="calendar-wrap" tabindex="0" aria-label="按半小时选择预订时段"><div class="calendar-grid">
    <div class="cal-row axis"><div>会议室</div><div class="hours">${slots
      .filter((_, i) => i % 2 === 0)
      .map((t) => '<span>' + time(t) + '</span>')
      .join('')}</div></div>
    ${rooms.map((r) => `<div class="cal-row"><button class="cal-room" data-do="details" data-id="${esc(r.id)}">${roomName(r)}<small>${location(r)} · ${r.capacity} 人</small></button>${timeline(r, s, true)}</div>`).join('')}
    </div></div>`;
}
export const empty = (title, desc, act, label) =>
  `<section class="empty">${icon('calendar-x-2')}<h2>${title}</h2><p>${desc}</p><button class="outline" data-do="${act}">${label}</button></section>`;
// 先按收藏、位置、关键词、人数和设备筛一遍。指定了时段还要核对后端结果和日历占用。
export function results(s) {
  const rooms = s.rooms.filter(
    (r) =>
      (!s.onlyFav || s.favs.includes(r.id)) &&
      (!s.building || r.building === s.building) &&
      (r.name + r.building + (r.location || '') + (r.roomNo ?? r.id)).toLowerCase().includes(s.query.trim().toLowerCase()) &&
      eligible(r, s) &&
      (s.start == null || (r.matches !== false && available(r, s))),
  );
  // 把推荐的房间放在最前面，其他符合条件的也保留。列表和日历用同一批结果。
  const picks = s.start == null ? [] : recommend(rooms, s);
  const sorted = picks.concat(rooms.filter((r) => !picks.includes(r)));
  const output =
    rooms.length === 0
      ? empty(
          '没有符合条件的会议室',
          s.onlyFav ? '试试关闭「仅看收藏」，或调整筛选条件。' : '试试其他时段，或减少设备要求。',
          'reset',
          '清除筛选',
        )
      : s.view === 'calendar'
        ? calendar(sorted, s)
        : sorted.map((r) => roomRow(r, s, picks.indexOf(r))).join('');
  return { output, count: rooms.length };
}
export function roomHead(r) {
  return `<div class="summary">${photo(r)}<div><h3>${roomName(r)}</h3><div class="meta">${meta(r)}</div></div></div>`;
}
export function details(r, s) {
  return `<div class="wide">${photo(r)}</div><div class="line"><h2>${roomName(r)}</h2>${roomStatus(r, s)}</div>
    <div class="meta">${meta(r)}</div><h3>会议设备</h3><div class="gear">${r.equipment.map((f) => `<span>${gearIcons[features.indexOf(f)] ? icon(gearIcons[features.indexOf(f)]) : ''}${esc(f)}</span>`).join('')}</div>
    <h3>${dateText(s.day)} · ${weekday(s.day)}</h3>${timeline(r, s)}
    <p class="muted">开放时间 08:00–22:00，每半小时为一个时段。</p>
    <button class="primary full" data-do="book" data-id="${esc(r.id)}" ${!r.enabled || s.day < today(s.now) ? 'disabled' : ''}>${r.enabled && s.day >= today(s.now) ? '预订会议室' : '暂不可预订'}</button>`;
}
// 同一笔预订能点哪些按钮，由当前状态和操作权限决定。点下去后服务端还会再检查。
export function recordActions(b, now) {
  const action = (name, title, style) =>
    `<button data-do="${name}" data-id="${esc(b.id)}" class="${style}">${title}</button>`;
  return (
    (cancellable(b, now) ? action('cancel', '取消预订', 'outline') : '') +
    (checkable(b, now) ? action('checkin', '立即签到', 'primary') : '') +
    (!isActive(b) ? action('again', '再次预订', 'outline') : '')
  );
}

export function recordStatus(b) {
  return `<span class="state ${isActive(b) ? 'ok' : ''}">${statusNames[b.status]}</span>`;
}
export function records(s) {
  const byDay = s.mine.filter((b) => !s.recDay || s.recDay === b.day);
  const filtered = byDay.filter((b) => !s.recStatus || s.recStatus === b.status);
  // 有效预订排在前面，最近要开的会先显示。已结束、取消和释放的记录按时间从新到旧排。
  const order = (b) => stamp(b.day, b.start) * (isActive(b) ? 1 : -1);
  filtered.sort((a, b) => Number(isActive(b)) - Number(isActive(a)) || order(a) - order(b));
  // 各状态的笔数按选中的日期统计。切到“已取消”时，别的标签仍然显示各自的总数。
  const counts = { '': byDay.length };
  for (const k of Object.keys(statusNames)) counts[k] = 0;
  for (const b of byDay) counts[b.status] = (counts[b.status] || 0) + 1;
  const tabs = [['', '全部']].concat(Object.entries(statusNames));
  return `<div class="toolbar records-bar"><h1>我的预订</h1><div class="tools"><input type="date" aria-label="按预订日期筛选" id="recDay" value="${s.recDay}">
  <button class="outline" data-do="all-records">重置</button></div></div>
  <div class="status-tabs" role="tablist" aria-label="按状态筛选">${tabs
    .map(
      ([k, label]) =>
        `<button type="button" role="tab" data-do="rec-status" data-id="${k}" aria-selected="${s.recStatus === k}" aria-pressed="${s.recStatus === k}">${label}<span class="tab-count">${counts[k] ?? 0}</span></button>`,
    )
    .join('')}</div>
  ${
    filtered.length
      ? filtered
          .map((b) => {
            const r = safeRoom(s, b);
            const hint = checkInHint(b, s.now);
            return `<article class="record${hint?.urgent ? ' is-urgent' : ''}"><div class="record-date"><b>${dateText(b.day)}</b>${b.day.slice(0, 4)}年 ${weekday(b.day)}</div>
      <div class="rec-info"><div class="room-id"><button data-do="record" data-id="${esc(b.id)}" class="rname">${esc(b.title)}</button>${recordStatus(b)}</div>
      <p>${time(b.start)}–${time(b.end)}　${roomName(r)} · ${location(r)}　${b.size} 人</p>
      ${hint ? `<div class="checkin-pill${hint.urgent ? ' urgent' : ''}">${icon('clock-3')}${esc(hint.text)}</div>` : ''}
      ${!isActive(b) && b.reason ? `<p class="rec-reason">原因：${esc(b.reason)}</p>` : ''}</div>
      <div class="record-actions">${recordActions(b, s.now)}<button class="outline" data-do="record" data-id="${esc(b.id)}">详情</button></div></article>`;
          })
          .join('')
      : s.mine.length
        ? empty('没有符合条件的预订', '调整日期或状态，再试一次。', 'all-records', '查看全部')
        : empty('暂无预订', '选一间合适的会议室开始预订。', 'home', '查看会议室')
  }`;
}
