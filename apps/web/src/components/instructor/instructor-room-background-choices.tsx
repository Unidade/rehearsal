import { Check, ImageIcon } from "lucide-react";
import { ChoiceCard, ChoiceGroup } from "@/components/shared/choice-group";
import { INSTRUCTOR_ROOM_DRAFT_COMMAND } from "@/lib/instructor-room-draft";
import { cn } from "@/lib/utils";
import {
	useInstructorRoomAssets,
	useInstructorRoomAuthoring,
} from "./instructor-room-authoring-context";

/** The environment the Student meets the Stakeholder in. */
export function InstructorRoomBackgroundChoices() {
	const { backgrounds } = useInstructorRoomAssets();
	const selectedBackgroundId = useInstructorRoomAuthoring(
		(state) => state.editor.draft.stakeholder.backgroundAssetVersionId,
	);
	const applyDraftCommand = useInstructorRoomAuthoring(
		(state) => state.applyDraftCommand,
	);
	return (
		<fieldset>
			<legend className="mb-3 flex items-center gap-2 text-sm font-medium">
				<ImageIcon className="size-4" />
				Ambiente
			</legend>
			<ChoiceGroup
				aria-label="Ambiente"
				value={selectedBackgroundId}
				onValueChange={(id) =>
					applyDraftCommand({
						type: INSTRUCTOR_ROOM_DRAFT_COMMAND.UPDATE_STAKEHOLDER,
						change: { backgroundAssetVersionId: id },
					})
				}
				className="grid grid-cols-2 gap-2 sm:grid-cols-3"
			>
				{backgrounds.map((background) => {
					const selected = background.id === selectedBackgroundId;
					return (
						<ChoiceCard
							key={background.id}
							value={background.id}
							className={cn(
								"overflow-hidden rounded-xl border text-left transition-colors focus-visible:ring-3 focus-visible:ring-ring/40",
								selected ? "border-foreground" : "border-border",
							)}
						>
							<img
								src={background.path}
								alt=""
								loading="lazy"
								className="aspect-[16/8] w-full object-cover"
							/>
							<span className="flex items-center justify-between px-3 py-2 text-xs font-medium">
								{background.label}
								{selected ? <Check className="size-3.5" /> : null}
							</span>
						</ChoiceCard>
					);
				})}
			</ChoiceGroup>
		</fieldset>
	);
}
