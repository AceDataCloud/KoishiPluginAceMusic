const { h, Schema } = require('koishi')
const request = require('./request')
const product = require('./product.json')

const command = 'ace-localization.translate'
const example = `${command} --confirm ${product.example}`
const locales = new Set(['en', 'de', 'pt', 'es', 'fr', 'zh-CN', 'zh-TW', 'it', 'ko', 'ja', 'ru', 'pl', 'fi', 'sv', 'el', 'uk', 'ar', 'sr'])
const sizeLimit = 4096
const messageSizeLimit = 1024
const placeholders = /(?:%%|[$%]?\{[\w.-]+\}|\{\{\s*[\w.-]+\s*\}\}|%(?:\([\w.-]+\)|\d+\$)?[sdifoxXc])/g
const sequential = /^%[sdifoxXc]$/

exports.name = 'acedatacloud-localization'
exports.inject = ['database']
exports.usage = `<img src="${product.icon}" alt="Localization" width="48" height="48">\n\n从 [Ace Data Cloud 应用](https://platform.acedata.cloud/console/applications?utm_source=koishi&utm_medium=referral&utm_campaign=evergreen) 复制有 /localization/translate 访问权限的应用令牌，填入下方的密钥字段。`
exports.Config = Schema.object({
  token: Schema.string().role('secret').required().description('Ace Data Cloud application token with Localization API access.'),
})

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function tokenSignature(value) {
  const tokens = value.match(placeholders) ?? []
  return JSON.stringify([
    tokens.filter(token => sequential.test(token)),
    tokens.filter(token => !sequential.test(token)).sort(),
  ])
}

function collectMessages(input) {
  const entries = []
  const containers = [[input, '']]
  while (containers.length) {
    const [container, parent] = containers.pop()
    for (const [key, value] of Object.entries(container)) {
      const path = parent + '/' + key.replace(/~/g, '~0').replace(/\//g, '~1')
      if (typeof value === 'string' && value.trim()) entries.push({ container, key, path, value })
      if (Array.isArray(value) || isObject(value)) containers.push([value, path])
    }
  }
  return entries
}

exports.apply = (ctx, config) => {
  const chat = ctx.private()
  chat.command('ace-localization', 'Localization', { authority: 3 }).action(() => h.text(example))
  chat.command(`${command} <locale:string> <json:text>`, '翻译一个短 JSON 对象（计费）', { authority: 3 })
    .option('confirmed', '-y, --confirm 确认提交一次计费请求')
    .example(example)
    .action(async ({ options }, locale, json) => {
      const token = config.token?.trim()
      if (!token) return '请在此插件的设置里填写应用令牌。'
      if (!locales.has(locale)) return `请选择目标语言：${[...locales].join('、')}。`
      if (!json || Buffer.byteLength(json) > sizeLimit) return `请输入不超过 ${sizeLimit} UTF-8 字节的 JSON 对象。`
      let input
      try { input = JSON.parse(json) } catch { return '请输入有效的 JSON 对象。' }
      if (!isObject(input) || !Object.keys(input).length) return '请输入有效的非空 JSON 对象。'
      const messages = collectMessages(input)
      if (!messages.length) return 'JSON 中没有需要翻译的文字。'
      if (messages.some(({ path, value }) => Buffer.byteLength(JSON.stringify([path, value])) > messageSizeLimit)) {
        return `每条文字及其 JSON 路径合计最多 ${messageSizeLimit} UTF-8 字节。`
      }
      if (!options.confirmed) return `翻译会计费。确认提交请使用：${command} --confirm <目标语言> <JSON 对象>`

      let response
      try {
        const source = Object.fromEntries(messages.map(({ path, value }) => [path, value]))
        response = await request('/localization/translate', { input: source, locale, extension: 'json', model: 'gpt-3.5' }, token)
      } catch (error) {
        const status = /^HTTP \d{3}$/.test(error?.message ?? '') ? `（${error.message}）` : ''
        return `翻译请求未确认${status}。请先检查应用的请求记录。`
      }
      const output = response?.data
      const valid = isObject(output) && Object.keys(output).length === messages.length && messages.every(({ path, value }) =>
        Object.hasOwn(output, path) && typeof output[path] === 'string' && output[path].trim()
        && tokenSignature(output[path]) === tokenSignature(value))
      if (response?.success === false || response?.locale !== locale || !valid) {
        return '翻译结果的语言、JSON 结构或占位符与输入不符。请检查请求记录。'
      }
      for (const { container, key, path } of messages) container[key] = output[path]
      return h.text(JSON.stringify(input, null, 2))
    })
}
