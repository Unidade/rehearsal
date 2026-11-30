import type { ReactNode } from "react";
import { useSpeechProfilePreviewPlayback } from "@/hooks/useSpeechProfilePreviewPlayback";
import { SPEECH_PROFILE_PREVIEW_SAMPLE } from "@/lib/speech-profile-preview";
import {
	useInstructorRoomAssets,
	useInstructorRoomAuthoring,
} from "./instructor-room-authoring-context";
import { InstructorRoomStakeholderPreview } from "./instructor-room-stakeholder-preview";

type VoicePreview = ReturnType<typeof useSpeechProfilePreviewPlayback>;

/**
 * A step's content beside the sticky Stakeholder preview. The preview and the
 * step's voice controls share one playback, so a voice sample moves the avatar's
 * mouth even when it is played from the voice list.
 */
export function InstructorRoomPreviewLayout({
	children,
}: {
	children: (voicePreview: VoicePreview) => ReactNode;
}) {
	const assets = useInstructorRoomAssets();
	const stakeholder = useInstructorRoomAuthoring(
		(state) => state.editor.draft.stakeholder,
	);
	const framing = useInstructorRoomAuthoring((state) => state.previewFraming);
	const setPreviewFraming = useInstructorRoomAuthoring(
		(state) => state.setPreviewFraming,
	);
	const voicePreview = useSpeechProfilePreviewPlayback();
	const avatar =
		assets.avatars.find(
			(asset) => asset.id === stakeholder.avatarAssetVersionId,
		) ?? assets.avatars[0];
	const background =
		assets.backgrounds.find(
			(asset) => asset.id === stakeholder.backgroundAssetVersionId,
		) ?? assets.backgrounds[0];
	const speechProfile =
		assets.speechProfiles.find(
			(profile) => profile.id === stakeholder.speechProfileId,
		) ?? assets.speechProfiles[0];

	return (
		<div className="grid gap-7 xl:grid-cols-[minmax(0,1fr)_minmax(22rem,0.82fr)]">
			<div className="min-w-0 space-y-6">{children(voicePreview)}</div>
			<InstructorRoomStakeholderPreview
				modelPath={avatar.path}
				backgroundImage={background.path}
				speechProfile={speechProfile}
				firstMessage={stakeholder.firstMessage}
				framing={framing}
				onFramingChange={setPreviewFraming}
				playback={voicePreview.playback}
				lipsyncDriver={voicePreview.lipsyncDriver}
				onPlaySample={(sample) =>
					voicePreview.playSpeechProfilePreview(
						speechProfile.id,
						sample,
						sample === SPEECH_PROFILE_PREVIEW_SAMPLE.FIRST_MESSAGE
							? stakeholder.firstMessage
							: undefined,
					)
				}
				onStopSample={voicePreview.stopSpeechProfilePreview}
			/>
		</div>
	);
}
