const { test } = require('node:test')
const assert = require('node:assert/strict')
const { mkdtempSync, rmSync } = require('node:fs')
const { join } = require('node:path')
const { App } = require('koishi')
const mock = require('@koishijs/plugin-mock')
const memory = require('@koishijs/plugin-database-memory')
const { stageProduct } = require('../scripts/pack-products')
const original = require('..')
const media = require('../media')

const asset = 'https://example.test/asset'
const cases = [
  ['suno', '/suno/audios', '/suno/tasks', { action: 'generate', prompt: 'a paper boat' }, { data: [{ audio_url: asset, state: 'complete' }] }, 'audio'],
  ['gpt-image', '/openai/images/generations', '/openai/tasks', { model: 'gpt-image-2', response_format: 'url', prompt: 'a paper boat' }, { data: [{ url: asset }] }, 'img'],
  ['seedance', '/seedance/videos', '/seedance/tasks', { model: 'doubao-seedance-1-5-pro-251215', content: [{ type: 'text', text: 'a paper boat' }] }, { data: { status: 'succeeded', content: { video_url: asset } } }, 'video'],
  ['happyhorse', '/happyhorse/videos', '/happyhorse/tasks', { action: 'generate', model: 'happyhorse-1.1-t2v', prompt: 'a paper boat' }, { data: [{ video_url: asset, state: 'succeeded' }] }, 'video'],
  ['veo', '/veo/videos', '/veo/tasks', { action: 'text2video', prompt: 'a paper boat' }, { data: [{ video_url: asset, state: 'succeeded' }] }, 'video'],
  ['nano-banana', '/nano-banana/images', '/nano-banana/tasks', { action: 'generate', prompt: 'a paper boat' }, { data: [{ image_url: asset }] }, 'img'],
  ['seedream', '/seedream/images', '/seedream/tasks', { model: 'doubao-seedream-5-0-lite-260128', response_format: 'url', prompt: 'a paper boat' }, { data: [{ image_url: asset }] }, 'img'],
  ['wan', '/wan/videos', '/wan/tasks', { action: 'text2video', model: 'wan2.6-t2v', prompt: 'a paper boat' }, { state: 'completed', video_url: asset }, 'video'],
  ['midjourney', '/midjourney/imagine', '/midjourney/tasks', { action: 'generate', prompt: 'a paper boat' }, { raw_image_url: asset }, 'img'],
  ['kling', '/kling/videos', '/kling/tasks', { action: 'text2video', model: 'kling-v3-turbo', duration: 5, prompt: 'a paper boat' }, { state: 'succeed', video_url: asset }, 'video'],
  ['flux', '/flux/images', '/flux/tasks', { action: 'generate', model: 'flux-dev', size: '1024x1024', prompt: 'a paper boat' }, { data: [{ image_url: asset }] }, 'img'],
]

