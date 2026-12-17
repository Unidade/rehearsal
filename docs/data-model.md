# Modelo de dados do Rehearsal

O banco separa autoria da Sala, execução do Estudante e Evidência. Uma Atividade pertence a uma Sala; um Ensaio pertence a um Estudante nessa Sala. Catálogos têm identidade editável e versões imutáveis para preservar o conteúdo usado na experiência.

## Fontes do schema

Os schemas Drizzle definem [autenticação](../apps/api/src/db/auth.schema.ts), [catálogos](../apps/api/src/db/assets.schema.ts), [Salas](../apps/api/src/db/room.schema.ts), [Ensaios](../apps/api/src/db/rehearsal.schema.ts), [Evidência](../apps/api/src/db/evidence.schema.ts) e [tentativas de voz](../apps/api/src/db/live-agent.schema.ts). [Gatilhos estruturais](../apps/api/src/db/schema-guards.sql) complementam as chaves e CHECKs. A [pasta de migrações](../apps/api/drizzle/) contém o SQL instalado; não há um schema paralelo.

## Nomes e tipos

- Tabelas e colunas físicas: pt-BR sem acentos, `snake_case`; tabelas no plural.
- Identidade: `id_<entidade>`. FKs reutilizam esse nome, com papel explícito quando necessário: `id_usuario_instrutor`, `id_usuario_estudante`, `id_usuario_revisor`.
- Instantes: `<evento>_em`, INTEGER em segundos UTC desde Unix epoch. Durações usam `_segundos`; o fuso de autoria é uma zona IANA.
- Versões: `numero_versao` para catálogo, `versao_ciclo_vida` para transição e `versao_resposta` para edição.
- Booleanos: condição concreta e CHECK de `0/1`, como `obrigatoria` e `feedback_automatico_visivel`.
- JSON: sufixo `_json`, reservado a documentos delimitados e validados, como pipeline, procedência e especificação de autoria.
- Índices: `ix_`; unicidade: `uq_`; CHECKs: `ck_`; gatilhos: `tr_`.

Propriedades TypeScript e contratos HTTP seguem o vocabulário da aplicação. Códigos de domínio e identificadores de provedores mantêm seus valores canônicos; o banco não cria uma segunda máquina de estados traduzida. INTEGERs verificam o tipo armazenado; PKs textuais são explicitamente `NOT NULL`.

## Organização das tabelas

| Tabelas | Responsabilidade e identidade |
| --- | --- |
| `usuarios` | Identidade, email único, papel e localidade. |
| `sessoes_autenticacao`, `contas_autenticacao`, `verificacoes_autenticacao` | Protocolo do Better Auth; identidade de conta única por provedor. |
| `arquivos_midia` | Bytes aprovados: chave de armazenamento, SHA-256, MIME, tamanho e metadados. |
| `avatares`, `versoes_avatar` | Catálogo e versão imutável com arquivo, procedência e validação de visemas. |
| `fundos_cena`, `versoes_fundo_cena` | Catálogo e versão imutável do ambiente visual. |
| `perfis_fala`, `versoes_perfil_fala` | Catálogo e pipeline completo imutável; uma versão vigente por perfil. |
| `salas` | Instrutor, convite, agenda e ciclo de vida. |
| `partes_interessadas_sala` | Persona, prompt, abertura e especificação de autoria; PK/FK da Sala. |
| `configuracoes_experiencia_sala` | Versões visuais e de perfil de fala, disponibilidade de voz e visibilidade do feedback. |
| `atividades_sala` | Definição, tipo, enunciado, posição e obrigatoriedade; FK direta da Sala. |
| `opcoes_atividade` | Alternativas com PK `(id_atividade_sala, id_opcao)` e posição local única. |
| `regras_atividade_escolha` | Gabarito e feedback; PK/FK da Atividade e FK composta para sua opção correta. |
| `ensaios` | Execução e tempos; único por `(id_sala, id_usuario_estudante)`. |
| `respostas_atividade` | Uma resposta por Ensaio/Atividade, texto ou opção, revisão e instante. |
| `avaliacoes_resposta` | Avaliação da revisão atual, origem, julgamento, autor e instante; PK/FK da resposta. |
| `revisoes_ensaio` | Feedback geral, Instrutor e instante; PK/FK do Ensaio. |
| `tentativas_voz` | Ensaio, geração, token por hash, LiveKit, estado e runtime. |
| `falhas_tentativa_voz` | Falha terminal, etapa, código, correlação e instante; PK/FK da tentativa. |
| `mensagens_ensaio` | Sequência, emissor, modalidade, origem, procedência e identidade de retry. A resposta digitada pela API identifica a pergunta em `id_mensagem_respondida`, com índice único por ensaio e pergunta. Para registros anteriores sem vínculo, somente a resposta da API imediatamente seguinte é reutilizada. |
| `eventos_ciclo_vida_sala`, `eventos_ciclo_vida_ensaio` | Eventos ordenados por versão do agregado; eventos da Sala registram o autor. |
| `eventos_feedback_ensaio` | Revisões do Instrutor (geral ou de uma resposta) ordenadas por versão de feedback do Ensaio; só invalidam a página do Estudante. |
| `prorrogacoes_prazo_sala` | Prazos anterior/novo e referência ao evento da Sala que fornece autor e instante. |

