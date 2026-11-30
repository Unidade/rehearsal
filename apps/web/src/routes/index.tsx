import { createFileRoute, redirect } from "@tanstack/react-router";

export const Route = createFileRoute("/")({
	beforeLoad: ({ context }) => {
		const { actor } = context;
		if (!actor) {
			throw redirect({
				to: "/login",
				search: { redirect: "/" },
				replace: true,
			});
		}
		throw redirect({
			to: actor.role === "instructor" ? "/instructor" : "/student",
			replace: true,
		});
	},
});
