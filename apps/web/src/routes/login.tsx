import { createFileRoute, redirect, useRouter } from "@tanstack/react-router";
import type { FormEvent } from "react";
import { useId, useState } from "react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { authClient } from "@/lib/auth-client";
import { clearRehearsalSessionState } from "@/lib/rehearsal-session-transition";

export const Route = createFileRoute("/login")({
	validateSearch: (search) => loginSearchSchema.parse(search),
	beforeLoad: ({ context }) => {
		if (context.actor) throw redirect({ to: "/", replace: true });
	},
	head: () => ({ meta: [{ title: "Entrar | Rehearsal" }] }),
	component: LoginPage,
});

const loginSearchSchema = z.object({
	redirect: z
		.string()
		.refine((value) => value.startsWith("/") && !value.startsWith("//"))
		.catch("/"),
});

function LoginPage() {
	const router = useRouter();
	const search = Route.useSearch();
	const emailId = useId();
	const passwordId = useId();
	const [isSigningIn, setIsSigningIn] = useState(false);
	const [authError, setAuthError] = useState<string | null>(null);

	async function handleSignIn(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		setAuthError(null);
		setIsSigningIn(true);
		const form = new FormData(event.currentTarget);

		try {
			const result = await authClient.signIn.email({
				email: String(form.get("email") ?? "").trim(),
				password: String(form.get("password") ?? ""),
			});

			if (result.error) {
				setAuthError(
					result.error.code === "INVALID_EMAIL_OR_PASSWORD"
						? "E-mail ou senha inválidos. Confira os dados e tente novamente."
						: "Não foi possível entrar agora. Tente novamente em instantes.",
				);
				return;
			}

			clearRehearsalSessionState(router);
			router.history.push(search.redirect);
		} catch {
			setAuthError(
				"Não foi possível entrar agora. Tente novamente em instantes.",
			);
		} finally {
			setIsSigningIn(false);
		}
	}

	return (
		<main className="flex min-h-dvh items-center justify-center bg-[#f7f8fa] px-5 py-10">
			<section className="w-full max-w-[26rem] rounded-2xl border border-slate-200 bg-white px-6 py-8 shadow-[0_12px_40px_rgba(15,23,42,0.06)] sm:px-9 sm:py-10">
				<div className="mb-9 flex items-center gap-3">
					<img
						src="/brand/rehearsal_mark.png"
						alt=""
						aria-hidden="true"
						className="size-11 object-contain"
					/>
					<span className="text-xl font-semibold tracking-tight text-slate-950">
						Rehearsal
					</span>
				</div>

				<header className="mb-7">
					<h1 className="text-2xl font-semibold tracking-tight text-slate-950">
						Entrar
					</h1>
					<p className="mt-2 text-sm leading-6 text-slate-500">
						Use as credenciais fornecidas pela sua instituição.
					</p>
				</header>

				<form onSubmit={handleSignIn} className="space-y-5">
					<div className="space-y-2">
						<label
							htmlFor={emailId}
							className="text-sm font-medium text-slate-800"
						>
							E-mail
						</label>
						<Input
							id={emailId}
							name="email"
							type="email"
							autoComplete="username"
							placeholder="seu.email@instituicao.edu.br"
							className="h-11 rounded-lg border-slate-300 bg-white text-slate-950 placeholder:text-slate-400 focus-visible:border-blue-500 focus-visible:ring-blue-100"
							disabled={isSigningIn}
							required
							autoFocus
						/>
					</div>

					<div className="space-y-2">
						<label
							htmlFor={passwordId}
							className="text-sm font-medium text-slate-800"
						>
							Senha
						</label>
						<Input
							id={passwordId}
							name="password"
							type="password"
							autoComplete="current-password"
							className="h-11 rounded-lg border-slate-300 bg-white text-slate-950 focus-visible:border-blue-500 focus-visible:ring-blue-100"
							disabled={isSigningIn}
							required
						/>
					</div>

					{authError ? (
						<p
							role="alert"
							aria-live="polite"
							className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-3 text-sm leading-5 text-red-700"
						>
							{authError}
						</p>
					) : null}

					<Button
						type="submit"
						className="h-11 w-full rounded-lg bg-[#176fe5] font-medium text-white hover:bg-[#125fc8]"
						disabled={isSigningIn}
					>
						{isSigningIn ? "Entrando…" : "Entrar"}
					</Button>
				</form>
			</section>
		</main>
	);
}
