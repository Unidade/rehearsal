import { sql } from 'drizzle-orm'
import {
  check,
  foreignKey,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  unique,
} from 'drizzle-orm/sqlite-core'
import type { StakeholderPromptAuthoringSpecification } from '@rehearsal/shared'
import { user } from './auth.schema.js'
import {
  avatarAssetVersions,
  backgroundAssetVersions,
  speechProfileVersions,
} from './assets.schema.js'

export const rooms = sqliteTable(
  'salas',
  {
    id: text('id_sala').primaryKey().notNull(),
    instructorId: text('id_usuario_instrutor')
      .notNull()
      .references(() => user.id, { onDelete: 'restrict' }),
    name: text('nome').notNull(),
    invitationCode: text('codigo_convite')
      .notNull()
      .unique('uq_salas_codigo_convite'),
    lifecycleState: text('estado_ciclo_vida', {
      enum: ['draft', 'published', 'archived'],
    })
      .notNull()
      .default('draft'),
    dueAt: integer('prazo_entrega_em', { mode: 'timestamp' }),
    authoringTimezone: text('fuso_horario_autoria'),
    conversationDurationSeconds: integer('duracao_conversa_segundos'),
    publishedAt: integer('publicada_em', { mode: 'timestamp' }),
    archivedAt: integer('arquivada_em', { mode: 'timestamp' }),
    lifecycleVersion: integer('versao_ciclo_vida').notNull().default(0),
    createdAt: integer('criado_em', { mode: 'timestamp' })
      .notNull()
      .default(sql`(unixepoch())`),
    updatedAt: integer('atualizado_em', { mode: 'timestamp' })
      .notNull()
      .default(sql`(unixepoch())`),
  },
  (table) => [
    check('ck_salas_nome_1', sql.raw("trim(nome) <> ''")),
    check('ck_salas_codigo_convite_2', sql.raw("trim(codigo_convite) <> ''")),
    check(
      'ck_salas_estado_ciclo_vida_3',
      sql.raw("estado_ciclo_vida IN ('draft', 'published', 'archived')"),
    ),
    check(
      'ck_salas_prazo_entrega_em_4',
      sql.raw(
        "prazo_entrega_em IS NULL OR typeof(prazo_entrega_em) = 'integer'",
      ),
    ),
    check(
      'ck_salas_fuso_horario_autoria_5',
      sql.raw(
        "fuso_horario_autoria IS NULL OR trim(fuso_horario_autoria) <> ''",
      ),
    ),
    check(
      'ck_salas_duracao_conversa_segundos_6',
      sql.raw(
        "duracao_conversa_segundos IS NULL OR typeof(duracao_conversa_segundos) = 'integer'",
      ),
    ),
    check(
      'ck_salas_duracao_conversa_segundos_7',
      sql.raw(
        'duracao_conversa_segundos IS NULL OR duracao_conversa_segundos > 0',
      ),
    ),
    check(
      'ck_salas_publicada_em_8',
      sql.raw("publicada_em IS NULL OR typeof(publicada_em) = 'integer'"),
    ),
    check(
      'ck_salas_arquivada_em_9',
      sql.raw("arquivada_em IS NULL OR typeof(arquivada_em) = 'integer'"),
    ),
    check(
      'ck_salas_versao_ciclo_vida_10',
      sql.raw(
        "versao_ciclo_vida IS NULL OR typeof(versao_ciclo_vida) = 'integer'",
      ),
    ),
    check('ck_salas_versao_ciclo_vida_11', sql.raw('versao_ciclo_vida >= 0')),
    check(
      'ck_salas_criado_em_12',
      sql.raw("criado_em IS NULL OR typeof(criado_em) = 'integer'"),
    ),
    check(
      'ck_salas_atualizado_em_13',
      sql.raw("atualizado_em IS NULL OR typeof(atualizado_em) = 'integer'"),
    ),
    check('ck_salas_atualizado_em_14', sql.raw('atualizado_em >= criado_em')),
    check(
      'ck_salas_registro_15',
      sql.raw(
        "\n    (estado_ciclo_vida = 'draft' AND publicada_em IS NULL AND arquivada_em IS NULL)\n    OR (estado_ciclo_vida = 'published' AND publicada_em IS NOT NULL AND arquivada_em IS NULL)\n    OR (estado_ciclo_vida = 'archived' AND publicada_em IS NOT NULL AND arquivada_em IS NOT NULL)\n  ",
      ),
    ),
    check(
      'ck_salas_registro_16',
      sql.raw(
        "estado_ciclo_vida = 'draft' OR (prazo_entrega_em IS NOT NULL AND fuso_horario_autoria IS NOT NULL AND duracao_conversa_segundos IS NOT NULL)",
      ),
    ),
    check(
      'ck_salas_registro_17',
      sql.raw(
        'publicada_em IS NULL OR (publicada_em >= criado_em AND prazo_entrega_em > publicada_em)',
      ),
    ),
    check(
      'ck_salas_registro_18',
      sql.raw('arquivada_em IS NULL OR arquivada_em >= publicada_em'),
    ),
    index('ix_salas_instrutor').on(table.instructorId),
  ],
)

