import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { StudentShell } from "@/components/student/student-shell";

export const Route = createFileRoute("/_authenticated/student")({
	beforeLoad: ({ context }) => {
		if (context.actor.role !== "student") {
			throw redirect({ to: "/forbidden", replace: true });
		}
	},
	component: StudentLayout,
});

function StudentLayout() {
	const { actor } = Route.useRouteContext();
	return (
		<StudentShell email={actor.email}>
			<Outlet />
		</StudentShell>
	);
}
