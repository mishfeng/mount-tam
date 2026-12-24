// A stand-in for Cloudflare D1 backed by Node's built-in SQLite, so analytics SQL runs for real in tests.
import { DatabaseSync } from 'node:sqlite'

type Params = (string | number | null)[]

export function fakeD1(): D1Database {
  const sqlite = new DatabaseSync(':memory:')
  const statement = (sql: string, params: Params = []) => ({
    bind: (...next: Params) => statement(sql, next),
    async all() {
      const prepared = sqlite.prepare(sql)
      if (/^\s*(select|with)\b|\breturning\b/i.test(sql)) return { results: prepared.all(...params), success: true, meta: {} }
      prepared.run(...params)
      return { results: [], success: true, meta: {} }
    },
    async run() {
      return this.all()
    },
    async first(column?: string) {
      const row = ((await this.all()).results[0] ?? null) as Record<string, unknown> | null
      return column && row ? row[column] : row
    },
  })
  return {
    prepare: (sql: string) => statement(sql),
    async batch(list: ReturnType<typeof statement>[]) {
      const out = []
      for (const item of list) out.push(await item.all())
      return out
    },
  } as unknown as D1Database
}