async function host(t, { keys = [...cases.map(row => row[0]), 'serp'], token = 'fixture', includeMedia = false } = {}) {
  const stage = mkdtempSync(join(__dirname, '.koishi-products-'))
  t.after(() => rmSync(stage, { recursive: true, force: true }))
  const app = new App()
  app.plugin(memory.default)
  app.plugin(mock.default)
  if (includeMedia) {
    app.plugin(original, { token: 'legacy-ace' })
    app.plugin(media, { token: 'legacy-media' })
  }
  for (const key of keys) {
    const directory = join(stage, key)
    stageProduct(key, directory)
    const pkg = require(join(directory, 'package.json'))
    const plugin = require(directory)
    assert.equal(pkg.name, '@acedatacloud/koishi-plugin-' + key)
    assert.equal(pkg.version, '0.1.0')
    assert.equal(plugin.name, 'acedatacloud-' + key)
    assert.equal(pkg.dependencies, undefined)
    assert.match(plugin.usage, /<img src="https:\/\/cdn\.acedata\.cloud/)
    app.plugin(plugin, { token })
  }
  await app.start()
  t.after(() => app.stop())
  await app.mock.initUser('operator', 3)
  await app.mock.initUser('member', 1)
  await app.mock.initChannel('room')
  return { app, operator: app.mock.client('operator') }
}

for (const [key, submit, tasks, body, response, element] of cases) {
  test(`${key} standalone installs in a real Koishi host and preserves authorization and task ID`, async t => {
    const { app, operator } = await host(t, { keys: [key] })
    const prefix = 'ace-' + key
    const calls = []
    t.mock.method(globalThis, 'fetch', async (url, opts) => {
      assert.equal(opts.headers.Authorization, 'Bearer fixture')
      assert.equal(opts.redirect, 'error')
      assert.equal(opts.method, 'POST')
      calls.push([url.replace('https://api.acedata.cloud', ''), JSON.parse(opts.body)])
      const task = { id: 'ticket', request: { model: body.model }, finished_at: 1700000200, response: { task_id: 'ticket', success: true, ...response } }
      return Response.json(calls.length === 1 ? { task_id: 'ticket' } : task)
    })
    for (const client of [app.mock.client('member'), app.mock.client('operator', 'room')]) {
      await client.receive(`${prefix}.make --confirm a paper boat`)
      await client.receive(`${prefix}.task ticket 1`)
    }
    await operator.shouldReply(`${prefix}.make a paper boat`, /生成会计费/)
    for (const [other] of cases.filter(row => row[0] !== key)) {
      await operator.receive(`ace-${other}.make --confirm a paper boat`)
    }
    assert.equal(calls.length, 0)

    await operator.shouldReply(`${prefix}.make --confirm a paper boat`, new RegExp(`${prefix}.task ticket`))
    await operator.shouldReply(`${prefix}.task ticket`, new RegExp(`${prefix}.task ticket <编号>`))
    await operator.shouldReply(`${prefix}.task ticket 1`, new RegExp(`<${element} src="${asset}"`))
    const get = [tasks, { action: 'retrieve', id: 'ticket' }]
    assert.deepEqual(calls, [[submit, { ...body, async: true }], get, get])
  })
}

test('standalones fail closed with blank credentials', async t => {
  const { operator } = await host(t, { token: '   ' })
  const req = t.mock.method(globalThis, 'fetch', async () => { throw new Error('unexpected network') })
  for (const [key] of cases) {
    await operator.shouldReply(`ace-${key}.make --confirm a prompt`, /填写应用令牌/)
    await operator.shouldReply(`ace-${key}.task ticket 1`, /填写应用令牌/)
  }
  await operator.shouldReply('ace-serp.search --confirm a keyword', /填写应用令牌/)
  assert.equal(req.mock.callCount(), 0)
})

test('standalones withhold media until a terminal task and honor explicit task failures', async t => {
  const { operator } = await host(t, { keys: ['nano-banana', 'wan', 'kling', 'flux'] })
  const response = { task_id: 'ticket', success: true, data: [{ image_url: asset }], video_url: asset }
  const task = { id: 'ticket', response }
  t.mock.method(globalThis, 'fetch', async () => Response.json(task))

  await operator.shouldReply('ace-nano-banana.task ticket 1', /pending.*暂无可发送的媒体/)
  await operator.shouldReply('ace-wan.task ticket 1', /pending.*暂无可发送的媒体/)
  await operator.shouldReply('ace-kling.task ticket 1', /pending.*暂无可发送的媒体/)
  await operator.shouldReply('ace-flux.task ticket 1', /pending.*暂无可发送的媒体/)

  task.finished_at = 1700000200
  await operator.shouldReply('ace-nano-banana.task ticket 1', /<img src=/)
  await operator.shouldReply('ace-wan.task ticket 1', /<video src=/)
  await operator.shouldReply('ace-kling.task ticket 1', /<video src=/)
  await operator.shouldReply('ace-flux.task ticket 1', /<img src=/)

  response.status = 'succeeded'
  response.success = false
  await operator.shouldReply('ace-wan.task ticket 1', /failed.*暂无可发送的媒体/)
  await operator.shouldReply('ace-kling.task ticket 1', /failed.*暂无可发送的媒体/)
  await operator.shouldReply('ace-flux.task ticket 1', /failed.*暂无可发送的媒体/)
})

test('Kling and FLUX keep access failures on the selected route without retrying', async t => {
  const { operator } = await host(t, { keys: ['kling', 'flux'] })
  const routes = []
  t.mock.method(globalThis, 'fetch', async (url) => {
    routes.push(url)
    return Response.json({ detail: 'restricted fixture diagnostics' }, { status: 403 })
  })
  for (const product of ['kling', 'flux']) {
    await operator.shouldReply(`ace-${product}.make --confirm a prompt`, /^提交未确认（HTTP 403）。请先核对应用里的任务记录，以免重复计费。$/)
    await operator.shouldReply(`ace-${product}.task ticket 1`, /^查询失败（HTTP 403）。请检查应用权限后使用相同 ID 再查。$/)
  }
  assert.deepEqual(routes, [
    'https://api.acedata.cloud/kling/videos',
    'https://api.acedata.cloud/kling/tasks',
    'https://api.acedata.cloud/flux/images',
    'https://api.acedata.cloud/flux/tasks',
  ])
})

test('Midjourney preserves the access boundary and never sends preview or mismatched task media', async t => {
  const { operator } = await host(t, { keys: ['midjourney'] })
  const calls = []
  let status = 403
  let response = { detail: 'restricted fixture diagnostics' }
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    calls.push([url.replace('https://api.acedata.cloud', ''), JSON.parse(opts.body)])
    return Response.json(response, { status })
  })

  await operator.shouldReply('ace-midjourney.make --confirm a prompt', /Midjourney API 访问权限.*403/)
  await operator.shouldReply('ace-midjourney.task ticket 1', /Midjourney API 访问权限.*403/)
  assert.deepEqual(calls, [
    ['/midjourney/imagine', { action: 'generate', prompt: 'a prompt', async: true }],
    ['/midjourney/tasks', { action: 'retrieve', id: 'ticket' }],
  ])
  status = 200
  response = { id: 'other', finished_at: 1700000200, response: { image_url: asset } }
  await operator.shouldReply('ace-midjourney.task ticket 1', /任务 ID 与查询不符/)
  response = { id: 'ticket', response: { task_id: 'ticket', success: true, image_url: asset } }
  await operator.shouldReply('ace-midjourney.task ticket 1', /pending.*暂无可发送的媒体/)
  response.finished_at = 1700000200
  await operator.shouldReply('ace-midjourney.task ticket 1', /<img src=/)
  response.response.success = false
  await operator.shouldReply('ace-midjourney.task ticket 1', /failed.*暂无可发送的媒体/)
  assert.equal(calls.length, 6)
})

