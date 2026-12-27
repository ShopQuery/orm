export class BaseApi {
    endpoint;
    constructor(endpoint) {
        this.endpoint = endpoint;
    }
    params = {};
    async list(rest, params) {
        const { data } = await rest.get(this.endpoint, {
            params: { ...this.params, ...params }
        });
        return data;
    }
    async show(rest, id, params) {
        const { data } = await rest.get(`${this.endpoint}/${id}`, {
            params: { ...this.params, ...params }
        });
        return data;
    }
    async create(rest, model) {
        const { data } = await rest.post(this.endpoint, this.apiPayload(model));
        return data;
    }
    async update(rest, id, model) {
        const { data } = await rest.put(`${this.endpoint}/${id}`, this.apiPayload(model));
        return data;
    }
    async delete(rest, id) {
        await rest.delete(`${this.endpoint}/${id}`);
    }
    bulkCreate(_rest, _models) {
        return this.notImplemented('bulkCreate');
    }
    bulkUpdate(_rest, _models) {
        return this.notImplemented('bulkUpdate');
    }
    apiPayload(model) {
        const { syncState: _syncState, localUpdatedAt: _localUpdatedAt, lastSyncedAt: _lastSyncedAt, deletedAt: _deletedAt, ...payload } = model;
        return payload;
    }
    notImplemented(method) {
        throw new Error(`${this.constructor.name}.${method} is not implemented`);
    }
}
