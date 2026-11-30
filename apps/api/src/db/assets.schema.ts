import type {
  RehearsalMediaTechnicalMetadata,
  RehearsalAssetImportProvenance,
  RehearsalAvatarVisemeValidation,
} from '../modules/rehearsal-assets/rehearsal-asset-specification.js'
import { sql } from 'drizzle-orm'
import {
  check,
  index,
  integer,
  sqliteTable,
  text,
  unique,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core'
import type { LiveAgentSpeechPipeline } from '@rehearsal/shared/contracts/live-agent'

export const mediaObjects = sqliteTable(
  'arquivos_midia',
  {
    id: text('id_arquivo_midia').primaryKey().notNull(),
    storageKey: text('chave_armazenamento')
      .notNull()
      .unique('uq_arquivos_midia_chave_armazenamento'),
    contentHash: text('hash_sha256').notNull(),
    mimeType: text('tipo_mime').notNull(),
    byteSize: integer('tamanho_bytes').notNull(),
    technicalMetadata: text('metadados_tecnicos_json', {
      mode: 'json',
    }).$type<RehearsalMediaTechnicalMetadata>(),
    createdAt: integer('criado_em', { mode: 'timestamp' })
      .notNull()
      .default(sql`(unixepoch())`),
  },
  (table) => [
    check(
      'ck_arquivos_midia_chave_armazenamento_1',
      sql.raw("trim(chave_armazenamento) <> ''"),
    ),
    check(
      'ck_arquivos_midia_hash_sha256_2',
      sql.raw(
        "length(hash_sha256) = 64 AND hash_sha256 NOT GLOB '*[^0-9a-f]*'",
      ),
    ),
    check('ck_arquivos_midia_tipo_mime_3', sql.raw("trim(tipo_mime) <> ''")),
    check(
      'ck_arquivos_midia_tamanho_bytes_4',
      sql.raw("tamanho_bytes IS NULL OR typeof(tamanho_bytes) = 'integer'"),
    ),
    check('ck_arquivos_midia_tamanho_bytes_5', sql.raw('tamanho_bytes > 0')),
    check(
      'ck_arquivos_midia_metadados_tecnicos_json_6',
      sql.raw(
        'metadados_tecnicos_json IS NULL OR json_valid(metadados_tecnicos_json)',
      ),
    ),
    check(
      'ck_arquivos_midia_criado_em_7',
      sql.raw("criado_em IS NULL OR typeof(criado_em) = 'integer'"),
    ),
    index('ix_arquivos_midia_hash').on(table.contentHash),
  ],
)

export const avatarAssets = sqliteTable(
  'avatares',
  {
    id: text('id_avatar').primaryKey().notNull(),
    label: text('nome').notNull(),
    description: text('descricao'),
    enabled: integer('habilitado_para_autoria', { mode: 'boolean' })
      .notNull()
      .default(true),
    createdAt: integer('criado_em', { mode: 'timestamp' })
      .notNull()
      .default(sql`(unixepoch())`),
    updatedAt: integer('atualizado_em', { mode: 'timestamp' })
      .notNull()
      .default(sql`(unixepoch())`),
  },
  () => [
    check('ck_avatares_nome_1', sql.raw("trim(nome) <> ''")),
    check(
      'ck_avatares_habilitado_para_autoria_2',
      sql.raw(
        "habilitado_para_autoria IS NULL OR typeof(habilitado_para_autoria) = 'integer'",
      ),
    ),
    check(
      'ck_avatares_habilitado_para_autoria_3',
      sql.raw('habilitado_para_autoria IN (0, 1)'),
    ),
    check(
      'ck_avatares_criado_em_4',
      sql.raw("criado_em IS NULL OR typeof(criado_em) = 'integer'"),
    ),
    check(
      'ck_avatares_atualizado_em_5',
      sql.raw("atualizado_em IS NULL OR typeof(atualizado_em) = 'integer'"),
    ),
    check('ck_avatares_atualizado_em_6', sql.raw('atualizado_em >= criado_em')),
  ],
)

export const avatarAssetVersions = sqliteTable(
  'versoes_avatar',
  {
    id: text('id_versao_avatar').primaryKey().notNull(),
    avatarAssetId: text('id_avatar')
      .notNull()
      .references(() => avatarAssets.id, { onDelete: 'restrict' }),
    version: integer('numero_versao').notNull(),
    mediaObjectId: text('id_arquivo_midia')
      .notNull()
      .references(() => mediaObjects.id, { onDelete: 'restrict' }),
    gender: text('genero_apresentacao', {
      enum: ['male', 'female', 'neutral'],
    }).notNull(),
    provider: text('provedor_origem'),
    sourceAssetId: text('identificador_origem'),
    sourceUrl: text('url_origem'),
    attribution: text('atribuicao_autoria'),
    license: text('licenca_uso'),
    importProvenance: text('procedencia_importacao_json', {
      mode: 'json',
    }).$type<RehearsalAssetImportProvenance>(),
    visemeValidation: text('validacao_visemas_json', { mode: 'json' })
      .$type<RehearsalAvatarVisemeValidation>()
      .notNull(),
    createdAt: integer('criado_em', { mode: 'timestamp' })
      .notNull()
      .default(sql`(unixepoch())`),
  },
  (table) => [
    check(
      'ck_versoes_avatar_numero_versao_1',
      sql.raw("numero_versao IS NULL OR typeof(numero_versao) = 'integer'"),
    ),
    check('ck_versoes_avatar_numero_versao_2', sql.raw('numero_versao > 0')),
    check(
      'ck_versoes_avatar_genero_apresentacao_3',
      sql.raw("genero_apresentacao IN ('male', 'female', 'neutral')"),
    ),
    check(
      'ck_versoes_avatar_procedencia_importacao_json_4',
      sql.raw(
        'procedencia_importacao_json IS NULL OR json_valid(procedencia_importacao_json)',
      ),
    ),
    check(
      'ck_versoes_avatar_validacao_visemas_json_5',
      sql.raw('json_valid(validacao_visemas_json)'),
    ),
    check(
      'ck_versoes_avatar_criado_em_6',
      sql.raw("criado_em IS NULL OR typeof(criado_em) = 'integer'"),
    ),
    unique('uq_versoes_avatar_id_avatar_numero_versao').on(
      table.avatarAssetId,
      table.version,
    ),
    index('ix_versoes_avatar_arquivo').on(table.mediaObjectId),
  ],
)

export const backgroundAssets = sqliteTable(
  'fundos_cena',
  {
    id: text('id_fundo_cena').primaryKey().notNull(),
    label: text('nome').notNull(),
    enabled: integer('habilitado_para_autoria', { mode: 'boolean' })
      .notNull()
      .default(true),
    createdAt: integer('criado_em', { mode: 'timestamp' })
      .notNull()
      .default(sql`(unixepoch())`),
    updatedAt: integer('atualizado_em', { mode: 'timestamp' })
      .notNull()
      .default(sql`(unixepoch())`),
  },
  () => [
    check('ck_fundos_cena_nome_1', sql.raw("trim(nome) <> ''")),
    check(
      'ck_fundos_cena_habilitado_para_autoria_2',
      sql.raw(
        "habilitado_para_autoria IS NULL OR typeof(habilitado_para_autoria) = 'integer'",
      ),
    ),
    check(
      'ck_fundos_cena_habilitado_para_autoria_3',
      sql.raw('habilitado_para_autoria IN (0, 1)'),
    ),
    check(
      'ck_fundos_cena_criado_em_4',
      sql.raw("criado_em IS NULL OR typeof(criado_em) = 'integer'"),
    ),
    check(
      'ck_fundos_cena_atualizado_em_5',
      sql.raw("atualizado_em IS NULL OR typeof(atualizado_em) = 'integer'"),
    ),
    check(
      'ck_fundos_cena_atualizado_em_6',
      sql.raw('atualizado_em >= criado_em'),
    ),
  ],
)

export const backgroundAssetVersions = sqliteTable(
  'versoes_fundo_cena',
  {
    id: text('id_versao_fundo_cena').primaryKey().notNull(),
    backgroundAssetId: text('id_fundo_cena')
      .notNull()
      .references(() => backgroundAssets.id, { onDelete: 'restrict' }),
    version: integer('numero_versao').notNull(),
    mediaObjectId: text('id_arquivo_midia')
      .notNull()
      .references(() => mediaObjects.id, { onDelete: 'restrict' }),
    importProvenance: text('procedencia_importacao_json', {
      mode: 'json',
    }).$type<RehearsalAssetImportProvenance>(),
    createdAt: integer('criado_em', { mode: 'timestamp' })
      .notNull()
      .default(sql`(unixepoch())`),
  },
  (table) => [
    check(
      'ck_versoes_fundo_cena_numero_versao_1',
      sql.raw("numero_versao IS NULL OR typeof(numero_versao) = 'integer'"),
    ),
    check(
      'ck_versoes_fundo_cena_numero_versao_2',
      sql.raw('numero_versao > 0'),
    ),
    check(
      'ck_versoes_fundo_cena_procedencia_importacao_json_3',
      sql.raw(
        'procedencia_importacao_json IS NULL OR json_valid(procedencia_importacao_json)',
      ),
    ),
    check(
      'ck_versoes_fundo_cena_criado_em_4',
      sql.raw("criado_em IS NULL OR typeof(criado_em) = 'integer'"),
    ),
    unique('uq_versoes_fundo_cena_id_fundo_cena_numero_versao').on(
      table.backgroundAssetId,
      table.version,
    ),
    index('ix_versoes_fundo_cena_arquivo').on(table.mediaObjectId),
  ],
)

export const speechProfiles = sqliteTable(
  'perfis_fala',
  {
    id: text('id_perfil_fala').primaryKey().notNull(),
    label: text('nome').notNull(),
    enabled: integer('habilitado_para_autoria', { mode: 'boolean' })
      .notNull()
      .default(true),
    createdAt: integer('criado_em', { mode: 'timestamp' })
      .notNull()
      .default(sql`(unixepoch())`),
    updatedAt: integer('atualizado_em', { mode: 'timestamp' })
      .notNull()
      .default(sql`(unixepoch())`),
  },
  () => [
    check('ck_perfis_fala_nome_1', sql.raw("trim(nome) <> ''")),
    check(
      'ck_perfis_fala_habilitado_para_autoria_2',
      sql.raw(
        "habilitado_para_autoria IS NULL OR typeof(habilitado_para_autoria) = 'integer'",
      ),
    ),
    check(
      'ck_perfis_fala_habilitado_para_autoria_3',
      sql.raw('habilitado_para_autoria IN (0, 1)'),
    ),
    check(
      'ck_perfis_fala_criado_em_4',
      sql.raw("criado_em IS NULL OR typeof(criado_em) = 'integer'"),
    ),
    check(
      'ck_perfis_fala_atualizado_em_5',
      sql.raw("atualizado_em IS NULL OR typeof(atualizado_em) = 'integer'"),
    ),
    check(
      'ck_perfis_fala_atualizado_em_6',
      sql.raw('atualizado_em >= criado_em'),
    ),
  ],
)

export const speechProfileVersions = sqliteTable(
  'versoes_perfil_fala',
  {
    id: text('id_versao_perfil_fala').primaryKey().notNull(),
    profileId: text('id_perfil_fala')
      .notNull()
      .references(() => speechProfiles.id, { onDelete: 'restrict' }),
    version: integer('numero_versao').notNull(),
    pipeline: text('configuracao_pipeline_json', { mode: 'json' })
      .$type<LiveAgentSpeechPipeline>()
      .notNull(),
    voiceName: text('nome_voz').notNull(),
    gender: text('genero_voz', {
      enum: ['male', 'female', 'neutral'],
    }).notNull(),
    previewSampleText: text('texto_amostra').notNull(),
    current: integer('habilitada_para_novas_tentativas', { mode: 'boolean' })
      .notNull()
      .default(false),
    createdAt: integer('criado_em', { mode: 'timestamp' })
      .notNull()
      .default(sql`(unixepoch())`),
  },
  (table) => [
    check(
      'ck_versoes_perfil_fala_numero_versao_1',
      sql.raw("numero_versao IS NULL OR typeof(numero_versao) = 'integer'"),
    ),
    check(
      'ck_versoes_perfil_fala_numero_versao_2',
      sql.raw('numero_versao > 0'),
    ),
    check(
      'ck_versoes_perfil_fala_configuracao_pipeline_json_3',
      sql.raw('json_valid(configuracao_pipeline_json)'),
    ),
    check('ck_versoes_perfil_fala_nome_voz_4', sql.raw("trim(nome_voz) <> ''")),
    check(
      'ck_versoes_perfil_fala_genero_voz_5',
      sql.raw("genero_voz IN ('male', 'female', 'neutral')"),
    ),
    check(
      'ck_versoes_perfil_fala_texto_amostra_6',
      sql.raw("trim(texto_amostra) <> ''"),
    ),
    check(
      'ck_versoes_perfil_fala_habilitada_para_novas_tentativas_7',
      sql.raw(
        "habilitada_para_novas_tentativas IS NULL OR typeof(habilitada_para_novas_tentativas) = 'integer'",
      ),
    ),
    check(
      'ck_versoes_perfil_fala_habilitada_para_novas_tentativas_8',
      sql.raw('habilitada_para_novas_tentativas IN (0, 1)'),
    ),
    check(
      'ck_versoes_perfil_fala_criado_em_9',
      sql.raw("criado_em IS NULL OR typeof(criado_em) = 'integer'"),
    ),
    unique('uq_versoes_perfil_fala_id_perfil_fala_numero_versao').on(
      table.profileId,
      table.version,
    ),
    uniqueIndex('uq_versoes_perfil_fala_vigente')
      .on(table.profileId)
      .where(sql.raw('habilitada_para_novas_tentativas = 1')),
  ],
)
