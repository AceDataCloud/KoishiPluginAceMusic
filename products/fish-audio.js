const { h, Schema } = require('koishi')
const { services, readTask } = require('./services')
const request = require('./request')
const product = require('./product.json')

const command = 'ace-fish-audio'
const submitExample = `${command}.make --confirm ${product.example}`
const taskCommand = `${command}.task`
const credentialHelp = '请在此插件的设置里填写应用令牌。'
const finishedStates = new Set(['complete', 'completed', 'success', 'succeeded', 'succeed'])
services.set(product.key, product.service)

exports.name = 'acedatacloud-fish-audio'
exports.inject = ['database']
exports.usage = `<img src="${product.icon}" alt="Fish Audio" width="48" height="48">\n\n从 [Ace Data Cloud 应用](https://platform.acedata.cloud/console/applications?utm_source=koishi&utm_medium=referral&utm_campaign=evergreen) 复制有 /fish/tts 访问权限的应用令牌，填入下方的密钥字段。`
exports.Config = Schema.object({
  token: Schema.string().role('secret').required().description('Ace Data Cloud application token with Fish Audio TTS access.'),
  referenceId: Schema.string().description('Optional saved or public Fish Audio voice ID.'),
})

exports.apply = (ctx, config) => {
  const chat = ctx.private()
  const token = () => config.token?.trim()

  chat.command(command, 'Fish Audio', { authority: 3 })
    .action(() => `语音合成（计费）：${submitExample}\n播放：${taskCommand} <任务 ID>`)

  chat.command(`${command}.make <text:text>`, '提交一次语音合成任务（计费）', { authority: 3 })
    .option('confirmed', '-y, --confirm 确认提交一次计费请求')
    .example(submitExample)
    .action(async ({ options }, input) => {
      if (!token()) return credentialHelp
      const text = input?.trim()
      if (!text) return `用法：${submitExample}`
      if (!options.confirmed) return `合成会计费。确认提交请使用：${submitExample}`

      const body = { text, format: 'mp3', async: true }
      const referenceId = config.referenceId?.trim()
      if (referenceId) body.reference_id = referenceId

      let result
      try {
        result = await request(product.service.submit, body, token())
      } catch (error) {
        const status = /^HTTP \d{3}$/.test(error?.message ?? '') ? `（${error.message}）` : ''
        return `提交未确认${status}。请先核对应用里的任务记录，以免重复计费。`
      }
      if (result?.success === false || typeof result?.task_id !== 'string' || !result.task_id.trim()) {
        return '服务没有返回可查询的任务 ID。请先核对应用里的任务记录。'
      }
      return h.text(`Fish Audio 已接收。查询：${taskCommand} ${result.task_id}`)
    })

  chat.command(`${taskCommand} <taskId:string>`, '查询同一任务并播放完成的音频', { authority: 3 })
    .example(`${taskCommand} YOUR_TASK_ID`)
    .action(async (_, taskId) => {
      if (!token()) return credentialHelp
      if (!taskId) return `用法：${taskCommand} <任务 ID>`
      let task
      try {
        task = await request(product.service.tasks, { action: 'retrieve', id: taskId }, token())
      } catch (error) {
        const status = /^HTTP \d{3}$/.test(error?.message ?? '') ? `（${error.message}）` : ''
        return `查询失败${status}。请检查应用权限后使用相同 ID 再查。`
      }
      if (!task || !Object.keys(task).length) return '没有找到该任务。'
      if (task.id !== taskId || (task.response?.task_id != null && task.response.task_id !== taskId)) {
        return '响应中的任务 ID 与查询不符。'
      }
      const { state, assets } = readTask(product.key, task, { requireTerminalState: true })
      if (!finishedStates.has(state) || !assets.length) return h.text(`状态：${state}。暂无可播放的音频。`)
      return h.audio(assets[0].url)
    })
}
