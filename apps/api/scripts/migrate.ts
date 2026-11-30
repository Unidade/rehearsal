/** Apply generated migrations with the runtime libSQL driver. */
import { createClient } from '@libsql/client'
import { mkdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { drizzle } from 'drizzle-orm/libsql'
import { migrate } from 'drizzle-orm/libsql/migrator'

const databasePath = resolve(
  (process.env.DATABASE_PATH ?? './data/rehearsal.sqlite').replace(
    /^file:/,
    '',
  ),
)
mkdirSync(dirname(databasePath), { recursive: true })

const client = createClient({ url: `file:${databasePath}` })
await client.execute('PRAGMA journal_mode = WAL')
await client.execute('PRAGMA foreign_keys = ON')

await migrate(drizzle(client), {
  migrationsFolder: join(import.meta.dirname, '..', 'drizzle'),
})
client.close()

console.log(`migrations applied to ${databasePath}`)
