import { sql } from 'drizzle-orm'
import {
  check,
  index,
  integer,
  sqliteTable,
  text,
  unique,
} from 'drizzle-orm/sqlite-core'
import { rooms } from './room.schema.js'
import { user } from './auth.schema.js'

export const rehearsals = sqliteTable(
  'ensaios',
  {
    id: text('id_ensaio').primaryKey().notNull(),
    roomId: text('id_sala')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    studentId: text('id_usuario_estudante')
      .notNull()
      .references(() => user.id, { onDelete: 'restrict' }),
    lifecycleState: text('estado_ciclo_vida', {
      enum: [
        'ready',
        'conversing',
        'completing',
        'completed',
        'expired',
        'archived',
      ],
    })
      .notNull()
      .default('ready'),
    readyAt: integer('preparado_em', { mode: 'timestamp' })
      .notNull()
      .default(sql`(unixepoch())`),
    startedAt: integer('iniciado_em', { mode: 'timestamp' }),
    conversationEndedAt: integer('conversa_encerrada_em', {
      mode: 'timestamp',
    }),
    completedAt: integer('concluido_em', { mode: 'timestamp' }),
    expiredAt: integer('expirado_em', { mode: 'timestamp' }),
    archivedAt: integer('arquivado_em', { mode: 'timestamp' }),
    initialInteractionMode: text('modo_interacao_inicial', {
      enum: ['text', 'voice'],
    }),
    lifecycleVersion: integer('versao_ciclo_vida').notNull().default(1),
    createdAt: integer('criado_em', { mode: 'timestamp' })
      .notNull()
      .default(sql`(unixepoch())`),
    updatedAt: integer('atualizado_em', { mode: 'timestamp' })
      .notNull()
      .default(sql`(unixepoch())`),
  },
  (table) => [
    check(
      'ck_ensaios_estado_ciclo_vida_1',
      sql.raw(
        "estado_ciclo_vida IN ('ready', 'conversing', 'completing', 'completed', 'expired', 'archived')",
      ),
    ),
    check(
      'ck_ensaios_preparado_em_2',
      sql.raw("preparado_em IS NULL OR typeof(preparado_em) = 'integer'"),
    ),
    check(
      'ck_ensaios_iniciado_em_3',
      sql.raw("iniciado_em IS NULL OR typeof(iniciado_em) = 'integer'"),
    ),
    check(
      'ck_ensaios_conversa_encerrada_em_4',
      sql.raw(
        "conversa_encerrada_em IS NULL OR typeof(conversa_encerrada_em) = 'integer'",
      ),
    ),
    check(
      'ck_ensaios_concluido_em_5',
      sql.raw("concluido_em IS NULL OR typeof(concluido_em) = 'integer'"),
    ),
    check(
      'ck_ensaios_expirado_em_6',
      sql.raw("expirado_em IS NULL OR typeof(expirado_em) = 'integer'"),
    ),
    check(
      'ck_ensaios_arquivado_em_7',
      sql.raw("arquivado_em IS NULL OR typeof(arquivado_em) = 'integer'"),
    ),
    check(
      'ck_ensaios_modo_interacao_inicial_8',
      sql.raw("modo_interacao_inicial IN ('text', 'voice')"),
    ),
    check(
      'ck_ensaios_versao_ciclo_vida_9',
      sql.raw(
        "versao_ciclo_vida IS NULL OR typeof(versao_ciclo_vida) = 'integer'",
      ),
    ),
    check('ck_ensaios_versao_ciclo_vida_10', sql.raw('versao_ciclo_vida > 0')),
    check(
      'ck_ensaios_criado_em_11',
      sql.raw("criado_em IS NULL OR typeof(criado_em) = 'integer'"),
    ),
    check(
      'ck_ensaios_atualizado_em_12',
      sql.raw("atualizado_em IS NULL OR typeof(atualizado_em) = 'integer'"),
    ),
    check('ck_ensaios_atualizado_em_13', sql.raw('atualizado_em >= criado_em')),
    unique('uq_ensaios_id_sala_id_usuario_estudante').on(
      table.roomId,
      table.studentId,
    ),
    check(
      'ck_ensaios_registro_14',
      sql.raw(
        '(iniciado_em IS NULL AND modo_interacao_inicial IS NULL) OR (iniciado_em IS NOT NULL AND modo_interacao_inicial IS NOT NULL)',
      ),
    ),
    check(
      'ck_ensaios_registro_15',
      sql.raw('iniciado_em IS NULL OR iniciado_em >= preparado_em'),
    ),
    check(
      'ck_ensaios_registro_16',
      sql.raw(
        'conversa_encerrada_em IS NULL OR (iniciado_em IS NOT NULL AND conversa_encerrada_em >= iniciado_em)',
      ),
    ),
    check(
      'ck_ensaios_registro_17',
      sql.raw(
        'concluido_em IS NULL OR (iniciado_em IS NOT NULL AND concluido_em >= iniciado_em)',
      ),
    ),
    check(
      'ck_ensaios_registro_18',
      sql.raw(
        'concluido_em IS NULL OR (conversa_encerrada_em IS NOT NULL AND concluido_em >= conversa_encerrada_em)',
      ),
    ),
    check(
      'ck_ensaios_registro_19',
      sql.raw('expirado_em IS NULL OR expirado_em >= preparado_em'),
    ),
    check(
      'ck_ensaios_registro_20',
      sql.raw('arquivado_em IS NULL OR arquivado_em >= preparado_em'),
    ),
    check(
      'ck_ensaios_registro_21',
      sql.raw(
        "\n    (estado_ciclo_vida = 'ready' AND iniciado_em IS NULL AND conversa_encerrada_em IS NULL AND concluido_em IS NULL AND expirado_em IS NULL AND arquivado_em IS NULL)\n    OR (estado_ciclo_vida = 'conversing' AND iniciado_em IS NOT NULL AND conversa_encerrada_em IS NULL AND concluido_em IS NULL AND expirado_em IS NULL AND arquivado_em IS NULL)\n    OR (estado_ciclo_vida = 'completing' AND iniciado_em IS NOT NULL AND conversa_encerrada_em IS NOT NULL AND concluido_em IS NULL AND expirado_em IS NULL AND arquivado_em IS NULL)\n    OR (estado_ciclo_vida = 'completed' AND iniciado_em IS NOT NULL AND conversa_encerrada_em IS NOT NULL AND concluido_em IS NOT NULL AND expirado_em IS NULL AND arquivado_em IS NULL)\n    OR (estado_ciclo_vida = 'expired' AND expirado_em IS NOT NULL AND concluido_em IS NULL AND arquivado_em IS NULL)\n    OR (estado_ciclo_vida = 'archived' AND arquivado_em IS NOT NULL AND concluido_em IS NULL AND expirado_em IS NULL)\n  ",
      ),
    ),
    index('ix_ensaios_estudante').on(table.studentId),
  ],
)

