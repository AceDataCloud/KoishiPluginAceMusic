const { h, Schema } = require('koishi')
const request = require('./request')
const product = require('./product.json')

const command = 'ace-shorturl'
const example = `${command}.shorten --confirm ${product.example}`

exports.name = 'acedatacloud-shorturl'
exports.inject = ['database']
exports.usage = `<img src="${product.icon}" alt="Short URL" width="48" height="48">\n\n从 [Ace Data Cloud 应用](https://platform.acedata.cloud/console/applications?utm_source=koishi&utm_medium=referral&utm_campaign=evergreen) 复制有 /shorturl 访问权限的应用令牌，填入下方的密钥字段。`
exports.Config = Schema.object({
  token: Schema.string().role('secret').required().description('Ace Data Cloud application token with Short URL API access.'),
})

function httpUrl(value) {
  if (typeof value !== 'string' || !/^https?:\/\/[^\s\\]+$/i.test(value)) return
  let url
  try { url = new URL(value) } catch { return }
  if (!url.username && !url.password) return url
}

exports.apply = (ctx, config) => {
  const chat = ctx.private()
  chat.command(command, 'Short URL', { authority: 3 })
    .action(() => `创建短链接：${example}`)

  chat.command(`${command}.shorten <url:text>`, '创建一个短链接', { authority: 3 })
    .option('confirmed', '-y, --confirm 确认创建')
    .example(example)
    .action(async ({ options }, input) => {
      const token = config.token?.trim()
      if (!token) return '请在此插件的设置里填写应用令牌。'
      const content = input?.trim()
      if (!httpUrl(content)) return '请输入一条完整的 HTTP 或 HTTPS 链接。'
      if (!options.confirmed) return `确认创建短链接请使用：${example}`

      let result
      try {
        result = await request('/shorturl', { content }, token)
      } catch (error) {
        const status = /^HTTP \d{3}$/.test(error?.message ?? '') ? `（${error.message}）` : ''
        return `短链接创建未确认${status}。请检查应用权限和请求记录。`
      }
      const url = httpUrl(result?.data?.url)
      if (result?.success !== true || url?.origin !== 'https://suro.id' || url.pathname === '/') {
        return '服务没有返回可使用的短链接。'
      }
      return h.text(url.href)
    })
}
