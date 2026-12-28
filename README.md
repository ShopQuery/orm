# @shopquery/orm

A local-first ORM and sync engine for TypeScript apps. Bring your own backend: mirror your models on the client, point them at your existing API endpoints, and get offline persistence, optimistic updates, and reliable background sync without changing your server.

## Why

Most apps already have a backend and an API. `@shopquery/orm` does not ask you to rewrite either. Define client-side models that match your server data, tell it how to talk to your API, and it handles:

- **Local persistence** — IndexedDB via Dexie, or an in-memory driver for tests
- **Optimistic mutations** — creates, updates, deletes, and bulk writes apply locally immediately
- **Persistent outbox** — queued writes sync in order, survive reloads, retry with backoff, and reconcile server responses
- **Query cache** — list and detail fetches merge with local pending changes and cache pagination
- **Snapshots** — store arbitrary derived or cached values alongside your data
- **Framework-neutral core** — no UI framework or server SDK coupling
- **Custom API mapping** — override CRUD methods or queue arbitrary API requests

## Install

```bash
npm install @shopquery/orm
# or
yarn add @shopquery/orm
```

For IndexedDB persistence, also install the optional peer dependency:

```bash
npm install dexie
```

## Quick start

### 1. Define your client-side models

Create a model that mirrors the shape your backend returns. Models extend `BaseModel` and use standard TypeScript decorators.

```ts
// models/product.ts
import { BaseModel, column, localModel, relation } from '@shopquery/orm'
import Category from './category'

@localModel
export default class Product extends BaseModel {
  static override entity = 'products'
  static override searchFields = ['title']

  @column({ search: true, default: '' })
  title: string

  @column({ index: true, default: 0 })
  stock: number

  @relation(() => Category, { default: null })
  category: Category | null
}
```

> Standard decorators are required; do not enable `experimentalDecorators`.

### 2. Connect your HTTP client

`LocalRestClient` is the only transport contract the ORM needs: `get`, `post`, `put`, `delete`, and `request`, each returning `{ data }`. Wrap `fetch`, Axios, tRPC, or anything else behind it.

```ts
// api/rest.ts
import type { LocalRestClient } from '@shopquery/orm'

const request: LocalRestClient['request'] = async (
  method,
  url,
  data,
  config
) => {
  const params = config?.params as Record<string, string> | undefined
  const query = params ? `?${new URLSearchParams(params)}` : ''

  const response = await fetch(`/api${url}${query}`, {
    method,
    headers:
      data === undefined ? undefined : { 'content-type': 'application/json' },
    body: data === undefined ? undefined : JSON.stringify(data)
  })

  if (!response.ok) throw new Error(`API request failed: ${response.status}`)

  return { data: response.status === 204 ? null : await response.json() }
}

export const rest: LocalRestClient = {
  request,
  get: (url, config) => request('GET', url, undefined, config),
  post: (url, data, config) => request('POST', url, data, config),
  put: (url, data, config) => request('PUT', url, data, config),
  delete: (url, config) => request('DELETE', url, undefined, config)
}
```

`config.params` is how list/show query parameters are passed. Add auth headers, base URL switching, token refresh, etc. inside this adapter.

### 3. Create the client

```ts
// main.ts
import './models'
import { createLocalClient, RetryOutbox, setLocalClient } from '@shopquery/orm'
import { DexieDriver } from '@shopquery/orm/dexie'
import { rest } from './api/rest'

const client = createLocalClient({
  driver: new DexieDriver('my-app'),
  reporter: (error, context) => console.error('[local-first]', error, context)
})

client.setRest(rest)
setLocalClient(client)
await client.ready

RetryOutbox.start(client)
```

`import './models'` registers the decorated models. If you pass `models` explicitly to `createLocalClient`, you can set up a client without side-effect imports.

### 4. Query and mutate

```ts
import Product from './models/product'

// Reads from the local store; no network request.
const cached = await Product.all()

// Fetch a list from your API and merge it with local pending changes.
const page = await Product.fetchList({
  queryKey: ['products', { page: 1 }],
  page: 1
})

// Optimistic create: writes locally and queues the API request in the outbox.
const product = await Product.create({ title: 'Canvas tote', stock: 10 })

// Optimistic update and delete.
await Product.update(product.id, { stock: 9 })
await Product.remove(product.id)
```

`Product.fetchShow(id)` fetches one record from the API and updates the local store. `Product.get(id)` and `Product.all()` read only local data. Use `{ mode: 'local' }` on writes when a change should stay local and not enter the outbox.

## Backend contract

The default `BaseApi` maps a model to a REST resource at `{entity}` (or a custom endpoint passed to `new BaseApi('...')`):

| Operation | Request | Response body |
| --- | --- | --- |
| list | `GET {endpoint}` with `config.params` | `{ data: Model[], meta?: Pagination }` |
| show | `GET {endpoint}/{id}` | `Model` |
| create | `POST {endpoint}` | `Model` |
| update | `PUT {endpoint}/{id}` | `Model` |
| delete | `DELETE {endpoint}/{id}` | ignored |

`Pagination` is `{ total, perPage, currentPage, firstPage, lastPage }`. `bulkCreate` and `bulkUpdate` are not implemented by default; override them if your API supports bulk operations.

Your backend needs no changes if it follows these conventions. For anything else, subclass `BaseApi` per model:

```ts
// models/api/product.ts
import { BaseApi, type LocalRestClient } from '@shopquery/orm'
import Product from '../product'

export default class ProductApi extends BaseApi<Product> {
  constructor() {
    super('/products')
  }

  override async list(rest: LocalRestClient, params?: Record<string, unknown>) {
    const { data } = await rest.get<{ items: Product[]; next?: string }>(
      '/v2/products',
      { params }
    )
    return { data: data.items }
  }
}
```

```ts
// models/product.ts
import ProductApi from './api/product'

@localModel
export default class Product extends BaseModel {
  static override entity = 'products'
  static override api = new ProductApi()
  // ...
}
```

Override `list`, `show`, `create`, `update`, `delete`, `bulkCreate`, or `bulkUpdate` as needed. Relation fields are sent as `relations` query params on list/show by default, and are omitted from write payloads unless declared with `mutateApi: true`.

For non-CRUD actions, queue a custom request through the same outbox:

```ts
await Product.custom('archive', product.id, {
  method: 'POST',
  url: `/products/${product.id}/archive`,
  data: { reason: 'discontinued' }
})
```

Custom requests go through `client.rest.request(method, url, data, config)`.

## Sync lifecycle

- Writes update the local store first, mark the row dirty, invalidate affected queries, and enqueue an outbox entry unless `mode: 'local'`.
- The outbox drains per entity in creation order. Successful writes are removed; failed entries stay queued with `status: 'failed'`, `attempts`, and `lastError`, and are reported to `reporter`.
- `RetryOutbox.start(client)` recovers interrupted `syncing` entries, retries failed entries with exponential backoff, and discards stale entries after 3 days.
- If a newer local edit exists when a response arrives, the newer local state is preserved. Pending deletes suppress stale server rows during refresh.
- Query metadata and snapshots live in the same local database, so a reload keeps what was last synced.

## Drivers

- `@shopquery/orm/dexie` — persistent browser storage via IndexedDB
- `@shopquery/orm/memory` — in-memory storage for tests and server-side tooling

Implement `LocalDriver` to plug in another storage backend.

## Development

```bash
yarn test
yarn typecheck
yarn lint
yarn build
```

## License

MIT