export const rehearsalReviews = sqliteTable(
  'revisoes_ensaio',
  {
    rehearsalId: text('id_ensaio')
      .primaryKey()
      .notNull()
      .references(() => rehearsals.id, { onDelete: 'cascade' }),
    reviewerId: text('id_usuario_revisor')
      .notNull()
      .references(() => user.id, { onDelete: 'restrict' }),
    strengths: text('pontos_fortes'),
    improvements: text('pontos_melhoria'),
    reviewedAt: integer('revisada_em', { mode: 'timestamp' }).notNull(),
  },
  (table) => [
    check(
      'ck_revisoes_ensaio_revisada_em_1',
      sql.raw("revisada_em IS NULL OR typeof(revisada_em) = 'integer'"),
    ),
    index('ix_revisoes_ensaio_revisor').on(table.reviewerId),
  ],
)

export const rehearsalLifecycleJournalEvents = sqliteTable(
  'eventos_ciclo_vida_ensaio',
  {
    id: text('id_evento_ciclo_vida_ensaio').primaryKey().notNull(),
    rehearsalId: text('id_ensaio')
      .notNull()
      .references(() => rehearsals.id, { onDelete: 'cascade' }),
    eventType: text('tipo_evento', {
      enum: [
        'rehearsal_ready',
        'rehearsal_started',
        'rehearsal_conversation_ended',
        'rehearsal_completed',
        'rehearsal_expired',
        'rehearsal_archived',
      ],
    }).notNull(),
    lifecycleVersion: integer('versao_ciclo_vida').notNull(),
    occurredAt: integer('ocorrido_em', { mode: 'timestamp' }).notNull(),
  },
  (table) => [
    check(
      'ck_eventos_ciclo_vida_ensaio_tipo_evento_1',
      sql.raw(
        "tipo_evento IN ('rehearsal_ready', 'rehearsal_started', 'rehearsal_conversation_ended', 'rehearsal_completed', 'rehearsal_expired', 'rehearsal_archived')",
      ),
    ),
    check(
      'ck_eventos_ciclo_vida_ensaio_versao_ciclo_vida_2',
      sql.raw(
        "versao_ciclo_vida IS NULL OR typeof(versao_ciclo_vida) = 'integer'",
      ),
    ),
    check(
      'ck_eventos_ciclo_vida_ensaio_versao_ciclo_vida_3',
      sql.raw('versao_ciclo_vida > 0'),
    ),
    check(
      'ck_eventos_ciclo_vida_ensaio_ocorrido_em_4',
      sql.raw("ocorrido_em IS NULL OR typeof(ocorrido_em) = 'integer'"),
    ),
    unique('uq_eventos_ciclo_vida_ensaio_id_ensaio_versao_ciclo_vida').on(
      table.rehearsalId,
      table.lifecycleVersion,
    ),
  ],
)