export const roomStakeholders = sqliteTable(
  'partes_interessadas_sala',
  {
    roomId: text('id_sala')
      .primaryKey()
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    name: text('nome').notNull(),
    description: text('descricao'),
    systemPrompt: text('instrucao_sistema').notNull(),
    firstMessage: text('primeira_mensagem').notNull(),
    promptAuthoringSpecification: text('especificacao_autoria_json', {
      mode: 'json',
    }).$type<StakeholderPromptAuthoringSpecification>(),
    createdAt: integer('criado_em', { mode: 'timestamp' })
      .notNull()
      .default(sql`(unixepoch())`),
    updatedAt: integer('atualizado_em', { mode: 'timestamp' })
      .notNull()
      .default(sql`(unixepoch())`),
  },
  () => [
    check('ck_partes_interessadas_sala_nome_1', sql.raw("trim(nome) <> ''")),
    check(
      'ck_partes_interessadas_sala_instrucao_sistema_2',
      sql.raw("trim(instrucao_sistema) <> ''"),
    ),
    check(
      'ck_partes_interessadas_sala_primeira_mensagem_3',
      sql.raw("trim(primeira_mensagem) <> ''"),
    ),
    check(
      'ck_partes_interessadas_sala_especificacao_autoria_json_4',
      sql.raw(
        'especificacao_autoria_json IS NULL OR json_valid(especificacao_autoria_json)',
      ),
    ),
    check(
      'ck_partes_interessadas_sala_criado_em_5',
      sql.raw("criado_em IS NULL OR typeof(criado_em) = 'integer'"),
    ),
    check(
      'ck_partes_interessadas_sala_atualizado_em_6',
      sql.raw("atualizado_em IS NULL OR typeof(atualizado_em) = 'integer'"),
    ),
    check(
      'ck_partes_interessadas_sala_atualizado_em_7',
      sql.raw('atualizado_em >= criado_em'),
    ),
  ],
)

export const roomExperienceConfigurations = sqliteTable(
  'configuracoes_experiencia_sala',
  {
    roomId: text('id_sala')
      .primaryKey()
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    avatarAssetVersionId: text('id_versao_avatar')
      .notNull()
      .references(() => avatarAssetVersions.id, { onDelete: 'restrict' }),
    backgroundAssetVersionId: text('id_versao_fundo_cena')
      .notNull()
      .references(() => backgroundAssetVersions.id, { onDelete: 'restrict' }),
    speechProfileVersionId: text('id_versao_perfil_fala')
      .notNull()
      .references(() => speechProfileVersions.id, { onDelete: 'restrict' }),
    voiceEnabled: integer('voz_habilitada', { mode: 'boolean' })
      .notNull()
      .default(true),
    automaticFeedbackVisible: integer('feedback_automatico_visivel', {
      mode: 'boolean',
    })
      .notNull()
      .default(false),
    createdAt: integer('criado_em', { mode: 'timestamp' })
      .notNull()
      .default(sql`(unixepoch())`),
    updatedAt: integer('atualizado_em', { mode: 'timestamp' })
      .notNull()
      .default(sql`(unixepoch())`),
  },
  (table) => [
    check(
      'ck_configuracoes_experiencia_sala_voz_habilitada_1',
      sql.raw("voz_habilitada IS NULL OR typeof(voz_habilitada) = 'integer'"),
    ),
    check(
      'ck_configuracoes_experiencia_sala_voz_habilitada_2',
      sql.raw('voz_habilitada IN (0, 1)'),
    ),
    check(
      'ck_configuracoes_experiencia_sala_feedback_automatico_visivel_3',
      sql.raw(
        "feedback_automatico_visivel IS NULL OR typeof(feedback_automatico_visivel) = 'integer'",
      ),
    ),
    check(
      'ck_configuracoes_experiencia_sala_feedback_automatico_visivel_4',
      sql.raw('feedback_automatico_visivel IN (0, 1)'),
    ),
    check(
      'ck_configuracoes_experiencia_sala_criado_em_5',
      sql.raw("criado_em IS NULL OR typeof(criado_em) = 'integer'"),
    ),
    check(
      'ck_configuracoes_experiencia_sala_atualizado_em_6',
      sql.raw("atualizado_em IS NULL OR typeof(atualizado_em) = 'integer'"),
    ),
    check(
      'ck_configuracoes_experiencia_sala_atualizado_em_7',
      sql.raw('atualizado_em >= criado_em'),
    ),
    index('ix_configuracoes_experiencia_sala_avatar').on(
      table.avatarAssetVersionId,
    ),
    index('ix_configuracoes_experiencia_sala_fundo').on(
      table.backgroundAssetVersionId,
    ),
    index('ix_configuracoes_experiencia_sala_perfil_fala').on(
      table.speechProfileVersionId,
    ),
  ],
)

