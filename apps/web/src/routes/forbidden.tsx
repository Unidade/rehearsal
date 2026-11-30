import { createFileRoute, Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@/components/ui/card";

export const Route = createFileRoute("/forbidden")({
	component: ForbiddenPage,
});

function ForbiddenPage() {
	return (
		<main className="flex min-h-dvh items-center justify-center bg-secondary/40 px-6 py-12">
			<Card className="w-full max-w-md">
				<CardHeader>
					<CardTitle>Acesso não permitido</CardTitle>
					<CardDescription>
						Esta área pertence a outro perfil de acesso.
					</CardDescription>
				</CardHeader>
				<CardContent>
					<Button nativeButton={false} render={<Link to="/" />}>
						Ir para minha área
					</Button>
				</CardContent>
			</Card>
		</main>
	);
}
