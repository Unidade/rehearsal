import { INSTRUCTOR_ROOM_DRAFT_COMMAND } from "@/lib/instructor-room-draft";
import { SPEECH_PROFILE_PREVIEW_SAMPLE } from "@/lib/speech-profile-preview";
import { InstructorRoomAvatarChoices } from "./instructor-room-avatar-choices";
import {
	useInstructorRoomAssets,
	useInstructorRoomAuthoring,
} from "./instructor-room-authoring-context";
import { InstructorRoomBackgroundChoices } from "./instructor-room-background-choices";
import { InstructorRoomPreviewLayout } from "./instructor-room-preview-layout";
import { InstructorRoomVoiceChoices } from "./instructor-room-voice-choices";

/** How the Stakeholder looks and sounds: avatar, voice and environment. */
export function InstructorRoomAppearanceStep() {
	return (
		<InstructorRoomPreviewLayout>
			{(voicePreview) => (
				<>
					<InstructorRoomAvatarChoices />
					<InstructorRoomVoiceSection voicePreview={voicePreview} />
					<InstructorRoomBackgroundChoices />
				</>
			)}
		</InstructorRoomPreviewLayout>
	);
}

function InstructorRoomVoiceSection({
	voicePreview,
}: {
	voicePreview: Parameters<
		Parameters<typeof InstructorRoomPreviewLayout>[0]["children"]
	>[0];
}) {
	const { speechProfiles } = useInstructorRoomAssets();
	const speechProfileId = useInstructorRoomAuthoring(
		(state) => state.editor.draft.stakeholder.speechProfileId,
	);
	const voiceEnabled = useInstructorRoomAuthoring(
		(state) => state.editor.draft.stakeholder.voiceEnabled,
	);
	const applyDraftCommand = useInstructorRoomAuthoring(
		(state) => state.applyDraftCommand,
	);
	const updateStakeholder = (
		change: Partial<{ speechProfileId: string; voiceEnabled: boolean }>,
	) =>
		applyDraftCommand({
			type: INSTRUCTOR_ROOM_DRAFT_COMMAND.UPDATE_STAKEHOLDER,
			change,
		});
	return (
		<div className="space-y-4">
			<InstructorRoomVoiceChoices
				speechProfiles={speechProfiles}
				selectedSpeechProfileId={speechProfileId}
				playback={voicePreview.playback}
				onSelectSpeechProfile={(id) =>
					updateStakeholder({ speechProfileId: id })
				}
				onPlayVoiceSample={(id) =>
					voicePreview.playSpeechProfilePreview(
						id,
						SPEECH_PROFILE_PREVIEW_SAMPLE.VOICE_SAMPLE,
					)
				}
				onStopVoiceSample={voicePreview.stopSpeechProfilePreview}
			/>
			<label className="flex items-start gap-3 rounded-2xl border border-border bg-muted/35 px-5 py-4 text-sm">
				<input
					type="checkbox"
					className="mt-1"
					checked={voiceEnabled}
					onChange={(event) =>
						updateStakeholder({ voiceEnabled: event.target.checked })
					}
				/>
				<span>
					<span className="font-medium">
						Permitir que os alunos usem voz nesta sala
					</span>
					<span className="mt-0.5 block text-xs leading-5 text-muted-foreground">
						{voiceEnabled
							? "A conversa começa por voz; o aluno testa o microfone antes de iniciar e também pode escrever."
							: "A conversa ficará disponível apenas por texto e o microfone nunca é pedido."}
					</span>
				</span>
			</label>
		</div>
	);
}
