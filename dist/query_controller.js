export class LocalQueryController {
    client;
    entity;
    queryKey;
    apiFn;
    localFn;
    constructor(client, entity, queryKey, apiFn, localFn) {
        this.client = client;
        this.entity = entity;
        this.queryKey = queryKey;
        this.apiFn = apiFn;
        this.localFn = localFn;
    }
    identity() {
        return this.client.queryCache.identity(this.entity.model, this.queryKey);
    }
    async record() {
        return this.client.queryStore.get(this.identity().id);
    }
    async ensureRecord() {
        return this.client.queryCache.ensureRecord(this.entity.model, this.queryKey);
    }
    async runInitial(skipApi = false) {
        const { isNew } = await this.ensureRecord();
        if (isNew && !skipApi)
            await this.refreshApi({ markLocalStale: false });
        return this.local();
    }
    async local() {
        const id = this.identity().id;
        const localStartedAt = this.client.now();
        await this.client.queryStore.update(id, {
            localStale: false,
            localStatus: 'pending',
            localStartedAt,
            localError: undefined,
            updatedAt: localStartedAt
        });
        try {
            const data = await this.localFn(this.entity);
            const localFetchedAt = this.client.now();
            await this.client.queryStore.update(id, {
                localStale: false,
                localStatus: 'success',
                localFetchedAt,
                localError: undefined,
                updatedAt: localFetchedAt
            });
            return data;
        }
        catch (error) {
            const timestamp = this.client.now();
            await this.client.queryStore.update(id, {
                localStale: true,
                localStatus: 'error',
                localError: this.errorMessage(error),
                updatedAt: timestamp
            });
            throw error;
        }
    }
    async refreshApi(options = {}) {
        await this.ensureRecord();
        const id = this.identity().id;
        const apiStartedAt = this.client.now();
        await this.client.queryStore.update(id, {
            apiStale: false,
            apiStatus: 'pending',
            apiStartedAt,
            apiError: undefined,
            updatedAt: apiStartedAt
        });
        try {
            const data = await this.apiFn(this.entity);
            const apiFetchedAt = this.client.now();
            await this.client.queryStore.update(id, {
                apiStale: false,
                localStale: options.markLocalStale ?? true,
                apiStatus: 'success',
                apiFetchedAt,
                apiError: undefined,
                updatedAt: apiFetchedAt
            });
            return data;
        }
        catch (error) {
            const timestamp = this.client.now();
            await this.client.queryStore.update(id, {
                apiStale: true,
                apiStatus: 'error',
                apiError: this.errorMessage(error),
                updatedAt: timestamp
            });
            throw error;
        }
    }
    async markApiStale() {
        await this.ensureRecord();
        await this.client.queryStore.update(this.identity().id, {
            apiStale: true,
            updatedAt: this.client.now()
        });
    }
    async markLocalStale() {
        await this.ensureRecord();
        await this.client.queryStore.update(this.identity().id, {
            localStale: true,
            updatedAt: this.client.now()
        });
    }
    errorMessage(error) {
        if (error instanceof Error)
            return error.message;
        return String(error);
    }
}
