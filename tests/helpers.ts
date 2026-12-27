import { BaseApi } from '../src/base_api.js'
import { BaseModel, type ModelClass } from '../src/base_model.js'
import { createLocalClient, type LocalClient } from '../src/client.js'
import {
  registerColumn,
  registerModel,
  registerRelation
} from '../src/schema.js'
import { MemoryDriver } from '../src/memory_driver.js'
import type {
  ColumnOptions,
  LocalBlobTransport,
  LocalClock,
  LocalDriver,
  LocalErrorReporter,
  ModelRelationInput
} from '../src/types.js'

export type TestClock = LocalClock & {
  advance(ms: number): void
  set(iso: string): void
}

export const createTestClock = (
  start = '2026-01-01T00:00:00.000Z'
): TestClock => {
  let timestamp = new Date(start).getTime()
  return {
    now: () => new Date(timestamp).toISOString(),
    nowMs: () => timestamp,
    advance: (ms: number) => {
      timestamp += ms
    },
    set: (iso: string) => {
      timestamp = new Date(iso).getTime()
    }
  }
}

export class TestApi extends BaseApi<BaseModel> {
  calls: { method: string; args: unknown[] }[] = []
  handlers: Record<string, (...args: any[]) => Promise<unknown>> = {}

  constructor(endpoint = 'test_widgets') {
    super(endpoint)
  }

  private async call(method: string, args: unknown[], fallback?: unknown) {
    this.calls.push({ method, args })
    const handler = this.handlers[method]
    if (handler) return handler(...args)
    return fallback
  }

  override list(_rest: any, params?: Record<string, unknown>) {
    return this.call('list', [params], { data: [], meta: undefined }) as any
  }

  override show(_rest: any, id: string, params?: Record<string, unknown>) {
    return this.call('show', [id, params], { id }) as any
  }

  override create(_rest: any, model: any) {
    return this.call('create', [model], model) as any
  }

  override update(_rest: any, id: string, model: any) {
    return this.call('update', [id, model], { ...model, id }) as any
  }

  override delete(_rest: any, id: string) {
    return this.call('delete', [id], undefined) as any
  }

  override bulkCreate(_rest: any, models: any[]) {
    return this.call('bulkCreate', [models], models) as any
  }

  override bulkUpdate(_rest: any, models: any[]) {
    return this.call('bulkUpdate', [models], models) as any
  }
}

export const defineTestModel = (
  entity = 'test_widgets',
  options: {
    columns?: Record<string, ColumnOptions>
    relations?: Record<string, ModelRelationInput>
    api?: BaseApi<any>
  } = {}
) => {
  class TestModel extends BaseModel {
    static override api = options.api ?? new TestApi(entity)
    static override entity: string = entity
    static override searchFields = ['title']
    declare title: string
    declare count: number
    declare extra?: Record<string, unknown>
  }

  registerModel(TestModel)
  registerColumn(TestModel, { property: 'title', search: true, default: '' })
  registerColumn(TestModel, { property: 'count', index: true, default: 0 })
  registerColumn(TestModel, { property: 'extra', default: () => ({}) })

  for (const [property, columnOptions] of Object.entries(
    options.columns ?? {}
  )) {
    registerColumn(TestModel, { property, ...columnOptions })
  }

  for (const [property, relationOptions] of Object.entries(
    options.relations ?? {}
  )) {
    const {
      model: relationModel,
      mutateApi = false,
      ...columnOptions
    } = relationOptions
    registerColumn(TestModel, { property, ...columnOptions })
    registerRelation(TestModel, { property, model: relationModel, mutateApi })
  }

  return TestModel
}

export const createTestClient = (
  models: ModelClass[],
  options: {
    driver?: LocalDriver
    clock?: TestClock
    reporter?: LocalErrorReporter
    blobTransport?: LocalBlobTransport
    objectUrl?: (blob: Blob) => string
    revokeObjectUrl?: (url: string) => void
    rest?: unknown
  } = {}
) => {
  const driver = options.driver ?? new MemoryDriver()
  const clock = options.clock ?? createTestClock()
  const client = createLocalClient({
    driver,
    models,
    clock,
    reporter: options.reporter ?? (() => {}),
    blobTransport: options.blobTransport ?? {
      upload: async () => undefined,
      download: async () => new Blob(['media'], { type: 'image/png' })
    },
    objectUrl: options.objectUrl ?? (() => 'blob:test'),
    revokeObjectUrl: options.revokeObjectUrl ?? (() => {})
  })
  if (options.rest) client.setRest(options.rest as any)
  else client.setRest({} as any)
  return { client, clock, driver } as {
    client: LocalClient
    clock: TestClock
    driver: LocalDriver
  }
}

export const deferred = <T = unknown>() => {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

export const flush = () => new Promise((resolve) => setTimeout(resolve, 0))
