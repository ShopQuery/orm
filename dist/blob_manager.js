const MAX_ATTEMPTS = 10;
const MAX_OBJECT_URLS = 50;
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export class BlobManager {
    client;
    transport;
    createObjectUrl;
    revokeObjectUrl;
    syncPromise;
    objectUrls = new Map();
    constructor(client, transport, createObjectUrl, revokeObjectUrl) {
        this.client = client;
        this.transport = transport;
        this.createObjectUrl = createObjectUrl;
        this.revokeObjectUrl = revokeObjectUrl;
    }
    get store() {
        return this.client.blobStore;
    }
    now() {
        return this.client.now();
    }
    clearObjectUrls() {
        for (const url of this.objectUrls.values())
            this.revokeObjectUrl(url);
        this.objectUrls.clear();
    }
    releasePathObjectUrl(path) {
        const url = this.objectUrls.get(path);
        if (!url)
            return;
        this.revokeObjectUrl(url);
        this.objectUrls.delete(path);
    }
    releaseObjectUrl(url) {
        for (const [path, current] of this.objectUrls) {
            if (current !== url)
                continue;
            this.revokeObjectUrl(url);
            this.objectUrls.delete(path);
            return;
        }
    }
    async save(path, content, metadata = {}) {
        await this.put(path, {
            ...metadata,
            content,
            size: content.size,
            type: metadata.type ?? content.type,
            status: 'cached'
        });
    }
    async stageUpload(path, content, uploadUrl, metadata = {}) {
        await this.put(path, {
            ...metadata,
            uploadUrl,
            content,
            size: content.size,
            type: metadata.type ?? content.type,
            status: 'pending_upload',
            attempts: 0,
            lastError: undefined
        });
        void this.syncPending();
    }
    async stageDownload(path, apiUrl) {
        const current = await this.get(path);
        if (current?.content || current?.status === 'pending_download')
            return;
        if (current?.status === 'downloading')
            return;
        if (current?.status === 'pending_delete')
            return;
        await this.put(path, {
            type: current?.type ?? 'application/octet-stream',
            apiUrl,
            status: 'pending_download',
            attempts: 0,
            lastError: undefined
        });
        void this.syncPending();
    }
    async hydrateApiRows(rows) {
        const media = this.findApiMedia(rows);
        await Promise.all(media.map(({ path, url }) => {
            if (!url)
                return;
            return this.stageDownload(path, url);
        }));
    }
    async objectUrl(path) {
        if (!path)
            return;
        const cached = this.objectUrls.get(path);
        if (cached)
            return cached;
        const record = await this.get(path);
        if (!record?.content)
            return;
        const url = this.createObjectUrl(record.content);
        this.objectUrls.set(path, url);
        if (this.objectUrls.size > MAX_OBJECT_URLS) {
            const oldest = this.objectUrls.keys().next().value;
            if (oldest && oldest !== path)
                this.releasePathObjectUrl(oldest);
        }
        return url;
    }
    async delete(path, visibility) {
        const current = await this.get(path);
        this.releasePathObjectUrl(path);
        await this.put(path, {
            type: current?.type ?? 'application/octet-stream',
            apiUrl: current?.apiUrl,
            uploadUrl: current?.uploadUrl,
            visibility,
            status: 'pending_delete',
            content: undefined,
            size: undefined,
            attempts: 0,
            lastError: undefined
        });
        void this.syncPending();
    }
    async cleanupEntity(entity, refId) {
        const pattern = new RegExp(`(^|/)${escapeRegex(entity)}(/|$)`);
        const refPattern = new RegExp(`(^|/)${escapeRegex(refId)}(/|$)`);
        const rows = await this.store.query({
            filters: [(row) => pattern.test(row.path) && refPattern.test(row.path)]
        });
        await Promise.all(rows.map((row) => this.delete(row.path, row.visibility)));
    }
    syncPending() {
        if (!this.syncPromise) {
            this.syncPromise = this.drainPending().finally(() => {
                this.syncPromise = undefined;
            });
        }
        return this.syncPromise;
    }
    async drainPending() {
        const rows = await this.store.query({
            filters: [
                (row) => row.status === 'pending_upload' ||
                    row.status === 'pending_download' ||
                    row.status === 'pending_delete'
            ]
        });
        for (const row of rows)
            await this.syncRow(row);
    }
    async syncRow(row) {
        if (row.status === 'pending_upload')
            return this.upload(row);
        if (row.status === 'pending_download')
            return this.download(row);
        if (row.status === 'pending_delete')
            return this.apiDelete(row);
    }
    async upload(row) {
        if (!row.content || !row.uploadUrl)
            return;
        if (row.attempts >= MAX_ATTEMPTS)
            return;
        await this.mark(row, 'uploading');
        try {
            await this.transport.upload(row.content, row.uploadUrl);
            await this.put(row.path, {
                content: row.content,
                size: row.content.size,
                type: row.type,
                status: 'cached',
                lastError: undefined
            });
        }
        catch (error) {
            await this.fail(row, error);
        }
    }
    async download(row) {
        if (!row.apiUrl)
            return;
        if (row.attempts >= MAX_ATTEMPTS)
            return;
        await this.mark(row, 'downloading');
        try {
            const content = await this.transport.download(row.apiUrl);
            this.releasePathObjectUrl(row.path);
            await this.put(row.path, {
                content,
                size: content.size,
                type: content.type || row.type,
                status: 'cached',
                lastError: undefined
            });
        }
        catch (error) {
            await this.fail(row, error);
        }
    }
    async apiDelete(row) {
        if (!this.client.hasRest)
            return;
        if (row.attempts >= MAX_ATTEMPTS)
            return;
        await this.mark(row, 'pending_delete');
        try {
            await this.client.rest.delete('media', {
                params: { path: row.path, visibility: row.visibility ?? 'private' }
            });
            if (row.id)
                await this.store.delete(row.id);
            this.releasePathObjectUrl(row.path);
        }
        catch (error) {
            await this.fail(row, error);
        }
    }
    async mark(row, status) {
        if (!row.id)
            return;
        await this.store.update(row.id, {
            status,
            attempts: row.attempts + 1,
            lastError: undefined,
            updatedAt: this.now()
        });
    }
    async fail(row, error) {
        if (!row.id)
            return;
        const attempts = row.attempts + 1;
        await this.store.update(row.id, {
            status: attempts >= MAX_ATTEMPTS ? 'failed' : row.status,
            lastError: error instanceof Error ? error.message : String(error),
            updatedAt: this.now()
        });
    }
    async put(path, patch) {
        const timestamp = this.now();
        const current = await this.get(path);
        await this.store.put({
            id: current?.id,
            path,
            type: patch.type ?? current?.type ?? 'application/octet-stream',
            content: 'content' in patch ? patch.content : current?.content,
            size: 'size' in patch ? patch.size : current?.size,
            apiUrl: 'apiUrl' in patch ? patch.apiUrl : current?.apiUrl,
            uploadUrl: 'uploadUrl' in patch ? patch.uploadUrl : current?.uploadUrl,
            visibility: 'visibility' in patch ? patch.visibility : current?.visibility,
            status: patch.status ?? current?.status ?? 'cached',
            attempts: 'attempts' in patch ? (patch.attempts ?? 0) : (current?.attempts ?? 0),
            lastError: 'lastError' in patch ? patch.lastError : current?.lastError,
            createdAt: current?.createdAt ?? timestamp,
            updatedAt: timestamp
        });
    }
    findApiMedia(value) {
        const rows = [];
        const seen = new WeakSet();
        const walk = (item) => {
            if (!item || typeof item !== 'object')
                return;
            if (seen.has(item))
                return;
            seen.add(item);
            if (this.isApiMedia(item))
                rows.push(item);
            if (typeof Blob !== 'undefined' && item instanceof Blob)
                return;
            for (const nested of Object.values(item))
                walk(nested);
        };
        walk(value);
        return rows;
    }
    isApiMedia(value) {
        const record = value;
        return typeof record.path === 'string' && typeof record.url === 'string';
    }
    async get(path) {
        const rows = await this.store.query({
            where: { field: 'path', op: '=', value: path },
            limit: 1
        });
        return rows[0];
    }
}
