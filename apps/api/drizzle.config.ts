import { defineConfig } from 'drizzle-kit'

export default defineConfig({
  dialect: 'sqlite',
  schema: [
    './src/db/auth.schema.ts',
    './src/db/assets.schema.ts',
    './src/db/room.schema.ts',
    './src/db/rehearsal.schema.ts',
    './src/db/live-agent.schema.ts',
    './src/db/evidence.schema.ts',
  ],
  out: './drizzle',
  dbCredentials: {
    url: process.env.DATABASE_PATH ?? './data/rehearsal.sqlite',
  },
})
