import { BaseModel } from './base_model.js';
import { getLocalClient } from './client.js';
export class RetryOutbox {
    client;
    static intervalMs = 1000;
    static baseDelayMs = 1000;
    static maxDelayMs = 5 * 60 * 1000;
    static staleEntryAgeMs = 3 * 24 * 60 * 60 * 1000;
    static start(client = getLocalClient()) {
        const retrier = new RetryOutbox(client);
        retrier.start();
        return retrier;
    }
    static async retryNow(entryId, client = getLocalClient()) {
        const retrier = new RetryOutbox(client);
        await retrier.retryNow(entryId);
        return retrier;
    }
    static async discard(entryId, client = getLocalClient()) {
        await client.outbox.discard(entryId);
    }
    interval;
    isRunning = false;
    recovered = false;
    constructor(client = getLocalClient()) {
        this.client = client;
    }
    start() {
        if (this.interval)
            return;
        void this.tick();
        this.interval = setInterval(() => {
            void this.tick();
        }, RetryOutbox.intervalMs);
    }
    stop() {
        if (!this.interval)
            return;
        clearInterval(this.interval);
        this.interval = undefined;
    }
    async retryNow(entryId) {
        const entry = await this.client.outboxStore.get(entryId);
        if (!entry || entry.status !== 'failed')
            return;
        if (this.isStale(entry)) {
            await this.client.outbox.discard(entry.id);
            return;
        }
        await this.client.outbox.retryNow(entryId);
    }
    async tick() {
        if (this.isRunning)
            return;
        this.isRunning = true;
        try {
            if (!this.recovered) {
                await this.client.outbox.recover();
                this.recovered = true;
            }
            await this.client.outbox.syncPending();
            await this.client.outbox.retryDue((entry) => {
                if (this.isStale(entry))
                    return 'stale';
                if (entry.attempts >= BaseModel.MAX_ATTEMPTS)
                    return 'skip';
                return this.isRetryDue(entry) ? 'retry' : 'skip';
            });
            await this.client.blobs.syncPending();
        }
        finally {
            this.isRunning = false;
        }
    }
    isStale(entry) {
        const createdAt = new Date(entry.createdAt).getTime();
        if (Number.isNaN(createdAt))
            return false;
        return this.client.nowMs() - createdAt > RetryOutbox.staleEntryAgeMs;
    }
    isRetryDue(entry) {
        if (entry.attempts >= BaseModel.MAX_ATTEMPTS)
            return false;
        const lastAttemptAt = new Date(entry.updatedAt).getTime();
        if (Number.isNaN(lastAttemptAt))
            return true;
        return (this.client.nowMs() - lastAttemptAt >= this.retryDelay(entry.attempts));
    }
    retryDelay(attempts) {
        const exponent = Math.max(0, attempts - 1);
        const delay = RetryOutbox.baseDelayMs * 2 ** exponent;
        return Math.min(delay, RetryOutbox.maxDelayMs);
    }
}