## Relações

```mermaid
erDiagram
    USUARIOS ||--o{ SALAS : possui
    USUARIOS ||--o{ ENSAIOS : pratica
    SALAS ||--o| PARTES_INTERESSADAS_SALA : define
    SALAS ||--o| CONFIGURACOES_EXPERIENCIA_SALA : configura
    SALAS ||--o{ ATIVIDADES_SALA : possui
    ATIVIDADES_SALA ||--o{ OPCOES_ATIVIDADE : oferece
    ATIVIDADES_SALA ||--o| REGRAS_ATIVIDADE_ESCOLHA : avalia
    OPCOES_ATIVIDADE ||--o| REGRAS_ATIVIDADE_ESCOLHA : correta
    SALAS ||--o{ ENSAIOS : contem
    ENSAIOS ||--o{ RESPOSTAS_ATIVIDADE : produz
    ATIVIDADES_SALA ||--o{ RESPOSTAS_ATIVIDADE : recebe
    OPCOES_ATIVIDADE o|--o{ RESPOSTAS_ATIVIDADE : selecionada
    RESPOSTAS_ATIVIDADE ||--o| AVALIACOES_RESPOSTA : recebe
    USUARIOS o|--o{ AVALIACOES_RESPOSTA : avalia
    ENSAIOS ||--o| REVISOES_ENSAIO : recebe
    USUARIOS ||--o{ REVISOES_ENSAIO : revisa
    ENSAIOS ||--o{ MENSAGENS_ENSAIO : registra
    ENSAIOS ||--o{ TENTATIVAS_VOZ : origina
    TENTATIVAS_VOZ o|--o{ MENSAGENS_ENSAIO : registra
    TENTATIVAS_VOZ ||--o| FALHAS_TENTATIVA_VOZ : falha
    PERFIS_FALA ||--o{ VERSOES_PERFIL_FALA : possui
    VERSOES_PERFIL_FALA ||--o{ CONFIGURACOES_EXPERIENCIA_SALA : selecionada
    AVATARES ||--o{ VERSOES_AVATAR : possui
    FUNDOS_CENA ||--o{ VERSOES_FUNDO_CENA : possui
    ARQUIVOS_MIDIA ||--o{ VERSOES_AVATAR : fornece
    ARQUIVOS_MIDIA ||--o{ VERSOES_FUNDO_CENA : fornece
    VERSOES_AVATAR ||--o{ CONFIGURACOES_EXPERIENCIA_SALA : selecionada
    VERSOES_FUNDO_CENA ||--o{ CONFIGURACOES_EXPERIENCIA_SALA : selecionada
    SALAS ||--o{ EVENTOS_CICLO_VIDA_SALA : registra
    ENSAIOS ||--o{ EVENTOS_CICLO_VIDA_ENSAIO : registra
    ENSAIOS ||--o{ EVENTOS_FEEDBACK_ENSAIO : registra
    EVENTOS_CICLO_VIDA_SALA ||--o| PRORROGACOES_PRAZO_SALA : detalha
```

Persona, configuração e regra de escolha são opcionais fisicamente durante autoria; a publicação exige uma experiência completa. O DER omite autenticação e algumas referências de autoria para manter as relações de domínio legíveis.

## Normalização e decisões

Identidades globais determinam seu proprietário. Tentativas e eventos do Ensaio referenciam apenas o Ensaio; Sala e Estudante são obtidos por JOIN. Isso evita dependências transitivas e referências de proprietário que possam discordar.

Atividades são definições exclusivas da Sala, sem biblioteca compartilhada nem pivô de reutilização. Duplicar uma Sala cria identidades independentes. Opções são entidades relacionais; o gabarito fica separado do conteúdo exibido ao Estudante. `activityId` identifica a mesma Atividade em autoria, resposta e revisão.

Respostas armazenam texto ou opção, nunca ambos. O tipo vem da Atividade; não é duplicado no banco. Uma avaliação referencia a revisão exata da resposta. Editar a resposta substitui seu conteúdo e invalida o feedback anterior; o Instrutor pode registrar uma nova avaliação. O contador de revisão recusa conflitos, sem armazenar histórico de edições. A finalização preserva somente as respostas finais. Avaliação automática e manual compartilham uma tabela porque são exclusivas por tipo de Atividade. Revisão geral pertence a uma tabela própria, fora do ciclo de vida.

Não há relação muitos-para-muitos que exija outro pivô. Estados e tipos finitos são vocabulário do domínio com CHECKs; catálogos editáveis usam tabelas. JSON não substitui opções, respostas ou relações consultáveis, mas representa documentos imutáveis completos sem fragmentá-los artificialmente.

## Atomicidade e integridade

Salvar uma resposta sincroniza o ciclo de vida, autoriza o Estudante, valida a Atividade e grava resposta/avaliação na mesma transação. Finalize valida as respostas obrigatórias e encerra o Ensaio atomicamente. `expectedRevision` recusa edições e avaliações obsoletas sem apagar o feedback válido.