export const roomActivities = sqliteTable(
  'atividades_sala',
  {
    id: text('id_atividade_sala').primaryKey().notNull(),
    roomId: text('id_sala')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    title: text('titulo').notNull(),
    type: text('tipo_atividade', {
      enum: ['free_text', 'single_choice'],
    }).notNull(),
    prompt: text('enunciado').notNull(),
    position: integer('posicao').notNull(),
    required: integer('obrigatoria', { mode: 'boolean' })
      .notNull()
      .default(true),
    createdAt: integer('criado_em', { mode: 'timestamp' })
      .notNull()
      .default(sql`(unixepoch())`),
    updatedAt: integer('atualizado_em', { mode: 'timestamp' })
      .notNull()
      .default(sql`(unixepoch())`),
  },
  (table) => [
    check('ck_atividades_sala_titulo_1', sql.raw("trim(titulo) <> ''")),
    check(
      'ck_atividades_sala_tipo_atividade_2',
      sql.raw("tipo_atividade IN ('free_text', 'single_choice')"),
    ),
    check('ck_atividades_sala_enunciado_3', sql.raw("trim(enunciado) <> ''")),
    check(
      'ck_atividades_sala_posicao_4',
      sql.raw("posicao IS NULL OR typeof(posicao) = 'integer'"),
    ),
    check('ck_atividades_sala_posicao_5', sql.raw('posicao >= 0')),
    check(
      'ck_atividades_sala_obrigatoria_6',
      sql.raw("obrigatoria IS NULL OR typeof(obrigatoria) = 'integer'"),
    ),
    check('ck_atividades_sala_obrigatoria_7', sql.raw('obrigatoria IN (0, 1)')),
    check(
      'ck_atividades_sala_criado_em_8',
      sql.raw("criado_em IS NULL OR typeof(criado_em) = 'integer'"),
    ),
    check(
      'ck_atividades_sala_atualizado_em_9',
      sql.raw("atualizado_em IS NULL OR typeof(atualizado_em) = 'integer'"),
    ),
    check(
      'ck_atividades_sala_atualizado_em_10',
      sql.raw('atualizado_em >= criado_em'),
    ),
    unique('uq_atividades_sala_id_sala_posicao').on(
      table.roomId,
      table.position,
    ),
  ],
)

export const roomActivityOptions = sqliteTable(
  'opcoes_atividade',
  {
    activityId: text('id_atividade_sala')
      .notNull()
      .references(() => roomActivities.id, { onDelete: 'cascade' }),
    optionId: text('id_opcao').notNull(),
    label: text('rotulo').notNull(),
    position: integer('posicao').notNull(),
  },
  (table) => [
    check('ck_opcoes_atividade_id_opcao_1', sql.raw("trim(id_opcao) <> ''")),
    check('ck_opcoes_atividade_rotulo_2', sql.raw("trim(rotulo) <> ''")),
    check(
      'ck_opcoes_atividade_posicao_3',
      sql.raw("posicao IS NULL OR typeof(posicao) = 'integer'"),
    ),
    check('ck_opcoes_atividade_posicao_4', sql.raw('posicao >= 0')),
    primaryKey({ columns: [table.activityId, table.optionId] }),
    unique('uq_opcoes_atividade_id_atividade_sala_posicao').on(
      table.activityId,
      table.position,
    ),
  ],
)

