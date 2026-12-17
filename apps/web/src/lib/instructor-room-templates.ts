import { STAKEHOLDER_CONVERSATION_BEHAVIOR_PRESET } from "@rehearsal/shared";
import type { RehearsalAssetCatalog } from "@rehearsal/shared/contracts/rehearsal-asset";
import type {
	InstructorRoomDraft,
	InstructorRoomPromptAuthoringDraft,
} from "./instructor-room-draft";

/**
 * Case starters an Instructor can begin a Room from, each in Brazilian
 * Portuguese and US English. A template fills the case the AI drafts from, a
 * name, and a matching voice and avatar; it never writes the Stakeholder text
 * itself, so the Instructor still reviews everything the Student will meet.
 * Together they cover every vibe, two cases each.
 */
export const INSTRUCTOR_ROOM_TEMPLATE_LOCALES = ["pt-BR", "en-US"] as const;
export type InstructorRoomTemplateLocale =
	(typeof INSTRUCTOR_ROOM_TEMPLATE_LOCALES)[number];

type InstructorRoomTemplateCase = {
	title: string;
	description: string;
	roomName: string;
	stakeholderName: string;
	promptAuthoring: Omit<
		InstructorRoomPromptAuthoringDraft,
		"conversationBehaviorPreset"
	>;
};

export type InstructorRoomTemplate = {
	id: string;
	/** A drawing of the scene, served from `public/templates`. */
	imagePath: string;
	stakeholderGender: "female" | "male";
	/** Chosen when the current avatar does not match the Stakeholder's gender. */
	avatarAssetVersionId: string;
	conversationBehaviorPreset: InstructorRoomPromptAuthoringDraft["conversationBehaviorPreset"];
	cases: Record<InstructorRoomTemplateLocale, InstructorRoomTemplateCase>;
};

