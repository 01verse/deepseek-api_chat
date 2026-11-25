const $ = (id) => document.getElementById(id)

const escapeHtml = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (character) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]
  )

const ICONS = {
  ticket:
    '<path d="M3 9a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v1a2 2 0 0 0 0 4v1a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-1a2 2 0 0 0 0-4V9Z"></path><path d="M13 7v2"></path><path d="M13 15v2"></path>',
  shield:
    '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"></path><path d="m9 12 2 2 4-4"></path>',
  spark:
    '<path d="m12 3 1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9L12 3Z"></path><path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15Z"></path>',
  phone:
    '<rect x="6" y="2.5" width="12" height="19" rx="2.5"></rect><path d="M11 18.5h2"></path>',
  activity: '<path d="M3 12h4l2.5-7 5 14 2.5-7h4"></path>',
  key: '<circle cx="8" cy="15" r="4"></circle><path d="m11 12 9-9"></path><path d="m17 6 2 2"></path><path d="m15 8 2 2"></path>',
  rocket:
    '<path d="M4.5 16.5c-1.5 1.3-2 5-2 5s3.7-.5 5-2c.9-1 .8-2.6-.2-3.6-1-1-2.3-1-2.8.6Z"></path><path d="m12 15-3-3a22 22 0 0 1 2-3.9A12.8 12.8 0 0 1 22 2c0 2.9-.9 7.5-6 11a22 22 0 0 1-4 2Z"></path><path d="M9 12H4s.5-2.8 2-4c1.7-1.4 5 0 5 0"></path><path d="M12 15v5s2.8-.5 4-2c1.4-1.7 0-5 0-5"></path>',
  clipboard:
    '<rect x="5" y="4" width="14" height="17" rx="2"></rect><path d="M9 4.5V3h6v1.5"></path><path d="m9 12 2 2 4-4"></path><path d="M9 18h6"></path>',
  download:
    '<path d="M12 3v12"></path><path d="m7 10 5 5 5-5"></path><path d="M5 21h14"></path>',
  copy:
    '<rect x="9" y="9" width="11" height="11" rx="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>',
  box:
    '<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Z"></path><path d="m4 7.5 8 4.5 8-4.5"></path><path d="M12 12v9"></path>',
  clock: '<circle cx="12" cy="12" r="9"></circle><path d="M12 7v5l3 2"></path>',
  alert:
    '<path d="M10.3 3.6 2.2 18a2 2 0 0 0 1.7 3h16.2a2 2 0 0 0 1.7-3L13.7 3.6a2 2 0 0 0-3.4 0Z"></path><path d="M12 9v4"></path><path d="M12 17h.01"></path>',
  server:
    '<rect x="3" y="4" width="18" height="7" rx="2"></rect><rect x="3" y="13" width="18" height="7" rx="2"></rect><path d="M7 7.5h.01"></path><path d="M7 16.5h.01"></path>',
}

const icon = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] ?? ''}</svg>`

const state = {
  overview: null,
  releaseHistory: [],
}

const charts = {
  trend: null,
  platform: null,
}

const formatTime = (value) => {
  if (!value) {
    return '—'
  }
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? String(value)
    : date.toLocaleString('zh-CN', { hour12: false, timeZone: 'Asia/Shanghai' })
}

const formatTimeShort = (value) => {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) {
    return '—'
  }
  return date.toLocaleString('zh-CN', {
    hour12: false,
    timeZone: 'Asia/Shanghai',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

const formatNumber = (value) => {
  const number = Number(value)
  return Number.isFinite(number) ? number.toLocaleString('zh-CN') : '0'
}

const formatPercent = (part, total) => {
  const value = Number(part) || 0
  const sum = Number(total) || 0
  return sum > 0 ? `${Math.round((value / sum) * 100)}%` : '0%'
}

const truncateMiddle = (value, head = 5, tail = 4) => {
  const text = String(value ?? '')
  return text.length > head + tail + 1 ? `${text.slice(0, head)}…${text.slice(-tail)}` : text
}

const formatUptime = (seconds) => {
  const total = Math.max(0, Number(seconds) || 0)
  if (total < 60) {
    return `${Math.round(total)} 秒`
  }
  if (total < 3600) {
    return `${Math.floor(total / 60)} 分钟`
  }
  if (total < 86400) {
    return `${Math.floor(total / 3600)} 小时 ${Math.floor((total % 3600) / 60)} 分`
  }
  return `${Math.floor(total / 86400)} 天 ${Math.floor((total % 86400) / 3600)} 小时`
}

const safeHttpUrl = (value) => {
  const text = String(value ?? '').trim()
  return /^https?:\/\/\S+$/i.test(text) ? text : ''
}

const deltaHtml = (current, previous) => {
  const now = Number(current) || 0
  const before = Number(previous) || 0
  if (!before) {
    return now > 0
      ? `<span class="delta up">+${formatNumber(now)}</span><span>较昨日</span>`
      : '<span class="delta flat">持平</span>'
  }
  const diff = now - before
  if (diff === 0) {
    return '<span class="delta flat">持平</span>'
  }
  const percent = Math.round((Math.abs(diff) / before) * 100)
  return `<span class="delta ${diff > 0 ? 'up' : 'down'}">${diff > 0 ? '↑' : '↓'} ${percent}%</span><span>较昨日</span>`
}

const remainingTime = (value) => {
  const deadline = Date.parse(value ?? '')
  if (!Number.isFinite(deadline)) {
    return ''
  }
  const ms = deadline - Date.now()
  if (ms <= 0) {
    return '已过期'
  }
  const hours = Math.floor(ms / 3_600_000)
  if (hours >= 24) {
    return `剩余 ${Math.floor(hours / 24)} 天 ${hours % 24} 小时`
  }
  const minutes = Math.floor((ms % 3_600_000) / 60_000)
  return hours > 0 ? `剩余 ${hours} 小时 ${minutes} 分` : `剩余 ${minutes} 分钟`
}

const statusBadge = (status) => {
  if (status === 'active') {
    return '<span class="badge ok">正常</span>'
  }
  if (status === 'revoked' || status === 'blocked') {
    return '<span class="badge danger">已停用</span>'
  }
  if (status === 'expired') {
    return '<span class="badge danger">已过期</span>'
  }
  if (status === 'used') {
    return '<span class="badge muted">已用完</span>'
  }
  if (status === 'unknown') {
    return '<span class="badge muted">未知</span>'
  }
  return `<span class="badge muted">${escapeHtml(status)}</span>`
}

const orderStatusBadge = (status) => {
  if (status === 'unused') {
    return '<span class="badge muted">未领取</span>'
  }
  if (status === 'provisional') {
    return '<span class="badge warn">待审核</span>'
  }
  if (status === 'used') {
    return '<span class="badge ok">已核验</span>'
  }
  if (status === 'expired') {
    return '<span class="badge danger">临时授权过期</span>'
  }
  if (status === 'rejected') {
    return '<span class="badge danger">已驳回</span>'
  }
  if (status === 'revoked') {
    return '<span class="badge danger">已停用</span>'
  }
  return `<span class="badge muted">${escapeHtml(status)}</span>`
}

const setTableEmpty = (body, empty) => {
  body.closest('.table-wrap')?.classList.toggle('empty', empty)
}

const emptyTableRow = (body, colspan, title, hint) => {
  body.innerHTML = `<tr class="empty-row"><td colspan="${colspan}"><div class="empty-state table-empty">
    <span class="empty-icon">${icon('box')}</span>
    <strong>${title}</strong>
    <span>${hint}</span>
  </div></td></tr>`
  setTableEmpty(body, true)
}

const fillTable = (body, html) => {
  body.innerHTML = html
  setTableEmpty(body, false)
}

let toastTimer = null

function toast(message) {
  const element = $('toast')
  element.textContent = message
  element.hidden = false
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => {
    element.hidden = true
  }, 2800)
}

async function api(path, options = {}) {
  const request = { ...options }
  if (request.body) {
    request.headers = { 'Content-Type': 'application/json', ...(request.headers ?? {}) }
  }
  let response
  try {
    response = await fetch(path, request)
  } catch {
    throw new Error('无法连接服务器，请检查网络或稍后重试')
  }
  let data = {}
  try {
    data = await response.json()
  } catch {
    data = {}
  }
  if (response.status === 401) {
    if (!path.endsWith('/login')) {
      showLogin()
    }
    throw new Error(data.message || '登录已过期，请重新登录')
  }
  if (!response.ok || data.ok === false) {
    throw new Error(data.message || `请求失败（${response.status}）`)
  }
  return data
}

function showLogin() {
  $('appView').hidden = true
  $('loginView').hidden = false
  $('notifyPanel').hidden = true
  $('password').focus()
}

function showApp() {
  $('loginView').hidden = true
  $('appView').hidden = false
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text)
    toast('已复制')
  } catch {
    const area = document.createElement('textarea')
    area.value = text
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    document.execCommand('copy')
    area.remove()
    toast('已复制')
  }
}

function downloadText(filename, text) {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

const fileStamp = () => {
  const now = new Date()
  const pad = (value) => String(value).padStart(2, '0')
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`
}

