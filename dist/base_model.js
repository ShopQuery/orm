import { BaseApi } from '#/base_api.js';
import { getLocalClient } from '#/client.js';
import { apiParams as buildApiParams, buildApiPayload as buildModelApiPayload, createApiPayload as createModelApiPayload, fromApi, markSynced as markModelSynced, toModel as createModel } from '#/serialization.js';
export class BaseModel {
    id;
    createdAt;
    updatedAt;
    syncState;
    localUpdatedAt;
    lastSyncedAt;
    static MAX_ATTEMPTS = 100;
    static entity;
    static searchFields = [];
    static api = new BaseApi('');
    static local() {
        return getLocalClient().entity(this);
    }
    static create(payload, options) {
        return getLocalClient().entity(this).create(payload, options);
    }
    static bulkCreate(payloads, options) {
        return getLocalClient().entity(this).bulkCreate(payloads, options);
    }
    static update(id, patch, options) {
        return getLocalClient().entity(this).update(id, patch, options);
    }
    static bulkUpdate(patches, options) {
        return getLocalClient().entity(this).bulkUpdate(patches, options);
    }
    static remove(id, options) {
        return getLocalClient().entity(this).remove(id, options);
    }
    static custom(operation, entityId, request) {
        return getLocalClient().entity(this).custom(operation, entityId, request);
    }
    static get(id) {
        return getLocalClient().entity(this).get(id);
    }
    static localShow(id) {
        return getLocalClient().entity(this).localShow(id);
    }
    static getMany(ids) {
        return getLocalClient().entity(this).getMany(ids);
    }
    static all() {
        return getLocalClient().entity(this).all();
    }
    static localList(queryKey) {
        return getLocalClient().entity(this).localList(queryKey);
    }
    static fetchList(options) {
        return getLocalClient().entity(this).fetchList(options);
    }
    static fetchShow(id, params) {
        return getLocalClient().entity(this).fetchShow(id, params);
    }
    static apiList(rest, options) {
        getLocalClient().setRest(rest);
        return getLocalClient().entity(this).fetchList(options);
    }
    static apiShow(rest, id, params) {
        getLocalClient().setRest(rest);
        return getLocalClient().entity(this).fetchShow(id, params);
    }
    static saveFromApi(payload) {
        return getLocalClient().entity(this).saveFromApi(payload);
    }
    static locallyChangedAfter(since) {
        return getLocalClient().entity(this).locallyChangedAfter(since);
    }
    static fromApi(payload, timestamp = getLocalClient().now()) {
        return fromApi(this, payload, timestamp);
    }
    static toModel(payload, timestamp = getLocalClient().now()) {
        return createModel(this, payload, timestamp);
    }
    static createApiPayload(row) {
        return createModelApiPayload(this, row);
    }
    static buildApiPayload(row, serialize) {
        return buildModelApiPayload(this, row, serialize);
    }
    static apiParams(params) {
        return buildApiParams(this, params);
    }
    static markSynced(row, timestamp = getLocalClient().now()) {
        return markModelSynced(row, timestamp);
    }
    static clearDb() {
        return getLocalClient().clear();
    }
    static invalidateQueries(entity, options) {
        return getLocalClient().invalidateQueries(entity, options);
    }
}
