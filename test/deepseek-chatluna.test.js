const test = require('node:test')
const assert = require('node:assert/strict')
const { mkdtempSync, rmSync } = require('node:fs')
const { join } = require('node:path')
const { App } = require('koishi')
const memory = require('@koishijs/plugin-database-memory')
const chatluna = require('koishi-plugin-chatluna')
const adapter = require('koishi-plugin-chatluna-openai-like-adapter')
const { HumanMessage } = require('@langchain/core/messages')
const { MockAgent, setGlobalDispatcher, Agent } = require('undici')
const { stageProduct } = require('../scripts/pack-products')

const expectedModels = ['deepseek-flash', 'deepseek-v4-pro', 'deepseek-v3.2', 'deepseek-v4.1-flash', 'deepseek-v4.1-flash-1017', 'deepseek-v4-flash']

test('DeepSeek package registers alongside another ChatLuna provider and handles streamed and cancelled calls', async t => {
  const directory = mkdtempSync(join(__dirname, '.deepseek-package-'))
  stageProduct('deepseek', directory)
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const pkg = require(join(directory, 'package.json'))
  const plugin = require(directory)
  assert.equal(pkg.name, '@acedatacloud/koishi-plugin-deepseek')
  assert.equal(pkg.dependencies['koishi-plugin-chatluna-openai-like-adapter'], '1.4.2')
  assert.deepEqual(pkg.koishi.service.required, ['chatluna'])
  assert.equal(pkg.koishi.category, 'ai')
  assert.ok(pkg.keywords.includes('chatluna'))
  assert.ok(plugin.usage.includes('https://cdn.acedata.cloud/bc71ae.png'))
  assert.throws(() => plugin.apply({ plugin() { throw new Error('unexpected') } }, { token: '  ' }), /application token is required/)

  const mock = new MockAgent()
  mock.disableNetConnect()
  setGlobalDispatcher(mock)
  const pool = mock.get('https://api.acedata.cloud')
  let streamCalls = 0
  let syncCalls = 0
  let cancelScheduled = false
  let limitCalls = 0
  let controller
  const match = text => body => {
    const request = JSON.parse(body)
    return request.messages?.[0]?.content === text
  }
  const chunks = [
    { id: 'fixture', object: 'chat.completion.chunk', created: 1, model: 'deepseek-flash', choices: [{ index: 0, delta: { role: 'assistant', content: 'Hello' }, finish_reason: null }] },
    { id: 'fixture', object: 'chat.completion.chunk', created: 1, model: 'deepseek-flash', choices: [{ index: 0, delta: { content: ' world' }, finish_reason: null }] },
    { id: 'fixture', object: 'chat.completion.chunk', created: 1, model: 'deepseek-flash', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 2, completion_tokens: 2, total_tokens: 4 } },
  ].map(chunk => `data: ${JSON.stringify(chunk)}\n\n`).join('') + 'data: [DONE]\n\n'
  pool.intercept({ method: 'POST', path: '/deepseek/chat/completions', body: match('fixture stream') }).reply(200, options => {
    streamCalls++
    assert.equal(options.headers.Authorization, 'Bearer fixture-key')
    const body = JSON.parse(options.body)
    assert.equal(body.model, 'deepseek-flash')
    assert.equal(body.stream, true)
    assert.equal(body.prompt_cache_key, undefined)
    return chunks
  }, { headers: { 'content-type': 'text/event-stream' } })
  pool.intercept({ method: 'POST', path: '/deepseek/chat/completions', body: match('fixture sync') }).reply(200, options => {
    syncCalls++
    assert.equal(options.headers.Authorization, 'Bearer fixture-key')
    assert.equal(JSON.parse(options.body).stream, true)
    return chunks
  }, { headers: { 'content-type': 'text/event-stream' } })
  pool.intercept({ method: 'POST', path: '/deepseek/chat/completions', body: body => {
    if (!match('fixture cancel')(body)) return false
    if (!cancelScheduled) {
      cancelScheduled = true
      setTimeout(() => controller.abort(new Error('fixture cancelled')), 30)
    }
    return true
  } }).reply(200, chunks, { headers: { 'content-type': 'text/event-stream' } }).delay(1000)
  pool.intercept({ method: 'POST', path: '/deepseek/chat/completions', body: match('fixture rate limit') }).reply(429, () => {
    limitCalls++
    return { error: { message: 'rate limited' } }
  }).persist()

  const app = new App({ logger: { level: 0 } })
  app.baseDir = directory
  app.plugin(memory.default)
  app.plugin(chatluna)
  const other = app.plugin(adapter, { platform: 'other-provider', pullModels: false, apiKeys: [['other-key', 'https://other.invalid/v1', true]], additionalModels: [{ model: 'other-model', modelType: 'LLM 大语言模型', modelCapabilities: ['text_input'], contextSize: 4096 }], maxRetries: 0 })
  let fork = app.plugin(plugin, { token: 'fixture-key' })
  t.after(async () => {
    await fork.dispose()
    await other.dispose()
    await app.stop()
    await mock.close()
    setGlobalDispatcher(new Agent())
  })
  await app.start()
  for (let attempt = 0; attempt < 50 && !app.chatluna?.platform?.findModel('ace-deepseek', 'deepseek-flash').value; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  const registered = app.chatluna.platform.listAllModels(0).value
  assert.deepEqual(registered.filter(model => model.platform === 'ace-deepseek').map(model => model.name).sort(), [...expectedModels].sort())
  assert.ok(registered.some(model => model.platform === 'other-provider' && model.name === 'other-model'))
  assert.ok(registered.filter(model => model.platform === 'ace-deepseek').every(model => model.maxTokens === 4096 && JSON.stringify(model.capabilities) === '["text_input"]'))
  const client = (await app.chatluna.platform.getClient('ace-deepseek')).value
  const model = client.createModel('deepseek-flash')

  let text = ''
  for await (const chunk of await model.stream([new HumanMessage('fixture stream')])) text += chunk.content
  assert.equal(text, 'Hello world')
  assert.equal(streamCalls, 1)
  const result = await model.invoke([new HumanMessage('fixture sync')], { stream: false })
  assert.equal(result.content, 'Hello world')
  assert.equal(syncCalls, 1)

  let error
  try {
    for await (const chunk of await model.stream([new HumanMessage('fixture rate limit')])) void chunk
  } catch (caught) { error = caught }
  assert.ok(error)
  assert.equal(limitCalls, 1)
  assert.ok(!String(error).includes('fixture-key'))

  // Re-register after the rate limit because ChatLuna temporarily cools down
  // the affected credential, then exercise cancellation on the new client.
  await fork.dispose()
  fork = app.plugin(plugin, { token: 'fixture-key' })
  for (let attempt = 0; attempt < 50 && !app.chatluna?.platform?.findModel('ace-deepseek', 'deepseek-flash').value; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  const replacementClient = (await app.chatluna.platform.getClient('ace-deepseek')).value
  const replacementModel = replacementClient.createModel('deepseek-flash')
  controller = new AbortController()
  await assert.rejects(async () => {
    for await (const chunk of await replacementModel.stream([new HumanMessage('fixture cancel')], { signal: controller.signal })) void chunk
  }, /fixture cancelled/)
  assert.equal(cancelScheduled, true)
})
