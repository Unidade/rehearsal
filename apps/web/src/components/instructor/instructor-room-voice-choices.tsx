import type { SpeechProfile } from "@rehearsal/shared/contracts/rehearsal-asset";
import { AudioLines, Check, Play, Square } from "lucide-react";
import { ChoiceCard, ChoiceGroup } from "@/components/shared/choice-group";
import { Spinner } from "@/components/ui/spinner";
import {
	describeSpeechProfileGender,
	describeSpeechProfileLanguage,
	isSpeechProfilePreviewSampleActive,
	SPEECH_PROFILE_PREVIEW_PLAYBACK_STATUS,
	SPEECH_PROFILE_PREVIEW_SAMPLE,
	type SpeechProfilePreviewPlayback,
} from "@/lib/speech-profile-preview";
import { cn } from "@/lib/utils";

/**
 * The Stakeholder's voice catalogue as cards: each shows the voice's name and
 * language, selects on click, and plays its own sample through the preview
 * avatar without changing the selection.
 */
export function InstructorRoomVoiceChoices({
	speechProfiles,
	selectedSpeechProfileId,
	playback,
	onSelectSpeechProfile,
	onPlayVoiceSample,
	onStopVoiceSample,
}: {
	speechProfiles: readonly SpeechProfile[];
	selectedSpeechProfileId: string;
	playback: SpeechProfilePreviewPlayback;
	onSelectSpeechProfile: (speechProfileId: string) => void;
	onPlayVoiceSample: (speechProfileId: string) => void;
	onStopVoiceSample: () => void;
}) {
	return (
		<fieldset>
			<legend className="mb-1 flex items-center gap-2 text-sm font-medium">
				<AudioLines className="size-4" />
				Voz e idioma do stakeholder
			</legend>
			<p className="mb-3 text-xs leading-5 text-muted-foreground">
				O idioma da voz define o idioma da conversa e do rascunho que a IA gera.
			</p>
			<ChoiceGroup
				aria-label="Voz"
				value={selectedSpeechProfileId}
				onValueChange={onSelectSpeechProfile}
				className="grid gap-2 sm:grid-cols-2"
			>
				{speechProfiles.map((profile) => {
					const selected = profile.id === selectedSpeechProfileId;
					const active = isSpeechProfilePreviewSampleActive(
						playback,
						profile.id,
						SPEECH_PROFILE_PREVIEW_SAMPLE.VOICE_SAMPLE,
					);
					const loading =
						active &&
						playback.status === SPEECH_PROFILE_PREVIEW_PLAYBACK_STATUS.LOADING;
					const failed =
						playback.status === SPEECH_PROFILE_PREVIEW_PLAYBACK_STATUS.FAILED &&
						playback.speechProfileId === profile.id &&
						playback.sample === SPEECH_PROFILE_PREVIEW_SAMPLE.VOICE_SAMPLE;
					return (
						<div
							key={profile.id}
							className={cn(
								"relative flex items-center gap-3 rounded-xl border p-3 transition-colors",
								selected
									? "border-foreground bg-secondary"
									: "border-border hover:bg-secondary/60",
							)}
						>
							<ChoiceCard
								value={profile.id}
								className="min-w-0 flex-1 rounded-lg text-left after:absolute after:inset-0 after:rounded-xl focus-visible:outline-none focus-visible:after:ring-3 focus-visible:after:ring-ring/40"
							>
								<span className="flex items-center gap-1.5 text-sm font-medium">
									{profile.voiceName}
									{selected ? <Check className="size-3.5" /> : null}
								</span>
								<span className="mt-0.5 block text-xs text-muted-foreground">
									{describeSpeechProfileLanguage(profile.locale)} ·{" "}
									{describeSpeechProfileGender(profile.gender)}
								</span>
								{failed ? (
									<span
										role="alert"
										className="mt-1 block text-xs text-destructive"
									>
										{playback.message}
									</span>
								) : null}
							</ChoiceCard>
							<button
								type="button"
								onClick={() =>
									active ? onStopVoiceSample() : onPlayVoiceSample(profile.id)
								}
								aria-label={
									active
										? `Parar amostra da voz ${profile.voiceName}`
										: `Ouvir amostra da voz ${profile.voiceName}`
								}
								className={cn(
									"relative z-10 flex size-9 shrink-0 items-center justify-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/40 active:scale-95",
									active
										? "border-foreground bg-foreground text-background"
										: "border-border bg-background hover:bg-secondary",
								)}
							>
								{loading ? (
									<Spinner />
								) : active ? (
									<Square className="size-3.5 fill-current" />
								) : (
									<Play className="size-4 translate-x-px fill-current" />
								)}
							</button>
						</div>
					);
				})}
			</ChoiceGroup>
		</fieldset>
	);
}