export const INSTRUCTOR_ROOM_TEMPLATES = [
	{
		// The reference scenario of the Rehearsal research: the bakery owner
		// interviewed in the tool's paper and used to compare prompt versions.
		// Its Portuguese facts stay as published.
		id: "bakery-orders",
		imagePath: "/templates/bakery-orders.svg",
		stakeholderGender: "male",
		avatarAssetVersionId: "avatar-012-informal-masculino:v1",
		conversationBehaviorPreset:
			STAKEHOLDER_CONVERSATION_BEHAVIOR_PRESET.NATURAL_NOVICE,
		cases: {
			"pt-BR": {
				title: "Confeitaria e encomendas",
				description:
					"Dono de confeitaria que perde pedidos feitos por mensagem.",
				roomName: "Entrevista com o dono da confeitaria",
				stakeholderName: "José",
				promptAuthoring: {
					businessScenario:
						"José é dono de uma pequena confeitaria que vende bolos por encomenda. Os pedidos chegam por mensagem, e ele perde horários e endereços de entrega.",
					stakeholderRole: "Dono da confeitaria",
					interviewGoal:
						"Descobrir o que um sistema de encomendas e entregas da confeitaria precisa fazer: problemas atuais, regras, prioridades e exceções.",
					discoverableInformation:
						"Cardápio com sabores, tamanhos e recheios; dados de cada cliente; data e horário da entrega; acompanhamento do status do pedido; conferência dos pedidos do dia; formas de pagamento; datas em que não é possível entregar; histórico de clientes frequentes.",
					additionalBoundaries:
						"Na primeira mensagem, diga apenas que anda perdendo pedidos. Não diga que quer um site nem como os clientes deveriam pedir; deixe o estudante descobrir.",
				},
			},
			"en-US": {
				title: "Bakery orders",
				description: "Bakery owner who loses orders that come in by text.",
				roomName: "Interview with the bakery owner",
				stakeholderName: "Joe",
				promptAuthoring: {
					businessScenario:
						"Joe owns a small bakery that sells custom cakes to order. Orders arrive by text message, and he loses track of delivery times and addresses.",
					stakeholderRole: "Bakery owner",
					interviewGoal:
						"Find out what an ordering and delivery system for the bakery must do: current problems, rules, priorities and exceptions.",
					discoverableInformation:
						"Menu with flavors, sizes and fillings; each customer's details; delivery date and time; order status tracking; a check of the day's orders; payment methods; dates when delivery isn't possible; history of regular customers.",
					additionalBoundaries:
						"In the first message, say only that orders keep getting lost. Don't say you want a website or how customers should order; let the student find out.",
				},
			},
		},
	},
	{
		id: "clinic-scheduling",
		imagePath: "/templates/clinic-scheduling.svg",
		stakeholderGender: "female",
		avatarAssetVersionId: "avatar-009-formal-feminino:v1",
		conversationBehaviorPreset:
			STAKEHOLDER_CONVERSATION_BEHAVIOR_PRESET.RESERVED_NOVICE,
		cases: {
			"pt-BR": {
				title: "Clínica e agendamentos",
				description:
					"Recepcionista ocupada que controla horários por mensagens.",
				roomName: "Entrevista com a recepcionista da clínica",
				stakeholderName: "Renata",
				promptAuthoring: {
					businessScenario:
						"Uma clínica com três médicos registra agendamentos por mensagens e numa planilha, e a recepção perde alterações de horário e cancelamentos. Renata atende o telefone e o balcão ao mesmo tempo.",
					stakeholderRole: "Recepcionista da clínica",
					interviewGoal:
						"Descobrir o que um sistema de agendamento da clínica precisa fazer: regras, exceções e prioridades da recepção.",
					discoverableInformation:
						"Um horário só vale depois de confirmado por mensagem; não pode haver dois pacientes no mesmo horário; cada médico tem uma agenda e uma duração de consulta diferentes; cancelamentos e remarcações precisam ficar registrados; o paciente recebe lembrete na véspera; quem falta duas vezes seguidas só agenda pelo telefone.",
					additionalBoundaries: "",
				},
			},
			"en-US": {
				title: "Clinic scheduling",
				description:
					"Busy receptionist who manages appointments by text message.",
				roomName: "Interview with the clinic receptionist",
				stakeholderName: "Rachel",
				promptAuthoring: {
					businessScenario:
						"A clinic with three doctors books appointments through text messages and a spreadsheet, and the front desk loses track of time changes and cancellations. Rachel handles the phone and the front desk at the same time.",
					stakeholderRole: "Clinic receptionist",
					interviewGoal:
						"Find out what a scheduling system for the clinic must do: the front desk's rules, exceptions and priorities.",
					discoverableInformation:
						"An appointment only counts once it's confirmed by text; two patients can't share a time slot; each doctor has a different schedule and appointment length; cancellations and rebookings must be recorded; patients get a reminder the day before; anyone who misses two appointments in a row can only book by phone.",
					additionalBoundaries: "",
				},
			},
		},
	},
	{
		id: "store-inventory",
		imagePath: "/templates/store-inventory.svg",
		stakeholderGender: "male",
		avatarAssetVersionId: "avatar-003-formal-masculino:v1",
		conversationBehaviorPreset:
			STAKEHOLDER_CONVERSATION_BEHAVIOR_PRESET.RESERVED_NOVICE,
		cases: {
			"pt-BR": {
				title: "Loja e estoque",
				description:
					"Gerente sério e direto que perde vendas por falta de estoque.",
				roomName: "Entrevista com o gerente de operações",
				stakeholderName: "Marcos",
				promptAuthoring: {
					businessScenario:
						"Uma loja de materiais de construção controla o estoque em planilhas e só descobre a falta de um produto quando o cliente pergunta no balcão. Marcos cuida das compras e dos relatórios da loja.",
					stakeholderRole: "Gerente de operações da loja",
					interviewGoal:
						"Descobrir o que um sistema de controle de estoque da loja precisa fazer: regras de reposição, prioridades e exceções.",
					discoverableInformation:
						"Os 50 produtos mais vendidos respondem por cerca de 70% do faturamento; a contagem física é feita uma vez por mês; cada fornecedor tem um prazo de entrega diferente, de 2 a 15 dias; promoções mudam o consumo de uma semana para outra; ninguém recebe alerta de estoque baixo; produtos com validade, como cimento e cola, precisam sair primeiro.",
					additionalBoundaries: "",
				},
			},
			"en-US": {
				title: "Store inventory",
				description: "No-nonsense manager who loses sales to empty shelves.",
				roomName: "Interview with the operations manager",
				stakeholderName: "Mark",
				promptAuthoring: {
					businessScenario:
						"A hardware store tracks inventory in spreadsheets and only finds out a product is out of stock when a customer asks at the counter. Mark handles purchasing and the store's reports.",
					stakeholderRole: "Store operations manager",
					interviewGoal:
						"Find out what an inventory control system for the store must do: restocking rules, priorities and exceptions.",
					discoverableInformation:
						"The 50 best-selling products bring in about 70% of revenue; a physical count happens once a month; each supplier has a different lead time, from 2 to 15 days; promotions change demand from one week to the next; nobody gets a low-stock alert; products with an expiry date, like cement and glue, must sell first.",
					additionalBoundaries: "",
				},
			},
		},
	},
	{
		id: "school-enrollment",
		imagePath: "/templates/school-enrollment.svg",
		stakeholderGender: "female",
		avatarAssetVersionId: "avatar-007-formal-feminino:v1",
		conversationBehaviorPreset:
			STAKEHOLDER_CONVERSATION_BEHAVIOR_PRESET.SKEPTICAL_NOVICE,
		cases: {
			"pt-BR": {
				title: "Escola e matrículas",
				description:
					"Coordenadora desconfiada depois de um sistema que não deu certo.",
				roomName: "Entrevista com a coordenadora da escola",
				stakeholderName: "Helena",
				promptAuthoring: {
					businessScenario:
						"Uma escola recebe matrículas em papel e por e-mail, e a secretaria refaz o cadastro dos alunos todo ano. Há dois anos a escola comprou um sistema que ninguém conseguiu usar, e Helena ficou com o pé atrás.",
					stakeholderRole: "Coordenadora pedagógica",
					interviewGoal:
						"Descobrir o que um sistema de matrículas da escola precisa fazer: regras, prioridades e exceções do processo.",
					discoverableInformation:
						"Documentos chegam incompletos, e a matrícula fica pendente até chegarem; cada turma tem no máximo 25 alunos; famílias com irmãos na escola têm desconto; a secretaria confere tudo à mão; o prazo de matrícula dura duas semanas e gera filas; alunos antigos têm prioridade sobre os novos até o fim da primeira semana.",
					additionalBoundaries: "",
				},
			},
			"en-US": {
				title: "School enrollment",
				description: "Wary coordinator after a system that didn't work out.",
				roomName: "Interview with the school coordinator",
				stakeholderName: "Helen",
				promptAuthoring: {
					businessScenario:
						"A school takes enrollments on paper and by email, and the office re-enters every student's record each year. Two years ago the school bought a system nobody managed to use, and Helen has been wary ever since.",
					stakeholderRole: "Academic coordinator",
					interviewGoal:
						"Find out what an enrollment system for the school must do: the process's rules, priorities and exceptions.",
					discoverableInformation:
						"Documents arrive incomplete, and an enrollment stays pending until they do; classes are capped at 25 students; families with siblings at the school get a discount; the office checks everything by hand; the enrollment window lasts two weeks and causes lines; returning students have priority over new ones until the end of the first week.",
					additionalBoundaries: "",
				},
			},
		},
	},
	{
		id: "auto-repair",
		imagePath: "/templates/auto-repair.svg",
		stakeholderGender: "male",
		avatarAssetVersionId: "avatar-informal-masculino-camisa-salmao:v1",
		conversationBehaviorPreset:
			STAKEHOLDER_CONVERSATION_BEHAVIOR_PRESET.SKEPTICAL_NOVICE,
		cases: {
			"pt-BR": {
				title: "Oficina mecânica",
				description:
					"Mecânico desconfiado de sistemas, com as ordens de serviço no caderno.",
				roomName: "Entrevista com o dono da oficina",
				stakeholderName: "Valdir",
				promptAuthoring: {
					businessScenario:
						"Valdir tem uma oficina mecânica de bairro há mais de vinte anos. As ordens de serviço ficam num caderno, os clientes ligam o dia todo perguntando se o carro está pronto, e às vezes um serviço é feito antes de o cliente aprovar o orçamento. Valdir acha que caderno não trava e desconfia de quem vem falar de sistema.",
					stakeholderRole: "Dono da oficina mecânica",
					interviewGoal:
						"Descobrir o que um sistema de ordens de serviço da oficina precisa fazer: etapas, regras, prioridades e exceções.",
					discoverableInformation:
						"Nenhum serviço começa sem o cliente aprovar o orçamento; peças encomendadas levam de 2 a 5 dias; o cliente gosta de receber foto da peça com defeito; todo serviço tem garantia de 90 dias; carros de frota de empresas pagam no fim do mês; a oficina tem quatro elevadores e não recebe mais carros do que isso por dia.",
					additionalBoundaries: "",
				},
			},
			"en-US": {
				title: "Auto repair shop",
				description: "Wary mechanic who keeps work orders in a notebook.",
				roomName: "Interview with the auto shop owner",
				stakeholderName: "Walt",
				promptAuthoring: {
					businessScenario:
						"Walt has run a neighborhood auto repair shop for over twenty years. Work orders live in a notebook, customers call all day asking whether their car is ready, and sometimes a job gets done before the customer approves the estimate. Walt figures a notebook never crashes and is wary of anyone pitching software.",
					stakeholderRole: "Auto repair shop owner",
					interviewGoal:
						"Find out what a work order system for the shop must do: steps, rules, priorities and exceptions.",
					discoverableInformation:
						"No job starts until the customer approves the estimate; ordered parts take 2 to 5 days; customers like getting a photo of the faulty part; every job has a 90-day warranty; company fleet cars pay at the end of the month; the shop has four lifts and won't take more cars than that per day.",
					additionalBoundaries: "",
				},
			},
		},
	},
	{
		id: "food-truck",
		imagePath: "/templates/food-truck.svg",
		stakeholderGender: "female",
		avatarAssetVersionId: "avatar-015-informal-feminino:v1",
		conversationBehaviorPreset:
			STAKEHOLDER_CONVERSATION_BEHAVIOR_PRESET.NATURAL_NOVICE,
		cases: {
			"pt-BR": {
				title: "Food truck e pedidos",
				description:
					"Dona de food truck entusiasmada que quer um app que faça tudo.",
				roomName: "Entrevista com a dona do food truck",
				stakeholderName: "Bia",
				promptAuthoring: {
					businessScenario:
						"Bia tem um food truck de lanches que muda de ponto ao longo da semana. Os clientes perguntam pelo Instagram onde o truck vai estar, a fila do almoço é longa, e ela sonha com um aplicativo que faça de tudo.",
					stakeholderRole: "Dona do food truck",
					interviewGoal:
						"Descobrir o que um aplicativo de pedidos do food truck precisa fazer primeiro: problemas, regras, prioridades e exceções.",
					discoverableInformation:
						"O truck fica em três pontos diferentes por semana e divulga a agenda no domingo; o pico é das 12h às 13h30; só duas pessoas trabalham no truck; os ingredientes de alguns lanches acabam antes do fim do dia; o pagamento é por Pix ou cartão; a fidelidade hoje é um cartão de papel com dez carimbos.",
					additionalBoundaries: "",
				},
			},
			"en-US": {
				title: "Food truck orders",
				description:
					"Enthusiastic food truck owner who wants an app that does everything.",
				roomName: "Interview with the food truck owner",
				stakeholderName: "Bea",
				promptAuthoring: {
					businessScenario:
						"Bea runs a sandwich food truck that moves around town during the week. Customers ask on Instagram where the truck will be, the lunch line is long, and she dreams of an app that does everything.",
					stakeholderRole: "Food truck owner",
					interviewGoal:
						"Find out what an ordering app for the food truck must do first: problems, rules, priorities and exceptions.",
					discoverableInformation:
						"The truck parks in three different spots each week and posts the schedule on Sunday; the rush runs from 12:00 to 1:30 p.m.; only two people work on the truck; ingredients for some sandwiches run out before the end of the day; payment is by card or mobile pay; the loyalty program today is a paper card with ten stamps.",
					additionalBoundaries: "",
				},
			},
		},
	},
] as const satisfies readonly InstructorRoomTemplate[];