/**
 * One row per Instructor feedback write on a Rehearsal: the overall review or
 * an Activity Response assessment. It is a notification journal only — the
 * feedback itself lives in its own tables — so a Student's open workspace can
 * be invalidated without polling the feedback tables.
 */
export const rehearsalFeedbackJournalEvents = sqliteTable(
  'eventos_feedback_ensaio',
  {
    id: text('id_evento_feedback_ensaio').primaryKey().notNull(),
    rehearsalId: text('id_ensaio')
      .notNull()
      .references(() => rehearsals.id, { onDelete: 'cascade' }),
    eventType: text('tipo_evento', {
      enum: ['rehearsal_review_recorded', 'activity_response_review_recorded'],
    }).notNull(),
    feedbackVersion: integer('versao_feedback').notNull(),
    occurredAt: integer('ocorrido_em', { mode: 'timestamp' }).notNull(),
  },
  (table) => [
    check(
      'ck_eventos_feedback_ensaio_tipo_evento_1',
      sql.raw(
        "tipo_evento IN ('rehearsal_review_recorded', 'activity_response_review_recorded')",
      ),
    ),
    check(
      'ck_eventos_feedback_ensaio_versao_feedback_2',
      sql.raw("versao_feedback IS NULL OR typeof(versao_feedback) = 'integer'"),
    ),
    check(
      'ck_eventos_feedback_ensaio_versao_feedback_3',
      sql.raw('versao_feedback > 0'),
    ),
    check(
      'ck_eventos_feedback_ensaio_ocorrido_em_4',
      sql.raw("ocorrido_em IS NULL OR typeof(ocorrido_em) = 'integer'"),
    ),
    unique('uq_eventos_feedback_ensaio_id_ensaio_versao_feedback').on(
      table.rehearsalId,
      table.feedbackVersion,
    ),
  ],
)
