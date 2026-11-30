const { h, Schema } = require('koishi')
const { services, makeRequest, readTask } = require('./services')
const request = require('./request')
const product = require('./product.json')

if (product.service) services.set(product.key, product.service)
const service = services.get(product.key)
const command = 'ace-' + product.key
const success = new Set(['complete', 'completed', 'success', 'succeeded', 'succeed', 'partial_failed'])
const credentialHelp = '请在此插件的设置里填写应用令牌。'

exports.name = 'acedatacloud-' + product.key
exports.inject = ['database']
exports.usage = `<img src="${product.icon}" alt="${product.title}" width="48" height="48">\n\n为 ${product.title} 创建 [Ace 应用令牌](https://platform.acedata.cloud/console/applications?utm_source=koishi&utm_medium=referral&utm_campaign=evergreen)，再将令牌填入下方的密钥字段。`
exports.Config = Schema.object({
  token: Schema.string().role('secret').required().description(`Ace Data Cloud application token for ${product.title}.`),
})

function isProductModel(model) {
  return product.key !== 'gpt-image' || typeof model === 'string' && model.startsWith('gpt-image-')
}

exports.apply = (ctx, config) => {
  const chat = ctx.private()
  const token = () => config.token?.trim()
  const generation = `${command}.make --confirm ${product.example}`
  const retrieval = `${command}.task`

  chat.command(command, product.title, { authority: 3 })
    .action(() => `生成（计费）：${generation}\n查询：${retrieval} <任务 ID> [编号]`)

  chat.command(`${command}.make <prompt:text>`, '提交一次媒体生成任务（计费）', { authority: 3 })
    .option('confirmed', '-y, --confirm 确认提交一次计费请求')
    .option('model', '-m <model:string> 指定产品支持的公开模型')
    .example(generation)
    .action(async ({ options }, prompt) => {
      if (!token()) return credentialHelp
      if (!prompt?.trim()) return `用法：${generation}`
      if (!options.confirmed) return `生成会计费。确认提交请使用：${generation}`
      const model = options.model || service.defaults.model
      if (!isProductModel(model)) return '请选择 GPT Image 系列模型。'

      let result
      try {
        result = await request(service.submit, makeRequest(product.key, prompt, options.model), token())
      } catch (error) {
        const status = /^HTTP \d{3}$/.test(error.message) ? `（${error.message}）` : ''
        return `提交未确认${status}。请先核对应用里的任务记录，以免重复计费。`
      }
      if (result?.success === false || typeof result?.task_id !== 'string' || !result.task_id.trim()) {
        return '服务没有返回可查询的任务 ID。请先核对应用里的任务记录。'
      }
      return h.text(`${product.title} 已接收。查询：${retrieval} ${result.task_id}`)
    })

  chat.command(`${retrieval} <taskId:string> [index:posint]`, '查询一次现有任务，或发送选中的媒体', { authority: 3 })
    .example(`${retrieval} YOUR_TASK_ID 1`)
    .action(async (_, taskId, index) => {
      if (!token()) return credentialHelp
      if (!taskId) return `用法：${retrieval} <任务 ID> [编号]`
      let task
      try {
        task = await request(service.tasks || `/${product.key}/tasks`, { action: 'retrieve', id: taskId }, token())
      } catch (error) {
        const status = /^HTTP \d{3}$/.test(error.message) ? `（${error.message}）` : ''
        return `查询失败${status}。请检查应用权限后使用相同 ID 再查。`
      }
      if (!task || !Object.keys(task).length) return '没有找到该任务。'
      if (task.id !== taskId || (task.response?.task_id != null && task.response.task_id !== taskId)) {
        return '响应中的任务 ID 与查询不符。'
      }
      if (!isProductModel(task.request?.model)) return '该任务没有可验证的 GPT Image 模型。'

      const { state, assets } = readTask(product.key, task, { requireTerminalState: true })
      if (!success.has(state) || !assets.length) return h.text(`状态：${state}。暂无可发送的媒体。`)
      if (index === undefined) {
        const items = assets.map((asset, i) => `${i + 1}. ${asset.label}`)
        return h.text(`状态：${state}\n${items.join('\n')}\n发送：${retrieval} ${taskId} <编号>`)
      }
      if (!Number.isInteger(index) || index < 1 || index > assets.length) return `请选择 1 至 ${assets.length} 的编号。`
      const asset = assets[index - 1]
      const media = asset.buffer ? h.image(asset.buffer, asset.mime) : h[asset.kind](asset.url)
      return [h.text(asset.label), media]
    })
}
