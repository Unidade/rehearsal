/**
 * Resets one Student's Rehearsal to Ready for local testing.
 *
 * Development only: requires `NODE_ENV=development` from the caller and an
 * explicit Student email plus Rehearsal id. See scripts/README.md.
 */
import { createDatabase } from '../src/db/database'
import {
  assertRehearsalDevelopmentResetEnvironment,
  resetStudentRehearsalForDevelopment,
} from './rehearsal-development-reset'

function argument(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`)
  return index >= 0 ? process.argv[index + 1] : undefined
}

assertRehearsalDevelopmentResetEnvironment(process.env.NODE_ENV)

const databasePath = process.env.DATABASE_PATH
const studentEmail = argument('student-email')
const rehearsalId = argument('rehearsal')

if (!databasePath) throw new Error('DATABASE_PATH is required')
if (!studentEmail) throw new Error('--student-email is required')
if (!rehearsalId) throw new Error('--rehearsal is required')

const { db, client } = await createDatabase(databasePath)

try {
  await resetStudentRehearsalForDevelopment(db, { studentEmail, rehearsalId })
  console.log(`Reset rehearsal ${rehearsalId} for ${studentEmail} to Ready`)
} finally {
  client.close()
}
