# @shopquery/orm

Local-first ORM foundation for ShopQuery apps.

Includes:

- class-first active-record `BaseModel`
- standard TypeScript decorators (`@localModel`, `@column`, `@relation`)
- driver-neutral storage layer (`LocalDriver`)
- Memory and Dexie drivers
- optimistic mutations with persistent outbox sync and retries
- locally cached queries and snapshots

## Entry points

- `@shopquery/orm` — core API
- `@shopquery/orm/dexie` — IndexedDB/Dexie driver
- `@shopquery/orm/memory` — in-memory driver

## Install

```bash
yarn add @shopquery/orm
```

`dexie` is an optional peer dependency; install it when using the Dexie driver.

## Setup

```ts
import '~/models'
import { createLocalClient, setLocalClient } from '@shopquery/orm'
import { DexieDriver } from '@shopquery/orm/dexie'

const client = createLocalClient({ driver: new DexieDriver('sq_admin') })
setLocalClient(client)
```

## Model definition

```ts
import { BaseModel, column, localModel, relation } from '@shopquery/orm'

@localModel
export default class Product extends BaseModel {
  static override entity = 'products'
  static override searchFields = ['title']

  @column({ search: true, default: '' })
  title: string

  @relation(() => Category, { default: null })
  category: Category | null
}
```

Standard decorators are required; `experimentalDecorators` must not be enabled.

## Development

```bash
yarn test
yarn typecheck
yarn build
```
