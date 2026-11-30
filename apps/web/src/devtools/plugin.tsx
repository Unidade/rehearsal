import type { TanStackDevtoolsReactPlugin } from "@tanstack/react-devtools";
import { RehearsalDevtools } from "./RehearsalDevtools";

const rehearsalDevtoolsPlugin: TanStackDevtoolsReactPlugin = {
	id: "rehearsal",
	name: "Rehearsal",
	render: <RehearsalDevtools />,
};

export default rehearsalDevtoolsPlugin;
