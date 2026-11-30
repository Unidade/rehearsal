import {
	createFileRoute,
	Link,
	useNavigate,
	useRouter,
} from "@tanstack/react-router";
import { AlertCircle, ArrowLeft, KeyRound } from "lucide-react";
import { type FormEvent, useState } from "react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { studentJoinPageDictionary, usePageTranslations } from "@/localization";
import { StatusCodes } from "http-status-codes";
import { enterRehearsal } from "@/api/rehearsals";
import {
	REHEARSAL_API_FAILURE_KIND,
	type RehearsalApiFailure,
} from "@/lib/api-client";

export const Route = createFileRoute("/_authenticated/student/join")({
	head: ({ match }) => ({
		meta: [
			{
				title: `${studentJoinPageDictionary[match.context.locale].studentJoinPageTitle} | Rehearsal`,
			},
		],
	}),
	component: JoinRoomPage,
});

/**
 * Fastify owns the entry rules; this only translates its refusals into
 * messages the Student can act on.
 */
function describeInvitationEntryFailure(failure: RehearsalApiFailure): string {
	if (failure.kind === REHEARSAL_API_FAILURE_KIND.HTTP) {
		if (failure.status === StatusCodes.NOT_FOUND)
			return "Código de convite não encontrado.";
		if (failure.status === StatusCodes.FORBIDDEN)
			return "Este código não permite entrar nesta sala.";
	}
	return "Não foi possível entrar agora. Tente novamente.";
}

function JoinRoomPage() {
	const t = usePageTranslations(studentJoinPageDictionary);
	const navigate = useNavigate();
	const router = useRouter();
	const [code, setCode] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [isJoining, setJoining] = useState(false);

	async function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const normalized = code.trim();
		if (!normalized) {
			setError(t.studentJoinInvitationCodeRequiredError);
			return;
		}

		setJoining(true);
		setError(null);
		try {
			const result = await enterRehearsal(normalized);
			if (!result.ok) {
				setError(describeInvitationEntryFailure(result.failure));
				return;
			}
			// Entering may have created the Rehearsal, so the cached
			// "Minhas rehearsals" loader data is now stale.
			await router.invalidate();
			await navigate({ to: "/student" });
		} catch {
			setError(t.studentJoinRoomFailureMessage);
		} finally {
			setJoining(false);
		}
	}

	return (
		<div className="mx-auto max-w-xl space-y-7">
			<header>
				<Link
					to="/student"
					className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
				>
					<ArrowLeft className="size-4" /> {t.studentJoinBackNavigationLabel}
				</Link>
				<h1
					tabIndex={-1}
					className="mt-4 text-3xl font-semibold tracking-tight sm:text-4xl"
				>
					{t.studentJoinPageTitle}
				</h1>
				<p className="mt-2 text-sm leading-6 text-muted-foreground">
					{t.studentJoinPageDescription}
				</p>
			</header>

			<form
				onSubmit={submit}
				className="space-y-5 rounded-2xl border border-border bg-card p-6"
				noValidate
			>
				<div className="space-y-2">
					<label htmlFor="invitation-code" className="text-sm font-medium">
						{t.studentJoinInvitationCodeFieldLabel}
					</label>
					<Input
						id="invitation-code"
						value={code}
						onChange={(event) => {
							setCode(event.target.value);
							setError(null);
						}}
						placeholder={t.studentJoinInvitationCodePlaceholder}
						autoComplete="off"
						autoCapitalize="none"
						spellCheck={false}
						aria-invalid={error ? true : undefined}
						aria-describedby={error ? "invitation-error" : undefined}
						disabled={isJoining}
						className="font-mono"
					/>
					{error ? (
						<p
							id="invitation-error"
							role="alert"
							className="flex items-start gap-2 text-sm text-destructive"
						>
							<AlertCircle className="mt-0.5 size-4 shrink-0" />
							{error}
						</p>
					) : null}
				</div>

				<div className="flex flex-wrap items-center gap-3">
					<Button type="submit" disabled={isJoining} className="h-11 px-5">
						<KeyRound className="size-4" />
						{isJoining
							? t.studentJoinSubmittingStatusLabel
							: t.studentJoinSubmitActionLabel}
					</Button>
					<Link
						to="/student"
						className={cn(
							buttonVariants({ variant: "ghost" }),
							"h-11 px-4 text-muted-foreground",
						)}
					>
						{t.studentJoinCancelActionLabel}
					</Link>
				</div>
			</form>
		</div>
	);
}
