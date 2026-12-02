const { isIP } = require('node:net')
const { h, Schema } = require('koishi')
const request = require('./request')
const product = require('./product.json')

const command = 'ace-grok'
const ratios = new Set(['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3'])
const pending = new Set(['pending', 'queued', 'processing', 'running', 'in_progress', 'submitted', 'accepted', 'waiting'])
const failed = new Set(['failed', 'failure', 'error', 'cancelled', 'canceled', 'rejected'])
const complete = new Set(['succeeded', 'success', 'complete', 'completed', 'finished'])
const idPattern = /^[A-Za-z0-9._:-]{1,128}$/

exports.name = 'acedatacloud-grok'
exports.inject = ['database']
exports.usage = `<img src="${product.icon}" alt="Grok Video" width="48" height="48">\n\n从 [Ace Data Cloud 应用](https://platform.acedata.cloud/console/applications?utm_source=koishi&utm_medium=referral&utm_campaign=evergreen) 复制有 Grok Video 和任务查询权限的应用令牌，填入下方的密钥字段。`
exports.Config = Schema.object({
  token: Schema.string().role('secret').required().description('Ace Data Cloud application token with Grok Video and task access.'),
})

function publicHttps(value) {
  if (typeof value !== 'string' || value.length > 2048) return false
  let url
  try { url = new URL(value) } catch { return false }
  const host = url.hostname.replace(/\.$/, '').replace(/^\[|\]$/g, '')
  return url.protocol === 'https:' && !url.username && !url.password && !url.port
    && host.includes('.') && !isIP(host) && !/\.(?:localhost|local|internal|localdomain|test|invalid|onion)$/i.test(host)
}

function object(value) {
  if (typeof value === 'string') {
    try { value = JSON.parse(value) } catch { return undefined }
  }
  return value && typeof value === 'object' && !Array.isArray(value) ? value : undefined
}

function state(value) {
  return typeof value === 'string' ? value.toLowerCase() : ''
}

exports.apply = (ctx, config) => {
  const chat = ctx.private()
  const token = () => {
    const key = config.token?.trim()
    return key && !/^Bearer\s/i.test(key) ? key : ''
  }
  const make = `${command}.make --confirm ${product.example}`
  const retrieve = `${command}.task`

  chat.command(command, product.title, { authority: 3 })
    .action(() => `生成（计费）：${make}\n查询：${retrieve} <任务 ID> [编号]`)

  chat.command(`${command}.make <prompt:text>`, '提交一次 Grok 视频生成（计费）', { authority: 3 })
    .option('confirmed', '-y, --confirm 确认提交一次计费请求')
    .option('image', '-i, --image <url:string> 一张可公开访问的 HTTPS 参考图')
    .option('duration', '-d, --duration <seconds:posint> 视频时长（6–30 秒）')
    .option('ratio', '-r, --ratio <ratio:string> 画幅比例')
    .example(make)
    .action(async ({ options }, prompt) => {
      if (!token()) return '请在此插件的设置里填写不含 Bearer 前缀的应用令牌。'
      if (!prompt?.trim() || prompt.trim().length > 10000) return '请输入不超过 10000 个字符的视频描述。'
      const duration = options.duration ?? 6
      const ratio = options.ratio ?? '16:9'
      if (!Number.isInteger(duration) || duration < 6 || duration > 30) return '视频时长须为 6 至 30 秒的整数。'
      if (!ratios.has(ratio)) return `请选择画幅：${[...ratios].join('、')}。`
      if (options.image && !publicHttps(options.image)) return '请输入一张可公开访问的 HTTPS 参考图地址。'
      if (!options.confirmed) return `生成会计费。确认提交请使用：${command}.make --confirm <描述>`

      let result
      try {
        result = await request('/grok/videos', {
          prompt: prompt.trim(), resolution: '720p', duration, aspect_ratio: ratio, async: true,
          ...(options.image ? { image_url: options.image } : {}),
        }, token())
      } catch (error) {
        const status = /^HTTP \d{3}$/.test(error?.message ?? '') ? `（${error.message}）` : ''
        return `提交未确认${status}。请先核对应用里的任务记录，以免重复计费。`
      }
      if (result?.success === false || result?.error || typeof result?.task_id !== 'string' || !idPattern.test(result.task_id)) {
        return '服务没有返回可查询的任务 ID。请先核对应用里的任务记录。'
      }
      return h.text(`${product.title} 已接收。查询：${retrieve} ${result.task_id}`)
    })

  chat.command(`${retrieve} <taskId:string> [index:posint]`, '查询原任务或发送完成的视频', { authority: 3 })
    .example(`${retrieve} YOUR_TASK_ID 1`)
    .action(async (_, taskId, index) => {
      if (!token()) return '请在此插件的设置里填写不含 Bearer 前缀的应用令牌。'
      if (!idPattern.test(taskId ?? '')) return `用法：${retrieve} <任务 ID> [编号]`
      let task
      try {
        task = await request('/grok/tasks', { action: 'retrieve', id: taskId }, token())
      } catch (error) {
        const status = /^HTTP \d{3}$/.test(error?.message ?? '') ? `（${error.message}）` : ''
        return `查询失败${status}。请检查应用权限后使用相同 ID 再查。`
      }
      if (!task || (task.id || task.task_id) !== taskId) return '响应中的任务 ID 与查询不符。'
      const response = object(task.response)
      if (response?.task_id && response.task_id !== taskId) return '响应中的任务 ID 与查询不符。'
      const outer = state(task.status || task.state)
      const inner = state(response?.status || response?.state)
      if (task.success === false || task.error || response?.success === false || response?.error || failed.has(outer) || failed.has(inner)) {
        return '状态：failed。暂无可发送的视频。'
      }
      if (pending.has(outer) || pending.has(inner) || task.finished_at === null) return '状态：pending。暂无可发送的视频。'
      const rows = Array.isArray(response?.data) ? response.data : [response?.data, response].filter(Boolean)
      const rowsReady = rows.filter(row => row && !pending.has(state(row.status || row.state)) && !failed.has(state(row.status || row.state)))
      if (!rowsReady.length && rows.some(row => row && pending.has(state(row.status || row.state)))) return '状态：pending。暂无可发送的视频。'
      if (!rowsReady.length && rows.some(row => row && failed.has(state(row.status || row.state)))) return '状态：failed。暂无可发送的视频。'
      const finished = typeof task.finished_at === 'number' && Number.isFinite(task.finished_at) && task.finished_at > 0
      if (!finished && !complete.has(outer) && !complete.has(inner) && !rowsReady.some(row => complete.has(state(row.status || row.state)))) {
        return '状态：pending。暂无可发送的视频。'
      }
      const video = rowsReady.map(row => row.video_url || row.url).find(publicHttps)
      if (!video) return '任务已完成，但没有可发送的 HTTPS 视频。'
      if (index === undefined) return h.text(`状态：succeeded\n1. Grok Video\n发送：${retrieve} ${taskId} <编号>`)
      if (index !== 1) return '请选择 1 号视频。'
      return [h.text('Grok Video'), h.video(video)]
    })
}
