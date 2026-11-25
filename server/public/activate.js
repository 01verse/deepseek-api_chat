const $ = (id) => document.getElementById(id)

const deviceId = (new URLSearchParams(location.search).get('device') || '').trim()
const state = { nonce: null, countdown: 10, remaining: 10, timer: null, asked: false }

const displayDevice = (value) =>
  value.replace(/[^A-Za-z0-9]/g, '').toUpperCase().match(/.{1,4}/g)?.join(' ') ?? value

const formatDeadline = (value) => {
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? String(value ?? '')
    : date.toLocaleString('zh-CN', { hour12: false, timeZone: 'Asia/Shanghai' })
}

async function api(path, body) {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  let data = {}
  try {
    data = await response.json()
  } catch {
    data = {}
  }
  if (!response.ok || data.ok === false) {
    const error = new Error(data.message || '网络异常，请稍后重试')
    error.code = data.code
    throw error
  }
  return data
}

async function copyText(text, button) {
  let copied = false
  try {
    await navigator.clipboard.writeText(text)
    copied = true
  } catch {
    const area = document.createElement('textarea')
    area.value = text
    area.style.position = 'fixed'
    area.style.opacity = '0'
    document.body.appendChild(area)
    area.select()
    copied = document.execCommand('copy')
    area.remove()
  }
  const previous = button.textContent
  button.textContent = copied ? '已复制' : '复制失败，请长按选择'
  setTimeout(() => {
    button.textContent = previous
  }, 1600)
}

function showError(element, message) {
  element.textContent = message
  element.hidden = !message
}

function updateClaimButton() {
  const agree = $('agree')
  $('claim').disabled = !state.nonce || agree.disabled || !agree.checked
}

function startCountdown(seconds) {
  state.countdown = seconds
  state.remaining = seconds
  const countdown = $('countdown')
  const agree = $('agree')
  agree.disabled = true
  agree.checked = false
  countdown.textContent = `请阅读上述协议，${seconds} 秒后可勾选同意`
  clearInterval(state.timer)
  state.timer = setInterval(() => {
    state.remaining -= 1
    if (state.remaining > 0) {
      countdown.textContent = `请阅读上述协议，${state.remaining} 秒后可勾选同意`
      return
    }
    clearInterval(state.timer)
    state.timer = null
    agree.disabled = false
    countdown.textContent = '现在可以勾选同意并生成激活码'
    updateClaimButton()
  }, 1000)
  updateClaimButton()
}

async function init() {
  const deviceError = $('deviceError')
  if (!deviceId) {
    $('deviceCode').textContent = '—'
    $('copyDevice').disabled = true
    showError(deviceError, '未获取到机器码，请从 App 内点击「打开授权网站」进入本页。')
    $('countdown').textContent = '无法加载协议'
    return
  }
  $('deviceCode').textContent = displayDevice(deviceId)

  try {
    const config = await fetch('/api/config').then((response) => response.json())
    $('agreementDate').textContent = config.agreementVersion
    $('agreementVersion').textContent = config.agreementVersion
    $('inviteField').hidden = !config.inviteRequired
    $('nicknameField').hidden = !config.inviteRequired
    startCountdown(config.countdownSeconds)
  } catch {
    $('countdown').textContent = '加载配置失败，请刷新重试'
    showError(deviceError, '无法连接授权服务器，请检查网络后刷新页面。')
    return
  }

  try {
    const challenge = await api('/api/challenge', { deviceId })
    state.nonce = challenge.nonce
    startCountdown(challenge.countdownSeconds)
    updateClaimButton()
  } catch (error) {
    showError($('claimError'), error.message)
    $('countdown').textContent = '加载失败，请刷新重试'
  }
}

$('copyDevice').addEventListener('click', () => {
  if (deviceId) {
    copyText(deviceId, $('copyDevice'))
  }
})

$('agree').addEventListener('change', updateClaimButton)

$('claim').addEventListener('click', async () => {
  const button = $('claim')
  const errorElement = $('claimError')
  if (!state.nonce || !deviceId) {
    return
  }
  button.disabled = true
  showError(errorElement, '')
  try {
    const data = await api('/api/claim', {
      deviceId,
      nonce: state.nonce,
      credential: $('invite').value.trim(),
      nickname: $('nickname').value.trim(),
    })
    state.asked = true
    $('activationCode').textContent = data.code
    $('result').hidden = false
    $('resultTitle').textContent = data.provisional ? '临时授权已生成' : '授权已生成'
    if (data.provisional) {
      $('resultHint').textContent = `订单暂未同步，已先发放临时授权。作者核验通过后会转为正式授权；请在 ${formatDeadline(data.verifyBy)} 前确保订单号和昵称正确，逾期未通过核验将停用授权和设备。`
    } else if (data.existing) {
      $('resultHint').textContent = '该设备此前已生成过激活码，直接复制即可。'
    } else if (data.nicknameVerified) {
      $('resultHint').textContent = '订单号和下单账号昵称核验通过，请及时回到 App 完成激活。'
    } else {
      $('resultHint').textContent = '请及时回到 App 完成激活。'
    }
    $('result').scrollIntoView({ behavior: 'smooth', block: 'center' })
    copyText(data.code, $('copyCode'))
    $('invite').disabled = true
    $('nickname').disabled = true
  } catch (error) {
    showError(errorElement, error.message)
    if (error.code === 'nickname_required' || error.code === 'nickname_mismatch') {
      $('nickname').focus()
    }
  } finally {
    button.disabled = false
  }
})

$('copyCode').addEventListener('click', () => {
  const code = $('activationCode').textContent.trim()
  if (code && code !== '—') {
    copyText(code, $('copyCode'))
  }
})

init()
