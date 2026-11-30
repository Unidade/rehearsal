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

export const user = sqliteTable(
  'usuarios',
  {
    id: text('id_usuario').primaryKey().notNull(),
    name: text('nome').notNull(),
    email: text('email').notNull().unique('uq_usuarios_email'),
    emailVerified: integer('email_verificado', { mode: 'boolean' })
      .notNull()
      .default(false),
    image: text('url_imagem'),
    role: text('papel_usuario', { enum: ['student', 'instructor'] })
      .notNull()
      .default('student'),
    locale: text('localidade_interface', { enum: ['en', 'pt-BR'] })
      .notNull()
      .default('pt-BR'),
    createdAt: integer('criado_em', { mode: 'timestamp' })
      .notNull()
      .default(sql`(unixepoch())`),
    updatedAt: integer('atualizado_em', { mode: 'timestamp' })
      .notNull()
      .default(sql`(unixepoch())`),
  },
  () => [
    check('ck_usuarios_nome_1', sql.raw("trim(nome) <> ''")),
    check('ck_usuarios_email_2', sql.raw("trim(email) <> ''")),
    check(
      'ck_usuarios_email_verificado_3',
      sql.raw(
        "email_verificado IS NULL OR typeof(email_verificado) = 'integer'",
      ),
    ),
    check(
      'ck_usuarios_email_verificado_4',
      sql.raw('email_verificado IN (0, 1)'),
    ),
    check(
      'ck_usuarios_papel_usuario_5',
      sql.raw("papel_usuario IN ('student', 'instructor')"),
    ),
    check(
      'ck_usuarios_localidade_interface_6',
      sql.raw("localidade_interface IN ('en', 'pt-BR')"),
    ),
    check(
      'ck_usuarios_criado_em_7',
      sql.raw("criado_em IS NULL OR typeof(criado_em) = 'integer'"),
    ),
    check(
      'ck_usuarios_atualizado_em_8',
      sql.raw("atualizado_em IS NULL OR typeof(atualizado_em) = 'integer'"),
    ),
    check('ck_usuarios_atualizado_em_9', sql.raw('atualizado_em >= criado_em')),
  ],
)

export const session = sqliteTable(
  'sessoes_autenticacao',
  {
    id: text('id_sessao_autenticacao').primaryKey().notNull(),
    userId: text('id_usuario')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    token: text('token').notNull().unique('uq_sessoes_autenticacao_token'),
    expiresAt: integer('expira_em', { mode: 'timestamp' }).notNull(),
    ipAddress: text('endereco_ip'),
    userAgent: text('agente_usuario'),
    createdAt: integer('criado_em', { mode: 'timestamp' }).notNull(),
    updatedAt: integer('atualizado_em', { mode: 'timestamp' }).notNull(),
  },
  (table) => [
    check(
      'ck_sessoes_autenticacao_expira_em_1',
      sql.raw("expira_em IS NULL OR typeof(expira_em) = 'integer'"),
    ),
    check(
      'ck_sessoes_autenticacao_criado_em_2',
      sql.raw("criado_em IS NULL OR typeof(criado_em) = 'integer'"),
    ),
    check(
      'ck_sessoes_autenticacao_atualizado_em_3',
      sql.raw("atualizado_em IS NULL OR typeof(atualizado_em) = 'integer'"),
    ),
    check(
      'ck_sessoes_autenticacao_atualizado_em_4',
      sql.raw('atualizado_em >= criado_em'),
    ),
    check(
      'ck_sessoes_autenticacao_registro_5',
      sql.raw('expira_em > criado_em'),
    ),
    index('ix_sessoes_autenticacao_usuario').on(table.userId),
  ],
)

export const account = sqliteTable(
  'contas_autenticacao',
  {
    id: text('id_conta_autenticacao').primaryKey().notNull(),
    userId: text('id_usuario')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    accountId: text('identificador_conta_provedor').notNull(),
    providerId: text('codigo_provedor').notNull(),
    accessToken: text('token_acesso'),
    refreshToken: text('token_renovacao'),
    idToken: text('token_identidade'),
    accessTokenExpiresAt: integer('token_acesso_expira_em', {
      mode: 'timestamp',
    }),
    refreshTokenExpiresAt: integer('token_renovacao_expira_em', {
      mode: 'timestamp',
    }),
    scope: text('escopo'),
    password: text('hash_senha'),
    createdAt: integer('criado_em', { mode: 'timestamp' }).notNull(),
    updatedAt: integer('atualizado_em', { mode: 'timestamp' }).notNull(),
  },
  (table) => [
    check(
      'ck_contas_autenticacao_token_acesso_expira_em_1',
      sql.raw(
        "token_acesso_expira_em IS NULL OR typeof(token_acesso_expira_em) = 'integer'",
      ),
    ),
    check(
      'ck_contas_autenticacao_token_renovacao_expira_em_2',
      sql.raw(
        "token_renovacao_expira_em IS NULL OR typeof(token_renovacao_expira_em) = 'integer'",
      ),
    ),
    check(
      'ck_contas_autenticacao_criado_em_3',
      sql.raw("criado_em IS NULL OR typeof(criado_em) = 'integer'"),
    ),
    check(
      'ck_contas_autenticacao_atualizado_em_4',
      sql.raw("atualizado_em IS NULL OR typeof(atualizado_em) = 'integer'"),
    ),
    check(
      'ck_contas_autenticacao_atualizado_em_5',
      sql.raw('atualizado_em >= criado_em'),
    ),
    unique(
      'uq_contas_autenticacao_codigo_provedor_identificador_conta_provedor',
    ).on(table.providerId, table.accountId),
    index('ix_contas_autenticacao_usuario').on(table.userId),
    uniqueIndex('uq_contas_autenticacao_credencial_usuario')
      .on(table.userId)
      .where(sql.raw("codigo_provedor = 'credential'")),
  ],
)

export const verification = sqliteTable(
  'verificacoes_autenticacao',
  {
    id: text('id_verificacao_autenticacao').primaryKey().notNull(),
    identifier: text('identificador').notNull(),
    value: text('valor').notNull(),
    expiresAt: integer('expira_em', { mode: 'timestamp' }).notNull(),
    createdAt: integer('criado_em', { mode: 'timestamp' }).notNull(),
    updatedAt: integer('atualizado_em', { mode: 'timestamp' }).notNull(),
  },
  (table) => [
    check(
      'ck_verificacoes_autenticacao_expira_em_1',
      sql.raw("expira_em IS NULL OR typeof(expira_em) = 'integer'"),
    ),
    check(
      'ck_verificacoes_autenticacao_criado_em_2',
      sql.raw("criado_em IS NULL OR typeof(criado_em) = 'integer'"),
    ),
    check(
      'ck_verificacoes_autenticacao_atualizado_em_3',
      sql.raw("atualizado_em IS NULL OR typeof(atualizado_em) = 'integer'"),
    ),
    check(
      'ck_verificacoes_autenticacao_atualizado_em_4',
      sql.raw('atualizado_em >= criado_em'),
    ),
    index('ix_verificacoes_autenticacao_identificador').on(table.identifier),
  ],
)
