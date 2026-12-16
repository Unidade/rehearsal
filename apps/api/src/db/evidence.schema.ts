import { sql } from 'drizzle-orm'
import {
  check,
  foreignKey,
  index,
  integer,
  sqliteTable,
  text,
  unique,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core'
import { rehearsals } from './rehearsal.schema.js'
import { roomActivities, roomActivityOptions } from './room.schema.js'
import { user } from './auth.schema.js'
import { liveAgentSessions } from './live-agent.schema.js'

export const activityResponses = sqliteTable(
  'respostas_atividade',
  {
    id: text('id_resposta_atividade').primaryKey().notNull(),
    rehearsalId: text('id_ensaio')
      .notNull()
      .references(() => rehearsals.id, { onDelete: 'cascade' }),
    activityId: text('id_atividade_sala')
      .notNull()
      .references(() => roomActivities.id, { onDelete: 'cascade' }),
    textValue: text('texto_resposta'),
    selectedOptionId: text('id_opcao_selecionada'),
    revision: integer('versao_resposta').notNull().default(1),
    savedAt: integer('salva_em', { mode: 'timestamp' }).notNull(),
  },
  (table) => [
    check(
      'ck_respostas_atividade_versao_resposta_1',
      sql.raw("versao_resposta IS NULL OR typeof(versao_resposta) = 'integer'"),
    ),
    check(
      'ck_respostas_atividade_versao_resposta_2',
      sql.raw('versao_resposta > 0'),
    ),
    check(
      'ck_respostas_atividade_salva_em_3',
      sql.raw("salva_em IS NULL OR typeof(salva_em) = 'integer'"),
    ),
    unique('uq_respostas_atividade_id_ensaio_id_atividade_sala').on(
      table.rehearsalId,
      table.activityId,
    ),
    unique('uq_respostas_atividade_id_resposta_atividade_versao_resposta').on(
      table.id,
      table.revision,
    ),
    check(
      'ck_respostas_atividade_registro_4',
      sql.raw(
        "\n    (texto_resposta IS NOT NULL AND trim(texto_resposta) <> '' AND id_opcao_selecionada IS NULL)\n    OR (texto_resposta IS NULL AND id_opcao_selecionada IS NOT NULL AND trim(id_opcao_selecionada) <> '')\n  ",
      ),
    ),
    foreignKey({
      columns: [table.activityId, table.selectedOptionId],
      foreignColumns: [
        roomActivityOptions.activityId,
        roomActivityOptions.optionId,
      ],
      name: 'fk_respostas_atividade_id_atividade_sala_id_opcao_selecionada',
    }).onDelete('no action'),
    index('ix_respostas_atividade_atividade').on(table.activityId),
  ],
)

export const activityResponseAssessments = sqliteTable(
  'avaliacoes_resposta',
  {
    activityResponseId: text('id_resposta_atividade')
      .primaryKey()
      .notNull()
      .references(() => activityResponses.id, { onDelete: 'cascade' }),
    responseRevision: integer('versao_resposta_avaliada').notNull(),
    source: text('origem_avaliacao', {
      enum: ['auto', 'instructor'],
    }).notNull(),
    judgment: text('julgamento', {
      enum: ['correct', 'partial', 'incorrect'],
    }).notNull(),
    message: text('mensagem_feedback'),
    reviewerId: text('id_usuario_avaliador').references(() => user.id, {
      onDelete: 'restrict',
    }),
    assessedAt: integer('avaliada_em', { mode: 'timestamp' }).notNull(),
  },
  (table) => [
    check(
      'ck_avaliacoes_resposta_versao_resposta_avaliada_1',
      sql.raw(
        "versao_resposta_avaliada IS NULL OR typeof(versao_resposta_avaliada) = 'integer'",
      ),
    ),
    check(
      'ck_avaliacoes_resposta_versao_resposta_avaliada_2',
      sql.raw('versao_resposta_avaliada > 0'),
    ),
    check(
      'ck_avaliacoes_resposta_origem_avaliacao_3',
      sql.raw("origem_avaliacao IN ('auto', 'instructor')"),
    ),
    check(
      'ck_avaliacoes_resposta_julgamento_4',
      sql.raw("julgamento IN ('correct', 'partial', 'incorrect')"),
    ),
    check(
      'ck_avaliacoes_resposta_mensagem_feedback_5',
      sql.raw("mensagem_feedback IS NULL OR trim(mensagem_feedback) <> ''"),
    ),
    check(
      'ck_avaliacoes_resposta_avaliada_em_6',
      sql.raw("avaliada_em IS NULL OR typeof(avaliada_em) = 'integer'"),
    ),
    check(
      'ck_avaliacoes_resposta_registro_7',
      sql.raw(
        "(origem_avaliacao = 'auto' AND id_usuario_avaliador IS NULL) OR (origem_avaliacao = 'instructor' AND id_usuario_avaliador IS NOT NULL)",
      ),
    ),
    check(
      'ck_avaliacoes_resposta_registro_8',
      sql.raw(
        "origem_avaliacao <> 'auto' OR julgamento IN ('correct', 'incorrect')",
      ),
    ),
    foreignKey({
      columns: [table.activityResponseId, table.responseRevision],
      foreignColumns: [activityResponses.id, activityResponses.revision],
      name: 'fk_avaliacoes_resposta_id_resposta_atividade_versao_resposta_avaliada',
    }).onDelete('no action'),
    index('ix_avaliacoes_resposta_avaliador').on(table.reviewerId),
  ],
)

export const messages = sqliteTable(
  'mensagens_ensaio',
  {
    id: text('id_mensagem_ensaio').primaryKey().notNull(),
    rehearsalId: text('id_ensaio')
      .notNull()
      .references(() => rehearsals.id, { onDelete: 'cascade' }),
    sequence: integer('sequencia').notNull(),
    role: text('papel_emissor', {
      enum: ['student', 'stakeholder', 'system'],
    }).notNull(),
    purpose: text('finalidade_mensagem', {
      enum: ['opening', 'turn', 'system'],
    })
      .notNull()
      .default('turn'),
    modality: text('modalidade', { enum: ['text', 'voice', 'none'] }).notNull(),
    recordingSource: text('origem_registro', {
      enum: ['api', 'live_agent'],
    }).notNull(),
    provenance: text('procedencia_evidencia', {
      enum: ['server_attested', 'client_reported'],
    })
      .notNull()
      .default('server_attested'),
    content: text('conteudo').notNull(),
    clientMessageId: text('id_mensagem_cliente'),
    replyToMessageId: text('id_mensagem_respondida'),
    liveSessionId: text('id_tentativa_voz').references(
      () => liveAgentSessions.id,
      { onDelete: 'no action' },
    ),
    agentEventId: text('id_evento_agente'),
    createdAt: integer('criado_em', { mode: 'timestamp' }).notNull(),
  },
  (table) => [
    check(
      'ck_mensagens_ensaio_sequencia_1',
      sql.raw("sequencia IS NULL OR typeof(sequencia) = 'integer'"),
    ),
    check('ck_mensagens_ensaio_sequencia_2', sql.raw('sequencia > 0')),
    check(
      'ck_mensagens_ensaio_papel_emissor_3',
      sql.raw("papel_emissor IN ('student', 'stakeholder', 'system')"),
    ),
    check(
      'ck_mensagens_ensaio_finalidade_mensagem_4',
      sql.raw("finalidade_mensagem IN ('opening', 'turn', 'system')"),
    ),
    check(
      'ck_mensagens_ensaio_modalidade_5',
      sql.raw("modalidade IN ('text', 'voice', 'none')"),
    ),
    check(
      'ck_mensagens_ensaio_origem_registro_6',
      sql.raw("origem_registro IN ('api', 'live_agent')"),
    ),
    check(
      'ck_mensagens_ensaio_procedencia_evidencia_7',
      sql.raw(
        "procedencia_evidencia IN ('server_attested', 'client_reported')",
      ),
    ),
    check('ck_mensagens_ensaio_conteudo_8', sql.raw("trim(conteudo) <> ''")),
    check(
      'ck_mensagens_ensaio_criado_em_9',
      sql.raw("criado_em IS NULL OR typeof(criado_em) = 'integer'"),
    ),
    unique('uq_mensagens_ensaio_id_ensaio_sequencia').on(
      table.rehearsalId,
      table.sequence,
    ),
    unique('uq_mensagens_ensaio_id_ensaio_id_mensagem_cliente').on(
      table.rehearsalId,
      table.clientMessageId,
    ),
    unique('uq_mensagens_ensaio_id_tentativa_voz_id_evento_agente').on(
      table.liveSessionId,
      table.agentEventId,
    ),
    check(
      'ck_mensagens_ensaio_registro_10',
      sql.raw(
        "id_mensagem_cliente IS NULL OR (papel_emissor = 'student' AND modalidade = 'text' AND trim(id_mensagem_cliente) <> '')",
      ),
    ),
    check(
      'ck_mensagens_ensaio_registro_11',
      sql.raw(
        "(origem_registro = 'api' AND id_tentativa_voz IS NULL AND id_evento_agente IS NULL) OR (origem_registro = 'live_agent' AND id_tentativa_voz IS NOT NULL AND id_evento_agente IS NOT NULL AND trim(id_evento_agente) <> '')",
      ),
    ),
    check(
      'ck_mensagens_ensaio_registro_12',
      sql.raw(
        "(papel_emissor = 'system' AND finalidade_mensagem = 'system' AND modalidade = 'none') OR (papel_emissor <> 'system' AND finalidade_mensagem <> 'system' AND modalidade <> 'none')",
      ),
    ),
    check(
      'ck_mensagens_ensaio_registro_13',
      sql.raw(
        "finalidade_mensagem <> 'opening' OR (papel_emissor = 'stakeholder' AND procedencia_evidencia = 'server_attested')",
      ),
    ),
    uniqueIndex('uq_mensagens_ensaio_resposta_digitada')
      .on(table.rehearsalId, table.replyToMessageId)
      .where(sql.raw('id_mensagem_respondida IS NOT NULL')),
    uniqueIndex('uq_mensagens_ensaio_abertura')
      .on(table.rehearsalId)
      .where(sql.raw("finalidade_mensagem = 'opening'")),
  ],
)
