# ShopQuery ORM Guidelines

## Scope

- This repo is the standalone `@shopquery/orm` package: schema/decorators, base model, local client, entity operations, outbox sync, query cache, snapshots, blobs, and DB drivers.
- Keep the core framework-neutral. Do not import Nuxt, Vue, PostHog, app `Rest`, or app domain types from `src/`.
- App-specific models and Vue/Nuxt composables stay in consuming apps.

## Architecture

- Models are class-first active-record models using standard TypeScript decorators (`@localModel`, `@column`, `@relation`).
- Do not use legacy `experimentalDecorators`; decorators must use standard `context.metadata`.
- Core entry `@shopquery/orm` must not import Dexie. Dexie lives behind `@shopquery/orm/dexie`.
- Drivers implement `LocalDriver` and are validated by the shared driver contract tests.
- Persistence, serialization, queries, outbox sync, and blob handling stay in separate modules.

## Testing and verification

- Tests live in `tests/` and run with Vitest + `fake-indexeddb`.
- Run `yarn test` after changes.
- Run `yarn typecheck` after changes.
- Run `yarn lint` and `yarn format:check` after changes.
- Run `yarn build` before committing so `dist/` is current for git consumers.

## Code quality

- Keep public types exported from `src/types.ts`.
- Keep relative imports with `.js` extensions for NodeNext ESM output.
- Prefer small, dependency-light modules that remain tree-shakable.
- Fix bugs in the package rather than adding app-specific workarounds.
- Do not add backward-compatibility shims unless explicitly requested.
