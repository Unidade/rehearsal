import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { StudentActiveTabGate } from "@/components/student/student-active-tab-gate";

export const Route = createFileRoute("/_authenticated")({
	beforeLoad: ({ context, location }) => {
		const { actor } = context;
		if (!actor) {
			throw redirect({
				to: "/login",
				search: { redirect: location.href },
				replace: true,
			});
		}
		return { actor };
	},
	component: AuthenticatedLayout,
});

function AuthenticatedLayout() {
	const { actor } = Route.useRouteContext();
	return actor.role === "student" ? (
		<StudentActiveTabGate>
			<Outlet />
		</StudentActiveTabGate>
	) : (
		<Outlet />
	);
}