Start sincroniza as outras conversas do Estudante e recusa uma segunda conversa ativa na mesma transação de escrita (`BEGIN IMMEDIATE`), então Starts concorrentes não veem ambos nenhuma conversa. O gatilho `tr_ensaios_conversa_ativa_unica` recusa qualquer outra transição para `conversing` enquanto o Estudante tiver um Ensaio nesse estado; ele não altera linhas existentes, e conflitos anteriores à migração se resolvem pelo relógio da conversa.

Transações de escrita compartilham uma fila assíncrona por banco e retries limitados de contenção SQLite. Chamadas a provedores ficam fora delas. `runDatabaseResultTransaction` desfaz escritas ao retornar Err; Start, Finalize e salvamento preservam uma transição de prazo já sincronizada mesmo quando o comando é recusado.

FKs, CHECKs e gatilhos garantem contexto da Sala, compatibilidade de tipo/opção, autoria, publicação completa, conteúdo publicado imutável e bloqueio de respostas em estados terminais. FKs compostas `NO ACTION` diferidas verificam revisão e opção no commit, permitindo excluir o agregado sem violar temporariamente a ordem de seus filhos. Versões e mídias referenciadas não podem ser removidas.

Mensagens, journals, falhas e prorrogações recusam alteração ou exclusão isolada. A exclusão autorizada de uma Sala Archived remove seu grafo por cascade. A ferramenta de desenvolvimento substitui o Ensaio por outro Ready com nova identidade; não reabre Evidência terminal.

## Mídia, fala e transcript

A Sala fixa versões de avatar e fundo. Os avatares do catálogo vêm do Ready Player Me sob CC BY-NC 4.0, conforme [a licença dos avatares](../apps/api/public/rehearsal/avatars/LICENSE.md). O catálogo importa arquivos aprovados para `media/` ao lado do SQLite, valida visemas e calcula hashes. URLs de digest verificam os bytes antes de servir com cache imutável. Alterar bytes exige uma versão nova; preservar o banco exige preservar esse diretório. Desabilitar um catálogo bloqueia nova autoria sem apagar referências históricas.

A configuração da Sala referencia uma versão do perfil de fala. Salvar o Draft resolve a seleção de catálogo; publicar fixa a versão vigente na mesma transação. Todas as tentativas fazem JOIN por Ensaio e Sala para obter esse pipeline, sem referência redundante na tentativa, overrides ou fallback. O token do Agente vale até o fim mais tardio possível da conversa (`iniciado_em` mais a duração da Sala, que uma prorrogação de prazo não ultrapassa) mais dois minutos para as últimas transcrições; encerrar a tentativa o revoga antes disso. Atualizar ou desabilitar o catálogo não muda a experiência publicada.

Mensagens distinguem modalidade (`text`, `voice`, `none`), origem (`api`, `live_agent`) e procedência. Transcrições referenciam a tentativa do mesmo Ensaio. Unicidade de cliente por Ensaio e de evento por tentativa torna retries idempotentes; conteúdo diferente com a mesma identidade é recusado. A abertura tem finalidade explícita e unicidade por Ensaio. Abertura registrada não significa áudio ouvido pelo Estudante.

## Manutenção e verificação

Gerar e aplicar mudanças pelo fluxo do [API](../apps/api/README.md#schema-changes). Revisar rebuilds de tabelas, deferral e gatilhos; alterações apenas de gatilhos exigem migração própria. O baseline representa diretamente o modelo atual e exige banco vazio. Não usar `drizzle-kit push` para contornar os guards.

[Testes de integridade](../apps/api/test/modules/normalized-schema.test.ts) exercitam revisões, feedback, concorrência com conexões independentes, bloqueio terminal, privacidade do gabarito, retries, cascade e hashes de mídia. `pnpm verify` cobre os contratos e as camadas da aplicação. Concorrência entre processos e comportamento de provedores/dispositivos exigem validação em ambiente real, conforme o [trabalho restante](remaining-work.md).

As decisões seguem dependências funcionais e decomposição sem perda, descritas por [Beeri, Bernstein e Goodman](https://www.microsoft.com/en-us/research/wp-content/uploads/2020/12/Sophisticates-VLDB1978.pdf). Os mecanismos físicos seguem [FKs SQLite](https://www.sqlite.org/foreignkeys.html), [isolamento](https://www.sqlite.org/isolation.html), [gatilhos](https://www.sqlite.org/lang_createtrigger.html) e [cache HTTP](https://www.rfc-editor.org/rfc/rfc9111.html). Normalização organiza fatos; autorização, atomicidade e preservação de Evidência precisam dessas garantias adicionais.

A [avaliação empírica de Taipalus](https://arxiv.org/abs/2501.07449) compara normalização em um workload IMDb/PostgreSQL e mostra que formas mais altas também aumentam a complexidade das consultas. Seus resultados não estimam o desempenho do SQLite no Rehearsal: mudanças físicas exigem medir as consultas reais, conforme a arquitetura.
