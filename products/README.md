# Independent Koishi media plugins

| Product | npm package | Commands |
| --- | --- | --- |
| Suno | `@acedatacloud/koishi-plugin-suno` | `ace-suno.make`, `ace-suno.task` |
| GPT Image | `@acedatacloud/koishi-plugin-gpt-image` | `ace-gpt-image.make`, `ace-gpt-image.task` |
| Seedance | `@acedatacloud/koishi-plugin-seedance` | `ace-seedance.make`, `ace-seedance.task` |

Run `npm run pack:products -- /path/to/output` from the repository root to build three independent npm archives. Install an archive in a Koishi instance to validate the product and its credentials, commands and output. Each product has its own release tag using `product-<id>-v<version>`.
