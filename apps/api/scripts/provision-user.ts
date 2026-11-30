/**
 * Creates or repairs one Instructor or Student account.
 *
 * Imported through the `#`-prefixed subpath map in package.json rather than a
 * relative path into src/: the production image ships only dist/, so a direct
 * `../src/...` import made this script unrunnable in the very place accounts
 * most need provisioning. The `development` condition (passed by the npm
 * script) resolves to src, everything else to the compiled output.
 */
import { USER_ROLE, type UserRole } from '@rehearsal/shared'
import { createDatabase } from '#db/database'
import { provisionUser } from '#modules/users/user.service'

function argument(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`)
  return index >= 0 ? process.argv[index + 1] : undefined
}

const databasePath = process.env.DATABASE_PATH
const role = (argument('role') ?? process.env.PROVISION_ROLE ?? USER_ROLE.INSTRUCTOR) as UserRole
const isInstructor = role === USER_ROLE.INSTRUCTOR

const email = argument('email')
  ?? (isInstructor ? process.env.INSTRUCTOR_EMAIL : process.env.STUDENT_EMAIL)
const password = argument('password')
  ?? (isInstructor ? process.env.INSTRUCTOR_PASSWORD : process.env.STUDENT_PASSWORD)
const name = argument('name')
  ?? (isInstructor ? process.env.INSTRUCTOR_NAME : process.env.STUDENT_NAME)

if (!databasePath) throw new Error('DATABASE_PATH is required')
if (!email) throw new Error('--email is required')
if (!password) throw new Error('--password is required')
if (!name) throw new Error('--name is required')

const { db, client } = await createDatabase(databasePath)

try {
  // `update` repairs an existing account, so provisioning here cannot be refused.
  const user = (await provisionUser(db, { name, email, password, role }, { onExisting: 'update' }))
    .unwrap('provisioning with onExisting update never refuses an existing email')
  console.log(`${user.created ? 'Created' : 'Updated'} ${user.role}: ${user.email}`)
} finally {
  client.close()
}
