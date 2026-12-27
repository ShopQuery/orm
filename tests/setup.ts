import 'fake-indexeddb/auto'

if (!('BroadcastChannel' in globalThis)) {
  class TestBroadcastChannel extends EventTarget {
    name: string
    onmessage: ((event: MessageEvent) => void) | null = null

    constructor(name: string) {
      super()
      this.name = name
    }

    postMessage() {}
    close() {}
  }

  Object.defineProperty(globalThis, 'BroadcastChannel', {
    value: TestBroadcastChannel,
    writable: true,
    configurable: true
  })
}
