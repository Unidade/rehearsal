import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const migrationDirectory = new URL('../drizzle/', import.meta.url)
const migrationName = readdirSync(migrationDirectory)
  .filter((name) => name.endsWith('.sql'))
  .sort()
  .at(-1)
if (!migrationName)
  throw new Error(
    'generate a Drizzle migration before finalizing its structural guards',
  )
const migrationPath = join(migrationDirectory.pathname, migrationName)
let migration = readFileSync(migrationPath, 'utf8')
const guardMarker = '-- Rehearsal structural constraints'
if (!migration.includes(guardMarker)) {
  // SQLite-specific deferral is not represented by Drizzle's FK builder.
  // Add it to the generated constraints; CASCADE/RESTRICT remain immediate.
  migration = migration.replace(
    /(FOREIGN KEY[^\n]+ON UPDATE no action ON DELETE no action)(,?)/g,
    '$1 DEFERRABLE INITIALLY DEFERRED$2',
  )
  const guards = readFileSync(
    new URL('../src/db/schema-guards.sql', import.meta.url),
    'utf8',
  )
  const triggers = [...guards.matchAll(/CREATE TRIGGER (\w+)[\s\S]*?END;/g)]
  if (!triggers.length)
    throw new Error('no persistent Rehearsal schema guards found')
  migration += `\n--> statement-breakpoint\n${guardMarker}\n`
  migration += triggers
    .map(
      (match) =>
        `DROP TRIGGER IF EXISTS ${match[1]};\n--> statement-breakpoint\n${match[0]}`,
    )
    .join('\n--> statement-breakpoint\n')
  writeFileSync(migrationPath, migration)
}
