import {
	ANSWER_TYPE,
	FEEDBACK_SOURCE,
	REHEARSAL_MESSAGE_PROVENANCE,
	REHEARSAL_MESSAGE_ROLE,
	SUBMISSION_JUDGMENT,
	type Activity,
	type ActivityResponseJudgment,
	type RehearsalMessageRole,
} from "@rehearsal/shared";
import type {
	ActivityResponseEvidence,
	ActivityResponseReviewCommand,
} from "@rehearsal/shared/contracts/activity-response";
import type { RehearsalReview } from "@rehearsal/shared/contracts/review";
import { createFileRoute, Link } from "@tanstack/react-router";
import { type FormEvent, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import {
	getRoomEvidence,
	reviewActivityResponse,
	reviewRehearsal,
} from "@/api/reviews";
import { requireRehearsalApiData } from "@/lib/api-client";
import { requireRouteRehearsalApiData } from "@/lib/route-api-data";

export const Route = createFileRoute(
	"/_authenticated/instructor/$roomId/evidence",
)({
	loader: async ({ abortController, location, params }) =>
		requireRouteRehearsalApiData(
			await getRoomEvidence(params.roomId, abortController.signal),
			location.href,
		),
	component: EvidencePage,
});

const JUDGMENT_LABEL = {
	[SUBMISSION_JUDGMENT.CORRECT]: "Correta",
	[SUBMISSION_JUDGMENT.PARTIAL]: "Parcial",
	[SUBMISSION_JUDGMENT.INCORRECT]: "Incorreta",
} satisfies Record<ActivityResponseJudgment, string>;

const REHEARSAL_MESSAGE_ROLE_LABEL = {
	[REHEARSAL_MESSAGE_ROLE.STUDENT]: "Estudante",
	[REHEARSAL_MESSAGE_ROLE.STAKEHOLDER]: "Stakeholder",
	[REHEARSAL_MESSAGE_ROLE.SYSTEM]: "Sistema",
} satisfies Record<RehearsalMessageRole, string>;

function EvidencePage() {
	const { activities, rehearsals } = Route.useLoaderData();
	const { roomId } = Route.useParams();
	return (
		<main className="mx-auto min-h-dvh max-w-3xl p-6">
			<div className="mb-5 flex items-center justify-between">
				<h1 className="text-2xl font-bold">Evidências</h1>
				<Button
					nativeButton={false}
					variant="outline"
					render={<Link to="/instructor" />}
				>
					Voltar
				</Button>
			</div>
			<div className="space-y-4">
				{rehearsals.map(({ rehearsal, messages, activityResponses }) => (
					<Card key={rehearsal.id}>
						<CardHeader>
							<CardTitle>{rehearsal.student.name}</CardTitle>
							<p className="text-xs text-muted-foreground">
								{rehearsal.student.email} ·{" "}
								{rehearsal.review ? "parecer enviado" : "sem parecer"}
							</p>
						</CardHeader>
						<CardContent className="space-y-4">
							<div className="space-y-2">
								{messages.map((message) => (
									<div
										key={message.id}
										className="rounded-md border p-2 text-sm"
									>
										<div className="flex justify-between gap-2">
											<strong>
												{REHEARSAL_MESSAGE_ROLE_LABEL[message.role]}
											</strong>
											{message.provenance ===
											REHEARSAL_MESSAGE_PROVENANCE.CLIENT_REPORTED ? (
												<span className="text-xs text-muted-foreground">
													Transcrição informada pelo cliente
												</span>
											) : null}
										</div>
										<p>{message.content}</p>
									</div>
								))}
							</div>
							<div className="space-y-2">
								{activityResponses.map((activityResponse) => (
									<ActivityResponseRow
										key={activityResponse.id}
										roomId={roomId}
										activity={activities.find(
											(activity) => activity.id === activityResponse.activityId,
										)}
										activityResponse={activityResponse}
									/>
								))}
								{activityResponses.length === 0 ? (
									<p className="text-xs text-muted-foreground">
										Nenhuma atividade respondida.
									</p>
								) : null}
							</div>
							<RehearsalReviewForm
								roomId={roomId}
								rehearsalId={rehearsal.id}
								initialReview={rehearsal.review}
							/>
						</CardContent>
					</Card>
				))}
				{rehearsals.length === 0 ? (
					<p className="text-sm text-muted-foreground">
						Ainda não há ensaios nesta sala.
					</p>
				) : null}
			</div>
		</main>
	);
}

/** The Student's words, or the label of the option they chose. */
function describeActivityResponseAnswer(
	answer: ActivityResponseEvidence["answer"],
	activity: Activity | undefined,
) {
	if (answer.type === ANSWER_TYPE.FREE_TEXT) return answer.value;
	const options =
		activity?.type === ANSWER_TYPE.SINGLE_CHOICE
			? activity.configuration.options
			: [];
	return (
		options.find((option) => option.id === answer.optionId)?.label ??
		"Alternativa removida da atividade"
	);
}

function ActivityResponseRow({
	roomId,
	activity,
	activityResponse,
}: {
	roomId: string;
	activity: Activity | undefined;
	activityResponse: ActivityResponseEvidence;
}) {
	const [feedback, setFeedback] = useState(activityResponse.feedback ?? null);
	const [saving, setSaving] = useState(false);
	const isFreeText = activityResponse.answer.type === ANSWER_TYPE.FREE_TEXT;

	async function grade(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const form = new FormData(event.currentTarget);
		const judgment = form.get("judgment") as ActivityResponseJudgment;
		const message = String(form.get("message") ?? "").trim();
		setSaving(true);
		try {
			const review: ActivityResponseReviewCommand = {
				expectedRevision: activityResponse.revision,
				judgment,
			};
			if (message) review.message = message;
			const updated = requireRehearsalApiData(
				await reviewActivityResponse(roomId, activityResponse.id, review),
			);
			setFeedback(updated.feedback ?? null);
		} finally {
			setSaving(false);
		}
	}

	return (
		<div className="rounded-md border p-2 text-sm space-y-2">
			<div>
				<p className="font-medium">
					{activity?.title ?? (isFreeText ? "Texto livre" : "Escolha única")}
				</p>
				{activity ? (
					<p className="text-xs text-muted-foreground">
						{activity.configuration.prompt}
					</p>
				) : null}
			</div>
			<p className="whitespace-pre-wrap">
				{describeActivityResponseAnswer(activityResponse.answer, activity)}
			</p>
			{feedback ? (
				<p className="text-xs text-muted-foreground">
					{JUDGMENT_LABEL[feedback.judgment]}
					{feedback.message ? ` · ${feedback.message}` : ""} ·{" "}
					{feedback.source === FEEDBACK_SOURCE.AUTO
						? "correção automática"
						: "avaliação do instrutor"}
				</p>
			) : null}
			{isFreeText ? (
				<form onSubmit={grade} className="flex flex-wrap items-center gap-2">
					<select
						name="judgment"
						defaultValue={feedback?.judgment ?? SUBMISSION_JUDGMENT.CORRECT}
						className="rounded-md border bg-background p-1 text-xs"
					>
						{Object.entries(JUDGMENT_LABEL).map(([value, label]) => (
							<option key={value} value={value}>
								{label}
							</option>
						))}
					</select>
					<input
						name="message"
						defaultValue={feedback?.message ?? ""}
						placeholder="Comentário para o estudante"
						className="min-w-40 flex-1 rounded-md border bg-background p-1 text-xs"
					/>
					<Button type="submit" size="sm" variant="outline" disabled={saving}>
						{saving ? "Salvando..." : "Avaliar"}
					</Button>
				</form>
			) : null}
		</div>
	);
}

function RehearsalReviewForm({
	roomId,
	rehearsalId,
	initialReview,
}: {
	roomId: string;
	rehearsalId: string;
	initialReview: RehearsalReview | null;
}) {
	const [review, setReview] = useState(initialReview);
	const [saving, setSaving] = useState(false);

	async function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const form = new FormData(event.currentTarget);
		const strengths = String(form.get("strengths") ?? "").trim() || null;
		const improvements = String(form.get("improvements") ?? "").trim() || null;
		if (!strengths && !improvements) return;
		setSaving(true);
		try {
			const result = requireRehearsalApiData(
				await reviewRehearsal(roomId, rehearsalId, { strengths, improvements }),
			);
			setReview(result.review);
		} finally {
			setSaving(false);
		}
	}

	return (
		<form onSubmit={submit} className="space-y-2 rounded-md border p-3">
			<p className="text-sm font-medium">Parecer sobre a conversa</p>
			<Textarea
				name="strengths"
				defaultValue={review?.strengths ?? ""}
				placeholder="O que o estudante fez bem"
			/>
			<Textarea
				name="improvements"
				defaultValue={review?.improvements ?? ""}
				placeholder="O que pode melhorar"
			/>
			<div className="flex items-center gap-2">
				<Button type="submit" size="sm" disabled={saving}>
					{saving
						? "Salvando..."
						: review
							? "Atualizar parecer"
							: "Enviar parecer"}
				</Button>
				{review?.reviewedAt ? (
					<span className="text-xs text-muted-foreground">
						Atualizado em {new Date(review.reviewedAt).toLocaleString("pt-BR")}
					</span>
				) : null}
			</div>
		</form>
	);
}
