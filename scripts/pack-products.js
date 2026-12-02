const { execFileSync } = require('node:child_process')
const { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join, resolve } = require('node:path')
const products = require('../products/catalog.json')
const rootPackage = require('../package.json')
const root = resolve(__dirname, '..')

function stageProduct(key, directory) {
  if (!Object.hasOwn(products, key)) throw new Error(`Unknown Koishi product ${key}`)
  const product = products[key]
  const name = `@acedatacloud/koishi-plugin-${key}`
  const command = `ace-${key}`
  mkdirSync(directory, { recursive: true })

  const serviceFiles = ['serp', 'shorturl', 'localization', 'grok', 'deepseek'].includes(key) ? [] : [['media/services.js', 'services.js']]
  const requestFiles = key === 'deepseek' ? [] : [['media/request.js', 'request.js']]
  const customEntry = ['midjourney', 'serp', 'fish-audio', 'shorturl', 'localization', 'grok', 'deepseek'].includes(key)
  const entry = customEntry ? `products/${key}.js` : 'products/index.js'
  for (const [source, target] of [
    [entry, 'index.js'],
    ...serviceFiles,
    ...requestFiles,
    ['LICENSE', 'LICENSE'],
  ]) copyFileSync(join(root, source), join(directory, target))
  writeFileSync(join(directory, 'product.json'), JSON.stringify({ key, ...product }, null, 2) + '\n')
  const manifest = {
    name,
    version: product.version,
    description: product.description,
    main: 'index.js',
    files: ['index.js', 'product.json', ...serviceFiles.map(([, target]) => target), ...requestFiles.map(([, target]) => target), 'README.md', 'LICENSE'],
    license: rootPackage.license,
    author: rootPackage.author,
    repository: { ...rootPackage.repository, directory: 'products' },
    homepage: 'https://github.com/AceDataCloud/KoishiPluginAceMusic/tree/main/products',
    keywords: ['koishi', 'plugin', key, product.kind, ...(key === 'deepseek' ? ['chatluna', 'adapter'] : [])],
    engines: key === 'deepseek' ? { node: '>=18.17' } : rootPackage.engines,
    peerDependencies: key === 'deepseek' ? { koishi: '^4.18.9', 'koishi-plugin-chatluna': '^1.4.1' } : rootPackage.peerDependencies,
    ...(key === 'deepseek' ? { dependencies: { 'koishi-plugin-chatluna-openai-like-adapter': '1.4.2' } } : {}),
    koishi: {
      ...(key === 'deepseek' ? { category: 'ai' } : {}),
      description: { en: product.description, zh: product.descriptionZh },
      service: { required: [key === 'deepseek' ? 'chatluna' : 'database'] },
    },
    publishConfig: rootPackage.publishConfig,
  }
  writeFileSync(join(directory, 'package.json'), JSON.stringify(manifest, null, 2) + '\n')
  const usage = {
    serp: `- \`${command}.search --confirm ${product.example}\` submits one billable web search and returns up to five results. Use the raw token of an application with \`/serp/google\` access.`,
    'fish-audio': `- \`${command}.make --confirm ${product.example}\` submits one paid MP3 synthesis request with the default Fish Audio model (s2-pro). Set \`referenceId\` in plugin settings to use a saved or public voice you may use.
- \`${command}.task <task-id>\` checks the same task and sends its audio when complete. Playback depends on your chat adapter.
- Use an application token with \`/fish/tts\` access. Check application task history before retrying an unconfirmed submission.`,
    shorturl: `- \`${command}.shorten --confirm ${product.example}\` creates one short link and returns it in the same reply. Use the raw token of an application with \`/shorturl\` access.`,
    localization: `- \`${command}.translate --confirm ${product.example}\` sends one billable gpt-3.5 request for a JSON object up to 4096 UTF-8 bytes.
- Paste the JSON after the target locale. The plugin sends the text values and keeps object keys, arrays, non-text values and supported placeholders. Each text value and its JSON path can use up to 1024 UTF-8 bytes.
- Supported placeholders include \`{name}\`, \`{{name}}\`, \`\${name}\`, \`%{name}\`, and printf-style tokens such as \`%s\` or \`%1$d\`.
- Use an application token with \`/localization/translate\` access.`,
    grok: `- \`${command}.make --confirm ${product.example}\` submits one paid 720p video generation using the service default model. Optional \`--image <https-url>\`, \`--duration <seconds>\` (6–30), and \`--ratio <ratio>\` supply one public reference image, duration, and aspect ratio.
- Only use an image you have permission to submit. Do not send application tokens in chat.
- \`${command}.task <task-id>\` checks the same task and lists its finished video; add \`1\` to send it. Check application task history before retrying an unconfirmed submission.
- This package covers Grok video, not Grok chat.`,
  }[key] ?? `- \`${command}.make --confirm ${product.example}\` submits one paid generation. Check your application task history before retrying an unconfirmed submission.
- \`${command}.task <task-id>\` queries that same task and lists the available terminal results.
- \`${command}.task <task-id> 1\` sends the first result.`
  if (key === 'deepseek') {
    writeFileSync(join(directory, 'README.md'), `# DeepSeek by Ace Data Cloud for ChatLuna

![DeepSeek](${product.icon})

Install ChatLuna and this plugin in Koishi 4.18.9 or later. Set \`token\` to an Ace Data Cloud application key with DeepSeek Chat Completion access; do not send the key in chat. Select the \`ace-deepseek\` provider and a model available to that application. The initial text-model list follows the public DeepSeek API schema; no automatic model-list request is made.

The provider supports text chat and streaming through the installed ChatLuna OpenAI-compatible adapter. Images, tools, embeddings and Responses API are not advertised. The conservative default context limit is 4096 tokens; ChatLuna reserves space by using 35% of this limit for input context. Change the limit only to one supported by the selected models. Prompts are sent to Ace Data Cloud and requests consume application credits. Restrict ChatLuna rooms and users and set an application budget before enabling the provider. Automatic request retries are disabled.

安装 ChatLuna 与本插件后，在设置中填写具有 DeepSeek Chat Completion 权限的 Ace Data Cloud 应用令牌。选择 \`ace-deepseek\` 和应用可用的文本模型。聊天会消耗额度，请先限制房间与用户并设置应用预算。插件不自动重试，也不声明图片、工具调用或向量能力。

This package depends on the ChatLuna OpenAI-compatible adapter, which is distributed under AGPL-3.0. [DeepSeek API documentation](${product.docs})
`)
    return
  }
  writeFileSync(join(directory, 'README.md'), `# ${product.title} for Koishi

![${product.title}](${product.icon})

${product.description}

In Koishi Console, search for \`${name}\` in the Plugin Market and enable it. In the plugin settings, set \`token\` to your Ace Data Cloud application token for ${product.title}.

Use these commands in a private chat with operator authority (3 or higher).

${usage}

[${product.title} OpenAPI specification](${product.docs})
`)
}

function packProducts(output, keys = Object.keys(products)) {
  mkdirSync(output, { recursive: true })
  const staging = mkdtempSync(join(tmpdir(), 'koishi-products-'))
  try {
    for (const key of keys) {
      const directory = join(staging, key)
      stageProduct(key, directory)
      execFileSync('npm', ['pack', directory, '--ignore-scripts', '--pack-destination', output], { stdio: 'inherit' })
    }
  } finally {
    rmSync(staging, { recursive: true, force: true })
  }
}

if (require.main === module) packProducts(resolve(process.argv[2] || '.'), process.argv.length > 3 ? [process.argv[3]] : undefined)

module.exports = { stageProduct }
