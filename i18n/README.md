# link-host string catalog

This Worker owns its English source in `catalog/`. Production ships `en-US`, `de`, `es-419`, `fr`, `hi`, `id`, `it`, `ja`, `ko`, `mr`, `my`, `pt-BR`, `te`, `th`, `vi` and `zh-Hans`.
The generated module is `generated/esm/link-host/`. The Worker renders that
module. No request fetches a catalog.

Regenerate with the catalog compiler from solstone-journal, at the revision
recorded in `compiler.json`:

```sh
I18N_COMPILER=/path/to/i18n-catalog node scripts/i18n.mjs
make test
```

For source edits, follow the compiler's `tools/i18n/README.md` instructions for
source locks, sidecar revisions and permanent identities before regenerating.
`make test` checks source ids, rendered English, and the committed hashes of
the catalog, the pin and the generated files. Build and test use committed
output and do not need the compiler or network access to render text.

`src/i18n.ts` strips Fluent isolation marks from rendered output and negotiates
the request's `Accept-Language` against `PACKAGED_LOCALES`, falling back to
`en-US`. Every current message takes no arguments. Adding another language
requires registry membership, a reviewed catalog and regenerating the module.

## Draft locales

Any future draft locale registered in the pinned locale registry (`tier: "draft"`; `development` released, `production` withheld) keeps its draft translations in `catalog/translations/<locale>.ftl` (or sharded files under `catalog/translations/<locale>/`), and production builds exclude it. The fifteen translated locales (`de`, `es-419`, `fr`, `hi`, `id`, `it`, `ja`, `ko`, `mr`, `my`, `pt-BR`, `te`, `th`, `vi` and `zh-Hans`) are released in production alongside `en-US`. Unapproved legal and statutory messages stay absent from translation files for draft and ordinary release locales and fall back to English in development and production builds. When editing English prose, run `i18n-catalog lock i18n/catalog` to refresh `source-lock.json`, copy each changed `source` hash into its sidecar `source_revision`, and do not pass `--acknowledge <locale>` for any locale whose translation you have not updated: leaving prior acknowledgments untouched marks edited entries stale until a translator updates them.