/** Room and Stakeholder names a template may have filled in; another template may replace them. */
export const INSTRUCTOR_ROOM_TEMPLATE_SUGGESTED_NAMES: readonly string[] =
	INSTRUCTOR_ROOM_TEMPLATES.flatMap((template) =>
		INSTRUCTOR_ROOM_TEMPLATE_LOCALES.flatMap((locale) => [
			template.cases[locale].roomName,
			template.cases[locale].stakeholderName,
		]),
	);

/** The template whose case, in either language, is the one in the draft. */
export function findInstructorRoomAppliedTemplate(businessScenario: string) {
	for (const template of INSTRUCTOR_ROOM_TEMPLATES) {
		for (const locale of INSTRUCTOR_ROOM_TEMPLATE_LOCALES) {
			if (
				template.cases[locale].promptAuthoring.businessScenario ===
				businessScenario
			) {
				return { template, locale };
			}
		}
	}
	return null;
}

/**
 * A voice in the template's language and the Stakeholder's gender, and an
 * avatar of that gender. The Instructor's own choices stay when they already
 * fit; undefined leaves the draft's choice as it is.
 */
export function chooseInstructorRoomTemplateAssets(
	template: InstructorRoomTemplate,
	locale: InstructorRoomTemplateLocale,
	stakeholder: Pick<
		InstructorRoomDraft["stakeholder"],
		"speechProfileId" | "avatarAssetVersionId"
	>,
	assets: RehearsalAssetCatalog,
) {
	const gender = template.stakeholderGender;
	const currentVoice = assets.speechProfiles.find(
		(profile) => profile.id === stakeholder.speechProfileId,
	);
	const voice =
		currentVoice?.locale === locale && currentVoice.gender === gender
			? undefined
			: (assets.speechProfiles.find(
					(profile) => profile.locale === locale && profile.gender === gender,
				) ??
				assets.speechProfiles.find((profile) => profile.locale === locale));
	const currentAvatar = assets.avatars.find(
		(avatar) => avatar.id === stakeholder.avatarAssetVersionId,
	);
	const avatar =
		currentAvatar?.gender === gender
			? undefined
			: (assets.avatars.find(
					(candidate) => candidate.id === template.avatarAssetVersionId,
				) ?? assets.avatars.find((candidate) => candidate.gender === gender));
	return {
		speechProfileId: voice?.id,
		avatarAssetVersionId: avatar?.id,
	};
}
