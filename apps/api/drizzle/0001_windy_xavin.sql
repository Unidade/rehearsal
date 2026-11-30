CREATE TABLE `eventos_feedback_ensaio` (
	`id_evento_feedback_ensaio` text PRIMARY KEY NOT NULL,
	`id_ensaio` text NOT NULL,
	`tipo_evento` text NOT NULL,
	`versao_feedback` integer NOT NULL,
	`ocorrido_em` integer NOT NULL,
	FOREIGN KEY (`id_ensaio`) REFERENCES `ensaios`(`id_ensaio`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "ck_eventos_feedback_ensaio_tipo_evento_1" CHECK(tipo_evento IN ('rehearsal_review_recorded', 'activity_response_review_recorded')),
	CONSTRAINT "ck_eventos_feedback_ensaio_versao_feedback_2" CHECK(versao_feedback IS NULL OR typeof(versao_feedback) = 'integer'),
	CONSTRAINT "ck_eventos_feedback_ensaio_versao_feedback_3" CHECK(versao_feedback > 0),
	CONSTRAINT "ck_eventos_feedback_ensaio_ocorrido_em_4" CHECK(ocorrido_em IS NULL OR typeof(ocorrido_em) = 'integer')
);
--> statement-breakpoint
CREATE UNIQUE INDEX `uq_eventos_feedback_ensaio_id_ensaio_versao_feedback` ON `eventos_feedback_ensaio` (`id_ensaio`,`versao_feedback`);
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
DROP TRIGGER IF EXISTS tr_eventos_feedback_ensaio_imutabilidade;
--> statement-breakpoint
CREATE TRIGGER tr_eventos_feedback_ensaio_imutabilidade
BEFORE UPDATE ON eventos_feedback_ensaio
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
DROP TRIGGER IF EXISTS tr_eventos_feedback_ensaio_exclusao_agregado;
--> statement-breakpoint
CREATE TRIGGER tr_eventos_feedback_ensaio_exclusao_agregado
BEFORE DELETE ON eventos_feedback_ensaio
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