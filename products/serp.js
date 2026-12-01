const { h, Schema } = require('koishi')
const request = require('./request')
const product = require('./product.json')

const endpoint = '/serp/google'
const resultLimit = 5
const example = `ace-serp.search --confirm ${product.example}`
const applications = 'https://platform.acedata.cloud/console/applications?utm_source=koishi&utm_medium=referral&utm_campaign=evergreen'

exports.name = 'acedatacloud-serp'
exports.inject = ['database']
exports.usage = `<img src="${product.icon}" alt="Google Search" width="48" height="48">\n\n从 [Ace Data Cloud 应用](${applications}) 复制有 /serp/google 访问权限的应用令牌，填入下方的密钥字段。`
exports.Config = Schema.object({
  token: Schema.string().role('secret').required().description('Ace Data Cloud application token with Google Search API access.'),
})

function formatResult(row) {
  let link
  try {
    link = new URL(row?.link)
  } catch {
    return
  }
  if (!['http:', 'https:'].includes(link.protocol) || link.username || link.password) return
  const title = typeof row.title === 'string' && row.title.trim() ? row.title.trim() : link.hostname
  const snippet = typeof row.snippet === 'string' ? row.snippet.trim() : ''
  return [title, link.href, snippet].filter(Boolean).join('\n')
}

exports.apply = (ctx, config) => {
  const chat = ctx.private()
  chat.command('ace-serp', 'Google Search', { authority: 3 })
    .action(() => `网页搜索（计费）：${example}`)

  chat.command('ace-serp.search <query:text>', '发起一次 Google 网页搜索（计费）', { authority: 3 })
    .option('confirmed', '-y, --confirm 确认提交一次计费请求')
    .example(example)
    .action(async ({ options }, input) => {
      const token = config.token?.trim()
      if (!token) return '请在此插件的设置里填写应用令牌。'
      const query = input?.trim()
      if (!query) return `用法：${example}`
      if (Array.from(query).length > 2048) return '搜索词最多 2048 个字符。'
      if (!options.confirmed) return `搜索会计费。确认提交请使用：${example}`

      let response
      try {
        response = await request(endpoint, { type: 'search', query, number: resultLimit }, token)
      } catch (error) {
        const status = /^HTTP \d{3}$/.test(error?.message ?? '') ? `（${error.message}）` : ''
        return `查询失败${status}。请检查应用权限和请求记录。`
      }

      const rows = Array.isArray(response?.organic) ? response.organic : []
      const results = rows.map(formatResult).filter(Boolean).slice(0, resultLimit)
      if (!results.length) return '没有可显示的网页搜索结果。'
      return h.text(results.map((text, index) => `${index + 1}. ${text}`).join('\n\n'))
    })
}
