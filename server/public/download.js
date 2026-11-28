const $ = (id) => document.getElementById(id)
const passwordInput = $('password')
const submitButton = $('submit')
const message = $('message')
const resultBox = $('result')
const resultMeta = $('resultMeta')
const downloadLink = $('downloadLink')

function showError(text) {
  message.textContent = text
  message.hidden = false
}

function clearError() {
  message.hidden = true
  message.textContent = ''
}

async function requestDownload() {
  const password = passwordInput.value.trim()
  if (!password) {
    showError('请先填写下载口令')
    return
  }
  clearError()
  resultBox.hidden = true
  submitButton.disabled = true
  const previous = submitButton.textContent
  submitButton.textContent = '正在获取…'
  try {
    const response = await fetch('/api/download', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    })
    let data = {}
    try {
      data = await response.json()
    } catch {
      data = {}
    }
    if (!response.ok || data.ok === false) {
      showError(data.message || '获取失败，请稍后重试')
      return
    }
    downloadLink.href = data.url
    const parts = []
    if (data.versionName) parts.push(`版本 ${data.versionName}`)
    if (data.publishedAt) {
      const date = new Date(data.publishedAt)
      if (!Number.isNaN(date.getTime())) parts.push(date.toLocaleDateString('zh-CN'))
    }
    resultMeta.textContent = parts.join(' · ')
    resultBox.hidden = false
    downloadLink.focus()
  } catch {
    showError('网络异常，请稍后重试')
  } finally {
    submitButton.disabled = false
    submitButton.textContent = previous
  }
}

submitButton.addEventListener('click', requestDownload)
passwordInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault()
    requestDownload()
  }
})

