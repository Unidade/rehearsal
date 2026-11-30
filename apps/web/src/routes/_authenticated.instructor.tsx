import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { InstructorShell } from "@/components/instructor/instructor-shell";

export const Route = createFileRoute("/_authenticated/instructor")({
	beforeLoad: ({ context }) => {
		if (context.actor.role !== "instructor") {
			throw redirect({ to: "/forbidden", replace: true });
		}
	},
	component: InstructorLayout,
});

function InstructorLayout() {
	const { actor } = Route.useRouteContext();
	return (
		<InstructorShell email={actor.email}>
			<Outlet />
		</InstructorShell>
	);
}
