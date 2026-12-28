import type { ModelClass } from '#/base_model.js';
import type { LocalClient } from '#/client.js';
import type { LocalOperation, LocalOutboxEntry } from '#/types.js';
export declare class Outbox {
    private readonly client;
    private queue;
    constructor(client: LocalClient);
    private enqueueTask;
    enqueue(model: ModelClass<any>, operation: LocalOperation, entityId: string, payload: Record<string, unknown>, timestamp?: string): Promise<void>;
    syncPending(entity?: string): Promise<void>;
    recover(): Promise<void>;
    pendingDeletes(entity: string): Promise<Set<string>>;
    isPendingDelete(entity: string, id: string): Promise<boolean>;
    clearPendingDeletes(entity: string, id: string): Promise<void>;
    listActive(): Promise<LocalOutboxEntry[]>;
    failedEntries(): Promise<LocalOutboxEntry[]>;
    discard(entryId: string): Promise<void>;
    retryNow(entryId: string): Promise<void>;
    retryEntry(entry: LocalOutboxEntry): Promise<void>;
    retryDue(shouldRetry: (entry: LocalOutboxEntry) => 'retry' | 'stale' | 'skip'): Promise<void>;
    private drainPending;
    private processEntry;
    private fail;
    private push;
    private customApiEntry;
    private complete;
    private reconcileRow;
}
