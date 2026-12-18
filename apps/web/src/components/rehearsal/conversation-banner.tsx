import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

/**
 * Where a conversation problem shows: above the voice dock, inside the live
 * card, or in the banner under the header. Below `lg` the stage has no room
 * for a message, so the banner replaces the other two. CSS picks one, so
 * assistive technology never gets two.
 */
export type RehearsalConversationProblemPlacement = "dock" | "card" | "banner";

/** Sits in the page flow under the header, so it covers nothing. */
export function RehearsalConversationBanner({
	icon: Icon,
	children,
	action,
}: {
	icon: LucideIcon;
	children: ReactNode;
	action?: ReactNode;
}) {
	return (
		<div className="flex shrink-0 items-center gap-2.5 border-b border-destructive/30 bg-destructive/10 px-4 py-2.5 text-sm leading-5 lg:hidden">
			<Icon
				className="mt-0.5 size-4 shrink-0 self-start text-destructive"
				aria-hidden
			/>
			<p role="alert" className="min-w-0 flex-1">
				{children}
			</p>
			{action}
		</div>
	);
}
