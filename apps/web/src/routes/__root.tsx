import { DEFAULT_UI_LOCALE } from "@rehearsal/shared";
import { TanStackDevtools } from "@tanstack/react-devtools";
import {
	createRootRoute,
	type ErrorComponentProps,
	HeadContent,
	isNotFound,
	Link,
	Outlet,
} from "@tanstack/react-router";
import { useEffect } from "react";
import { TanStackRouterDevtoolsPanel } from "@tanstack/react-router-devtools";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import RehearsalDevtoolsPlugin from "@/devtools/plugin";
import { getRehearsalSessionActor } from "@/api/session";
import { requireRehearsalApiData } from "@/lib/api-client";

export const Route = createRootRoute({
	// The only session fetch in the tree, once per navigation. Descendant routes
	// read `actor` and `locale` from context, and `router.invalidate()` after
	// sign-in, sign-out, or a locale change re-runs it.
	beforeLoad: async ({ abortController }) => {
		const actor = requireRehearsalApiData(
			await getRehearsalSessionActor(abortController.signal),
		);
		return { actor, locale: actor?.locale ?? DEFAULT_UI_LOCALE };
	},
	head: () => ({ meta: [{ title: "Rehearsal" }] }),
	component: RootComponent,
	errorComponent: RootErrorComponent,
	notFoundComponent: RootNotFoundComponent,
});

/** `index.html` is static, so the actor's locale reaches `<html lang>` here. */
function DocumentLanguage() {
	const { locale } = Route.useRouteContext();
	useEffect(() => {
		document.documentElement.lang = locale;
	}, [locale]);
	return null;
}

function RootComponent() {
	return (
		<>
			{/* React 19 hoists the route-managed <title> and <meta> into <head>. */}
			<HeadContent />
			<DocumentLanguage />
			<TooltipProvider>
				<Outlet />
			</TooltipProvider>
			<TanStackDevtools
				config={{
					position: "bottom-right",
				}}
				plugins={[
					RehearsalDevtoolsPlugin,
					{
						name: "Tanstack Router",
						render: <TanStackRouterDevtoolsPanel />,
					},
				]}
			/>
		</>
	);
}

function RootErrorComponent({ error, reset }: ErrorComponentProps) {
	if (isNotFound(error)) {
		return (
			<ErrorScreen
				title="Página não encontrada"
				description="A página que você tentou acessar não existe."
				actions={
					<Button nativeButton={false} render={<Link to="/" />}>
						Ir para início
					</Button>
				}
			/>
		);
	}

	const detail =
		error instanceof Error
			? error.message || "Ocorreu um erro inesperado."
			: "Ocorreu um erro inesperado.";

	return (
		<ErrorScreen
			title="Algo deu errado"
			description="Não foi possível concluir esta ação."
			detail={detail}
			actions={
				<div className="flex flex-wrap items-center justify-center gap-2">
					<Button type="button" onClick={reset}>
						Tentar novamente
					</Button>
					<Button
						nativeButton={false}
						variant="outline"
						render={<Link to="/" />}
					>
						Ir para início
					</Button>
				</div>
			}
		/>
	);
}

function RootNotFoundComponent() {
	return (
		<ErrorScreen
			title="Página não encontrada"
			description="A rota solicitada não foi encontrada."
			actions={
				<Button nativeButton={false} render={<Link to="/" />}>
					Ir para início
				</Button>
			}
		/>
	);
}

function ErrorScreen({
	title,
	description,
	detail,
	actions,
}: {
	title: string;
	description: string;
	detail?: string;
	actions: React.ReactNode;
}) {
	return (
		<div className="flex min-h-dvh items-center justify-center bg-background px-6 py-10">
			<div className="w-full max-w-xl rounded-2xl border border-border bg-card p-8 shadow-sm">
				<h1 className="font-slab text-2xl font-bold tracking-tight text-foreground">
					{title}
				</h1>
				<p className="mt-3 font-sans text-sm text-muted-foreground">
					{description}
				</p>
				{detail ? (
					<p className="mt-4 rounded-md border border-border/60 bg-secondary/40 px-3 py-2 font-mono text-xs text-foreground/80">
						{detail}
					</p>
				) : null}
				<div className="mt-6">{actions}</div>
			</div>
		</div>
	);
}