const cssColor = (name, fallback) =>
  getComputedStyle(document.body).getPropertyValue(name).trim() || fallback

const chartTheme = () => ({
  text: cssColor('--text', '#141a2b'),
  muted: cssColor('--muted', '#6b7385'),
  line: cssColor('--line', '#e5e8f0'),
  card: cssColor('--card', '#ffffff'),
  brand: cssColor('--brand', '#4d6bfe'),
  purple: cssColor('--purple', '#7c3aed'),
  green: cssColor('--green', '#0f9f6e'),
  orange: cssColor('--orange', '#d97706'),
})

const toRgba = (color, alpha) => {
  const match = /^#([0-9a-f]{6})$/i.exec(color)
  if (!match) {
    return color
  }
  const value = Number.parseInt(match[1], 16)
  return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${alpha})`
}

function chartInstance(key, element) {
  if (!window.echarts || !element) {
    return null
  }
  if (!charts[key]) {
    charts[key] = window.echarts.init(element, null, { renderer: 'canvas' })
  }
  return charts[key]
}

function renderTrendChart(trend) {
  const container = $('trendChart')
  const fallback = $('trendFallback')
  if (!window.echarts) {
    container.hidden = true
    fallback.hidden = false
    fallback.textContent = '图表组件加载失败，请刷新页面后重试'
    return
  }
  const days = Array.isArray(trend) ? trend : []
  if (days.length === 0) {
    container.hidden = true
    fallback.hidden = false
    fallback.textContent = '暂无趋势数据'
    return
  }
  container.hidden = false
  fallback.hidden = true
  const activationTotal = days.reduce((sum, day) => sum + (Number(day.activations) || 0), 0)
  $('trendDelta').textContent = `7 日共 ${formatNumber(activationTotal)} 次激活`
  const activeDays = days.filter(
    (day) => (Number(day.activations) || 0) > 0 || (Number(day.devices) || 0) > 0
  ).length
  const theme = chartTheme()
  const chart = chartInstance('trend', container)
  if (!chart) {
    return
  }
  chart.setOption(
    {
      animationDuration: 620,
      color: [theme.brand, theme.green],
      graphic:
        activeDays <= 3
          ? [
              {
                type: 'text',
                left: 'center',
                top: '38%',
                silent: true,
                style: {
                  text: '近期数据较少，趋势仅供参考',
                  fill: theme.muted,
                  fontSize: 12,
                  opacity: 0.55,
                  textAlign: 'center',
                },
              },
            ]
          : [],
      tooltip: {
        trigger: 'axis',
        backgroundColor: theme.card,
        borderColor: theme.line,
        textStyle: { color: theme.text, fontSize: 12 },
        axisPointer: { type: 'line', lineStyle: { color: theme.line } },
      },
      legend: {
        bottom: 0,
        left: 'center',
        icon: 'roundRect',
        itemWidth: 9,
        itemHeight: 9,
        itemGap: 18,
        textStyle: { color: theme.muted, fontSize: 12 },
      },
      grid: { left: 8, right: 22, top: 24, bottom: 42, containLabel: true },
      xAxis: {
        type: 'category',
        boundaryGap: false,
        data: days.map((day) => day.label),
        axisLine: { lineStyle: { color: theme.line } },
        axisTick: { show: false },
        axisLabel: { color: theme.muted, fontSize: 11.5, margin: 10 },
      },
      yAxis: {
        type: 'value',
        minInterval: 1,
        max: (value) => Math.max(4, Math.ceil((Number(value.max) || 0) * 1.15)),
        axisLabel: { color: theme.muted, fontSize: 11.5 },
        splitLine: { lineStyle: { color: theme.line, type: 'dashed' } },
      },
      series: [
        {
          name: '激活',
          type: 'line',
          smooth: true,
          showSymbol: true,
          symbol: 'circle',
          symbolSize: 7,
          lineStyle: { width: 3, color: theme.brand },
          itemStyle: { color: theme.brand, borderColor: theme.card, borderWidth: 2 },
          label: {
            show: true,
            position: 'top',
            distance: 8,
            color: theme.text,
            fontSize: 11,
            fontWeight: 600,
            formatter: ({ value }) => (Number(value) > 0 ? String(value) : ''),
          },
          areaStyle: {
            color: new window.echarts.graphic.LinearGradient(0, 0, 0, 1, [
              { offset: 0, color: toRgba(theme.brand, 0.28) },
              { offset: 1, color: toRgba(theme.brand, 0.02) },
            ]),
          },
          data: days.map((day) => day.activations),
        },
        {
          name: '新增设备',
          type: 'line',
          smooth: true,
          showSymbol: true,
          symbol: 'circle',
          symbolSize: 6,
          lineStyle: { width: 2, color: theme.green },
          itemStyle: { color: theme.green, borderColor: theme.card, borderWidth: 2 },
          data: days.map((day) => day.devices),
        },
      ],
    },
    true
  )
}

function renderPlatformChart(platform) {
  const container = $('platformChart')
  const fallback = $('platformFallback')
  const data = platform ?? {}
  const entries = [
    { key: 'android', label: 'Android', color: chartTheme().green, value: Number(data.android) || 0 },
    { key: 'ios', label: 'iOS', color: chartTheme().purple, value: Number(data.ios) || 0 },
    { key: 'web', label: '桌面端', color: chartTheme().brand, value: Number(data.web) || 0 },
    { key: 'other', label: '其他', color: chartTheme().orange, value: Number(data.other) || 0 },
    { key: 'unknown', label: '未知', color: chartTheme().muted, value: Number(data.unknown) || 0 },
  ]
  const total = entries.reduce((sum, entry) => sum + entry.value, 0)
  const theme = chartTheme()
  const sorted = [...entries].sort((a, b) => Number(b.value > 0) - Number(a.value > 0))
  $('platformLegend').innerHTML = sorted
    .map(
      (entry) => `<div class="legend-item${entry.value > 0 ? '' : ' zero'}">
        <span class="legend-dot ${entry.key}"></span>
        <span>${entry.label}</span>
        <strong>${formatNumber(entry.value)}${
          entry.value > 0 ? ` <span>${formatPercent(entry.value, total)}</span>` : ''
        }</strong>
      </div>`
    )
    .join('')
  if (!window.echarts || total === 0) {
    container.hidden = true
    fallback.hidden = false
    fallback.textContent = total === 0 ? '暂无设备平台数据，设备首次心跳后自动统计' : '图表组件加载失败'
    return
  }
  container.hidden = false
  fallback.hidden = true
  const chart = chartInstance('platform', container)
  if (!chart) {
    return
  }
  chart.setOption(
    {
      animationDuration: 620,
      tooltip: {
        trigger: 'item',
        backgroundColor: theme.card,
        borderColor: theme.line,
        textStyle: { color: theme.text, fontSize: 12 },
        formatter: '{b}<br />{c} 台（{d}%）',
      },
      series: [
        {
          type: 'pie',
          radius: ['60%', '84%'],
          center: ['50%', '50%'],
          avoidLabelOverlap: true,
          itemStyle: { borderColor: theme.card, borderWidth: 3, borderRadius: 6 },
          label: { show: false },
          labelLine: { show: false },
          data: entries
            .filter((entry) => entry.value > 0)
            .map((entry) => ({
              name: entry.label,
              value: entry.value,
              itemStyle: { color: entry.color },
            })),
        },
      ],
      graphic: [
        {
          type: 'text',
          left: 'center',
          top: '38%',
          style: {
            text: formatNumber(total),
            fill: theme.text,
            fontSize: 30,
            fontWeight: 700,
            textAlign: 'center',
          },
        },
        {
          type: 'text',
          left: 'center',
          top: '56%',
          style: {
            text: '台设备',
            fill: theme.muted,
            fontSize: 12,
            textAlign: 'center',
          },
        },
      ],
    },
    true
  )
}

const renderStats = (data) => {
  const counts = data.counts
  const formalCodes = Math.max(0, counts.activeCodes - counts.provisionalCodes)
  const cards = [
    {
      tone: 'brand',
      icon: 'ticket',
      label: '激活码总数',
      value: counts.codes,
      meta: `正式 <strong>${formatNumber(formalCodes)}</strong> · 临时 <strong>${formatNumber(counts.provisionalCodes)}</strong> · 停用 <strong>${formatNumber(counts.revokedCodes)}</strong> · 过期 <strong>${formatNumber(counts.expiredCodes)}</strong>`,
      bar: [
        { tone: 'green', value: formalCodes },
        { tone: 'orange', value: counts.provisionalCodes },
        { tone: 'red', value: counts.revokedCodes },
        { tone: 'muted', value: counts.expiredCodes },
      ],
    },
    {
      tone: 'green',
      icon: 'shield',
      label: '正常激活',
      value: counts.activeCodes,
      meta: `占激活码 <strong>${formatPercent(counts.activeCodes, counts.codes)}</strong> · 临时授权 <strong>${formatNumber(counts.provisionalCodes)}</strong>`,
    },
    {
      tone: 'brand',
      icon: 'spark',
      label: '今日新增激活',
      value: counts.todayActivations,
      meta: `昨日 <strong>${formatNumber(counts.yesterdayActivations)}</strong>${deltaHtml(counts.todayActivations, counts.yesterdayActivations)}`,
    },
    {
      tone: 'neutral',
      icon: 'phone',
      label: '设备总数',
      value: counts.devices,
      meta: `今日新增 <strong>${formatNumber(counts.todayNewDevices)}</strong>${deltaHtml(counts.todayNewDevices, counts.yesterdayNewDevices)}`,
    },
    {
      tone: 'green',
      icon: 'activity',
      label: '近 24 小时在线',
      value: counts.onlineDevices,
      meta: `今日活跃 <strong>${formatNumber(counts.activeDevicesToday)}</strong> · 占设备 <strong>${formatPercent(counts.onlineDevices, counts.devices)}</strong>`,
      online: true,
    },
  ]
  $('stats').innerHTML = cards
    .map(
      (card) => `<article class="stat-card tone-${card.tone}">
        <div class="stat-top">
          <span class="stat-label">${card.online ? '<span class="status-dot"></span>' : ''}${card.label}</span>
          <span class="stat-icon">${icon(card.icon)}</span>
        </div>
        <div class="stat-value">${formatNumber(card.value)}</div>
        <div class="stat-meta">${card.meta}</div>
        ${
          card.bar
            ? `<div class="stat-breakdown">${card.bar
                .map((item) => `<span class="seg ${item.tone}" data-value="${item.value}"></span>`)
                .join('')}</div>`
            : ''
        }
      </article>`
    )
    .join('')
  const breakdown = document.querySelector('#stats .stat-breakdown')
  if (breakdown) {
    const total = [...breakdown.children].reduce(
      (sum, item) => sum + (Number(item.dataset.value) || 0),
      0
    )
    for (const item of breakdown.children) {
      item.style.width = total > 0 ? `${((Number(item.dataset.value) || 0) / total) * 100}%` : '0%'
    }
  }
}

const renderQuick = (data) => {
  const counts = data.counts
  const pending = Number(counts.pendingOrders) || 0
  $('quickPending').hidden = pending === 0
  $('quickPending').textContent = pending > 99 ? '99+' : String(pending)
  $('quickPendingText').textContent =
    pending > 0 ? `${formatNumber(pending)} 个订单等待审核` : '暂无待审核订单'

  const todos = []
  if (pending > 0) {
    todos.push({ tone: 'warn', text: `${formatNumber(pending)} 个订单待审核`, target: 'review' })
  }
  if (counts.expiringSoon > 0) {
    todos.push({
      tone: 'danger',
      text: `${formatNumber(counts.expiringSoon)} 个临时授权 24 小时内到期`,
      target: 'review',
    })
  }
  if (counts.noNicknameOrders > 0) {
    todos.push({
      tone: 'warn',
      text: `${formatNumber(counts.noNicknameOrders)} 个领取未填昵称，需人工核对`,
      target: 'review',
    })
  }
  if (counts.unusedOrders > 0) {
    todos.push({ tone: '', text: `${formatNumber(counts.unusedOrders)} 个订单尚未领取`, target: 'unused' })
  }
  if (!data.release?.versionName) {
    todos.push({ tone: 'warn', text: '尚未发布版本信息', target: 'release' })
  }
  $('todoList').innerHTML = todos.length
    ? todos
        .map(
          (todo) => `<li><button class="todo-item ${todo.tone}" type="button" data-todo-target="${todo.target}">
            ${escapeHtml(todo.text)}<span class="todo-arrow">›</span>
          </button></li>`
        )
        .join('')
    : '<li class="todo-empty">暂无待处理事项，当前运营状态良好</li>'
}

const renderRecent = (data) => {
  const rows = data.recentActivations ?? []
  const body = $('recentActivations')
  if (rows.length === 0) {
    emptyTableRow(body, 5, '暂无激活记录', '用户首次激活后会显示在这里')
    return
  }
  const sourceLabel = (source) => {
    if (source === 'order') return '订单'
    if (source === 'invite') return '卡密'
    if (source === 'wechat') return '公众号'
    return '网页'
  }
  fillTable(
    body,
    rows
      .map((entry) => {
        const meta = []
        if (entry.ip) {
          meta.push(
            `<span class="ip-chip">${escapeHtml(entry.ip)}<button class="copy-mini" type="button" data-copy-ip="${escapeHtml(entry.ip)}" title="复制 IP" aria-label="复制 IP">${icon('copy')}</button></span>`
          )
        }
        if (entry.lastVersion) {
          meta.push(
            `<span class="version-chip" title="设备最近上报版本">v${escapeHtml(entry.lastVersion)}</span>`
          )
        }
        return `<tr class="row-link" tabindex="0" data-code="${escapeHtml(entry.code)}" title="查看 ${escapeHtml(entry.code)} 的激活详情">
        <td><code title="${escapeHtml(entry.code)}">${escapeHtml(entry.code)}</code></td>
        <td><code title="${escapeHtml(entry.deviceDisplay)}">${escapeHtml(entry.deviceDisplay)}</code>${
          meta.length ? `<div class="device-meta">${meta.join('')}</div>` : ''
        }</td>
        <td><div class="recent-source"><span class="badge muted">${sourceLabel(entry.source)}</span>${
          entry.nickname
            ? `<span class="muted nickname" title="${escapeHtml(entry.nickname)}">${escapeHtml(entry.nickname)}</span>`
            : ''
        }</div></td>
        <td title="${escapeHtml(formatTime(entry.activatedAt))}">${escapeHtml(formatTimeShort(entry.activatedAt))}</td>
        <td>${entry.provisional ? '<span class="badge warn">临时授权</span>' : statusBadge(entry.status)}</td>
      </tr>`
      })
      .join('')
  )
}

const renderVersionRows = (history) =>
  history
    .map((entry) => {
      const url = safeHttpUrl(entry.downloadUrl)
      return `<li class="version-row">
        <div class="version-row-main">
          <strong>v${escapeHtml(entry.versionName || '—')}</strong>
          <small>versionCode ${escapeHtml(entry.versionCode || '—')} · ${escapeHtml(formatTime(entry.archivedAt || entry.publishedAt))}${url ? '' : ' · 无下载地址'}</small>
        </div>
        <div class="actions">
          <button class="small ghost" type="button" data-copy-url="${escapeHtml(url)}" ${url ? '' : 'disabled'}>${icon('copy')}复制</button>
          ${url ? `<a class="small" href="${escapeHtml(url)}" target="_blank" rel="noopener">${icon('download')}下载</a>` : ''}
        </div>
      </li>`
    })
    .join('')

const renderVersion = (data) => {
  const release = data.release ?? {}
  const history = data.releaseHistory ?? []
  const url = safeHttpUrl(release.downloadUrl)
  if (!release.versionName) {
    $('versionStatusBadge').innerHTML = ''
    $('versionCurrent').innerHTML =
      `<div class="empty-state compact">${icon('rocket')}尚未发布版本信息<br />填写版本号与下载地址后，已激活用户会收到更新提示</div>`
    $('versionNotesWrap').hidden = true
  } else {
    $('versionStatusBadge').innerHTML = release.forceUpdate
      ? '<span class="badge danger">强制更新</span>'
      : '<span class="badge ok">常规更新</span>'
    $('versionCurrent').innerHTML = `<div class="version-hero">
      <span class="version-icon">${icon('download')}</span>
      <div class="version-main">
        <div class="version-number">v${escapeHtml(release.versionName)} <span class="badge">当前版本</span></div>
        <p class="version-meta">versionCode ${escapeHtml(release.versionCode)} · 发布于 ${escapeHtml(formatTime(release.publishedAt))}</p>
        ${
          url
            ? `<code class="version-url" title="${escapeHtml(url)}">${escapeHtml(url)}</code>`
            : '<div class="version-url">未填写下载地址</div>'
        }
        <div class="version-actions">
          <a class="download ${url ? '' : 'disabled'}" ${url ? `href="${escapeHtml(url)}" target="_blank" rel="noopener"` : ''}>${icon('download')}下载 APK</a>
          <button class="ghost" type="button" data-copy-url="${escapeHtml(url)}" ${url ? '' : 'disabled'}>${icon('copy')}复制链接</button>
        </div>
      </div>
    </div>`
    $('versionNotes').textContent = release.notes || ''
    $('versionNotesWrap').hidden = !release.notes
  }
  $('versionHistoryCount').textContent = history.length ? `共 ${history.length} 个` : ''
  $('versionHistory').innerHTML = history.length
    ? renderVersionRows(history.slice(0, 4))
    : `<li class="empty-state compact">${icon('box')}暂无历史版本，发布新版本后旧版本会自动归档</li>`
}

const renderSystem = (system) => {
  const recentRequests = Number(system.recentRequests) || 0
  const recentErrors = Number(system.recentServerErrors) || 0
  const ratio = recentRequests > 0 ? recentErrors / recentRequests : 0
  const level = ratio > 0.05 ? 'warn' : 'ok'
  $('systemStatus').className = `status-pill ${level}`
  $('systemStatus').innerHTML = `<span class="status-dot"></span>${level === 'ok' ? '运行正常' : '错误率偏高'}`

  $('sysUptime').textContent = formatUptime(system.uptimeSeconds)
  $('sysRequests').textContent = formatNumber(system.totalRequests)
  $('sysMinute').textContent = formatNumber(system.currentMinuteRequests)
  $('sysLatency').textContent = `${Number(system.avgMs) || 0} ms`
  $('sysErrors').textContent = `${formatNumber(system.serverErrors)} / ${formatNumber(system.clientErrors)}`
  $('sysMemory').textContent = `${formatNumber(system.memoryMb)} MB · ${Number(system.load1) || 0}`

  const routes = (system.byRoute ?? []).filter((route) => route.route !== 'page' && route.count > 0)
  const maxRoute = Math.max(1, ...routes.map((route) => route.count))
  $('routeMetrics').innerHTML = routes.length
    ? routes
        .slice(0, 4)
        .map(
          (route) => `<div class="route-row">
            <span class="label">${escapeHtml(route.label)}</span>
            <span class="track"><i class="route-bar-fill" data-count="${route.count}" data-max="${maxRoute}"></i></span>
            <span class="count">${formatNumber(route.count)}</span>
          </div>`
        )
        .join('')
    : '<div class="list-empty">暂无接口请求</div>'
  $('routeMetrics')
    .querySelectorAll('.route-bar-fill')
    .forEach((bar) => {
      const width = (Number(bar.dataset.count) / Number(bar.dataset.max)) * 100
      bar.style.width = `${Math.max(4, width)}%`
    })

  const ips = system.topIps ?? []
  const maxIp = Math.max(1, ...ips.map((entry) => entry.count))
  $('topIps').innerHTML = ips.length
    ? ips
        .map(
          (entry) => `<div class="ip-row">
            <span class="label" title="${escapeHtml(entry.ip)}">${escapeHtml(entry.ip)}</span>
            <span class="track"><i class="ip-bar-fill" data-count="${entry.count}" data-max="${maxIp}"></i></span>
            <span class="count">${formatNumber(entry.count)}</span>
          </div>`
        )
        .join('')
    : '<div class="list-empty">暂无接口访问记录</div>'
  $('topIps')
    .querySelectorAll('.ip-bar-fill')
    .forEach((bar) => {
      const width = (Number(bar.dataset.count) / Number(bar.dataset.max)) * 100
      bar.style.width = `${Math.max(4, width)}%`
    })
}

const renderSecurity = (data) => {
  const alerts = data.alerts ?? []
  $('alertsList').innerHTML = alerts.length
    ? alerts
        .map(
          (alert) => `<div class="alert-item ${escapeHtml(alert.level)}">
            <strong>${escapeHtml(alert.title)}</strong>
            <p>${escapeHtml(alert.detail)}</p>
          </div>`
        )
        .join('')
    : '<div class="empty-state">未发现异常，服务运行平稳</div>'

  const audit = data.audit ?? []
  $('auditList').innerHTML = audit.length
    ? audit
        .map(
          (entry) => `<li class="audit-item">
            <span class="audit-time">${escapeHtml(formatTimeShort(entry.at))}</span>
            <span class="audit-text">管理员 ${escapeHtml(entry.detail)}<br /><span class="audit-ip">IP ${escapeHtml(entry.ip)}</span></span>
          </li>`
        )
        .join('')
    : '<li class="list-empty">暂无操作记录</li>'
}

const renderExtra = (data) => {
  const counts = data.counts
  const cards = [
    { tone: 'orange', icon: 'clock', label: '临时授权', value: counts.provisionalCodes },
    { tone: 'red', icon: 'alert', label: '已停用激活码', value: counts.revokedCodes },
    { tone: 'red', icon: 'phone', label: '已拉黑设备', value: counts.blockedDevices },
    { tone: 'red', icon: 'shield', label: '封禁 IP', value: counts.blockedIps },
    { tone: 'orange', icon: 'clipboard', label: '待审核订单', value: counts.pendingOrders },
    { tone: 'neutral', icon: 'box', label: '未领取订单', value: counts.unusedOrders },
    { tone: 'neutral', icon: 'key', label: '可用卡密 / 口令', value: counts.activeInvites },
    { tone: 'green', icon: 'shield', label: '已核验订单', value: counts.usedOrders },
  ]
  $('extraStats').innerHTML = cards
    .map(
      (card) => `<article class="stat-card tone-${card.tone}">
        <div class="stat-top">
          <span class="stat-label">${card.label}</span>
          <span class="stat-icon">${icon(card.icon)}</span>
        </div>
        <div class="stat-value">${formatNumber(card.value)}</div>
      </article>`
    )
    .join('')
}

const renderNotifications = (data) => {
  const alerts = data.alerts ?? []
  $('notifyDot').hidden = alerts.length === 0
  $('notifyCount').textContent = alerts.length ? `${alerts.length} 条提醒` : ''
  $('notifyItems').innerHTML = alerts.length
    ? alerts
        .map((alert) => {
          const levelText = alert.level === 'danger' ? '风险' : alert.level === 'warn' ? '提醒' : '提示'
          const levelClass = alert.level === 'danger' ? 'danger' : alert.level === 'warn' ? 'warn' : ''
          return `<button class="notify-item" type="button" data-notify-target="${escapeHtml(alert.target ?? '')}">
            <span class="badge ${levelClass}">${levelText}</span>
            <span><strong>${escapeHtml(alert.title)}</strong><small>${escapeHtml(alert.detail)}</small></span>
          </button>`
        })
        .join('')
    : '<div class="notify-empty">暂无提醒</div>'
}

const renderOverview = (data) => {
  state.overview = data
  const pending = Number(data.counts?.pendingOrders) || 0
  const badge = $('ordersBadge')
  badge.textContent = pending > 99 ? '99+' : String(pending)
  badge.hidden = pending === 0
  renderStats(data)
  renderTrendChart(data.trend)
  renderQuick(data)
  renderRecent(data)
  renderVersion(data)
  renderSystem(data.system ?? {})
  renderPlatformChart(data.platform)
  renderSecurity(data)
  renderExtra(data)
  renderNotifications(data)
  const hours = data.system?.onlineWindowHours ?? 24
  $('overviewUpdated').textContent = `最后更新 ${formatTime(data.serverTime)} · 在线口径为最近 ${hours} 小时`
  const provisionalHours = Number(data.provisionalHours)
  $('provisionalWindow').textContent =
    provisionalHours > 0 ? `${Math.max(1, Math.round(provisionalHours / 24))} 天` : '未启用'
}

async function loadOverview() {
  const data = await api('/admin/api/overview')
  renderOverview(data)
}

function switchTab(name) {
  document.querySelectorAll('.tab').forEach((item) => item.classList.toggle('active', item.dataset.tab === name))
  document.querySelectorAll('.tab-panel').forEach((panel) => {
    panel.hidden = panel.id !== `tab-${name}`
  })
  $('notifyPanel').hidden = true
  window.scrollTo({ top: 0, behavior: 'smooth' })
  if (name === 'overview') {
    requestAnimationFrame(() => {
      charts.trend?.resize()
      charts.platform?.resize()
    })
  }
}

function openOrders(status = '') {
  $('orderQuery').value = ''
  switchTab('orders')
  $('orderStatus').value = status
  loadOrders().catch((error) => toast(error.message))
}

function runQuick(action) {
  if (action === 'invites') {
    switchTab('invites')
    requestAnimationFrame(() => {
      $('inviteCount').focus()
      $('inviteCount').select()
    })
    return
  }
  if (action === 'release') {
    switchTab('release')
    requestAnimationFrame(() => {
      $('releaseName').focus()
      $('releaseName').scrollIntoView({ block: 'center', behavior: 'smooth' })
    })
    return
  }
  if (action === 'review') {
    openOrders('pending')
    return
  }
  if (action === 'all-codes') {
    switchTab('codes')
  }
}

function handleNotice(target) {
  if (target === 'orders') {
    openOrders('pending')
  } else if (target === 'codes') {
    switchTab('codes')
  } else if (target === 'release') {
    runQuick('release')
  } else if (target === 'system') {
    switchTab('overview')
    $('systemCard')?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  } else if (target === 'security') {
    switchTab('overview')
    $('securityCard')?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }
}

async function loadCodes() {
  const query = encodeURIComponent($('codeQuery').value.trim())
  const status = encodeURIComponent($('codeStatus').value)
  const data = await api(`/admin/api/codes?query=${query}&status=${status}`)
  const body = $('codesBody')
  if (data.codes.length === 0) {
    emptyTableRow(body, 7, '暂无激活码', '生成激活码或买家首次激活后会显示在这里')
    return
  }
  fillTable(
    body,
    data.codes
      .map((entry) => {
        const action =
          entry.status === 'active'
            ? `<button class="small text-danger" type="button" data-action="revoke" data-code="${escapeHtml(entry.code)}">拉黑</button>`
            : entry.status === 'revoked'
              ? `<button class="small text" type="button" data-action="restore" data-code="${escapeHtml(entry.code)}">恢复</button>`
              : '<span class="muted">待审核</span>'
        const source = entry.source === 'wechat' ? '公众号（历史）' : '激活网页'
        const credential =
          entry.credentialType === 'order'
            ? `<span class="source-credential" title="订单 ${escapeHtml(entry.orderId ?? '')}">订单 ${escapeHtml(truncateMiddle(entry.orderId ?? ''))}${entry.nickname ? ` · ${escapeHtml(entry.nickname)}` : ''}</span>`
            : entry.inviteDisplay
              ? `<span class="source-credential" title="卡密 ${escapeHtml(entry.inviteDisplay)}">卡密 ${escapeHtml(entry.inviteDisplay)}</span>`
              : entry.openId
                ? `<span class="source-credential muted" title="openId ${escapeHtml(entry.openId)}">openId …${escapeHtml(entry.openId.slice(-6))}</span>`
                : ''
        const status =
          entry.status === 'active' && entry.verifyBy
            ? `<span class="cell-center"><span class="badge warn">临时授权</span><span class="muted" title="截止 ${escapeHtml(formatTime(entry.verifyBy))}">至 ${escapeHtml(formatTimeShort(entry.verifyBy))}</span></span>`
            : `<span class="cell-center">${statusBadge(entry.status)}</span>`
        const lastVerified = entry.lastVerifiedAt
          ? `<span class="cell-strong" title="${escapeHtml(formatTime(entry.lastVerifiedAt))}">${escapeHtml(formatTimeShort(entry.lastVerifiedAt))}</span>`
          : '<span class="muted">—</span>'
        const lastVersion = entry.lastVersion
          ? `<br /><span class="badge muted version-tag">v${escapeHtml(entry.lastVersion)}</span>`
          : ''
        return `<tr>
        <td><code title="${escapeHtml(entry.code)}">${escapeHtml(entry.code)}</code></td>
        <td><code title="${escapeHtml(entry.deviceDisplay)}">${escapeHtml(entry.deviceDisplay)}</code><br />${statusBadge(entry.deviceStatus)}</td>
        <td>${status}</td>
        <td>${source}${credential ? `<br />${credential}` : ''}</td>
        <td title="${escapeHtml(formatTime(entry.createdAt))}">${escapeHtml(formatTimeShort(entry.createdAt))}</td>
        <td>${lastVerified}${lastVersion}</td>
        <td><div class="actions">${action}</div></td>
      </tr>`
      })
      .join('')
  )
}

async function loadInvites() {
  const data = await api('/admin/api/invites')
  $('inviteSummary').textContent =
    data.total > data.shown
      ? `共 ${data.total} 条，仅显示最近 ${data.shown} 条；导出不受影响`
      : `共 ${data.total} 条`
  const body = $('invitesBody')
  if (data.invites.length === 0) {
    emptyTableRow(body, 6, '暂无卡密', '生成卡密或邀请口令后会显示在这里')
    return
  }
  fillTable(
    body,
    data.invites
    .map(
      (entry) => `<tr>
        <td><code>${escapeHtml(entry.invite)}</code></td>
        <td>${statusBadge(entry.status)}</td>
        <td>${escapeHtml(entry.uses)} / ${escapeHtml(entry.maxUses)}</td>
        <td>${escapeHtml(entry.note || '—')}</td>
        <td>${escapeHtml(formatTime(entry.createdAt))}</td>
        <td><div class="actions">
          <button class="small ghost icon-only" type="button" data-action="copy" data-invite="${escapeHtml(entry.invite)}" title="复制卡密" aria-label="复制卡密">${icon('copy')}</button>
          ${
            entry.status === 'active'
              ? `<button class="small danger" type="button" data-action="revoke" data-invite="${escapeHtml(entry.invite)}">停用</button>`
              : ''
          }
        </div></td>
      </tr>`
    )
    .join('')
  )
}

async function loadOrders() {
  const query = encodeURIComponent($('orderQuery').value.trim())
  const status = encodeURIComponent($('orderStatus').value)
  const data = await api(`/admin/api/orders?query=${query}&status=${status}`)
  const stats = data.stats
  $('ordersSummary').textContent =
    `共 ${stats.total} 个订单 · 待审核 ${stats.pending}（临时 ${stats.provisional} / 过期 ${stats.expired}） · 已核验 ${stats.used} · 未领取 ${stats.unused} · 已驳回 ${stats.rejected} · 已停用 ${stats.revoked}${data.truncated ? '（仅显示前 2000 条）' : ''}`
  const body = $('ordersBody')
  if (data.orders.length === 0) {
    const pendingView = ['pending', 'provisional', 'expired'].includes($('orderStatus').value)
    emptyTableRow(
      body,
      7,
      pendingView ? '暂无待审核订单' : '暂无订单',
      pendingView ? '新的待审核订单会显示在这里' : '导入订单或买家领取后会显示在这里'
    )
    return
  }
  fillTable(
    body,
    data.orders
    .map((entry) => {
      const order = escapeHtml(entry.orderId)
      const actions = [
        `<button class="small ghost icon-only" type="button" data-action="copy-order" data-order="${order}" title="复制订单号" aria-label="复制订单号">${icon('copy')}</button>`,
      ]
      if (entry.pending) {
        actions.push(
          `<button class="small approve" type="button" data-action="approve" data-mismatch="${entry.nicknameMismatch ? '1' : ''}" data-nonickname="${entry.needsReview ? '1' : ''}" data-order="${order}">通过</button>`,
          `<button class="small text-danger" type="button" data-action="reject" data-order="${order}">驳回</button>`
        )
      } else if (entry.status === 'unused') {
        actions.push(
          `<button class="small text-danger" type="button" data-action="revoke" data-order="${order}">停用</button>`
        )
      } else if (entry.status === 'used') {
        if (entry.deviceId && entry.deviceStatus !== 'blocked') {
          actions.push(
            `<button class="small text-danger" type="button" data-action="block-device" data-device="${escapeHtml(entry.deviceId)}" data-display="${escapeHtml(entry.deviceDisplay ?? '')}" title="拉黑该设备（下次心跳停用）">拉黑</button>`
          )
        }
        actions.push(
          `<button class="small text" type="button" data-action="reset" data-order="${order}">释放</button>`
        )
      } else if (entry.status === 'revoked') {
        actions.push(
          `<button class="small text" type="button" data-action="restore" data-order="${order}">恢复</button>`
        )
      } else if (entry.status === 'rejected') {
        actions.push(
          `<button class="small text" type="button" data-action="reset" data-order="${order}">释放</button>`
        )
      }
      if (entry.lastIp && !entry.ipBlocked) {
        actions.push(
          `<button class="small text-danger" type="button" data-action="ip-block" data-ip="${escapeHtml(entry.lastIp)}" data-order="${order}" title="封禁该 IP">封 IP</button>`
        )
      }

      const nicknameLines = []
      if (entry.needsReview) {
        nicknameLines.push(
          '<span class="badge warn" title="领取时未填写昵称，需人工核对订单">未填写 · 待核对</span>'
        )
      } else if (entry.claimedNickname) {
        nicknameLines.push(`领取：${escapeHtml(entry.claimedNickname)}`)
      }
      if (entry.importedNickname) {
        nicknameLines.push(`记录：${escapeHtml(entry.importedNickname)}`)
      }
      if (entry.nicknameMismatch) {
        nicknameLines.push('<span class="badge danger">昵称不一致</span>')
      }
      const nickname = nicknameLines.join('<br />') || '<span class="muted">—</span>'

      const statusLines = [orderStatusBadge(entry.status)]
      if (entry.pending && entry.verifyBy) {
        statusLines.push(
          `<span class="order-line muted" title="截止 ${escapeHtml(formatTime(entry.verifyBy))}">${escapeHtml(remainingTime(entry.verifyBy))}</span>`
        )
      }

      const primaryTime = entry.claimedAt
        ? ['领取', entry.claimedAt]
        : entry.importedAt
          ? ['导入', entry.importedAt]
          : ['创建', entry.createdAt]
      const latestTime = entry.rejectedAt
        ? ['驳回', entry.rejectedAt]
        : entry.verifiedAt
          ? ['通过', entry.verifiedAt]
          : entry.activatedAt
            ? ['激活', entry.activatedAt]
            : null
      const timeLines = [
        `<span class="order-line" title="${escapeHtml(primaryTime[0])} ${escapeHtml(formatTime(primaryTime[1]))}">${primaryTime[0]} ${escapeHtml(formatTimeShort(primaryTime[1]))}</span>`,
      ]
      if (latestTime && latestTime[1] !== primaryTime[1]) {
        timeLines.push(
          `<span class="order-line" title="${escapeHtml(latestTime[0])} ${escapeHtml(formatTime(latestTime[1]))}">${latestTime[0]} ${escapeHtml(formatTimeShort(latestTime[1]))}</span>`
        )
      }
      const timeHistory = [
        entry.claimedAt ? `领取 ${formatTime(entry.claimedAt)}` : '',
        entry.importedAt ? `导入 ${formatTime(entry.importedAt)}` : '',
        entry.createdAt ? `创建 ${formatTime(entry.createdAt)}` : '',
        entry.activatedAt ? `激活 ${formatTime(entry.activatedAt)}` : '',
        entry.verifiedAt ? `通过 ${formatTime(entry.verifiedAt)}` : '',
        entry.rejectedAt ? `驳回 ${formatTime(entry.rejectedAt)}` : '',
      ]
        .filter(Boolean)
        .join('\n')

      const ipLines = []
      if (entry.lastIp) {
        ipLines.push(
          `<span class="ip-line"><code>${escapeHtml(entry.lastIp)}</code><button class="copy-mini" type="button" data-action="copy-ip" data-ip="${escapeHtml(entry.lastIp)}" title="复制 IP" aria-label="复制 IP">${icon('copy')}</button>${entry.ipBlocked ? '<span class="badge danger">已封禁</span>' : ''}</span>`
        )
      } else {
        ipLines.push('<span class="muted">—</span>')
      }
      if (entry.lastSeenAt) {
        ipLines.push(
          `<span class="muted ip-line" title="${escapeHtml(formatTime(entry.lastSeenAt))}">最近 ${escapeHtml(formatTimeShort(entry.lastSeenAt))}</span>`
        )
      }

      const source =
        entry.source === 'wechat'
          ? `公众号（历史）${entry.openId ? ` …${escapeHtml(entry.openId.slice(-6))}` : ''}`
          : entry.source === 'web'
            ? '激活网页'
            : ''
      const deviceLines = []
      if (entry.deviceDisplay) {
        deviceLines.push(
          `<span class="code-line" title="机器码 ${escapeHtml(entry.deviceDisplay)}"><code>${escapeHtml(entry.deviceDisplay)}</code>${statusBadge(entry.deviceStatus)}</span>`
        )
      }
      if (entry.codeDisplay) {
        deviceLines.push(
          `<span class="code-line" title="激活码 ${escapeHtml(entry.codeDisplay)}"><code>${escapeHtml(entry.codeDisplay)}</code>${statusBadge(entry.codeStatus)}</span>`
        )
      }
      if (deviceLines.length === 0) {
        deviceLines.push('<span class="muted">—</span>')
      }
      if (source) {
        deviceLines.push(`<span class="muted source-line">${source}</span>`)
      }
      return `<tr>
        <td><code title="${order}">${escapeHtml(truncateMiddle(entry.orderId, 8, 5))}</code>${entry.note ? `<br /><span class="muted note-line" title="${escapeHtml(entry.note)}">${escapeHtml(entry.note)}</span>` : ''}</td>
        <td>${statusLines.join('')}</td>
        <td>${nickname}</td>
        <td>${deviceLines.join('')}</td>
        <td title="${escapeHtml(timeHistory)}">${timeLines.join('')}</td>
        <td>${ipLines.join('')}</td>
        <td><div class="actions">${actions.join('')}</div></td>
      </tr>`
    })
    .join('')
  )
}

async function loadIpBlocks() {
  const data = await api('/admin/api/ip-blocks')
  const body = $('ipBlocksBody')
  if (data.blocks.length === 0) {
    emptyTableRow(body, 4, '暂无封禁 IP', '封禁风险 IP 后会显示在这里')
    return
  }
  fillTable(
    body,
    data.blocks
      .map(
        (entry) => `<tr>
        <td><code>${escapeHtml(entry.ip)}</code></td>
        <td>${escapeHtml(entry.note || '—')}</td>
        <td>${escapeHtml(formatTime(entry.createdAt))}</td>
        <td><div class="actions">
          <button class="small ghost" type="button" data-action="remove" data-ip="${escapeHtml(entry.ip)}">解封</button>
        </div></td>
      </tr>`
      )
      .join('')
  )
}

function renderReleaseHistoryFull(history) {
  $('releaseHistoryCount').textContent = history.length ? `共 ${history.length} 个` : ''
  $('releaseHistoryFull').innerHTML = history.length
    ? `<ul class="version-history full">${renderVersionRows(history)}</ul>`
    : '<p class="muted empty-inline">暂无历史版本，发布新版本后旧版本会自动归档在这里</p>'
}

async function loadRelease() {
  const data = await api('/admin/api/release')
  const release = data.release
  $('releaseName').value = release.versionName || ''
  $('releaseCode').value = release.versionCode || ''
  $('releaseUrl').value = release.downloadUrl || ''
  $('releaseNotes').value = release.notes || ''
  $('releaseForce').checked = Boolean(release.forceUpdate)
  $('releaseSaved').textContent = release.publishedAt
    ? `上次保存：${formatTime(release.publishedAt)}`
    : '尚未发布过版本信息'
  state.releaseHistory = data.history ?? []
  renderReleaseHistoryFull(state.releaseHistory)
}

async function loadAll() {
  await Promise.all([
    loadOverview(),
    loadCodes(),
    loadOrders(),
    loadIpBlocks(),
    loadInvites(),
    loadRelease(),
  ])
}

$('loginForm').addEventListener('submit', async (event) => {
  event.preventDefault()
  $('loginError').hidden = true
  try {
    await api('/admin/api/login', {
      method: 'POST',
      body: JSON.stringify({ password: $('password').value }),
    })
    $('password').value = ''
    showApp()
    await loadAll()
  } catch (error) {
    $('loginError').textContent = error.message
    $('loginError').hidden = false
  }
})

$('logout').addEventListener('click', async () => {
  try {
    await api('/admin/api/logout', { method: 'POST' })
  } catch {
    // 会话失效时也回到登录页
  }
  showLogin()
})

document.querySelectorAll('.tab').forEach((button) => {
  button.addEventListener('click', () => switchTab(button.dataset.tab))
})

$('globalSearch').addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    event.target.value = ''
    event.target.blur()
    return
  }
  if (event.key !== 'Enter') {
    return
  }
  switchTab('orders')
  $('orderQuery').value = event.target.value.trim()
  $('orderStatus').value = ''
  loadOrders().catch((error) => toast(error.message))
})

$('notifyBell').addEventListener('click', (event) => {
  event.stopPropagation()
  $('notifyPanel').hidden = !$('notifyPanel').hidden
})

document.addEventListener('click', (event) => {
  if (!$('notifyPanel').hidden && !event.target.closest('.notify')) {
    $('notifyPanel').hidden = true
  }
})

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    $('notifyPanel').hidden = true
  }
})

document.addEventListener('click', (event) => {
  const copyButton = event.target.closest('[data-copy-url]')
  if (copyButton) {
    const url = copyButton.dataset.copyUrl
    if (url) {
      copyText(url)
    }
    return
  }
  const quickButton = event.target.closest('[data-quick]')
  if (quickButton) {
    runQuick(quickButton.dataset.quick)
    return
  }
  const todoButton = event.target.closest('[data-todo-target]')
  if (todoButton) {
    const target = todoButton.dataset.todoTarget
    if (target === 'review') {
      openOrders('pending')
    } else if (target === 'unused') {
      openOrders('unused')
    } else if (target === 'release') {
      runQuick('release')
    }
    return
  }
  const notifyButton = event.target.closest('[data-notify-target]')
  if (notifyButton) {
    $('notifyPanel').hidden = true
    handleNotice(notifyButton.dataset.notifyTarget)
  }
})

$('refreshOverview').addEventListener('click', () => {
  loadOverview().catch((error) => toast(error.message))
})

$('refreshCodes').addEventListener('click', () => {
  loadCodes().catch((error) => toast(error.message))
})
$('codeQuery').addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    loadCodes().catch((error) => toast(error.message))
  }
})
$('codeStatus').addEventListener('change', () => {
  loadCodes().catch((error) => toast(error.message))
})

function openRecentCode(code) {
  switchTab('codes')
  $('codeQuery').value = code
  loadCodes().catch((error) => toast(error.message))
}

$('recentActivations').addEventListener('click', (event) => {
  const copyButton = event.target.closest('[data-copy-ip]')
  if (copyButton) {
    copyText(copyButton.dataset.copyIp)
    return
  }
  const row = event.target.closest('tr[data-code]')
  if (row) {
    openRecentCode(row.dataset.code)
  }
})

$('recentActivations').addEventListener('keydown', (event) => {
  if (event.key !== 'Enter' && event.key !== ' ') {
    return
  }
  if (event.target.closest('button')) {
    return
  }
  const row = event.target.closest('tr[data-code]')
  if (!row) {
    return
  }
  event.preventDefault()
  openRecentCode(row.dataset.code)
})

$('codesBody').addEventListener('click', async (event) => {
  const button = event.target.closest('button[data-action]')
  if (!button) {
    return
  }
  const code = button.dataset.code
  const action = button.dataset.action
  const message =
    action === 'revoke'
      ? `确定拉黑 ${code}？该设备上的 App 将在下次校验时无法使用。`
      : `确定恢复 ${code}？该设备将恢复使用。`
  if (!confirm(message)) {
    return
  }
  try {
    await api(`/admin/api/codes/${encodeURIComponent(code)}/${action}`, { method: 'POST' })
    toast(action === 'revoke' ? '已拉黑并停用设备' : '已恢复')
    await Promise.all([loadCodes(), loadOverview()])
  } catch (error) {
    toast(error.message)
  }
})

$('orderForm').addEventListener('submit', async (event) => {
  event.preventDefault()
  try {
    const data = await api('/admin/api/orders/import', {
      method: 'POST',
      body: JSON.stringify({
        text: $('orderText').value,
        note: $('orderNote').value,
      }),
    })
    $('orderImportResult').textContent =
      `已新增 ${data.added} 个；自动核验通过 ${data.promoted} 个；无昵称需人工审核 ${data.reviewRequired} 个；昵称不一致待处理 ${data.mismatched} 个；已存在 ${data.existing} 个；格式无效 ${data.invalid} 个。当前共 ${data.total} 个订单，其中待审核 ${data.pending} 个。`
    $('orderText').value = ''
    $('orderNote').value = ''
    toast(data.pending > 0 ? `导入完成，仍有 ${data.pending} 个待审核` : '订单已导入并核验')
    await Promise.all([loadOrders(), loadOverview()])
  } catch (error) {
    toast(error.message)
  }
})

$('orderPaste').addEventListener('click', async () => {
  try {
    const text = (await navigator.clipboard.readText()).trim()
    if (!text) {
      toast('剪贴板为空')
      return
    }
    const area = $('orderText')
    area.value = area.value.trim() ? `${area.value.trim()}\n${text}` : text
    area.focus()
    toast('已粘贴剪贴板内容')
  } catch {
    $('orderText').focus()
    toast('无法读取剪贴板，请在输入框中按 Ctrl+V 粘贴')
  }
})

$('orderClear').addEventListener('click', () => {
  $('orderText').value = ''
  $('orderImportResult').textContent = ''
  $('orderText').focus()
})

$('refreshOrders').addEventListener('click', () => {
  loadOrders().catch((error) => toast(error.message))
})
$('orderQuery').addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    loadOrders().catch((error) => toast(error.message))
  }
})
$('orderStatus').addEventListener('change', () => {
  loadOrders().catch((error) => toast(error.message))
})
$('ordersBody').addEventListener('click', async (event) => {
  const button = event.target.closest('button[data-action]')
  if (!button) {
    return
  }
  const orderId = button.dataset.order
  const action = button.dataset.action
  if (action === 'copy-order') {
    copyText(orderId)
    return
  }
  if (action === 'copy-ip') {
    copyText(button.dataset.ip)
    return
  }
  const mismatch = button.dataset.mismatch === '1'
  const noNickname = button.dataset.nonickname === '1'
  const ip = button.dataset.ip
  const deviceId = button.dataset.device
  const message =
    action === 'approve'
      ? noNickname
        ? `该领取没有填写下单账号昵称。请确认已在小红书订单后台核对订单 ${orderId} 和买家身份。通过后将转为正式授权？`
        : mismatch
          ? `领取昵称与订单记录中的昵称不一致。确认已核对订单 ${orderId}，强制通过核验？`
          : `确认订单 ${orderId} 已核对无误，通过核验并转为正式授权？`
      : action === 'reject'
        ? `确定驳回订单 ${orderId}？领取该订单的设备会被停用。`
        : action === 'revoke'
          ? `确定停用订单 ${orderId}？停用后无法用于激活。`
          : action === 'restore'
            ? `确定恢复订单 ${orderId}？`
            : action === 'block-device'
              ? `确定拉黑设备 ${button.dataset.display || deviceId}？该设备上的 App 将在下次校验时无法使用。`
              : action === 'ip-block'
                ? `确定封禁 IP ${ip}？该 IP 将无法领取新授权，使用该 IP 的设备会在下次心跳时被停用。`
                : `确定释放订单 ${orderId}？释放前请确认原设备已停用，否则同一购买可能绑定两台设备。`
  if (!confirm(message)) {
    return
  }
  try {
    let path = `/admin/api/orders/${encodeURIComponent(orderId)}/${action}`
    let body
    if (action === 'block-device') {
      path = `/admin/api/devices/${encodeURIComponent(deviceId)}/revoke`
    } else if (action === 'ip-block') {
      path = '/admin/api/ip-blocks'
      body = { ip, note: `订单 ${orderId}` }
    } else if (action === 'approve' && mismatch) {
      body = { force: true }
    }
    await api(path, {
      method: 'POST',
      body: body ? JSON.stringify(body) : undefined,
    })
    toast(
      action === 'approve'
        ? '订单已核验通过'
        : action === 'reject'
          ? '订单已驳回，领取设备已停用'
          : action === 'revoke'
            ? '订单已停用'
            : action === 'restore'
              ? '订单已恢复'
              : action === 'block-device'
                ? '设备已拉黑'
                : action === 'ip-block'
                  ? 'IP 已封禁'
                  : '订单已释放'
    )
    const jobs = [loadOrders(), loadOverview(), loadCodes()]
    if (action === 'ip-block') {
      jobs.push(loadIpBlocks())
    }
    await Promise.all(jobs)
  } catch (error) {
    toast(error.message)
  }
})

$('ipBlockForm').addEventListener('submit', async (event) => {
  event.preventDefault()
  try {
    const data = await api('/admin/api/ip-blocks', {
      method: 'POST',
      body: JSON.stringify({
        ip: $('ipBlockValue').value.trim(),
        note: $('ipBlockNote').value.trim(),
      }),
    })
    toast(data.existing ? '该 IP 已在黑名单中' : 'IP 已封禁')
    $('ipBlockValue').value = ''
    $('ipBlockNote').value = ''
    await Promise.all([loadIpBlocks(), loadOrders(), loadOverview()])
  } catch (error) {
    toast(error.message)
  }
})

$('ipBlocksBody').addEventListener('click', async (event) => {
  const button = event.target.closest('button[data-action="remove"]')
  if (!button) {
    return
  }
  const ip = button.dataset.ip
  if (!confirm(`确定解封 IP ${ip}？该 IP 可以重新领取授权，已激活设备会在下次心跳时恢复。`)) {
    return
  }
  try {
    await api('/admin/api/ip-blocks/remove', {
      method: 'POST',
      body: JSON.stringify({ ip }),
    })
    toast('IP 已解封')
    await Promise.all([loadIpBlocks(), loadOrders(), loadOverview()])
  } catch (error) {
    toast(error.message)
  }
})

$('inviteForm').addEventListener('submit', async (event) => {
  event.preventDefault()
  try {
    const data = await api('/admin/api/invites', {
      method: 'POST',
      body: JSON.stringify({
        count: Number($('inviteCount').value),
        maxUses: Number($('inviteUses').value),
        note: $('inviteNote').value,
      }),
    })
    const result = $('inviteResult')
    const text = data.invites.join('\n')
    result.hidden = false
    result.innerHTML = `
      <strong>已生成 ${data.invites.length} 个卡密：</strong>
      <p class="muted">复制或下载后上传到自动发货平台的卡券池；同一个卡密只能绑定一台设备。</p>
      <textarea class="code-list" readonly>${escapeHtml(text)}</textarea>
      <div class="actions">
        <button class="small ghost" type="button" data-copy-all>复制全部</button>
        <button class="small ghost" type="button" data-download>下载 .txt</button>
      </div>`
    $('inviteNote').value = ''
    await Promise.all([loadInvites(), loadOverview()])
  } catch (error) {
    toast(error.message)
  }
})

$('inviteResult').addEventListener('click', (event) => {
  const button = event.target.closest('button')
  if (!button) {
    return
  }
  const text = $('inviteResult').querySelector('textarea')?.value ?? ''
  if (button.hasAttribute('data-copy-all')) {
    copyText(text)
    return
  }
  if (button.hasAttribute('data-download')) {
    downloadText(`zero-universe-cards-${fileStamp()}.txt`, text)
    return
  }
  if (button.dataset.copy) {
    copyText(button.dataset.copy)
  }
})

$('invitesBody').addEventListener('click', async (event) => {
  const button = event.target.closest('button[data-action]')
  if (!button) {
    return
  }
  const invite = button.dataset.invite
  if (button.dataset.action === 'copy') {
    copyText(invite)
    return
  }
  if (!confirm(`确定停用卡密/口令 ${invite}？`)) {
    return
  }
  try {
    await api(`/admin/api/invites/${encodeURIComponent(invite)}/revoke`, { method: 'POST' })
    toast('卡密已停用')
    await Promise.all([loadInvites(), loadOverview()])
  } catch (error) {
    toast(error.message)
  }
})

$('exportInvites').addEventListener('click', async () => {
  try {
    const note = $('inviteFilter').value.trim()
    const data = await api('/admin/api/invites/export', {
      method: 'POST',
      body: JSON.stringify({ note }),
    })
    if (data.count === 0) {
      toast('没有未使用的卡密可导出')
      return
    }
    downloadText(`zero-universe-unused-cards-${fileStamp()}.txt`, data.codes.join('\n'))
    toast(`已导出 ${data.count} 个未使用卡密${data.truncated ? '（仅前 5000 个）' : ''}`)
  } catch (error) {
    toast(error.message)
  }
})

$('revokeUnusedInvites').addEventListener('click', async () => {
  const note = $('inviteFilter').value.trim()
  const scope = note ? `备注包含「${note}」的` : '全部'
  if (!confirm(`确定停用${scope}未使用的卡密？已使用/已售出的卡密不受影响；停用后需要重新生成并上传。`)) {
    return
  }
  try {
    const data = await api('/admin/api/invites/revoke-unused', {
      method: 'POST',
      body: JSON.stringify({ note }),
    })
    toast(`已停用 ${data.revoked} 个未使用卡密`)
    await Promise.all([loadInvites(), loadOverview()])
  } catch (error) {
    toast(error.message)
  }
})

$('releaseForm').addEventListener('submit', async (event) => {
  event.preventDefault()
  try {
    const data = await api('/admin/api/release', {
      method: 'PUT',
      body: JSON.stringify({
        versionName: $('releaseName').value.trim(),
        versionCode: Number($('releaseCode').value),
        downloadUrl: $('releaseUrl').value.trim(),
        notes: $('releaseNotes').value,
        forceUpdate: $('releaseForce').checked,
      }),
    })
    $('releaseSaved').textContent = `已保存并生效：${formatTime(data.release.publishedAt)}`
    toast('发布信息已保存')
    await Promise.all([loadRelease(), loadOverview()])
  } catch (error) {
    toast(error.message)
  }
})

if (window.matchMedia) {
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (state.overview) {
      renderTrendChart(state.overview.trend)
      renderPlatformChart(state.overview.platform)
    }
  })
}

window.addEventListener('resize', () => {
  charts.trend?.resize()
  charts.platform?.resize()
})

async function init() {
  try {
    await api('/admin/api/me')
    showApp()
    await loadAll()
  } catch {
    showLogin()
  }
  window.setInterval(() => {
    if (document.hidden || $('appView').hidden) {
      return
    }
    loadOverview().catch(() => {})
  }, 60_000)
}

init()
