import type { BaseModel } from '#/base_model.js'
import type { ApiList, LocalRestClient } from '#/types.js'

export type ApiListParams = Record<string, unknown>

export class BaseApi<Model extends BaseModel> {
  constructor(readonly endpoint: string) {}

  params: ApiListParams = {}

  async list(
    rest: LocalRestClient,
    params?: ApiListParams
  ): Promise<ApiList<Model>> {
    const { data } = await rest.get<ApiList<Model>>(this.endpoint, {
      params: { ...this.params, ...params }
    })
    return data
  }

  async show(
    rest: LocalRestClient,
    id: string,
    params?: ApiListParams
  ): Promise<Model> {
    const { data } = await rest.get<Model>(`${this.endpoint}/${id}`, {
      params: { ...this.params, ...params }
    })
    return data
  }

  async create(rest: LocalRestClient, model: Partial<Model>): Promise<Model> {
    const { data } = await rest.post<Model>(
      this.endpoint,
      this.apiPayload(model)
    )
    return data
  }

  async update(
    rest: LocalRestClient,
    id: string,
    model: Partial<Model>
  ): Promise<Model> {
    const { data } = await rest.put<Model>(
      `${this.endpoint}/${id}`,
      this.apiPayload(model)
    )
    return data
  }

  async delete(rest: LocalRestClient, id: string): Promise<void> {
    await rest.delete(`${this.endpoint}/${id}`)
  }

  bulkCreate(_rest: LocalRestClient, _models: Model[]): Promise<Model[]> {
    return this.notImplemented('bulkCreate')
  }

  bulkUpdate(
    _rest: LocalRestClient,
    _models: (Partial<Model> & { id: string })[]
  ): Promise<Model[]> {
    return this.notImplemented('bulkUpdate')
  }

  protected apiPayload(model: Partial<Model>): Record<string, unknown> {
    const {
      syncState: _syncState,
      localUpdatedAt: _localUpdatedAt,
      lastSyncedAt: _lastSyncedAt,
      deletedAt: _deletedAt,
      ...payload
    } = model
    return payload
  }

  private notImplemented(method: string): never {
    throw new Error(`${this.constructor.name}.${method} is not implemented`)
  }
}
