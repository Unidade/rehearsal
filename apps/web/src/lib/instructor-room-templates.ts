import { STAKEHOLDER_CONVERSATION_BEHAVIOR_PRESET } from "@rehearsal/shared";
import type { InstructorRoomPromptAuthoringDraft } from "./instructor-room-draft";

/**
 * Case starters an Instructor can begin a Room from. A template fills only the
 * case the AI drafts from; it never writes the Stakeholder text itself, so the
 * Instructor still reviews everything the Student will meet.
 */
export type InstructorRoomTemplate = {
	id: string;
	title: string;
	description: string;
	roomName: string;
	promptAuthoring: InstructorRoomPromptAuthoringDraft;
};

const INTERVIEW_GOAL =
	"Descobrir os problemas, regras, prioridades e necessidades do negócio para definir os requisitos de uma aplicação.";

export const INSTRUCTOR_ROOM_TEMPLATES = [
	{
		// The reference scenario of the Rehearsal research: the bakery owner
		// interviewed in the tool's paper and used to compare prompt versions.
		id: "bakery-orders",
		title: "Confeitaria e encomendas",
		description: "Dono de confeitaria que perde pedidos feitos por mensagem.",
		roomName: "Entrevista com o dono da confeitaria",
		promptAuthoring: {
			businessScenario:
				"José é dono de uma pequena confeitaria que vende bolos por encomenda. Os pedidos chegam por mensagem, e ele perde horários e endereços de entrega.",
			stakeholderRole: "Dono da confeitaria",
			interviewGoal: INTERVIEW_GOAL,
			discoverableInformation:
				"Cardápio com sabores, tamanhos e recheios; dados de cada cliente; data e horário da entrega; acompanhamento do status do pedido; conferência dos pedidos do dia; formas de pagamento; datas em que não é possível entregar; histórico de clientes frequentes.",
			additionalBoundaries:
				"Na primeira mensagem, diga apenas que anda perdendo pedidos. Não diga que quer um site nem como os clientes deveriam pedir; deixe o estudante descobrir.",
			conversationBehaviorPreset:
				STAKEHOLDER_CONVERSATION_BEHAVIOR_PRESET.NATURAL_NOVICE,
		},
	},
	{
		id: "clinic-scheduling",
		title: "Clínica e agendamentos",
		description: "Recepcionista que controla horários por mensagens.",
		roomName: "Entrevista com recepcionista da clínica",
		promptAuthoring: {
			businessScenario:
				"Uma clínica registra agendamentos por mensagens e planilhas, e perde alterações de horário e cancelamentos.",
			stakeholderRole: "Recepcionista da clínica",
			interviewGoal: INTERVIEW_GOAL,
			discoverableInformation:
				"Confirmar horários por mensagem; evitar dois pacientes no mesmo horário; registrar cancelamentos e remarcações; lembrar o paciente na véspera; cada médico tem uma agenda diferente.",
			additionalBoundaries: "",
			conversationBehaviorPreset:
				STAKEHOLDER_CONVERSATION_BEHAVIOR_PRESET.NATURAL_NOVICE,
		},
	},
	{
		id: "store-inventory",
		title: "Loja e estoque",
		description: "Gerente de operações que perde vendas por falta de estoque.",
		roomName: "Entrevista com gerente de operações",
		promptAuthoring: {
			businessScenario:
				"Uma loja de varejo controla o estoque em planilhas e descobre a falta de produtos só quando o cliente pergunta.",
			stakeholderRole: "Gerente de operações da loja",
			interviewGoal: INTERVIEW_GOAL,
			discoverableInformation:
				"Produtos mais vendidos acabam sem aviso; a contagem de estoque é feita uma vez por mês; fornecedores têm prazos de entrega diferentes; promoções alteram o consumo; ninguém recebe alerta de estoque baixo.",
			additionalBoundaries: "",
			conversationBehaviorPreset:
				STAKEHOLDER_CONVERSATION_BEHAVIOR_PRESET.RESERVED_NOVICE,
		},
	},
	{
		id: "school-enrollment",
		title: "Escola e matrículas",
		description: "Coordenadora cética com o processo manual de matrícula.",
		roomName: "Entrevista com coordenadora da escola",
		promptAuthoring: {
			businessScenario:
				"Uma escola recebe matrículas em papel e por e-mail, e a secretaria refaz o cadastro dos alunos a cada ano.",
			stakeholderRole: "Coordenadora pedagógica",
			interviewGoal: INTERVIEW_GOAL,
			discoverableInformation:
				"Documentos chegam incompletos; as vagas por turma são limitadas; famílias com irmãos têm desconto; a secretaria confere tudo à mão; o prazo de matrícula é curto e gera filas.",
			additionalBoundaries: "",
			conversationBehaviorPreset:
				STAKEHOLDER_CONVERSATION_BEHAVIOR_PRESET.SKEPTICAL_NOVICE,
		},
	},
] as const satisfies readonly InstructorRoomTemplate[];
