// Port of the FixtureHTTP test double in Tests/ChessCoreTests/ImportTests.swift: serves fixture
// files by URL; anything else is 404. Records requests. The file reader is injected (tests read
// web/src/core/import/__fixtures__ with node:fs) so this module stays browser-safe.
import type { HTTPClient } from '../import/ImportTypes'

export class FixtureHTTP implements HTTPClient {
  private routes = new Map<string, { file: string; status: number }>()
  readonly requests: [string, string | undefined][] = []
  private readonly read: (file: string) => string

  constructor(read: (file: string) => string) {
    this.read = read
  }

  route(url: string, file: string, status = 200): void {
    this.routes.set(url, { file, status })
  }

  status(url: string, status: number): void {
    this.routes.set(url, { file: '', status })
  }

  async get(url: string, accept?: string): Promise<{ body: string; status: number }> {
    this.requests.push([url, accept])
    const route = this.routes.get(url)
    if (!route) return { body: '', status: 404 }
    if (route.file === '') return { body: '', status: route.status }
    return { body: this.read(route.file), status: route.status }
  }
}
