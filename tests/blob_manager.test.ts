import { describe, expect, it, vi } from 'vitest'
import { createTestClient, defineTestModel } from './helpers.js'

const entityName = (prefix: string) =>
  `${prefix}_${Math.random().toString(36).slice(2)}`

const setup = (options: Record<string, unknown> = {}) => {
  const Model = defineTestModel(entityName('blob_model'))
  const upload = vi.fn(async () => undefined)
  const download = vi.fn(
    async () => new Blob(['content'], { type: 'image/png' })
  )
  const revokeObjectUrl = vi.fn()
  let urlCounter = 0
  const created = createTestClient([Model], {
    blobTransport: { upload, download },
    objectUrl: () => `blob:test-${++urlCounter}`,
    revokeObjectUrl,
    ...options
  })
  return {
    Model,
    upload,
    download,
    revokeObjectUrl,
    created,
    client: created.client,
    blobs: created.client.blobs
  }
}

const getByPath = async (
  client: ReturnType<typeof setup>['client'],
  path: string
) => {
  const rows = await client.blobStore.query({
    where: { field: 'path', op: '=', value: path }
  })
  return rows[0]
}

describe('BlobManager', () => {
  it('saves and returns cached object urls, releasing them explicitly', async () => {
    const { blobs, revokeObjectUrl } = setup()
    const content = new Blob(['image'], { type: 'image/jpeg' })
    await blobs.save('products/p1/a.jpg', content)
    expect(await blobs.objectUrl('products/p1/a.jpg')).toBe('blob:test-1')
    expect(await blobs.objectUrl('products/p1/a.jpg')).toBe('blob:test-1')

    blobs.releaseObjectUrl('blob:test-1')
    expect(revokeObjectUrl).toHaveBeenCalledWith('blob:test-1')
    expect(await blobs.objectUrl('products/p1/a.jpg')).toBe('blob:test-2')
    expect(await blobs.objectUrl()).toBeUndefined()
    expect(await blobs.objectUrl('missing')).toBeUndefined()
  })

  it('uploads pending blobs and persists success and failure metadata', async () => {
    const { blobs, upload, client } = setup()
    upload.mockRejectedValueOnce(new Error('upload failed'))
    await blobs.stageUpload(
      'products/p1/b.jpg',
      new Blob(['x'], { type: 'image/png' }),
      'https://upload.test/1'
    )
    await blobs.syncPending()
    let row = await getByPath(client, 'products/p1/b.jpg')
    expect(row).toMatchObject({
      status: 'pending_upload',
      attempts: 1,
      lastError: 'upload failed'
    })

    await blobs.syncPending()
    row = await getByPath(client, 'products/p1/b.jpg')
    expect(row).toMatchObject({ status: 'cached', attempts: 2 })
    expect(row?.lastError).toBeUndefined()
    expect(upload).toHaveBeenCalledTimes(2)
  })

  it('stops retrying blobs after max attempts and resets on stage', async () => {
    const { blobs, upload, client } = setup()
    upload.mockRejectedValue(new Error('nope'))
    await blobs.stageUpload(
      'products/p1/fail.jpg',
      new Blob(['x'], { type: 'image/png' }),
      'https://upload.test/fail'
    )
    for (let index = 0; index < 12; index++) await blobs.syncPending()
    const row = await getByPath(client, 'products/p1/fail.jpg')
    expect(row?.status).toBe('failed')
    expect(row?.attempts).toBe(10)
    expect(row?.lastError).toBe('nope')

    upload.mockResolvedValue(undefined)
    await blobs.stageUpload(
      'products/p1/fail.jpg',
      new Blob(['x'], { type: 'image/png' }),
      'https://upload.test/fail'
    )
    await blobs.syncPending()
    expect((await getByPath(client, 'products/p1/fail.jpg'))?.status).toBe(
      'cached'
    )
  })

  it('downloads pending blobs instead of leaving them pending forever', async () => {
    const { blobs, download, client } = setup()
    await blobs.stageDownload('products/p1/c.jpg', 'https://cdn.test/c.jpg')
    await blobs.syncPending()
    expect(download).toHaveBeenCalledWith('https://cdn.test/c.jpg')
    const row = await getByPath(client, 'products/p1/c.jpg')
    expect(row).toMatchObject({ status: 'cached', type: 'image/png', size: 7 })
    expect(row?.content).toBeInstanceOf(Blob)

    await blobs.stageDownload('products/p1/c.jpg', 'https://cdn.test/again.jpg')
    await blobs.syncPending()
    expect(download).toHaveBeenCalledTimes(1)
  })

  it('keeps failed downloads as pending and records lastError', async () => {
    const { blobs, download, client } = setup()
    download.mockRejectedValueOnce(new Error('download failed'))
    await blobs.stageDownload('products/p1/d.jpg', 'https://cdn.test/d.jpg')
    await blobs.syncPending()
    let row = await getByPath(client, 'products/p1/d.jpg')
    expect(row).toMatchObject({
      status: 'pending_download',
      attempts: 1,
      lastError: 'download failed'
    })

    await blobs.syncPending()
    row = await getByPath(client, 'products/p1/d.jpg')
    expect(row?.status).toBe('cached')
    expect(row?.lastError).toBeUndefined()
  })

  it('deletes blobs locally and remotely and revokes object urls', async () => {
    const restDelete = vi.fn(async () => undefined)
    const { blobs, client, revokeObjectUrl } = setup({
      rest: { delete: restDelete }
    })
    await blobs.save(
      'products/p1/e.jpg',
      new Blob(['x'], { type: 'image/png' })
    )
    await blobs.objectUrl('products/p1/e.jpg')
    await blobs.delete('products/p1/e.jpg', 'private')

    const pending = await getByPath(client, 'products/p1/e.jpg')
    expect(pending).toMatchObject({
      status: 'pending_delete',
      visibility: 'private'
    })
    expect(pending?.content).toBeUndefined()
    expect(revokeObjectUrl).toHaveBeenCalledWith('blob:test-1')

    await blobs.syncPending()
    expect(restDelete).toHaveBeenCalledWith('media', {
      params: { path: 'products/p1/e.jpg', visibility: 'private' }
    })
    expect(await getByPath(client, 'products/p1/e.jpg')).toBeUndefined()
  })

  it('leaves pending deletes when no rest transport is configured', async () => {
    const { blobs, client } = setup()
    client.setRest(undefined as any)
    await blobs.save('products/p1/f.jpg', new Blob(['x']))
    await blobs.delete('products/p1/f.jpg')
    await blobs.syncPending()
    expect((await getByPath(client, 'products/p1/f.jpg'))?.status).toBe(
      'pending_delete'
    )
  })

  it('cleans up only blobs for the exact entity and ref segment', async () => {
    const { blobs, client } = setup()
    client.setRest(undefined as any)
    await blobs.save('products/p1/a.jpg', new Blob(['a']))
    await blobs.save('products/p10/b.jpg', new Blob(['b']))
    await blobs.save('other/p1/c.jpg', new Blob(['c']))

    await blobs.cleanupEntity('products', 'p1')
    expect((await getByPath(client, 'products/p1/a.jpg'))?.status).toBe(
      'pending_delete'
    )
    expect((await getByPath(client, 'products/p10/b.jpg'))?.status).toBe(
      'cached'
    )
    expect((await getByPath(client, 'other/p1/c.jpg'))?.status).toBe('cached')
  })

  it('hydrates nested media rows and ignores cycles and blobs', async () => {
    const { blobs, download, client } = setup()
    const blob = new Blob(['x'])
    const cycle: Record<string, unknown> = { path: 'no-url', nested: {} }
    ;(cycle.nested as Record<string, unknown>).cycle = cycle

    await blobs.hydrateApiRows([
      {
        media: [
          { path: 'products/p1/h.jpg', url: 'https://cdn.test/h.jpg' },
          { path: 'products/p1/no-url.jpg' }
        ],
        blob,
        cycle
      }
    ])
    await blobs.syncPending()
    expect(download).toHaveBeenCalledTimes(1)
    expect((await getByPath(client, 'products/p1/h.jpg'))?.status).toBe(
      'cached'
    )
    expect(await getByPath(client, 'products/p1/no-url.jpg')).toBeUndefined()
  })

  it('clears cached object urls when the client is cleared', async () => {
    const { blobs, client, revokeObjectUrl } = setup()
    await blobs.save('products/p1/z.jpg', new Blob(['z']))
    await blobs.objectUrl('products/p1/z.jpg')
    await client.clear()
    expect(revokeObjectUrl).toHaveBeenCalledWith('blob:test-1')
    expect(await getByPath(client, 'products/p1/z.jpg')).toBeUndefined()
  })
})
