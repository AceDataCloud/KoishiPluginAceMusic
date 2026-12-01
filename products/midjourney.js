const { h, Schema } = require('koishi')
const { services, makeRequest, readTask } = require('./services')
const request = require('./request')
const product = require('./product.json')

services.set(product.key, product.service)
const terminal = new Set(['complete', 'completed', 'success', 'succeeded', 'succeed'])
const credentialHelp = '请在此插件的设置里填写应用令牌。该应用需已有 Midjourney API 访问权限。'
const applicationLink = 'https://platform.acedata.cloud/console/applications?utm_source=koishi&utm_medium=referral&utm_campaign=evergreen'

exports.name = 'acedatacloud-midjourney'
exports.inject = ['database']
exports.usage = `<img src="${product.icon}" alt="Midjourney" width="48" height="48">\n\n从 [Ace Data Cloud 应用](${applicationLink}) 复制已有 Midjourney API 访问权限的应用令牌，填入下方的密钥字段。`
exports.Config = Schema.object({
  token: Schema.string().role('secret').required().description('Ace Data Cloud application token with existing Midjourney API access.'),
})

function accessDenied(error) {
  return error?.message === 'HTTP 403' || error?.message === 'HTTP 401'
    ? `请核对应用令牌及 Midjourney API 访问权限（${error.message}）。`
    : undefined
}

exports.apply = (ctx, config) => {
  const chat = ctx.private()
  const token = () => config.token?.trim()
  const generation = `ace-midjourney.make --confirm ${product.example}`
  const retrieval = 'ace-midjourney.task'

  chat.command('ace-midjourney', 'Midjourney', { authority: 3 })
    .action(() => `生成（计费）：${generation}\n查询：${retrieval} <任务 ID> [编号]`)

  chat.command('ace-midjourney.make <prompt:text>', '提交一次 Midjourney 图片任务（计费）', { authority: 3 })
    .option('confirmed', '-y, --confirm 确认提交一次计费请求')
    .example(generation)
    .action(async ({ options }, prompt) => {
      if (!token()) return credentialHelp
      if (!prompt?.trim()) return `用法：${generation}`
      if (!options.confirmed) return `生成会计费。确认提交请使用：${generation}`

      let result
      try {
        result = await request(product.service.submit, makeRequest(product.key, prompt), token())
      } catch (error) {
        return accessDenied(error) || '提交未确认。请先核对应用里的任务记录，以免重复计费。'
      }
      if (result?.success === false || typeof result?.task_id !== 'string' || !result.task_id.trim()) {
        return '服务没有返回可查询的任务 ID。请先核对应用里的任务记录。'
      }
      return h.text(`Midjourney 已接收。查询：${retrieval} ${result.task_id}`)
    })

  chat.command(`${retrieval} <taskId:string> [index:posint]`, '查询原 Midjourney 任务并发送图片', { authority: 3 })
    .example(`${retrieval} YOUR_TASK_ID 1`)
    .action(async (_, taskId, index) => {
      if (!token()) return credentialHelp
      if (!taskId) return `用法：${retrieval} <任务 ID> [编号]`
      let task
      try {
        task = await request(product.service.tasks, { action: 'retrieve', id: taskId }, token())
      } catch (error) {
        return accessDenied(error) || '查询失败。请使用相同任务 ID 再查。'
      }
      if (!task || !Object.keys(task).length) return '没有找到该任务。'
      if (task.id !== taskId || (task.response?.task_id != null && task.response.task_id !== taskId)) {
        return '响应中的任务 ID 与查询不符。'
      }

      const options = { requireTerminalState: true }
      let result = readTask(product.key, task, options)
      if (!result.assets.length && task.response?.raw_image_url) {
        const response = { ...task.response, image_url: task.response.raw_image_url }
        result = readTask(product.key, { ...task, response }, options)
      }
      if (!terminal.has(result.state) || !result.assets.length) return h.text(`状态：${result.state}。暂无可发送的媒体。`)
      const [asset] = result.assets
      if (index === undefined) return h.text(`状态：${result.state}\n1. ${asset.label}\n发送：${retrieval} ${taskId} <编号>`)
      if (index !== 1) return '请选择编号 1。'
      return [h.text(asset.label), h.image(asset.url)]
    })
}