export const roomActivityChoiceRules = sqliteTable(
  'regras_atividade_escolha',
  {
    activityId: text('id_atividade_sala')
      .primaryKey()
      .notNull()
      .references(() => roomActivities.id, { onDelete: 'cascade' }),
    correctOptionId: text('id_opcao_correta').notNull(),
    correctFeedback: text('feedback_acerto'),
    incorrectFeedback: text('feedback_erro'),
  },
  (table) => [
    foreignKey({
      columns: [table.activityId, table.correctOptionId],
      foreignColumns: [
        roomActivityOptions.activityId,
        roomActivityOptions.optionId,
      ],
      name: 'fk_regras_atividade_escolha_id_atividade_sala_id_opcao_correta',
    }).onDelete('no action'),
  ],
)

export const roomLifecycleJournalEvents = sqliteTable(
  'eventos_ciclo_vida_sala',
  {
    id: text('id_evento_ciclo_vida_sala').primaryKey().notNull(),
    roomId: text('id_sala')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    actorId: text('id_usuario_autor')
      .notNull()
      .references(() => user.id, { onDelete: 'restrict' }),
    eventType: text('tipo_evento', {
      enum: ['room_published', 'room_due_date_extended', 'room_archived'],
    }).notNull(),
    lifecycleVersion: integer('versao_ciclo_vida').notNull(),
    occurredAt: integer('ocorrido_em', { mode: 'timestamp' }).notNull(),
  },
  (table) => [
    check(
      'ck_eventos_ciclo_vida_sala_tipo_evento_1',
      sql.raw(
        "tipo_evento IN ('room_published', 'room_due_date_extended', 'room_archived')",
      ),
    ),
    check(
      'ck_eventos_ciclo_vida_sala_versao_ciclo_vida_2',
      sql.raw(
        "versao_ciclo_vida IS NULL OR typeof(versao_ciclo_vida) = 'integer'",
      ),
    ),
    check(
      'ck_eventos_ciclo_vida_sala_versao_ciclo_vida_3',
      sql.raw('versao_ciclo_vida > 0'),
    ),
    check(
      'ck_eventos_ciclo_vida_sala_ocorrido_em_4',
      sql.raw("ocorrido_em IS NULL OR typeof(ocorrido_em) = 'integer'"),
    ),
    unique('uq_eventos_ciclo_vida_sala_id_sala_versao_ciclo_vida').on(
      table.roomId,
      table.lifecycleVersion,
    ),
    index('ix_eventos_ciclo_vida_sala_autor').on(table.actorId),
  ],
)

export const roomDueDateExtensions = sqliteTable(
  'prorrogacoes_prazo_sala',
  {
    id: text('id_prorrogacao_prazo_sala').primaryKey().notNull(),
    roomId: text('id_sala')
      .notNull()
      .references(() => rooms.id, { onDelete: 'cascade' }),
    roomLifecycleVersion: integer('versao_ciclo_vida_sala').notNull(),
    previousDueAt: integer('prazo_anterior_em', {
      mode: 'timestamp',
    }).notNull(),
    newDueAt: integer('novo_prazo_em', { mode: 'timestamp' }).notNull(),
  },
  (table) => [
    check(
      'ck_prorrogacoes_prazo_sala_versao_ciclo_vida_sala_1',
      sql.raw(
        "versao_ciclo_vida_sala IS NULL OR typeof(versao_ciclo_vida_sala) = 'integer'",
      ),
    ),
    check(
      'ck_prorrogacoes_prazo_sala_prazo_anterior_em_2',
      sql.raw(
        "prazo_anterior_em IS NULL OR typeof(prazo_anterior_em) = 'integer'",
      ),
    ),
    check(
      'ck_prorrogacoes_prazo_sala_novo_prazo_em_3',
      sql.raw("novo_prazo_em IS NULL OR typeof(novo_prazo_em) = 'integer'"),
    ),
    check(
      'ck_prorrogacoes_prazo_sala_registro_4',
      sql.raw('novo_prazo_em > prazo_anterior_em'),
    ),
    unique('uq_prorrogacoes_prazo_sala_id_sala_versao_ciclo_vida_sala').on(
      table.roomId,
      table.roomLifecycleVersion,
    ),
    foreignKey({
      columns: [table.roomId, table.roomLifecycleVersion],
      foreignColumns: [
        roomLifecycleJournalEvents.roomId,
        roomLifecycleJournalEvents.lifecycleVersion,
      ],
      name: 'fk_prorrogacoes_prazo_sala_id_sala_versao_ciclo_vida_sala',
    }).onDelete('no action'),
  ],
)
