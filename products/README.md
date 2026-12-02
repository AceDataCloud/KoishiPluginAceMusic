# Independent Koishi plugins

| Product | npm package | Commands |
| --- | --- | --- |
| Suno | `@acedatacloud/koishi-plugin-suno` | `ace-suno.make`, `ace-suno.task` |
| GPT Image | `@acedatacloud/koishi-plugin-gpt-image` | `ace-gpt-image.make`, `ace-gpt-image.task` |
| Seedance | `@acedatacloud/koishi-plugin-seedance` | `ace-seedance.make`, `ace-seedance.task` |
| HappyHorse | `@acedatacloud/koishi-plugin-happyhorse` | `ace-happyhorse.make`, `ace-happyhorse.task` |
| Veo | `@acedatacloud/koishi-plugin-veo` | `ace-veo.make`, `ace-veo.task` |
| Nano Banana | `@acedatacloud/koishi-plugin-nano-banana` | `ace-nano-banana.make`, `ace-nano-banana.task` |
| Seedream | `@acedatacloud/koishi-plugin-seedream` | `ace-seedream.make`, `ace-seedream.task` |
| Wan | `@acedatacloud/koishi-plugin-wan` | `ace-wan.make`, `ace-wan.task` |
| Midjourney | `@acedatacloud/koishi-plugin-midjourney` | `ace-midjourney.make`, `ace-midjourney.task` |
| Google Search | `@acedatacloud/koishi-plugin-serp` | `ace-serp.search` |
| Kling | `@acedatacloud/koishi-plugin-kling` | `ace-kling.make`, `ace-kling.task` |
| FLUX Image | `@acedatacloud/koishi-plugin-flux` | `ace-flux.make`, `ace-flux.task` |
| Qwen Image | `@acedatacloud/koishi-plugin-qwen-image` | `ace-qwen-image.make`, `ace-qwen-image.task` |
| Fish Audio | `@acedatacloud/koishi-plugin-fish-audio` | `ace-fish-audio.make`, `ace-fish-audio.task` |
| Short URL | `@acedatacloud/koishi-plugin-shorturl` | `ace-shorturl.shorten` |
| Localization | `@acedatacloud/koishi-plugin-localization` | `ace-localization.translate` |
| Grok Video | `@acedatacloud/koishi-plugin-grok` | `ace-grok.make`, `ace-grok.task` |
| DeepSeek | `@acedatacloud/koishi-plugin-deepseek` | ChatLuna provider `ace-deepseek` |

Use the Midjourney plugin with a key from an Ace Data Cloud application that already has Midjourney API access.

Run `npm run pack:products -- /path/to/output` from the repository root to build one npm archive per product. Install an archive in a Koishi instance to validate the product and its credentials, commands and output. Each product has its own release tag using `product-<id>-v<version>`.
