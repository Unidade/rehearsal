import { sql } from 'drizzle-orm'
import {
  check,
  integer,
  sqliteTable,
  text,
  unique,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core'
import { rehearsals } from './rehearsal.schema.js'

export const liveAgentSessions = sqliteTable(
  'tentativas_voz',
  {
    id: text('id_tentativa_voz').primaryKey().notNull(),
    rehearsalId: text('id_ensaio')
      .notNull()
      .references(() => rehearsals.id, { onDelete: 'cascade' }),
    generation: integer('numero_geracao').notNull(),
    tokenHash: text('hash_token')
      .notNull()
      .unique('uq_tentativas_voz_hash_token'),
    liveKitRoomName: text('nome_sala_livekit')
      .notNull()
      .unique('uq_tentativas_voz_nome_sala_livekit'),
    liveKitAgentDispatchId: text('id_despacho_livekit'),
    status: text('estado_tentativa', {
      enum: ['provisioning', 'active', 'ending', 'ended'],
    })
      .notNull()
      .default('provisioning'),
    expiresAt: integer('token_expira_em', { mode: 'timestamp' }).notNull(),
    revokedAt: integer('token_revogado_em', { mode: 'timestamp' }),
    endedAt: integer('encerrada_em', { mode: 'timestamp' }),
    agentRuntime: text('pacotes_execucao_json', { mode: 'json' }).$type<
      Record<string, string>
    >(),
    createdAt: integer('criado_em', { mode: 'timestamp' }).notNull(),
    updatedAt: integer('atualizado_em', { mode: 'timestamp' }).notNull(),
  },
  (table) => [
    check(
      'ck_tentativas_voz_numero_geracao_1',
      sql.raw("numero_geracao IS NULL OR typeof(numero_geracao) = 'integer'"),
    ),
    check('ck_tentativas_voz_numero_geracao_2', sql.raw('numero_geracao > 0')),
    check(
      'ck_tentativas_voz_hash_token_3',
      sql.raw("length(hash_token) = 64 AND hash_token NOT GLOB '*[^0-9a-f]*'"),
    ),
    check(
      'ck_tentativas_voz_nome_sala_livekit_4',
      sql.raw("trim(nome_sala_livekit) <> ''"),
    ),
    check(
      'ck_tentativas_voz_estado_tentativa_5',
      sql.raw(
        "estado_tentativa IN ('provisioning', 'active', 'ending', 'ended')",
      ),
    ),
    check(
      'ck_tentativas_voz_token_expira_em_6',
      sql.raw("token_expira_em IS NULL OR typeof(token_expira_em) = 'integer'"),
    ),
    check(
      'ck_tentativas_voz_token_revogado_em_7',
      sql.raw(
        "token_revogado_em IS NULL OR typeof(token_revogado_em) = 'integer'",
      ),
    ),
    check(
      'ck_tentativas_voz_encerrada_em_8',
      sql.raw("encerrada_em IS NULL OR typeof(encerrada_em) = 'integer'"),
    ),
    check(
      'ck_tentativas_voz_pacotes_execucao_json_9',
      sql.raw(
        'pacotes_execucao_json IS NULL OR json_valid(pacotes_execucao_json)',
      ),
    ),
    check(
      'ck_tentativas_voz_criado_em_10',
      sql.raw("criado_em IS NULL OR typeof(criado_em) = 'integer'"),
    ),
    check(
      'ck_tentativas_voz_atualizado_em_11',
      sql.raw("atualizado_em IS NULL OR typeof(atualizado_em) = 'integer'"),
    ),
    check(
      'ck_tentativas_voz_atualizado_em_12',
      sql.raw('atualizado_em >= criado_em'),
    ),
    unique('uq_tentativas_voz_id_ensaio_numero_geracao').on(
      table.rehearsalId,
      table.generation,
    ),
    check(
      'ck_tentativas_voz_registro_13',
      sql.raw('token_expira_em > criado_em'),
    ),
    check(
      'ck_tentativas_voz_registro_14',
      sql.raw('token_revogado_em IS NULL OR token_revogado_em >= criado_em'),
    ),
    check(
      'ck_tentativas_voz_registro_15',
      sql.raw('encerrada_em IS NULL OR encerrada_em >= criado_em'),
    ),
    check(
      'ck_tentativas_voz_registro_16',
      sql.raw(
        "(estado_tentativa = 'ended' AND encerrada_em IS NOT NULL) OR (estado_tentativa <> 'ended' AND encerrada_em IS NULL)",
      ),
    ),
    check(
      'ck_tentativas_voz_registro_17',
      sql.raw(
        "(estado_tentativa IN ('provisioning', 'active') AND token_revogado_em IS NULL) OR (estado_tentativa IN ('ending', 'ended') AND token_revogado_em IS NOT NULL)",
      ),
    ),
    uniqueIndex('uq_tentativas_voz_atual_ensaio')
      .on(table.rehearsalId)
      .where(sql.raw('encerrada_em IS NULL')),
  ],
)

export const liveAgentSessionFailures = sqliteTable(
  'falhas_tentativa_voz',
  {
    liveSessionId: text('id_tentativa_voz')
      .primaryKey()
      .notNull()
      .references(() => liveAgentSessions.id, { onDelete: 'cascade' }),
    stage: text('etapa_falha', {
      enum: [
        'startup',
        'speech_to_text',
        'language_model',
        'text_to_speech',
        'interruption_detection',
        'transcript_persistence',
      ],
    }).notNull(),
    code: text('codigo_falha', {
      enum: [
        'LIVE_AGENT_PROVIDER_CREDITS_EXHAUSTED',
        'LIVE_AGENT_PROVIDER_CONFIGURATION_INVALID',
        'LIVE_AGENT_PROVIDER_UNAVAILABLE',
        'LIVE_AGENT_STARTUP_FAILED',
        'LIVE_AGENT_TRANSCRIPT_PERSISTENCE_FAILED',
      ],
    }).notNull(),
    outputStarted: integer('saida_iniciada', { mode: 'boolean' }).notNull(),
    correlationId: text('id_correlacao').notNull(),
    occurredAt: integer('ocorrida_em', { mode: 'timestamp' }).notNull(),
  },
  () => [
    check(
      'ck_falhas_tentativa_voz_etapa_falha_1',
      sql.raw(
        "etapa_falha IN ('startup', 'speech_to_text', 'language_model', 'text_to_speech', 'interruption_detection', 'transcript_persistence')",
      ),
    ),
    check(
      'ck_falhas_tentativa_voz_codigo_falha_2',
      sql.raw(
        "codigo_falha IN ('LIVE_AGENT_PROVIDER_CREDITS_EXHAUSTED', 'LIVE_AGENT_PROVIDER_CONFIGURATION_INVALID', 'LIVE_AGENT_PROVIDER_UNAVAILABLE', 'LIVE_AGENT_STARTUP_FAILED', 'LIVE_AGENT_TRANSCRIPT_PERSISTENCE_FAILED')",
      ),
    ),
    check(
      'ck_falhas_tentativa_voz_saida_iniciada_3',
      sql.raw("saida_iniciada IS NULL OR typeof(saida_iniciada) = 'integer'"),
    ),
    check(
      'ck_falhas_tentativa_voz_saida_iniciada_4',
      sql.raw('saida_iniciada IN (0, 1)'),
    ),
    check(
      'ck_falhas_tentativa_voz_id_correlacao_5',
      sql.raw("trim(id_correlacao) <> ''"),
    ),
    check(
      'ck_falhas_tentativa_voz_ocorrida_em_6',
      sql.raw("ocorrida_em IS NULL OR typeof(ocorrida_em) = 'integer'"),
    ),
  ],
)
