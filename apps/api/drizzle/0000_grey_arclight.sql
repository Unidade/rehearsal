CREATE TABLE `contas_autenticacao` (
	`id_conta_autenticacao` text PRIMARY KEY NOT NULL,
	`id_usuario` text NOT NULL,
	`identificador_conta_provedor` text NOT NULL,
	`codigo_provedor` text NOT NULL,
	`token_acesso` text,
	`token_renovacao` text,
	`token_identidade` text,
	`token_acesso_expira_em` integer,
	`token_renovacao_expira_em` integer,
	`escopo` text,
	`hash_senha` text,
	`criado_em` integer NOT NULL,
	`atualizado_em` integer NOT NULL,
	FOREIGN KEY (`id_usuario`) REFERENCES `usuarios`(`id_usuario`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "ck_contas_autenticacao_token_acesso_expira_em_1" CHECK(token_acesso_expira_em IS NULL OR typeof(token_acesso_expira_em) = 'integer'),
	CONSTRAINT "ck_contas_autenticacao_token_renovacao_expira_em_2" CHECK(token_renovacao_expira_em IS NULL OR typeof(token_renovacao_expira_em) = 'integer'),
	CONSTRAINT "ck_contas_autenticacao_criado_em_3" CHECK(criado_em IS NULL OR typeof(criado_em) = 'integer'),
	CONSTRAINT "ck_contas_autenticacao_atualizado_em_4" CHECK(atualizado_em IS NULL OR typeof(atualizado_em) = 'integer'),
	CONSTRAINT "ck_contas_autenticacao_atualizado_em_5" CHECK(atualizado_em >= criado_em)
);
--> statement-breakpoint
CREATE INDEX `ix_contas_autenticacao_usuario` ON `contas_autenticacao` (`id_usuario`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_contas_autenticacao_credencial_usuario` ON `contas_autenticacao` (`id_usuario`) WHERE codigo_provedor = 'credential';--> statement-breakpoint
CREATE UNIQUE INDEX `uq_contas_autenticacao_codigo_provedor_identificador_conta_provedor` ON `contas_autenticacao` (`codigo_provedor`,`identificador_conta_provedor`);--> statement-breakpoint
CREATE TABLE `sessoes_autenticacao` (
	`id_sessao_autenticacao` text PRIMARY KEY NOT NULL,
	`id_usuario` text NOT NULL,
	`token` text NOT NULL,
	`expira_em` integer NOT NULL,
	`endereco_ip` text,
	`agente_usuario` text,
	`criado_em` integer NOT NULL,
	`atualizado_em` integer NOT NULL,
	FOREIGN KEY (`id_usuario`) REFERENCES `usuarios`(`id_usuario`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "ck_sessoes_autenticacao_expira_em_1" CHECK(expira_em IS NULL OR typeof(expira_em) = 'integer'),
	CONSTRAINT "ck_sessoes_autenticacao_criado_em_2" CHECK(criado_em IS NULL OR typeof(criado_em) = 'integer'),
	CONSTRAINT "ck_sessoes_autenticacao_atualizado_em_3" CHECK(atualizado_em IS NULL OR typeof(atualizado_em) = 'integer'),
	CONSTRAINT "ck_sessoes_autenticacao_atualizado_em_4" CHECK(atualizado_em >= criado_em),
	CONSTRAINT "ck_sessoes_autenticacao_registro_5" CHECK(expira_em > criado_em)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_sessoes_autenticacao_token` ON `sessoes_autenticacao` (`token`);--> statement-breakpoint
CREATE INDEX `ix_sessoes_autenticacao_usuario` ON `sessoes_autenticacao` (`id_usuario`);--> statement-breakpoint
CREATE TABLE `usuarios` (
	`id_usuario` text PRIMARY KEY NOT NULL,
	`nome` text NOT NULL,
	`email` text NOT NULL,
	`email_verificado` integer DEFAULT false NOT NULL,
	`url_imagem` text,
	`papel_usuario` text DEFAULT 'student' NOT NULL,
	`localidade_interface` text DEFAULT 'pt-BR' NOT NULL,
	`criado_em` integer DEFAULT (unixepoch()) NOT NULL,
	`atualizado_em` integer DEFAULT (unixepoch()) NOT NULL,
	CONSTRAINT "ck_usuarios_nome_1" CHECK(trim(nome) <> ''),
	CONSTRAINT "ck_usuarios_email_2" CHECK(trim(email) <> ''),
	CONSTRAINT "ck_usuarios_email_verificado_3" CHECK(email_verificado IS NULL OR typeof(email_verificado) = 'integer'),
	CONSTRAINT "ck_usuarios_email_verificado_4" CHECK(email_verificado IN (0, 1)),
	CONSTRAINT "ck_usuarios_papel_usuario_5" CHECK(papel_usuario IN ('student', 'instructor')),
	CONSTRAINT "ck_usuarios_localidade_interface_6" CHECK(localidade_interface IN ('en', 'pt-BR')),
	CONSTRAINT "ck_usuarios_criado_em_7" CHECK(criado_em IS NULL OR typeof(criado_em) = 'integer'),
	CONSTRAINT "ck_usuarios_atualizado_em_8" CHECK(atualizado_em IS NULL OR typeof(atualizado_em) = 'integer'),
	CONSTRAINT "ck_usuarios_atualizado_em_9" CHECK(atualizado_em >= criado_em)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_usuarios_email` ON `usuarios` (`email`);--> statement-breakpoint
CREATE TABLE `verificacoes_autenticacao` (
	`id_verificacao_autenticacao` text PRIMARY KEY NOT NULL,
	`identificador` text NOT NULL,
	`valor` text NOT NULL,
	`expira_em` integer NOT NULL,
	`criado_em` integer NOT NULL,
	`atualizado_em` integer NOT NULL,
	CONSTRAINT "ck_verificacoes_autenticacao_expira_em_1" CHECK(expira_em IS NULL OR typeof(expira_em) = 'integer'),
	CONSTRAINT "ck_verificacoes_autenticacao_criado_em_2" CHECK(criado_em IS NULL OR typeof(criado_em) = 'integer'),
	CONSTRAINT "ck_verificacoes_autenticacao_atualizado_em_3" CHECK(atualizado_em IS NULL OR typeof(atualizado_em) = 'integer'),
	CONSTRAINT "ck_verificacoes_autenticacao_atualizado_em_4" CHECK(atualizado_em >= criado_em)
);
--> statement-breakpoint
CREATE INDEX `ix_verificacoes_autenticacao_identificador` ON `verificacoes_autenticacao` (`identificador`);--> statement-breakpoint
CREATE TABLE `versoes_avatar` (
	`id_versao_avatar` text PRIMARY KEY NOT NULL,
	`id_avatar` text NOT NULL,
	`numero_versao` integer NOT NULL,
	`id_arquivo_midia` text NOT NULL,
	`genero_apresentacao` text NOT NULL,
	`provedor_origem` text,
	`identificador_origem` text,
	`url_origem` text,
	`atribuicao_autoria` text,
	`licenca_uso` text,
	`procedencia_importacao_json` text,
	`validacao_visemas_json` text NOT NULL,
	`criado_em` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`id_avatar`) REFERENCES `avatares`(`id_avatar`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`id_arquivo_midia`) REFERENCES `arquivos_midia`(`id_arquivo_midia`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "ck_versoes_avatar_numero_versao_1" CHECK(numero_versao IS NULL OR typeof(numero_versao) = 'integer'),
	CONSTRAINT "ck_versoes_avatar_numero_versao_2" CHECK(numero_versao > 0),
	CONSTRAINT "ck_versoes_avatar_genero_apresentacao_3" CHECK(genero_apresentacao IN ('male', 'female', 'neutral')),
	CONSTRAINT "ck_versoes_avatar_procedencia_importacao_json_4" CHECK(procedencia_importacao_json IS NULL OR json_valid(procedencia_importacao_json)),
	CONSTRAINT "ck_versoes_avatar_validacao_visemas_json_5" CHECK(json_valid(validacao_visemas_json)),
	CONSTRAINT "ck_versoes_avatar_criado_em_6" CHECK(criado_em IS NULL OR typeof(criado_em) = 'integer')
);
--> statement-breakpoint
CREATE INDEX `ix_versoes_avatar_arquivo` ON `versoes_avatar` (`id_arquivo_midia`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_versoes_avatar_id_avatar_numero_versao` ON `versoes_avatar` (`id_avatar`,`numero_versao`);--> statement-breakpoint
CREATE TABLE `avatares` (
	`id_avatar` text PRIMARY KEY NOT NULL,
	`nome` text NOT NULL,
	`descricao` text,
	`habilitado_para_autoria` integer DEFAULT true NOT NULL,
	`criado_em` integer DEFAULT (unixepoch()) NOT NULL,
	`atualizado_em` integer DEFAULT (unixepoch()) NOT NULL,
	CONSTRAINT "ck_avatares_nome_1" CHECK(trim(nome) <> ''),
	CONSTRAINT "ck_avatares_habilitado_para_autoria_2" CHECK(habilitado_para_autoria IS NULL OR typeof(habilitado_para_autoria) = 'integer'),
	CONSTRAINT "ck_avatares_habilitado_para_autoria_3" CHECK(habilitado_para_autoria IN (0, 1)),
	CONSTRAINT "ck_avatares_criado_em_4" CHECK(criado_em IS NULL OR typeof(criado_em) = 'integer'),
	CONSTRAINT "ck_avatares_atualizado_em_5" CHECK(atualizado_em IS NULL OR typeof(atualizado_em) = 'integer'),
	CONSTRAINT "ck_avatares_atualizado_em_6" CHECK(atualizado_em >= criado_em)
);
--> statement-breakpoint
CREATE TABLE `versoes_fundo_cena` (
	`id_versao_fundo_cena` text PRIMARY KEY NOT NULL,
	`id_fundo_cena` text NOT NULL,
	`numero_versao` integer NOT NULL,
	`id_arquivo_midia` text NOT NULL,
	`procedencia_importacao_json` text,
	`criado_em` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`id_fundo_cena`) REFERENCES `fundos_cena`(`id_fundo_cena`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`id_arquivo_midia`) REFERENCES `arquivos_midia`(`id_arquivo_midia`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "ck_versoes_fundo_cena_numero_versao_1" CHECK(numero_versao IS NULL OR typeof(numero_versao) = 'integer'),
	CONSTRAINT "ck_versoes_fundo_cena_numero_versao_2" CHECK(numero_versao > 0),
	CONSTRAINT "ck_versoes_fundo_cena_procedencia_importacao_json_3" CHECK(procedencia_importacao_json IS NULL OR json_valid(procedencia_importacao_json)),
	CONSTRAINT "ck_versoes_fundo_cena_criado_em_4" CHECK(criado_em IS NULL OR typeof(criado_em) = 'integer')
);
--> statement-breakpoint
CREATE INDEX `ix_versoes_fundo_cena_arquivo` ON `versoes_fundo_cena` (`id_arquivo_midia`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_versoes_fundo_cena_id_fundo_cena_numero_versao` ON `versoes_fundo_cena` (`id_fundo_cena`,`numero_versao`);--> statement-breakpoint
CREATE TABLE `fundos_cena` (
	`id_fundo_cena` text PRIMARY KEY NOT NULL,
	`nome` text NOT NULL,
	`habilitado_para_autoria` integer DEFAULT true NOT NULL,
	`criado_em` integer DEFAULT (unixepoch()) NOT NULL,
	`atualizado_em` integer DEFAULT (unixepoch()) NOT NULL,
	CONSTRAINT "ck_fundos_cena_nome_1" CHECK(trim(nome) <> ''),
	CONSTRAINT "ck_fundos_cena_habilitado_para_autoria_2" CHECK(habilitado_para_autoria IS NULL OR typeof(habilitado_para_autoria) = 'integer'),
	CONSTRAINT "ck_fundos_cena_habilitado_para_autoria_3" CHECK(habilitado_para_autoria IN (0, 1)),
	CONSTRAINT "ck_fundos_cena_criado_em_4" CHECK(criado_em IS NULL OR typeof(criado_em) = 'integer'),
	CONSTRAINT "ck_fundos_cena_atualizado_em_5" CHECK(atualizado_em IS NULL OR typeof(atualizado_em) = 'integer'),
	CONSTRAINT "ck_fundos_cena_atualizado_em_6" CHECK(atualizado_em >= criado_em)
);
--> statement-breakpoint
CREATE TABLE `arquivos_midia` (
	`id_arquivo_midia` text PRIMARY KEY NOT NULL,
	`chave_armazenamento` text NOT NULL,
	`hash_sha256` text NOT NULL,
	`tipo_mime` text NOT NULL,
	`tamanho_bytes` integer NOT NULL,
	`metadados_tecnicos_json` text,
	`criado_em` integer DEFAULT (unixepoch()) NOT NULL,
	CONSTRAINT "ck_arquivos_midia_chave_armazenamento_1" CHECK(trim(chave_armazenamento) <> ''),
	CONSTRAINT "ck_arquivos_midia_hash_sha256_2" CHECK(length(hash_sha256) = 64 AND hash_sha256 NOT GLOB '*[^0-9a-f]*'),
	CONSTRAINT "ck_arquivos_midia_tipo_mime_3" CHECK(trim(tipo_mime) <> ''),
	CONSTRAINT "ck_arquivos_midia_tamanho_bytes_4" CHECK(tamanho_bytes IS NULL OR typeof(tamanho_bytes) = 'integer'),
	CONSTRAINT "ck_arquivos_midia_tamanho_bytes_5" CHECK(tamanho_bytes > 0),
	CONSTRAINT "ck_arquivos_midia_metadados_tecnicos_json_6" CHECK(metadados_tecnicos_json IS NULL OR json_valid(metadados_tecnicos_json)),
	CONSTRAINT "ck_arquivos_midia_criado_em_7" CHECK(criado_em IS NULL OR typeof(criado_em) = 'integer')
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_arquivos_midia_chave_armazenamento` ON `arquivos_midia` (`chave_armazenamento`);--> statement-breakpoint
CREATE INDEX `ix_arquivos_midia_hash` ON `arquivos_midia` (`hash_sha256`);--> statement-breakpoint
CREATE TABLE `versoes_perfil_fala` (
	`id_versao_perfil_fala` text PRIMARY KEY NOT NULL,
	`id_perfil_fala` text NOT NULL,
	`numero_versao` integer NOT NULL,
	`configuracao_pipeline_json` text NOT NULL,
	`nome_voz` text NOT NULL,
	`genero_voz` text NOT NULL,
	`texto_amostra` text NOT NULL,
	`habilitada_para_novas_tentativas` integer DEFAULT false NOT NULL,
	`criado_em` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`id_perfil_fala`) REFERENCES `perfis_fala`(`id_perfil_fala`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "ck_versoes_perfil_fala_numero_versao_1" CHECK(numero_versao IS NULL OR typeof(numero_versao) = 'integer'),
	CONSTRAINT "ck_versoes_perfil_fala_numero_versao_2" CHECK(numero_versao > 0),
	CONSTRAINT "ck_versoes_perfil_fala_configuracao_pipeline_json_3" CHECK(json_valid(configuracao_pipeline_json)),
	CONSTRAINT "ck_versoes_perfil_fala_nome_voz_4" CHECK(trim(nome_voz) <> ''),
	CONSTRAINT "ck_versoes_perfil_fala_genero_voz_5" CHECK(genero_voz IN ('male', 'female', 'neutral')),
	CONSTRAINT "ck_versoes_perfil_fala_texto_amostra_6" CHECK(trim(texto_amostra) <> ''),
	CONSTRAINT "ck_versoes_perfil_fala_habilitada_para_novas_tentativas_7" CHECK(habilitada_para_novas_tentativas IS NULL OR typeof(habilitada_para_novas_tentativas) = 'integer'),
	CONSTRAINT "ck_versoes_perfil_fala_habilitada_para_novas_tentativas_8" CHECK(habilitada_para_novas_tentativas IN (0, 1)),
	CONSTRAINT "ck_versoes_perfil_fala_criado_em_9" CHECK(criado_em IS NULL OR typeof(criado_em) = 'integer')
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_versoes_perfil_fala_vigente` ON `versoes_perfil_fala` (`id_perfil_fala`) WHERE habilitada_para_novas_tentativas = 1;--> statement-breakpoint
CREATE UNIQUE INDEX `uq_versoes_perfil_fala_id_perfil_fala_numero_versao` ON `versoes_perfil_fala` (`id_perfil_fala`,`numero_versao`);--> statement-breakpoint
CREATE TABLE `perfis_fala` (
	`id_perfil_fala` text PRIMARY KEY NOT NULL,
	`nome` text NOT NULL,
	`habilitado_para_autoria` integer DEFAULT true NOT NULL,
	`criado_em` integer DEFAULT (unixepoch()) NOT NULL,
	`atualizado_em` integer DEFAULT (unixepoch()) NOT NULL,
	CONSTRAINT "ck_perfis_fala_nome_1" CHECK(trim(nome) <> ''),
	CONSTRAINT "ck_perfis_fala_habilitado_para_autoria_2" CHECK(habilitado_para_autoria IS NULL OR typeof(habilitado_para_autoria) = 'integer'),
	CONSTRAINT "ck_perfis_fala_habilitado_para_autoria_3" CHECK(habilitado_para_autoria IN (0, 1)),
	CONSTRAINT "ck_perfis_fala_criado_em_4" CHECK(criado_em IS NULL OR typeof(criado_em) = 'integer'),
	CONSTRAINT "ck_perfis_fala_atualizado_em_5" CHECK(atualizado_em IS NULL OR typeof(atualizado_em) = 'integer'),
	CONSTRAINT "ck_perfis_fala_atualizado_em_6" CHECK(atualizado_em >= criado_em)
);
--> statement-breakpoint
CREATE TABLE `atividades_sala` (
	`id_atividade_sala` text PRIMARY KEY NOT NULL,
	`id_sala` text NOT NULL,
	`titulo` text NOT NULL,
	`tipo_atividade` text NOT NULL,
	`enunciado` text NOT NULL,
	`posicao` integer NOT NULL,
	`obrigatoria` integer DEFAULT true NOT NULL,
	`criado_em` integer DEFAULT (unixepoch()) NOT NULL,
	`atualizado_em` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`id_sala`) REFERENCES `salas`(`id_sala`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "ck_atividades_sala_titulo_1" CHECK(trim(titulo) <> ''),
	CONSTRAINT "ck_atividades_sala_tipo_atividade_2" CHECK(tipo_atividade IN ('free_text', 'single_choice')),
	CONSTRAINT "ck_atividades_sala_enunciado_3" CHECK(trim(enunciado) <> ''),
	CONSTRAINT "ck_atividades_sala_posicao_4" CHECK(posicao IS NULL OR typeof(posicao) = 'integer'),
	CONSTRAINT "ck_atividades_sala_posicao_5" CHECK(posicao >= 0),
	CONSTRAINT "ck_atividades_sala_obrigatoria_6" CHECK(obrigatoria IS NULL OR typeof(obrigatoria) = 'integer'),
	CONSTRAINT "ck_atividades_sala_obrigatoria_7" CHECK(obrigatoria IN (0, 1)),
	CONSTRAINT "ck_atividades_sala_criado_em_8" CHECK(criado_em IS NULL OR typeof(criado_em) = 'integer'),
	CONSTRAINT "ck_atividades_sala_atualizado_em_9" CHECK(atualizado_em IS NULL OR typeof(atualizado_em) = 'integer'),
	CONSTRAINT "ck_atividades_sala_atualizado_em_10" CHECK(atualizado_em >= criado_em)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_atividades_sala_id_sala_posicao` ON `atividades_sala` (`id_sala`,`posicao`);--> statement-breakpoint
CREATE TABLE `regras_atividade_escolha` (
	`id_atividade_sala` text PRIMARY KEY NOT NULL,
	`id_opcao_correta` text NOT NULL,
	`feedback_acerto` text,
	`feedback_erro` text,
	FOREIGN KEY (`id_atividade_sala`) REFERENCES `atividades_sala`(`id_atividade_sala`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`id_atividade_sala`,`id_opcao_correta`) REFERENCES `opcoes_atividade`(`id_atividade_sala`,`id_opcao`) ON UPDATE no action ON DELETE no action DEFERRABLE INITIALLY DEFERRED
);
--> statement-breakpoint
CREATE TABLE `opcoes_atividade` (
	`id_atividade_sala` text NOT NULL,
	`id_opcao` text NOT NULL,
	`rotulo` text NOT NULL,
	`posicao` integer NOT NULL,
	PRIMARY KEY(`id_atividade_sala`, `id_opcao`),
	FOREIGN KEY (`id_atividade_sala`) REFERENCES `atividades_sala`(`id_atividade_sala`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "ck_opcoes_atividade_id_opcao_1" CHECK(trim(id_opcao) <> ''),
	CONSTRAINT "ck_opcoes_atividade_rotulo_2" CHECK(trim(rotulo) <> ''),
	CONSTRAINT "ck_opcoes_atividade_posicao_3" CHECK(posicao IS NULL OR typeof(posicao) = 'integer'),
	CONSTRAINT "ck_opcoes_atividade_posicao_4" CHECK(posicao >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_opcoes_atividade_id_atividade_sala_posicao` ON `opcoes_atividade` (`id_atividade_sala`,`posicao`);--> statement-breakpoint
CREATE TABLE `prorrogacoes_prazo_sala` (
	`id_prorrogacao_prazo_sala` text PRIMARY KEY NOT NULL,
	`id_sala` text NOT NULL,
	`versao_ciclo_vida_sala` integer NOT NULL,
	`prazo_anterior_em` integer NOT NULL,
	`novo_prazo_em` integer NOT NULL,
	FOREIGN KEY (`id_sala`) REFERENCES `salas`(`id_sala`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`id_sala`,`versao_ciclo_vida_sala`) REFERENCES `eventos_ciclo_vida_sala`(`id_sala`,`versao_ciclo_vida`) ON UPDATE no action ON DELETE no action DEFERRABLE INITIALLY DEFERRED,
	CONSTRAINT "ck_prorrogacoes_prazo_sala_versao_ciclo_vida_sala_1" CHECK(versao_ciclo_vida_sala IS NULL OR typeof(versao_ciclo_vida_sala) = 'integer'),
	CONSTRAINT "ck_prorrogacoes_prazo_sala_prazo_anterior_em_2" CHECK(prazo_anterior_em IS NULL OR typeof(prazo_anterior_em) = 'integer'),
	CONSTRAINT "ck_prorrogacoes_prazo_sala_novo_prazo_em_3" CHECK(novo_prazo_em IS NULL OR typeof(novo_prazo_em) = 'integer'),
	CONSTRAINT "ck_prorrogacoes_prazo_sala_registro_4" CHECK(novo_prazo_em > prazo_anterior_em)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_prorrogacoes_prazo_sala_id_sala_versao_ciclo_vida_sala` ON `prorrogacoes_prazo_sala` (`id_sala`,`versao_ciclo_vida_sala`);--> statement-breakpoint
CREATE TABLE `configuracoes_experiencia_sala` (
	`id_sala` text PRIMARY KEY NOT NULL,
	`id_versao_avatar` text NOT NULL,
	`id_versao_fundo_cena` text NOT NULL,
	`id_versao_perfil_fala` text NOT NULL,
	`voz_habilitada` integer DEFAULT true NOT NULL,
	`feedback_automatico_visivel` integer DEFAULT false NOT NULL,
	`criado_em` integer DEFAULT (unixepoch()) NOT NULL,
	`atualizado_em` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`id_sala`) REFERENCES `salas`(`id_sala`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`id_versao_avatar`) REFERENCES `versoes_avatar`(`id_versao_avatar`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`id_versao_fundo_cena`) REFERENCES `versoes_fundo_cena`(`id_versao_fundo_cena`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`id_versao_perfil_fala`) REFERENCES `versoes_perfil_fala`(`id_versao_perfil_fala`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "ck_configuracoes_experiencia_sala_voz_habilitada_1" CHECK(voz_habilitada IS NULL OR typeof(voz_habilitada) = 'integer'),
	CONSTRAINT "ck_configuracoes_experiencia_sala_voz_habilitada_2" CHECK(voz_habilitada IN (0, 1)),
	CONSTRAINT "ck_configuracoes_experiencia_sala_feedback_automatico_visivel_3" CHECK(feedback_automatico_visivel IS NULL OR typeof(feedback_automatico_visivel) = 'integer'),
	CONSTRAINT "ck_configuracoes_experiencia_sala_feedback_automatico_visivel_4" CHECK(feedback_automatico_visivel IN (0, 1)),
	CONSTRAINT "ck_configuracoes_experiencia_sala_criado_em_5" CHECK(criado_em IS NULL OR typeof(criado_em) = 'integer'),
	CONSTRAINT "ck_configuracoes_experiencia_sala_atualizado_em_6" CHECK(atualizado_em IS NULL OR typeof(atualizado_em) = 'integer'),
	CONSTRAINT "ck_configuracoes_experiencia_sala_atualizado_em_7" CHECK(atualizado_em >= criado_em)
);
--> statement-breakpoint
CREATE INDEX `ix_configuracoes_experiencia_sala_avatar` ON `configuracoes_experiencia_sala` (`id_versao_avatar`);--> statement-breakpoint
CREATE INDEX `ix_configuracoes_experiencia_sala_fundo` ON `configuracoes_experiencia_sala` (`id_versao_fundo_cena`);--> statement-breakpoint
CREATE INDEX `ix_configuracoes_experiencia_sala_perfil_fala` ON `configuracoes_experiencia_sala` (`id_versao_perfil_fala`);--> statement-breakpoint
CREATE TABLE `eventos_ciclo_vida_sala` (
	`id_evento_ciclo_vida_sala` text PRIMARY KEY NOT NULL,
	`id_sala` text NOT NULL,
	`id_usuario_autor` text NOT NULL,
	`tipo_evento` text NOT NULL,
	`versao_ciclo_vida` integer NOT NULL,
	`ocorrido_em` integer NOT NULL,
	FOREIGN KEY (`id_sala`) REFERENCES `salas`(`id_sala`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`id_usuario_autor`) REFERENCES `usuarios`(`id_usuario`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "ck_eventos_ciclo_vida_sala_tipo_evento_1" CHECK(tipo_evento IN ('room_published', 'room_due_date_extended', 'room_archived')),
	CONSTRAINT "ck_eventos_ciclo_vida_sala_versao_ciclo_vida_2" CHECK(versao_ciclo_vida IS NULL OR typeof(versao_ciclo_vida) = 'integer'),
	CONSTRAINT "ck_eventos_ciclo_vida_sala_versao_ciclo_vida_3" CHECK(versao_ciclo_vida > 0),
	CONSTRAINT "ck_eventos_ciclo_vida_sala_ocorrido_em_4" CHECK(ocorrido_em IS NULL OR typeof(ocorrido_em) = 'integer')
);
--> statement-breakpoint
CREATE INDEX `ix_eventos_ciclo_vida_sala_autor` ON `eventos_ciclo_vida_sala` (`id_usuario_autor`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_eventos_ciclo_vida_sala_id_sala_versao_ciclo_vida` ON `eventos_ciclo_vida_sala` (`id_sala`,`versao_ciclo_vida`);--> statement-breakpoint
CREATE TABLE `partes_interessadas_sala` (
	`id_sala` text PRIMARY KEY NOT NULL,
	`nome` text NOT NULL,
	`descricao` text,
	`instrucao_sistema` text NOT NULL,
	`primeira_mensagem` text NOT NULL,
	`especificacao_autoria_json` text,
	`criado_em` integer DEFAULT (unixepoch()) NOT NULL,
	`atualizado_em` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`id_sala`) REFERENCES `salas`(`id_sala`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "ck_partes_interessadas_sala_nome_1" CHECK(trim(nome) <> ''),
	CONSTRAINT "ck_partes_interessadas_sala_instrucao_sistema_2" CHECK(trim(instrucao_sistema) <> ''),
	CONSTRAINT "ck_partes_interessadas_sala_primeira_mensagem_3" CHECK(trim(primeira_mensagem) <> ''),
	CONSTRAINT "ck_partes_interessadas_sala_especificacao_autoria_json_4" CHECK(especificacao_autoria_json IS NULL OR json_valid(especificacao_autoria_json)),
	CONSTRAINT "ck_partes_interessadas_sala_criado_em_5" CHECK(criado_em IS NULL OR typeof(criado_em) = 'integer'),
	CONSTRAINT "ck_partes_interessadas_sala_atualizado_em_6" CHECK(atualizado_em IS NULL OR typeof(atualizado_em) = 'integer'),
	CONSTRAINT "ck_partes_interessadas_sala_atualizado_em_7" CHECK(atualizado_em >= criado_em)
);
--> statement-breakpoint
CREATE TABLE `salas` (
	`id_sala` text PRIMARY KEY NOT NULL,
	`id_usuario_instrutor` text NOT NULL,
	`nome` text NOT NULL,
	`codigo_convite` text NOT NULL,
	`estado_ciclo_vida` text DEFAULT 'draft' NOT NULL,
	`prazo_entrega_em` integer,
	`fuso_horario_autoria` text,
	`duracao_conversa_segundos` integer,
	`publicada_em` integer,
	`arquivada_em` integer,
	`versao_ciclo_vida` integer DEFAULT 0 NOT NULL,
	`criado_em` integer DEFAULT (unixepoch()) NOT NULL,
	`atualizado_em` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`id_usuario_instrutor`) REFERENCES `usuarios`(`id_usuario`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "ck_salas_nome_1" CHECK(trim(nome) <> ''),
	CONSTRAINT "ck_salas_codigo_convite_2" CHECK(trim(codigo_convite) <> ''),
	CONSTRAINT "ck_salas_estado_ciclo_vida_3" CHECK(estado_ciclo_vida IN ('draft', 'published', 'archived')),
	CONSTRAINT "ck_salas_prazo_entrega_em_4" CHECK(prazo_entrega_em IS NULL OR typeof(prazo_entrega_em) = 'integer'),
	CONSTRAINT "ck_salas_fuso_horario_autoria_5" CHECK(fuso_horario_autoria IS NULL OR trim(fuso_horario_autoria) <> ''),
	CONSTRAINT "ck_salas_duracao_conversa_segundos_6" CHECK(duracao_conversa_segundos IS NULL OR typeof(duracao_conversa_segundos) = 'integer'),
	CONSTRAINT "ck_salas_duracao_conversa_segundos_7" CHECK(duracao_conversa_segundos IS NULL OR duracao_conversa_segundos > 0),
	CONSTRAINT "ck_salas_publicada_em_8" CHECK(publicada_em IS NULL OR typeof(publicada_em) = 'integer'),
	CONSTRAINT "ck_salas_arquivada_em_9" CHECK(arquivada_em IS NULL OR typeof(arquivada_em) = 'integer'),
	CONSTRAINT "ck_salas_versao_ciclo_vida_10" CHECK(versao_ciclo_vida IS NULL OR typeof(versao_ciclo_vida) = 'integer'),
	CONSTRAINT "ck_salas_versao_ciclo_vida_11" CHECK(versao_ciclo_vida >= 0),
	CONSTRAINT "ck_salas_criado_em_12" CHECK(criado_em IS NULL OR typeof(criado_em) = 'integer'),
	CONSTRAINT "ck_salas_atualizado_em_13" CHECK(atualizado_em IS NULL OR typeof(atualizado_em) = 'integer'),
	CONSTRAINT "ck_salas_atualizado_em_14" CHECK(atualizado_em >= criado_em),
	CONSTRAINT "ck_salas_registro_15" CHECK(
    (estado_ciclo_vida = 'draft' AND publicada_em IS NULL AND arquivada_em IS NULL)
    OR (estado_ciclo_vida = 'published' AND publicada_em IS NOT NULL AND arquivada_em IS NULL)
    OR (estado_ciclo_vida = 'archived' AND publicada_em IS NOT NULL AND arquivada_em IS NOT NULL)
  ),
	CONSTRAINT "ck_salas_registro_16" CHECK(estado_ciclo_vida = 'draft' OR (prazo_entrega_em IS NOT NULL AND fuso_horario_autoria IS NOT NULL AND duracao_conversa_segundos IS NOT NULL)),
	CONSTRAINT "ck_salas_registro_17" CHECK(publicada_em IS NULL OR (publicada_em >= criado_em AND prazo_entrega_em > publicada_em)),
	CONSTRAINT "ck_salas_registro_18" CHECK(arquivada_em IS NULL OR arquivada_em >= publicada_em)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_salas_codigo_convite` ON `salas` (`codigo_convite`);--> statement-breakpoint
CREATE INDEX `ix_salas_instrutor` ON `salas` (`id_usuario_instrutor`);--> statement-breakpoint
CREATE TABLE `eventos_ciclo_vida_ensaio` (
	`id_evento_ciclo_vida_ensaio` text PRIMARY KEY NOT NULL,
	`id_ensaio` text NOT NULL,
	`tipo_evento` text NOT NULL,
	`versao_ciclo_vida` integer NOT NULL,
	`ocorrido_em` integer NOT NULL,
	FOREIGN KEY (`id_ensaio`) REFERENCES `ensaios`(`id_ensaio`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "ck_eventos_ciclo_vida_ensaio_tipo_evento_1" CHECK(tipo_evento IN ('rehearsal_ready', 'rehearsal_started', 'rehearsal_conversation_ended', 'rehearsal_completed', 'rehearsal_expired', 'rehearsal_archived')),
	CONSTRAINT "ck_eventos_ciclo_vida_ensaio_versao_ciclo_vida_2" CHECK(versao_ciclo_vida IS NULL OR typeof(versao_ciclo_vida) = 'integer'),
	CONSTRAINT "ck_eventos_ciclo_vida_ensaio_versao_ciclo_vida_3" CHECK(versao_ciclo_vida > 0),
	CONSTRAINT "ck_eventos_ciclo_vida_ensaio_ocorrido_em_4" CHECK(ocorrido_em IS NULL OR typeof(ocorrido_em) = 'integer')
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_eventos_ciclo_vida_ensaio_id_ensaio_versao_ciclo_vida` ON `eventos_ciclo_vida_ensaio` (`id_ensaio`,`versao_ciclo_vida`);--> statement-breakpoint
CREATE TABLE `revisoes_ensaio` (
	`id_ensaio` text PRIMARY KEY NOT NULL,
	`id_usuario_revisor` text NOT NULL,
	`pontos_fortes` text,
	`pontos_melhoria` text,
	`revisada_em` integer NOT NULL,
	FOREIGN KEY (`id_ensaio`) REFERENCES `ensaios`(`id_ensaio`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`id_usuario_revisor`) REFERENCES `usuarios`(`id_usuario`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "ck_revisoes_ensaio_revisada_em_1" CHECK(revisada_em IS NULL OR typeof(revisada_em) = 'integer')
);
--> statement-breakpoint
CREATE INDEX `ix_revisoes_ensaio_revisor` ON `revisoes_ensaio` (`id_usuario_revisor`);--> statement-breakpoint
CREATE TABLE `ensaios` (
	`id_ensaio` text PRIMARY KEY NOT NULL,
	`id_sala` text NOT NULL,
	`id_usuario_estudante` text NOT NULL,
	`estado_ciclo_vida` text DEFAULT 'ready' NOT NULL,
	`preparado_em` integer DEFAULT (unixepoch()) NOT NULL,
	`iniciado_em` integer,
	`conversa_encerrada_em` integer,
	`concluido_em` integer,
	`expirado_em` integer,
	`arquivado_em` integer,
	`modo_interacao_inicial` text,
	`versao_ciclo_vida` integer DEFAULT 1 NOT NULL,
	`criado_em` integer DEFAULT (unixepoch()) NOT NULL,
	`atualizado_em` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`id_sala`) REFERENCES `salas`(`id_sala`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`id_usuario_estudante`) REFERENCES `usuarios`(`id_usuario`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "ck_ensaios_estado_ciclo_vida_1" CHECK(estado_ciclo_vida IN ('ready', 'conversing', 'completing', 'completed', 'expired', 'archived')),
	CONSTRAINT "ck_ensaios_preparado_em_2" CHECK(preparado_em IS NULL OR typeof(preparado_em) = 'integer'),
	CONSTRAINT "ck_ensaios_iniciado_em_3" CHECK(iniciado_em IS NULL OR typeof(iniciado_em) = 'integer'),
	CONSTRAINT "ck_ensaios_conversa_encerrada_em_4" CHECK(conversa_encerrada_em IS NULL OR typeof(conversa_encerrada_em) = 'integer'),
	CONSTRAINT "ck_ensaios_concluido_em_5" CHECK(concluido_em IS NULL OR typeof(concluido_em) = 'integer'),
	CONSTRAINT "ck_ensaios_expirado_em_6" CHECK(expirado_em IS NULL OR typeof(expirado_em) = 'integer'),
	CONSTRAINT "ck_ensaios_arquivado_em_7" CHECK(arquivado_em IS NULL OR typeof(arquivado_em) = 'integer'),
	CONSTRAINT "ck_ensaios_modo_interacao_inicial_8" CHECK(modo_interacao_inicial IN ('text', 'voice')),
	CONSTRAINT "ck_ensaios_versao_ciclo_vida_9" CHECK(versao_ciclo_vida IS NULL OR typeof(versao_ciclo_vida) = 'integer'),
	CONSTRAINT "ck_ensaios_versao_ciclo_vida_10" CHECK(versao_ciclo_vida > 0),
	CONSTRAINT "ck_ensaios_criado_em_11" CHECK(criado_em IS NULL OR typeof(criado_em) = 'integer'),
	CONSTRAINT "ck_ensaios_atualizado_em_12" CHECK(atualizado_em IS NULL OR typeof(atualizado_em) = 'integer'),
	CONSTRAINT "ck_ensaios_atualizado_em_13" CHECK(atualizado_em >= criado_em),
	CONSTRAINT "ck_ensaios_registro_14" CHECK((iniciado_em IS NULL AND modo_interacao_inicial IS NULL) OR (iniciado_em IS NOT NULL AND modo_interacao_inicial IS NOT NULL)),
	CONSTRAINT "ck_ensaios_registro_15" CHECK(iniciado_em IS NULL OR iniciado_em >= preparado_em),
	CONSTRAINT "ck_ensaios_registro_16" CHECK(conversa_encerrada_em IS NULL OR (iniciado_em IS NOT NULL AND conversa_encerrada_em >= iniciado_em)),
	CONSTRAINT "ck_ensaios_registro_17" CHECK(concluido_em IS NULL OR (iniciado_em IS NOT NULL AND concluido_em >= iniciado_em)),
	CONSTRAINT "ck_ensaios_registro_18" CHECK(concluido_em IS NULL OR (conversa_encerrada_em IS NOT NULL AND concluido_em >= conversa_encerrada_em)),
	CONSTRAINT "ck_ensaios_registro_19" CHECK(expirado_em IS NULL OR expirado_em >= preparado_em),
	CONSTRAINT "ck_ensaios_registro_20" CHECK(arquivado_em IS NULL OR arquivado_em >= preparado_em),
	CONSTRAINT "ck_ensaios_registro_21" CHECK(
    (estado_ciclo_vida = 'ready' AND iniciado_em IS NULL AND conversa_encerrada_em IS NULL AND concluido_em IS NULL AND expirado_em IS NULL AND arquivado_em IS NULL)
    OR (estado_ciclo_vida = 'conversing' AND iniciado_em IS NOT NULL AND conversa_encerrada_em IS NULL AND concluido_em IS NULL AND expirado_em IS NULL AND arquivado_em IS NULL)
    OR (estado_ciclo_vida = 'completing' AND iniciado_em IS NOT NULL AND conversa_encerrada_em IS NOT NULL AND concluido_em IS NULL AND expirado_em IS NULL AND arquivado_em IS NULL)
    OR (estado_ciclo_vida = 'completed' AND iniciado_em IS NOT NULL AND conversa_encerrada_em IS NOT NULL AND concluido_em IS NOT NULL AND expirado_em IS NULL AND arquivado_em IS NULL)
    OR (estado_ciclo_vida = 'expired' AND expirado_em IS NOT NULL AND concluido_em IS NULL AND arquivado_em IS NULL)
    OR (estado_ciclo_vida = 'archived' AND arquivado_em IS NOT NULL AND concluido_em IS NULL AND expirado_em IS NULL)
  )
);
--> statement-breakpoint
CREATE INDEX `ix_ensaios_estudante` ON `ensaios` (`id_usuario_estudante`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_ensaios_id_sala_id_usuario_estudante` ON `ensaios` (`id_sala`,`id_usuario_estudante`);--> statement-breakpoint
CREATE TABLE `falhas_tentativa_voz` (
	`id_tentativa_voz` text PRIMARY KEY NOT NULL,
	`etapa_falha` text NOT NULL,
	`codigo_falha` text NOT NULL,
	`saida_iniciada` integer NOT NULL,
	`id_correlacao` text NOT NULL,
	`ocorrida_em` integer NOT NULL,
	FOREIGN KEY (`id_tentativa_voz`) REFERENCES `tentativas_voz`(`id_tentativa_voz`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "ck_falhas_tentativa_voz_etapa_falha_1" CHECK(etapa_falha IN ('startup', 'speech_to_text', 'language_model', 'text_to_speech', 'interruption_detection', 'transcript_persistence')),
	CONSTRAINT "ck_falhas_tentativa_voz_codigo_falha_2" CHECK(codigo_falha IN ('LIVE_AGENT_PROVIDER_CREDITS_EXHAUSTED', 'LIVE_AGENT_PROVIDER_CONFIGURATION_INVALID', 'LIVE_AGENT_PROVIDER_UNAVAILABLE', 'LIVE_AGENT_STARTUP_FAILED', 'LIVE_AGENT_TRANSCRIPT_PERSISTENCE_FAILED')),
	CONSTRAINT "ck_falhas_tentativa_voz_saida_iniciada_3" CHECK(saida_iniciada IS NULL OR typeof(saida_iniciada) = 'integer'),
	CONSTRAINT "ck_falhas_tentativa_voz_saida_iniciada_4" CHECK(saida_iniciada IN (0, 1)),
	CONSTRAINT "ck_falhas_tentativa_voz_id_correlacao_5" CHECK(trim(id_correlacao) <> ''),
	CONSTRAINT "ck_falhas_tentativa_voz_ocorrida_em_6" CHECK(ocorrida_em IS NULL OR typeof(ocorrida_em) = 'integer')
);
--> statement-breakpoint
CREATE TABLE `tentativas_voz` (
	`id_tentativa_voz` text PRIMARY KEY NOT NULL,
	`id_ensaio` text NOT NULL,
	`numero_geracao` integer NOT NULL,
	`hash_token` text NOT NULL,
	`nome_sala_livekit` text NOT NULL,
	`id_despacho_livekit` text,
	`estado_tentativa` text DEFAULT 'provisioning' NOT NULL,
	`token_expira_em` integer NOT NULL,
	`token_revogado_em` integer,
	`encerrada_em` integer,
	`pacotes_execucao_json` text,
	`criado_em` integer NOT NULL,
	`atualizado_em` integer NOT NULL,
	FOREIGN KEY (`id_ensaio`) REFERENCES `ensaios`(`id_ensaio`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "ck_tentativas_voz_numero_geracao_1" CHECK(numero_geracao IS NULL OR typeof(numero_geracao) = 'integer'),
	CONSTRAINT "ck_tentativas_voz_numero_geracao_2" CHECK(numero_geracao > 0),
	CONSTRAINT "ck_tentativas_voz_hash_token_3" CHECK(length(hash_token) = 64 AND hash_token NOT GLOB '*[^0-9a-f]*'),
	CONSTRAINT "ck_tentativas_voz_nome_sala_livekit_4" CHECK(trim(nome_sala_livekit) <> ''),
	CONSTRAINT "ck_tentativas_voz_estado_tentativa_5" CHECK(estado_tentativa IN ('provisioning', 'active', 'ending', 'ended')),
	CONSTRAINT "ck_tentativas_voz_token_expira_em_6" CHECK(token_expira_em IS NULL OR typeof(token_expira_em) = 'integer'),
	CONSTRAINT "ck_tentativas_voz_token_revogado_em_7" CHECK(token_revogado_em IS NULL OR typeof(token_revogado_em) = 'integer'),
	CONSTRAINT "ck_tentativas_voz_encerrada_em_8" CHECK(encerrada_em IS NULL OR typeof(encerrada_em) = 'integer'),
	CONSTRAINT "ck_tentativas_voz_pacotes_execucao_json_9" CHECK(pacotes_execucao_json IS NULL OR json_valid(pacotes_execucao_json)),
	CONSTRAINT "ck_tentativas_voz_criado_em_10" CHECK(criado_em IS NULL OR typeof(criado_em) = 'integer'),
	CONSTRAINT "ck_tentativas_voz_atualizado_em_11" CHECK(atualizado_em IS NULL OR typeof(atualizado_em) = 'integer'),
	CONSTRAINT "ck_tentativas_voz_atualizado_em_12" CHECK(atualizado_em >= criado_em),
	CONSTRAINT "ck_tentativas_voz_registro_13" CHECK(token_expira_em > criado_em),
	CONSTRAINT "ck_tentativas_voz_registro_14" CHECK(token_revogado_em IS NULL OR token_revogado_em >= criado_em),
	CONSTRAINT "ck_tentativas_voz_registro_15" CHECK(encerrada_em IS NULL OR encerrada_em >= criado_em),
	CONSTRAINT "ck_tentativas_voz_registro_16" CHECK((estado_tentativa = 'ended' AND encerrada_em IS NOT NULL) OR (estado_tentativa <> 'ended' AND encerrada_em IS NULL)),
	CONSTRAINT "ck_tentativas_voz_registro_17" CHECK((estado_tentativa IN ('provisioning', 'active') AND token_revogado_em IS NULL) OR (estado_tentativa IN ('ending', 'ended') AND token_revogado_em IS NOT NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_tentativas_voz_hash_token` ON `tentativas_voz` (`hash_token`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_tentativas_voz_nome_sala_livekit` ON `tentativas_voz` (`nome_sala_livekit`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_tentativas_voz_atual_ensaio` ON `tentativas_voz` (`id_ensaio`) WHERE encerrada_em IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `uq_tentativas_voz_id_ensaio_numero_geracao` ON `tentativas_voz` (`id_ensaio`,`numero_geracao`);--> statement-breakpoint
CREATE TABLE `avaliacoes_resposta` (
	`id_resposta_atividade` text PRIMARY KEY NOT NULL,
	`versao_resposta_avaliada` integer NOT NULL,
	`origem_avaliacao` text NOT NULL,
	`julgamento` text NOT NULL,
	`mensagem_feedback` text,
	`id_usuario_avaliador` text,
	`avaliada_em` integer NOT NULL,
	FOREIGN KEY (`id_resposta_atividade`) REFERENCES `respostas_atividade`(`id_resposta_atividade`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`id_usuario_avaliador`) REFERENCES `usuarios`(`id_usuario`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`id_resposta_atividade`,`versao_resposta_avaliada`) REFERENCES `respostas_atividade`(`id_resposta_atividade`,`versao_resposta`) ON UPDATE no action ON DELETE no action DEFERRABLE INITIALLY DEFERRED,
	CONSTRAINT "ck_avaliacoes_resposta_versao_resposta_avaliada_1" CHECK(versao_resposta_avaliada IS NULL OR typeof(versao_resposta_avaliada) = 'integer'),
	CONSTRAINT "ck_avaliacoes_resposta_versao_resposta_avaliada_2" CHECK(versao_resposta_avaliada > 0),
	CONSTRAINT "ck_avaliacoes_resposta_origem_avaliacao_3" CHECK(origem_avaliacao IN ('auto', 'instructor')),
	CONSTRAINT "ck_avaliacoes_resposta_julgamento_4" CHECK(julgamento IN ('correct', 'partial', 'incorrect')),
	CONSTRAINT "ck_avaliacoes_resposta_mensagem_feedback_5" CHECK(mensagem_feedback IS NULL OR trim(mensagem_feedback) <> ''),
	CONSTRAINT "ck_avaliacoes_resposta_avaliada_em_6" CHECK(avaliada_em IS NULL OR typeof(avaliada_em) = 'integer'),
	CONSTRAINT "ck_avaliacoes_resposta_registro_7" CHECK((origem_avaliacao = 'auto' AND id_usuario_avaliador IS NULL) OR (origem_avaliacao = 'instructor' AND id_usuario_avaliador IS NOT NULL)),
	CONSTRAINT "ck_avaliacoes_resposta_registro_8" CHECK(origem_avaliacao <> 'auto' OR julgamento IN ('correct', 'incorrect'))
);
--> statement-breakpoint
CREATE INDEX `ix_avaliacoes_resposta_avaliador` ON `avaliacoes_resposta` (`id_usuario_avaliador`);--> statement-breakpoint
CREATE TABLE `respostas_atividade` (
	`id_resposta_atividade` text PRIMARY KEY NOT NULL,
	`id_ensaio` text NOT NULL,
	`id_atividade_sala` text NOT NULL,
	`texto_resposta` text,
	`id_opcao_selecionada` text,
	`versao_resposta` integer DEFAULT 1 NOT NULL,
	`salva_em` integer NOT NULL,
	FOREIGN KEY (`id_ensaio`) REFERENCES `ensaios`(`id_ensaio`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`id_atividade_sala`) REFERENCES `atividades_sala`(`id_atividade_sala`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`id_atividade_sala`,`id_opcao_selecionada`) REFERENCES `opcoes_atividade`(`id_atividade_sala`,`id_opcao`) ON UPDATE no action ON DELETE no action DEFERRABLE INITIALLY DEFERRED,
	CONSTRAINT "ck_respostas_atividade_versao_resposta_1" CHECK(versao_resposta IS NULL OR typeof(versao_resposta) = 'integer'),
	CONSTRAINT "ck_respostas_atividade_versao_resposta_2" CHECK(versao_resposta > 0),
	CONSTRAINT "ck_respostas_atividade_salva_em_3" CHECK(salva_em IS NULL OR typeof(salva_em) = 'integer'),
	CONSTRAINT "ck_respostas_atividade_registro_4" CHECK(
    (texto_resposta IS NOT NULL AND trim(texto_resposta) <> '' AND id_opcao_selecionada IS NULL)
    OR (texto_resposta IS NULL AND id_opcao_selecionada IS NOT NULL AND trim(id_opcao_selecionada) <> '')
  )
);
--> statement-breakpoint
CREATE INDEX `ix_respostas_atividade_atividade` ON `respostas_atividade` (`id_atividade_sala`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_respostas_atividade_id_ensaio_id_atividade_sala` ON `respostas_atividade` (`id_ensaio`,`id_atividade_sala`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_respostas_atividade_id_resposta_atividade_versao_resposta` ON `respostas_atividade` (`id_resposta_atividade`,`versao_resposta`);--> statement-breakpoint
CREATE TABLE `mensagens_ensaio` (
	`id_mensagem_ensaio` text PRIMARY KEY NOT NULL,
	`id_ensaio` text NOT NULL,
	`sequencia` integer NOT NULL,
	`papel_emissor` text NOT NULL,
	`finalidade_mensagem` text DEFAULT 'turn' NOT NULL,
	`modalidade` text NOT NULL,
	`origem_registro` text NOT NULL,
	`procedencia_evidencia` text DEFAULT 'server_attested' NOT NULL,
	`conteudo` text NOT NULL,
	`id_mensagem_cliente` text,
	`id_tentativa_voz` text,
	`id_evento_agente` text,
	`criado_em` integer NOT NULL,
	FOREIGN KEY (`id_ensaio`) REFERENCES `ensaios`(`id_ensaio`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`id_tentativa_voz`) REFERENCES `tentativas_voz`(`id_tentativa_voz`) ON UPDATE no action ON DELETE no action DEFERRABLE INITIALLY DEFERRED,
	CONSTRAINT "ck_mensagens_ensaio_sequencia_1" CHECK(sequencia IS NULL OR typeof(sequencia) = 'integer'),
	CONSTRAINT "ck_mensagens_ensaio_sequencia_2" CHECK(sequencia > 0),
	CONSTRAINT "ck_mensagens_ensaio_papel_emissor_3" CHECK(papel_emissor IN ('student', 'stakeholder', 'system')),
	CONSTRAINT "ck_mensagens_ensaio_finalidade_mensagem_4" CHECK(finalidade_mensagem IN ('opening', 'turn', 'system')),
	CONSTRAINT "ck_mensagens_ensaio_modalidade_5" CHECK(modalidade IN ('text', 'voice', 'none')),
	CONSTRAINT "ck_mensagens_ensaio_origem_registro_6" CHECK(origem_registro IN ('api', 'live_agent')),
	CONSTRAINT "ck_mensagens_ensaio_procedencia_evidencia_7" CHECK(procedencia_evidencia IN ('server_attested', 'client_reported')),
	CONSTRAINT "ck_mensagens_ensaio_conteudo_8" CHECK(trim(conteudo) <> ''),
	CONSTRAINT "ck_mensagens_ensaio_criado_em_9" CHECK(criado_em IS NULL OR typeof(criado_em) = 'integer'),
	CONSTRAINT "ck_mensagens_ensaio_registro_10" CHECK(id_mensagem_cliente IS NULL OR (papel_emissor = 'student' AND modalidade = 'text' AND trim(id_mensagem_cliente) <> '')),
	CONSTRAINT "ck_mensagens_ensaio_registro_11" CHECK((origem_registro = 'api' AND id_tentativa_voz IS NULL AND id_evento_agente IS NULL) OR (origem_registro = 'live_agent' AND id_tentativa_voz IS NOT NULL AND id_evento_agente IS NOT NULL AND trim(id_evento_agente) <> '')),
	CONSTRAINT "ck_mensagens_ensaio_registro_12" CHECK((papel_emissor = 'system' AND finalidade_mensagem = 'system' AND modalidade = 'none') OR (papel_emissor <> 'system' AND finalidade_mensagem <> 'system' AND modalidade <> 'none')),
	CONSTRAINT "ck_mensagens_ensaio_registro_13" CHECK(finalidade_mensagem <> 'opening' OR (papel_emissor = 'stakeholder' AND procedencia_evidencia = 'server_attested'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_mensagens_ensaio_abertura` ON `mensagens_ensaio` (`id_ensaio`) WHERE finalidade_mensagem = 'opening';--> statement-breakpoint
CREATE UNIQUE INDEX `uq_mensagens_ensaio_id_ensaio_sequencia` ON `mensagens_ensaio` (`id_ensaio`,`sequencia`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_mensagens_ensaio_id_ensaio_id_mensagem_cliente` ON `mensagens_ensaio` (`id_ensaio`,`id_mensagem_cliente`);--> statement-breakpoint
CREATE UNIQUE INDEX `uq_mensagens_ensaio_id_tentativa_voz_id_evento_agente` ON `mensagens_ensaio` (`id_tentativa_voz`,`id_evento_agente`);
--> statement-breakpoint
-- Rehearsal structural constraints
DROP TRIGGER IF EXISTS tr_salas_instrutor_insercao;
--> statement-breakpoint
CREATE TRIGGER tr_salas_instrutor_insercao
BEFORE INSERT ON salas
WHEN NOT EXISTS (SELECT 1 FROM usuarios u WHERE u.id_usuario = NEW.id_usuario_instrutor AND u.papel_usuario = 'instructor')
BEGIN
  SELECT RAISE(ABORT, 'SALA_INSTRUTOR_INVALIDO');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_salas_instrutor_atualizacao;
--> statement-breakpoint
CREATE TRIGGER tr_salas_instrutor_atualizacao
BEFORE UPDATE ON salas
WHEN NOT EXISTS (SELECT 1 FROM usuarios u WHERE u.id_usuario = NEW.id_usuario_instrutor AND u.papel_usuario = 'instructor')
BEGIN
  SELECT RAISE(ABORT, 'SALA_INSTRUTOR_INVALIDO');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_salas_criacao_rascunho;
--> statement-breakpoint
CREATE TRIGGER tr_salas_criacao_rascunho
BEFORE INSERT ON salas
WHEN NEW.estado_ciclo_vida <> 'draft' OR NEW.versao_ciclo_vida <> 0
BEGIN
  SELECT RAISE(ABORT, 'SALA_CRIACAO_INVALIDA');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_usuarios_papel_vinculado;
--> statement-breakpoint
CREATE TRIGGER tr_usuarios_papel_vinculado
BEFORE UPDATE ON usuarios
WHEN NEW.papel_usuario IS NOT OLD.papel_usuario AND ((NEW.papel_usuario <> 'instructor' AND EXISTS (SELECT 1 FROM salas s WHERE s.id_usuario_instrutor = OLD.id_usuario)) OR (NEW.papel_usuario <> 'student' AND EXISTS (SELECT 1 FROM ensaios e WHERE e.id_usuario_estudante = OLD.id_usuario)))
BEGIN
  SELECT RAISE(ABORT, 'USUARIO_PAPEL_VINCULADO');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_salas_identidade;
--> statement-breakpoint
CREATE TRIGGER tr_salas_identidade
BEFORE UPDATE ON salas
WHEN NEW.id_sala IS NOT OLD.id_sala OR NEW.id_usuario_instrutor IS NOT OLD.id_usuario_instrutor OR NEW.criado_em IS NOT OLD.criado_em
BEGIN
  SELECT RAISE(ABORT, 'SALA_IDENTIDADE_IMUTAVEL');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_salas_experiencia_publicada;
--> statement-breakpoint
CREATE TRIGGER tr_salas_experiencia_publicada
BEFORE UPDATE ON salas
WHEN OLD.estado_ciclo_vida <> 'draft' AND (NEW.nome IS NOT OLD.nome OR NEW.codigo_convite IS NOT OLD.codigo_convite OR NEW.fuso_horario_autoria IS NOT OLD.fuso_horario_autoria OR NEW.duracao_conversa_segundos IS NOT OLD.duracao_conversa_segundos OR NEW.publicada_em IS NOT OLD.publicada_em OR NEW.estado_ciclo_vida = 'draft' OR (OLD.estado_ciclo_vida = 'archived' AND NEW.estado_ciclo_vida <> 'archived'))
BEGIN
  SELECT RAISE(ABORT, 'SALA_EXPERIENCIA_IMUTAVEL');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_salas_prazo_publicado;
--> statement-breakpoint
CREATE TRIGGER tr_salas_prazo_publicado
BEFORE UPDATE ON salas
WHEN OLD.estado_ciclo_vida <> 'draft' AND NEW.prazo_entrega_em IS NOT OLD.prazo_entrega_em AND NOT (OLD.estado_ciclo_vida = 'published' AND NEW.estado_ciclo_vida = 'published' AND NEW.prazo_entrega_em > OLD.prazo_entrega_em)
BEGIN
  SELECT RAISE(ABORT, 'SALA_PRORROGACAO_INVALIDA');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_salas_exclusao_publicada;
--> statement-breakpoint
CREATE TRIGGER tr_salas_exclusao_publicada
BEFORE DELETE ON salas
WHEN OLD.estado_ciclo_vida = 'published'
BEGIN
  SELECT RAISE(ABORT, 'SALA_PUBLICADA_NAO_EXCLUIVEL');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_partes_interessadas_sala_insercao_rascunho;
--> statement-breakpoint
CREATE TRIGGER tr_partes_interessadas_sala_insercao_rascunho
BEFORE INSERT ON partes_interessadas_sala
WHEN EXISTS (SELECT 1 FROM salas s WHERE s.id_sala = NEW.id_sala AND s.estado_ciclo_vida <> 'draft')
BEGIN
  SELECT RAISE(ABORT, 'SALA_EXPERIENCIA_IMUTAVEL');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_partes_interessadas_sala_atualizacao_rascunho;
--> statement-breakpoint
CREATE TRIGGER tr_partes_interessadas_sala_atualizacao_rascunho
BEFORE UPDATE ON partes_interessadas_sala
WHEN EXISTS (SELECT 1 FROM salas s WHERE s.id_sala = OLD.id_sala AND s.estado_ciclo_vida <> 'draft') OR NEW.id_sala IS NOT OLD.id_sala
BEGIN
  SELECT RAISE(ABORT, 'SALA_EXPERIENCIA_IMUTAVEL');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_partes_interessadas_sala_exclusao_rascunho;
--> statement-breakpoint
CREATE TRIGGER tr_partes_interessadas_sala_exclusao_rascunho
BEFORE DELETE ON partes_interessadas_sala
WHEN EXISTS (SELECT 1 FROM salas s WHERE s.id_sala = OLD.id_sala AND s.estado_ciclo_vida <> 'draft')
BEGIN
  SELECT RAISE(ABORT, 'SALA_EXPERIENCIA_IMUTAVEL');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_configuracoes_experiencia_sala_insercao_rascunho;
--> statement-breakpoint
CREATE TRIGGER tr_configuracoes_experiencia_sala_insercao_rascunho
BEFORE INSERT ON configuracoes_experiencia_sala
WHEN EXISTS (SELECT 1 FROM salas s WHERE s.id_sala = NEW.id_sala AND s.estado_ciclo_vida <> 'draft')
BEGIN
  SELECT RAISE(ABORT, 'SALA_EXPERIENCIA_IMUTAVEL');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_configuracoes_experiencia_sala_atualizacao_rascunho;
--> statement-breakpoint
CREATE TRIGGER tr_configuracoes_experiencia_sala_atualizacao_rascunho
BEFORE UPDATE ON configuracoes_experiencia_sala
WHEN EXISTS (SELECT 1 FROM salas s WHERE s.id_sala = OLD.id_sala AND s.estado_ciclo_vida <> 'draft') OR NEW.id_sala IS NOT OLD.id_sala
BEGIN
  SELECT RAISE(ABORT, 'SALA_EXPERIENCIA_IMUTAVEL');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_configuracoes_experiencia_sala_exclusao_rascunho;
--> statement-breakpoint
CREATE TRIGGER tr_configuracoes_experiencia_sala_exclusao_rascunho
BEFORE DELETE ON configuracoes_experiencia_sala
WHEN EXISTS (SELECT 1 FROM salas s WHERE s.id_sala = OLD.id_sala AND s.estado_ciclo_vida <> 'draft')
BEGIN
  SELECT RAISE(ABORT, 'SALA_EXPERIENCIA_IMUTAVEL');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_atividades_sala_insercao_rascunho;
--> statement-breakpoint
CREATE TRIGGER tr_atividades_sala_insercao_rascunho
BEFORE INSERT ON atividades_sala
WHEN EXISTS (SELECT 1 FROM salas s WHERE s.id_sala = NEW.id_sala AND s.estado_ciclo_vida <> 'draft')
BEGIN
  SELECT RAISE(ABORT, 'SALA_EXPERIENCIA_IMUTAVEL');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_atividades_sala_atualizacao_rascunho;
--> statement-breakpoint
CREATE TRIGGER tr_atividades_sala_atualizacao_rascunho
BEFORE UPDATE ON atividades_sala
WHEN EXISTS (SELECT 1 FROM salas s WHERE s.id_sala = OLD.id_sala AND s.estado_ciclo_vida <> 'draft') OR NEW.id_sala IS NOT OLD.id_sala
BEGIN
  SELECT RAISE(ABORT, 'SALA_EXPERIENCIA_IMUTAVEL');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_atividades_sala_exclusao_rascunho;
--> statement-breakpoint
CREATE TRIGGER tr_atividades_sala_exclusao_rascunho
BEFORE DELETE ON atividades_sala
WHEN EXISTS (SELECT 1 FROM salas s WHERE s.id_sala = OLD.id_sala AND s.estado_ciclo_vida <> 'draft')
BEGIN
  SELECT RAISE(ABORT, 'SALA_EXPERIENCIA_IMUTAVEL');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_opcoes_atividade_insercao_rascunho;
--> statement-breakpoint
CREATE TRIGGER tr_opcoes_atividade_insercao_rascunho
BEFORE INSERT ON opcoes_atividade
WHEN EXISTS (SELECT 1 FROM atividades_sala a JOIN salas s ON s.id_sala = a.id_sala WHERE a.id_atividade_sala = NEW.id_atividade_sala AND s.estado_ciclo_vida <> 'draft')
BEGIN
  SELECT RAISE(ABORT, 'SALA_EXPERIENCIA_IMUTAVEL');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_opcoes_atividade_atualizacao_rascunho;
--> statement-breakpoint
CREATE TRIGGER tr_opcoes_atividade_atualizacao_rascunho
BEFORE UPDATE ON opcoes_atividade
WHEN EXISTS (SELECT 1 FROM atividades_sala a JOIN salas s ON s.id_sala = a.id_sala WHERE a.id_atividade_sala = OLD.id_atividade_sala AND s.estado_ciclo_vida <> 'draft') OR NEW.id_atividade_sala IS NOT OLD.id_atividade_sala
BEGIN
  SELECT RAISE(ABORT, 'SALA_EXPERIENCIA_IMUTAVEL');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_opcoes_atividade_exclusao_rascunho;
--> statement-breakpoint
CREATE TRIGGER tr_opcoes_atividade_exclusao_rascunho
BEFORE DELETE ON opcoes_atividade
WHEN EXISTS (SELECT 1 FROM atividades_sala a JOIN salas s ON s.id_sala = a.id_sala WHERE a.id_atividade_sala = OLD.id_atividade_sala AND s.estado_ciclo_vida <> 'draft')
BEGIN
  SELECT RAISE(ABORT, 'SALA_EXPERIENCIA_IMUTAVEL');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_opcoes_atividade_tipo_escolha_insercao;
--> statement-breakpoint
CREATE TRIGGER tr_opcoes_atividade_tipo_escolha_insercao
BEFORE INSERT ON opcoes_atividade
WHEN NOT EXISTS (SELECT 1 FROM atividades_sala a WHERE a.id_atividade_sala = NEW.id_atividade_sala AND a.tipo_atividade = 'single_choice')
BEGIN
  SELECT RAISE(ABORT, 'ATIVIDADE_TIPO_INCOMPATIVEL');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_opcoes_atividade_tipo_escolha_atualizacao;
--> statement-breakpoint
CREATE TRIGGER tr_opcoes_atividade_tipo_escolha_atualizacao
BEFORE UPDATE ON opcoes_atividade
WHEN NOT EXISTS (SELECT 1 FROM atividades_sala a WHERE a.id_atividade_sala = NEW.id_atividade_sala AND a.tipo_atividade = 'single_choice')
BEGIN
  SELECT RAISE(ABORT, 'ATIVIDADE_TIPO_INCOMPATIVEL');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_regras_atividade_escolha_insercao_rascunho;
--> statement-breakpoint
CREATE TRIGGER tr_regras_atividade_escolha_insercao_rascunho
BEFORE INSERT ON regras_atividade_escolha
WHEN EXISTS (SELECT 1 FROM atividades_sala a JOIN salas s ON s.id_sala = a.id_sala WHERE a.id_atividade_sala = NEW.id_atividade_sala AND s.estado_ciclo_vida <> 'draft')
BEGIN
  SELECT RAISE(ABORT, 'SALA_EXPERIENCIA_IMUTAVEL');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_regras_atividade_escolha_atualizacao_rascunho;
--> statement-breakpoint
CREATE TRIGGER tr_regras_atividade_escolha_atualizacao_rascunho
BEFORE UPDATE ON regras_atividade_escolha
WHEN EXISTS (SELECT 1 FROM atividades_sala a JOIN salas s ON s.id_sala = a.id_sala WHERE a.id_atividade_sala = OLD.id_atividade_sala AND s.estado_ciclo_vida <> 'draft') OR NEW.id_atividade_sala IS NOT OLD.id_atividade_sala
BEGIN
  SELECT RAISE(ABORT, 'SALA_EXPERIENCIA_IMUTAVEL');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_regras_atividade_escolha_exclusao_rascunho;
--> statement-breakpoint
CREATE TRIGGER tr_regras_atividade_escolha_exclusao_rascunho
BEFORE DELETE ON regras_atividade_escolha
WHEN EXISTS (SELECT 1 FROM atividades_sala a JOIN salas s ON s.id_sala = a.id_sala WHERE a.id_atividade_sala = OLD.id_atividade_sala AND s.estado_ciclo_vida <> 'draft')
BEGIN
  SELECT RAISE(ABORT, 'SALA_EXPERIENCIA_IMUTAVEL');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_regras_atividade_escolha_tipo_escolha_insercao;
--> statement-breakpoint
CREATE TRIGGER tr_regras_atividade_escolha_tipo_escolha_insercao
BEFORE INSERT ON regras_atividade_escolha
WHEN NOT EXISTS (SELECT 1 FROM atividades_sala a WHERE a.id_atividade_sala = NEW.id_atividade_sala AND a.tipo_atividade = 'single_choice')
BEGIN
  SELECT RAISE(ABORT, 'ATIVIDADE_TIPO_INCOMPATIVEL');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_regras_atividade_escolha_tipo_escolha_atualizacao;
--> statement-breakpoint
CREATE TRIGGER tr_regras_atividade_escolha_tipo_escolha_atualizacao
BEFORE UPDATE ON regras_atividade_escolha
WHEN NOT EXISTS (SELECT 1 FROM atividades_sala a WHERE a.id_atividade_sala = NEW.id_atividade_sala AND a.tipo_atividade = 'single_choice')
BEGIN
  SELECT RAISE(ABORT, 'ATIVIDADE_TIPO_INCOMPATIVEL');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_atividades_sala_tipo_com_opcoes;
--> statement-breakpoint
CREATE TRIGGER tr_atividades_sala_tipo_com_opcoes
BEFORE UPDATE ON atividades_sala
WHEN NEW.tipo_atividade <> 'single_choice' AND (EXISTS (SELECT 1 FROM opcoes_atividade o WHERE o.id_atividade_sala = OLD.id_atividade_sala) OR EXISTS (SELECT 1 FROM regras_atividade_escolha r WHERE r.id_atividade_sala = OLD.id_atividade_sala))
BEGIN
  SELECT RAISE(ABORT, 'ATIVIDADE_TIPO_INCOMPATIVEL');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_salas_publicacao_completa;
--> statement-breakpoint
CREATE TRIGGER tr_salas_publicacao_completa
BEFORE UPDATE ON salas
WHEN OLD.estado_ciclo_vida = 'draft' AND NEW.estado_ciclo_vida = 'published' AND (NOT EXISTS (SELECT 1 FROM partes_interessadas_sala p WHERE p.id_sala = NEW.id_sala)
  OR NOT EXISTS (SELECT 1 FROM configuracoes_experiencia_sala c
    JOIN versoes_avatar v ON v.id_versao_avatar = c.id_versao_avatar
    JOIN avatares a ON a.id_avatar = v.id_avatar
    JOIN versoes_fundo_cena vf ON vf.id_versao_fundo_cena = c.id_versao_fundo_cena
    JOIN fundos_cena f ON f.id_fundo_cena = vf.id_fundo_cena
    JOIN versoes_perfil_fala vp ON vp.id_versao_perfil_fala = c.id_versao_perfil_fala
    JOIN perfis_fala pf ON pf.id_perfil_fala = vp.id_perfil_fala
    WHERE c.id_sala = NEW.id_sala AND a.habilitado_para_autoria = 1
      AND f.habilitado_para_autoria = 1 AND pf.habilitado_para_autoria = 1
      AND vp.habilitada_para_novas_tentativas = 1)
  OR EXISTS (SELECT 1 FROM atividades_sala a WHERE a.id_sala = NEW.id_sala AND a.tipo_atividade = 'single_choice'
    AND ((SELECT count(*) FROM opcoes_atividade o WHERE o.id_atividade_sala = a.id_atividade_sala) < 2
      OR NOT EXISTS (SELECT 1 FROM regras_atividade_escolha r JOIN opcoes_atividade o ON o.id_atividade_sala = r.id_atividade_sala AND o.id_opcao = r.id_opcao_correta WHERE r.id_atividade_sala = a.id_atividade_sala))))
BEGIN
  SELECT RAISE(ABORT, 'SALA_PUBLICACAO_INCOMPLETA');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_ensaios_criacao_pronta;
--> statement-breakpoint
CREATE TRIGGER tr_ensaios_criacao_pronta
BEFORE INSERT ON ensaios
WHEN NEW.estado_ciclo_vida <> 'ready' OR NEW.versao_ciclo_vida <> 1 OR NOT EXISTS (SELECT 1 FROM salas s JOIN usuarios u ON u.id_usuario = NEW.id_usuario_estudante WHERE s.id_sala = NEW.id_sala AND s.estado_ciclo_vida = 'published' AND u.papel_usuario = 'student')
BEGIN
  SELECT RAISE(ABORT, 'ENSAIO_CRIACAO_INVALIDA');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_ensaios_identidade;
--> statement-breakpoint
CREATE TRIGGER tr_ensaios_identidade
BEFORE UPDATE ON ensaios
WHEN NEW.id_ensaio IS NOT OLD.id_ensaio OR NEW.id_sala IS NOT OLD.id_sala OR NEW.id_usuario_estudante IS NOT OLD.id_usuario_estudante OR NEW.preparado_em IS NOT OLD.preparado_em OR NEW.criado_em IS NOT OLD.criado_em OR (OLD.iniciado_em IS NOT NULL AND (NEW.iniciado_em IS NOT OLD.iniciado_em OR NEW.modo_interacao_inicial IS NOT OLD.modo_interacao_inicial))
BEGIN
  SELECT RAISE(ABORT, 'ENSAIO_IDENTIDADE_IMUTAVEL');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_ensaios_estado_terminal;
--> statement-breakpoint
CREATE TRIGGER tr_ensaios_estado_terminal
BEFORE UPDATE ON ensaios
WHEN OLD.estado_ciclo_vida IN ('completed', 'expired', 'archived') AND (NEW.estado_ciclo_vida IS NOT OLD.estado_ciclo_vida OR NEW.concluido_em IS NOT OLD.concluido_em OR NEW.expirado_em IS NOT OLD.expirado_em OR NEW.arquivado_em IS NOT OLD.arquivado_em OR NEW.conversa_encerrada_em IS NOT OLD.conversa_encerrada_em OR NEW.iniciado_em IS NOT OLD.iniciado_em OR NEW.modo_interacao_inicial IS NOT OLD.modo_interacao_inicial OR NEW.versao_ciclo_vida IS NOT OLD.versao_ciclo_vida)
BEGIN
  SELECT RAISE(ABORT, 'ENSAIO_EVIDENCIA_IMUTAVEL');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_ensaios_conclusao_respostas;
--> statement-breakpoint
CREATE TRIGGER tr_ensaios_conclusao_respostas
BEFORE UPDATE ON ensaios
WHEN NEW.estado_ciclo_vida = 'completed' AND OLD.estado_ciclo_vida <> 'completed' AND EXISTS (SELECT 1 FROM atividades_sala a WHERE a.id_sala = NEW.id_sala AND a.obrigatoria = 1 AND NOT EXISTS (SELECT 1 FROM respostas_atividade r WHERE r.id_ensaio = NEW.id_ensaio AND r.id_atividade_sala = a.id_atividade_sala))
BEGIN
  SELECT RAISE(ABORT, 'ENSAIO_RESPOSTAS_OBRIGATORIAS_AUSENTES');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_respostas_atividade_contexto_insercao;
--> statement-breakpoint
CREATE TRIGGER tr_respostas_atividade_contexto_insercao
BEFORE INSERT ON respostas_atividade
WHEN NOT EXISTS (SELECT 1 FROM ensaios e JOIN atividades_sala a ON a.id_sala = e.id_sala JOIN salas s ON s.id_sala = e.id_sala
  WHERE e.id_ensaio = NEW.id_ensaio AND a.id_atividade_sala = NEW.id_atividade_sala
    AND e.estado_ciclo_vida IN ('conversing', 'completing') AND s.estado_ciclo_vida = 'published'
    AND ((a.tipo_atividade = 'free_text' AND NEW.texto_resposta IS NOT NULL)
      OR (a.tipo_atividade = 'single_choice' AND NEW.id_opcao_selecionada IS NOT NULL)))
BEGIN
  SELECT RAISE(ABORT, 'RESPOSTA_ATIVIDADE_CONTEXTO_INVALIDO');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_respostas_atividade_contexto_atualizacao;
--> statement-breakpoint
CREATE TRIGGER tr_respostas_atividade_contexto_atualizacao
BEFORE UPDATE ON respostas_atividade
WHEN NOT EXISTS (SELECT 1 FROM ensaios e JOIN atividades_sala a ON a.id_sala = e.id_sala JOIN salas s ON s.id_sala = e.id_sala
  WHERE e.id_ensaio = NEW.id_ensaio AND a.id_atividade_sala = NEW.id_atividade_sala
    AND e.estado_ciclo_vida IN ('conversing', 'completing') AND s.estado_ciclo_vida = 'published'
    AND ((a.tipo_atividade = 'free_text' AND NEW.texto_resposta IS NOT NULL)
      OR (a.tipo_atividade = 'single_choice' AND NEW.id_opcao_selecionada IS NOT NULL)))
BEGIN
  SELECT RAISE(ABORT, 'RESPOSTA_ATIVIDADE_CONTEXTO_INVALIDO');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_respostas_atividade_identidade_revisao;
--> statement-breakpoint
CREATE TRIGGER tr_respostas_atividade_identidade_revisao
BEFORE UPDATE ON respostas_atividade
WHEN NEW.id_resposta_atividade IS NOT OLD.id_resposta_atividade OR NEW.id_ensaio IS NOT OLD.id_ensaio OR NEW.id_atividade_sala IS NOT OLD.id_atividade_sala OR NEW.versao_resposta <> OLD.versao_resposta + 1 OR NEW.salva_em < OLD.salva_em
BEGIN
  SELECT RAISE(ABORT, 'RESPOSTA_ATIVIDADE_REVISAO_INVALIDA');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_respostas_atividade_exclusao_terminal;
--> statement-breakpoint
CREATE TRIGGER tr_respostas_atividade_exclusao_terminal
BEFORE DELETE ON respostas_atividade
WHEN EXISTS (SELECT 1 FROM ensaios e JOIN salas s ON s.id_sala = e.id_sala WHERE e.id_ensaio = OLD.id_ensaio AND (e.estado_ciclo_vida IN ('completed', 'expired', 'archived') OR s.estado_ciclo_vida = 'archived'))
BEGIN
  SELECT RAISE(ABORT, 'RESPOSTA_ATIVIDADE_EVIDENCIA_IMUTAVEL');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_avaliacoes_resposta_contexto_insercao;
--> statement-breakpoint
CREATE TRIGGER tr_avaliacoes_resposta_contexto_insercao
BEFORE INSERT ON avaliacoes_resposta
WHEN NOT EXISTS (SELECT 1 FROM respostas_atividade r JOIN atividades_sala a ON a.id_atividade_sala = r.id_atividade_sala JOIN ensaios e ON e.id_ensaio = r.id_ensaio JOIN salas s ON s.id_sala = e.id_sala
  WHERE r.id_resposta_atividade = NEW.id_resposta_atividade AND r.versao_resposta = NEW.versao_resposta_avaliada
    AND ((NEW.origem_avaliacao = 'auto' AND a.tipo_atividade = 'single_choice')
      OR (NEW.origem_avaliacao = 'instructor' AND a.tipo_atividade = 'free_text' AND NEW.id_usuario_avaliador = s.id_usuario_instrutor)))
BEGIN
  SELECT RAISE(ABORT, 'AVALIACAO_RESPOSTA_CONTEXTO_INVALIDO');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_avaliacoes_resposta_contexto_atualizacao;
--> statement-breakpoint
CREATE TRIGGER tr_avaliacoes_resposta_contexto_atualizacao
BEFORE UPDATE ON avaliacoes_resposta
WHEN NOT EXISTS (SELECT 1 FROM respostas_atividade r JOIN atividades_sala a ON a.id_atividade_sala = r.id_atividade_sala JOIN ensaios e ON e.id_ensaio = r.id_ensaio JOIN salas s ON s.id_sala = e.id_sala
  WHERE r.id_resposta_atividade = NEW.id_resposta_atividade AND r.versao_resposta = NEW.versao_resposta_avaliada
    AND ((NEW.origem_avaliacao = 'auto' AND a.tipo_atividade = 'single_choice')
      OR (NEW.origem_avaliacao = 'instructor' AND a.tipo_atividade = 'free_text' AND NEW.id_usuario_avaliador = s.id_usuario_instrutor)))
BEGIN
  SELECT RAISE(ABORT, 'AVALIACAO_RESPOSTA_CONTEXTO_INVALIDO');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_revisoes_ensaio_autoria_insercao;
--> statement-breakpoint
CREATE TRIGGER tr_revisoes_ensaio_autoria_insercao
BEFORE INSERT ON revisoes_ensaio
WHEN NOT EXISTS (SELECT 1 FROM ensaios e JOIN salas s ON s.id_sala = e.id_sala WHERE e.id_ensaio = NEW.id_ensaio AND s.id_usuario_instrutor = NEW.id_usuario_revisor)
BEGIN
  SELECT RAISE(ABORT, 'REVISAO_ENSAIO_AUTORIA_INVALIDA');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_revisoes_ensaio_autoria_atualizacao;
--> statement-breakpoint
CREATE TRIGGER tr_revisoes_ensaio_autoria_atualizacao
BEFORE UPDATE ON revisoes_ensaio
WHEN NOT EXISTS (SELECT 1 FROM ensaios e JOIN salas s ON s.id_sala = e.id_sala WHERE e.id_ensaio = NEW.id_ensaio AND s.id_usuario_instrutor = NEW.id_usuario_revisor)
BEGIN
  SELECT RAISE(ABORT, 'REVISAO_ENSAIO_AUTORIA_INVALIDA');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_tentativas_voz_criacao;
--> statement-breakpoint
CREATE TRIGGER tr_tentativas_voz_criacao
BEFORE INSERT ON tentativas_voz
WHEN NEW.estado_tentativa <> 'provisioning' OR NOT EXISTS (SELECT 1 FROM ensaios e JOIN salas s ON s.id_sala = e.id_sala JOIN configuracoes_experiencia_sala c ON c.id_sala = s.id_sala JOIN versoes_perfil_fala vp ON vp.id_versao_perfil_fala = c.id_versao_perfil_fala WHERE e.id_ensaio = NEW.id_ensaio AND e.estado_ciclo_vida = 'conversing' AND s.estado_ciclo_vida = 'published' AND c.voz_habilitada = 1)
BEGIN
  SELECT RAISE(ABORT, 'TENTATIVA_VOZ_CONTEXTO_INVALIDO');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_tentativas_voz_identidade;
--> statement-breakpoint
CREATE TRIGGER tr_tentativas_voz_identidade
BEFORE UPDATE ON tentativas_voz
WHEN NEW.id_tentativa_voz IS NOT OLD.id_tentativa_voz OR NEW.id_ensaio IS NOT OLD.id_ensaio OR NEW.numero_geracao IS NOT OLD.numero_geracao OR NEW.hash_token IS NOT OLD.hash_token OR NEW.nome_sala_livekit IS NOT OLD.nome_sala_livekit OR NEW.criado_em IS NOT OLD.criado_em OR NEW.token_expira_em IS NOT OLD.token_expira_em OR (OLD.pacotes_execucao_json IS NOT NULL AND NEW.pacotes_execucao_json IS NOT OLD.pacotes_execucao_json) OR (OLD.estado_tentativa = 'ended' AND (NEW.estado_tentativa <> 'ended' OR NEW.encerrada_em IS NOT OLD.encerrada_em OR NEW.token_revogado_em IS NOT OLD.token_revogado_em))
BEGIN
  SELECT RAISE(ABORT, 'TENTATIVA_VOZ_IDENTIDADE_IMUTAVEL');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_mensagens_ensaio_tentativa_insercao;
--> statement-breakpoint
CREATE TRIGGER tr_mensagens_ensaio_tentativa_insercao
BEFORE INSERT ON mensagens_ensaio
WHEN NEW.id_tentativa_voz IS NOT NULL AND NOT EXISTS (SELECT 1 FROM tentativas_voz t WHERE t.id_tentativa_voz = NEW.id_tentativa_voz AND t.id_ensaio = NEW.id_ensaio)
BEGIN
  SELECT RAISE(ABORT, 'MENSAGEM_ENSAIO_TENTATIVA_INVALIDA');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_mensagens_ensaio_tentativa_atualizacao;
--> statement-breakpoint
CREATE TRIGGER tr_mensagens_ensaio_tentativa_atualizacao
BEFORE UPDATE ON mensagens_ensaio
WHEN NEW.id_tentativa_voz IS NOT NULL AND NOT EXISTS (SELECT 1 FROM tentativas_voz t WHERE t.id_tentativa_voz = NEW.id_tentativa_voz AND t.id_ensaio = NEW.id_ensaio)
BEGIN
  SELECT RAISE(ABORT, 'MENSAGEM_ENSAIO_TENTATIVA_INVALIDA');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_eventos_ciclo_vida_sala_autoria_insercao;
--> statement-breakpoint
CREATE TRIGGER tr_eventos_ciclo_vida_sala_autoria_insercao
BEFORE INSERT ON eventos_ciclo_vida_sala
WHEN NOT EXISTS (SELECT 1 FROM salas s WHERE s.id_sala = NEW.id_sala AND s.id_usuario_instrutor = NEW.id_usuario_autor)
BEGIN
  SELECT RAISE(ABORT, 'EVENTO_SALA_AUTORIA_INVALIDA');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_eventos_ciclo_vida_sala_autoria_atualizacao;
--> statement-breakpoint
CREATE TRIGGER tr_eventos_ciclo_vida_sala_autoria_atualizacao
BEFORE UPDATE ON eventos_ciclo_vida_sala
WHEN NOT EXISTS (SELECT 1 FROM salas s WHERE s.id_sala = NEW.id_sala AND s.id_usuario_instrutor = NEW.id_usuario_autor)
BEGIN
  SELECT RAISE(ABORT, 'EVENTO_SALA_AUTORIA_INVALIDA');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_prorrogacoes_prazo_sala_evento_insercao;
--> statement-breakpoint
CREATE TRIGGER tr_prorrogacoes_prazo_sala_evento_insercao
BEFORE INSERT ON prorrogacoes_prazo_sala
WHEN NOT EXISTS (SELECT 1 FROM eventos_ciclo_vida_sala e WHERE e.id_sala = NEW.id_sala AND e.versao_ciclo_vida = NEW.versao_ciclo_vida_sala AND e.tipo_evento = 'room_due_date_extended' AND e.ocorrido_em < NEW.prazo_anterior_em)
BEGIN
  SELECT RAISE(ABORT, 'PRORROGACAO_SALA_EVENTO_INVALIDO');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_prorrogacoes_prazo_sala_evento_atualizacao;
--> statement-breakpoint
CREATE TRIGGER tr_prorrogacoes_prazo_sala_evento_atualizacao
BEFORE UPDATE ON prorrogacoes_prazo_sala
WHEN NOT EXISTS (SELECT 1 FROM eventos_ciclo_vida_sala e WHERE e.id_sala = NEW.id_sala AND e.versao_ciclo_vida = NEW.versao_ciclo_vida_sala AND e.tipo_evento = 'room_due_date_extended' AND e.ocorrido_em < NEW.prazo_anterior_em)
BEGIN
  SELECT RAISE(ABORT, 'PRORROGACAO_SALA_EVENTO_INVALIDO');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_arquivos_midia_imutabilidade;
--> statement-breakpoint
CREATE TRIGGER tr_arquivos_midia_imutabilidade
BEFORE UPDATE ON arquivos_midia
WHEN 1
BEGIN
  SELECT RAISE(ABORT, 'REGISTRO_IMUTAVEL');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_versoes_avatar_imutabilidade;
--> statement-breakpoint
CREATE TRIGGER tr_versoes_avatar_imutabilidade
BEFORE UPDATE ON versoes_avatar
WHEN 1
BEGIN
  SELECT RAISE(ABORT, 'REGISTRO_IMUTAVEL');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_versoes_fundo_cena_imutabilidade;
--> statement-breakpoint
CREATE TRIGGER tr_versoes_fundo_cena_imutabilidade
BEFORE UPDATE ON versoes_fundo_cena
WHEN 1
BEGIN
  SELECT RAISE(ABORT, 'REGISTRO_IMUTAVEL');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_mensagens_ensaio_imutabilidade;
--> statement-breakpoint
CREATE TRIGGER tr_mensagens_ensaio_imutabilidade
BEFORE UPDATE ON mensagens_ensaio
WHEN 1
BEGIN
  SELECT RAISE(ABORT, 'REGISTRO_IMUTAVEL');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_falhas_tentativa_voz_imutabilidade;
--> statement-breakpoint
CREATE TRIGGER tr_falhas_tentativa_voz_imutabilidade
BEFORE UPDATE ON falhas_tentativa_voz
WHEN 1
BEGIN
  SELECT RAISE(ABORT, 'REGISTRO_IMUTAVEL');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_eventos_ciclo_vida_sala_imutabilidade;
--> statement-breakpoint
CREATE TRIGGER tr_eventos_ciclo_vida_sala_imutabilidade
BEFORE UPDATE ON eventos_ciclo_vida_sala
WHEN 1
BEGIN
  SELECT RAISE(ABORT, 'REGISTRO_IMUTAVEL');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_eventos_ciclo_vida_ensaio_imutabilidade;
--> statement-breakpoint
CREATE TRIGGER tr_eventos_ciclo_vida_ensaio_imutabilidade
BEFORE UPDATE ON eventos_ciclo_vida_ensaio
WHEN 1
BEGIN
  SELECT RAISE(ABORT, 'REGISTRO_IMUTAVEL');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_prorrogacoes_prazo_sala_imutabilidade;
--> statement-breakpoint
CREATE TRIGGER tr_prorrogacoes_prazo_sala_imutabilidade
BEFORE UPDATE ON prorrogacoes_prazo_sala
WHEN 1
BEGIN
  SELECT RAISE(ABORT, 'REGISTRO_IMUTAVEL');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_versoes_perfil_fala_configuracao;
--> statement-breakpoint
CREATE TRIGGER tr_versoes_perfil_fala_configuracao
BEFORE UPDATE ON versoes_perfil_fala
WHEN NEW.id_versao_perfil_fala IS NOT OLD.id_versao_perfil_fala OR NEW.id_perfil_fala IS NOT OLD.id_perfil_fala OR NEW.numero_versao IS NOT OLD.numero_versao OR NEW.configuracao_pipeline_json IS NOT OLD.configuracao_pipeline_json OR NEW.nome_voz IS NOT OLD.nome_voz OR NEW.genero_voz IS NOT OLD.genero_voz OR NEW.texto_amostra IS NOT OLD.texto_amostra OR NEW.criado_em IS NOT OLD.criado_em
BEGIN
  SELECT RAISE(ABORT, 'PERFIL_FALA_VERSAO_IMUTAVEL');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_versoes_avatar_arquivo_insercao;
--> statement-breakpoint
CREATE TRIGGER tr_versoes_avatar_arquivo_insercao
BEFORE INSERT ON versoes_avatar
WHEN NOT EXISTS (SELECT 1 FROM arquivos_midia a WHERE a.id_arquivo_midia = NEW.id_arquivo_midia AND a.tipo_mime = 'model/gltf-binary')
BEGIN
  SELECT RAISE(ABORT, 'AVATAR_ARQUIVO_INCOMPATIVEL');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_versoes_fundo_cena_arquivo_insercao;
--> statement-breakpoint
CREATE TRIGGER tr_versoes_fundo_cena_arquivo_insercao
BEFORE INSERT ON versoes_fundo_cena
WHEN NOT EXISTS (SELECT 1 FROM arquivos_midia a WHERE a.id_arquivo_midia = NEW.id_arquivo_midia AND a.tipo_mime IN ('image/png', 'image/jpeg', 'image/webp'))
BEGIN
  SELECT RAISE(ABORT, 'FUNDO_CENA_ARQUIVO_INCOMPATIVEL');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_mensagens_ensaio_exclusao_agregado;
--> statement-breakpoint
CREATE TRIGGER tr_mensagens_ensaio_exclusao_agregado
BEFORE DELETE ON mensagens_ensaio
WHEN EXISTS (SELECT 1 FROM ensaios p WHERE p.id_ensaio = OLD.id_ensaio)
BEGIN
  SELECT RAISE(ABORT, 'EVIDENCIA_EXCLUSAO_ISOLADA_RECUSADA');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_eventos_ciclo_vida_ensaio_exclusao_agregado;
--> statement-breakpoint
CREATE TRIGGER tr_eventos_ciclo_vida_ensaio_exclusao_agregado
BEFORE DELETE ON eventos_ciclo_vida_ensaio
WHEN EXISTS (SELECT 1 FROM ensaios p WHERE p.id_ensaio = OLD.id_ensaio)
BEGIN
  SELECT RAISE(ABORT, 'EVIDENCIA_EXCLUSAO_ISOLADA_RECUSADA');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_eventos_ciclo_vida_sala_exclusao_agregado;
--> statement-breakpoint
CREATE TRIGGER tr_eventos_ciclo_vida_sala_exclusao_agregado
BEFORE DELETE ON eventos_ciclo_vida_sala
WHEN EXISTS (SELECT 1 FROM salas p WHERE p.id_sala = OLD.id_sala)
BEGIN
  SELECT RAISE(ABORT, 'EVIDENCIA_EXCLUSAO_ISOLADA_RECUSADA');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_prorrogacoes_prazo_sala_exclusao_agregado;
--> statement-breakpoint
CREATE TRIGGER tr_prorrogacoes_prazo_sala_exclusao_agregado
BEFORE DELETE ON prorrogacoes_prazo_sala
WHEN EXISTS (SELECT 1 FROM salas p WHERE p.id_sala = OLD.id_sala)
BEGIN
  SELECT RAISE(ABORT, 'EVIDENCIA_EXCLUSAO_ISOLADA_RECUSADA');
END;
--> statement-breakpoint
DROP TRIGGER IF EXISTS tr_falhas_tentativa_voz_exclusao_agregado;
--> statement-breakpoint
CREATE TRIGGER tr_falhas_tentativa_voz_exclusao_agregado
BEFORE DELETE ON falhas_tentativa_voz
WHEN EXISTS (SELECT 1 FROM tentativas_voz p WHERE p.id_tentativa_voz = OLD.id_tentativa_voz)
BEGIN
  SELECT RAISE(ABORT, 'EVIDENCIA_EXCLUSAO_ISOLADA_RECUSADA');
END;