const { Schema } = require('koishi')
const adapter = require('koishi-plugin-chatluna-openai-like-adapter')

// Current public DeepSeek Chat Completion API model names.
const models = ['deepseek-flash', 'deepseek-v4-pro', 'deepseek-v3.2', 'deepseek-v4.1-flash', 'deepseek-v4.1-flash-1017', 'deepseek-v4-flash']

exports.name = 'acedatacloud-deepseek-chatluna'
exports.inject = { required: ['chatluna'] }
exports.usage = '<img src="https://cdn.acedata.cloud/bc71ae.png" alt="DeepSeek" width="64" height="64">'
exports.Config = Schema.object({
  token: Schema.string().role('secret').required().description('Ace Data Cloud application API token'),
  contextSize: Schema.number().min(1024).max(1000000).default(4096).description('Context limit supported by the selected models'),
  models: Schema.array(Schema.union(models.map(model => Schema.const(model)))).min(1).default(models).description('Models available to this application'),
})

exports.apply = (ctx, config) => {
  if (!config.token || !config.token.trim()) throw new Error('An Ace Data Cloud application token is required')
  ctx.plugin(adapter, {
    platform: 'ace-deepseek',
    apiKeys: [[config.token.trim(), 'https://api.acedata.cloud/deepseek', true]],
    pullModels: false,
    additionalModels: config.models.map(model => ({ model, modelType: 'LLM 大语言模型', modelCapabilities: ['text_input'], contextSize: config.contextSize })),
    maxRetries: 0,
    nonStreaming: false,
    responseApi: false,
    setCacheKey: false,
  })
}