test('Google Search makes one confirmed private web search and returns source links', async t => {
  const { app, operator } = await host(t, { keys: ['serp'] })
  const fetch = t.mock.method(globalThis, 'fetch', async () => Response.json({
    organic: [
      { title: 'Boardwalk <img src="look">', link: 'https://example.test/boardwalk', snippet: 'A wooden path across the dunes.' },
      { title: 'Unsafe', link: 'javascript:alert(1)' },
      { title: 'Credentials', link: 'https://fixture:password@example.test/private' },
      { title: 'Coast', link: 'http://example.test/coast' },
    ],
  }))
  const command = 'ace-serp.search --confirm boardwalks'
  await app.mock.client('member').receive(command)
  await app.mock.client('operator', 'room').receive(command)
  await operator.shouldReply('ace-serp.search boardwalks', /搜索会计费/)
  await operator.shouldReply(`ace-serp.search --confirm ${'x'.repeat(2049)}`, /最多 2048/)
  assert.equal(fetch.mock.callCount(), 0)

  await operator.shouldReply(command, /^1\. Boardwalk <img src="look">.*https:\/\/example\.test\/boardwalk.*2\. Coast\nhttp:\/\/example\.test\/coast$/s)
  assert.equal(fetch.mock.callCount(), 1)
  const [url, options] = fetch.mock.calls[0].arguments
  assert.equal(url, 'https://api.acedata.cloud/serp/google')
  assert.equal(options.headers.Authorization, 'Bearer fixture')
  assert.equal(options.method, 'POST')
  assert.equal(options.redirect, 'error')
  assert.deepEqual(JSON.parse(options.body), { type: 'search', query: 'boardwalks', number: 5 })
})

test('Google Search handles empty responses and access errors without retrying', async t => {
  const { operator } = await host(t, { keys: ['serp'] })
  const replies = [
    Response.json({ organic: [] }),
    Response.json({ detail: 'restricted fixture diagnostics' }, { status: 403 }),
  ]
  const fetch = t.mock.method(globalThis, 'fetch', async () => replies.shift())
  await operator.shouldReply('ace-serp.search --confirm a keyword', /没有可显示的网页搜索结果/)
  await operator.shouldReply('ace-serp.search --confirm a keyword', /^查询失败（HTTP 403）。请检查应用权限和请求记录。$/)
  assert.equal(fetch.mock.callCount(), 2)
})

test('standalones preserve ACE Music and Media commands when all are installed', async t => {
  const { operator } = await host(t, { includeMedia: true })
  const observed = []
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    observed.push([url, opts.headers.Authorization])
    return Response.json({ task_id: 'ticket' })
  })
  await operator.shouldReply('ace-media.make suno a song', /ace-media.task suno ticket/)
  await operator.shouldReply('ace-suno.make --confirm a song', /ace-suno.task ticket/)
  assert.deepEqual(observed, [
    ['https://api.acedata.cloud/suno/audios', 'Bearer legacy-media'],
    ['https://api.acedata.cloud/suno/audios', 'Bearer fixture'],
  ])
})

test('GPT Image does not dispatch other models or send results from another task or model', async t => {
  const { operator } = await host(t, { keys: ['gpt-image'] })
  let response
  const req = t.mock.method(globalThis, 'fetch', async () => Response.json(response))
  await operator.shouldReply('ace-gpt-image.make --confirm -m nano-banana a boat', /请选择 GPT Image/)
  assert.equal(req.mock.callCount(), 0)

  const data = [{ url: asset }]
  response = { id: 'wrong', request: { model: 'gpt-image-2' }, response: { success: true, data } }
  await operator.shouldReply('ace-gpt-image.task ticket 1', /任务 ID 与查询不符/)
  response.id = 'ticket'
  response.request.model = 'nano-banana'
  await operator.shouldReply('ace-gpt-image.task ticket 1', /没有可验证的 GPT Image 模型/)
  response.request.model = 'gpt-image-2'
  response.response.status = 'running'
  await operator.shouldReply('ace-gpt-image.task ticket 1', /暂无可发送的媒体/)
  response.response.status = 'failed'
  await operator.shouldReply('ace-gpt-image.task ticket 1', /暂无可发送的媒体/)
})
