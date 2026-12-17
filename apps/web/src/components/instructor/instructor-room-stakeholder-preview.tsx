import type { SpeechProfile } from "@rehearsal/shared/contracts/rehearsal-asset";
import {
	Box,
	Eye,
	MessageSquareText,
	Move3d,
	PersonStanding,
	Play,
	Square,
} from "lucide-react";
import { useState } from "react";
import { AvatarScene } from "@/components/avatar/AvatarScene";
import {
	AVATAR_SCENE_FRAMING,
	type AvatarSceneFraming,
} from "@/components/avatar/avatar-scene-framing";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { createAvatarSceneKey } from "@/lib/avatar-scene-reports";
import type { AvatarLipsyncDriver } from "@/lib/lipsync";
import {
	describeSpeechProfileLanguage,
	isSpeechProfilePreviewSampleActive,
	SPEECH_PROFILE_PREVIEW_PLAYBACK_STATUS,
	SPEECH_PROFILE_PREVIEW_SAMPLE,
	type SpeechProfilePreviewPlayback,
	type SpeechProfilePreviewSample,
} from "@/lib/speech-profile-preview";
import { cn } from "@/lib/utils";

const STAKEHOLDER_PREVIEW_FRAMING_CHOICES = [
	{
		framing: AVATAR_SCENE_FRAMING.STUDENT_VIEW,
		label: "Visão do estudante",
		icon: Eye,
		hint: "Mesmo enquadramento e ambiente que o estudante verá durante a rehearsal.",
	},
	{
		framing: AVATAR_SCENE_FRAMING.FULL_BODY,
		label: "Corpo inteiro",
		icon: PersonStanding,
		hint: "O avatar inteiro, da cabeça aos pés, para conferir roupa e postura.",
	},
	{
		framing: AVATAR_SCENE_FRAMING.ORBIT_STAGE,
		label: "Palco 3D",
		icon: Move3d,
		hint: "Arraste para girar, role ou faça pinça para aproximar.",
	},
] as const satisfies readonly {
	framing: AvatarSceneFraming;
	label: string;
	icon: typeof Eye;
	hint: string;
}[];

const STAKEHOLDER_PREVIEW_SAMPLE_LABEL = {
	[SPEECH_PROFILE_PREVIEW_SAMPLE.VOICE_SAMPLE]: "amostra da voz",
	[SPEECH_PROFILE_PREVIEW_SAMPLE.FIRST_MESSAGE]: "primeira mensagem",
} as const satisfies Record<SpeechProfilePreviewSample, string>;

type StakeholderPreviewSceneState = {
	sceneKey: string;
	ready: boolean;
	assetError: string | null;
};

/** New assets start a new load; the previous selection's state does not carry over. */
function readStakeholderPreviewSceneState(
	state: StakeholderPreviewSceneState,
	sceneKey: string,
): StakeholderPreviewSceneState {
	return state.sceneKey === sceneKey
		? state
		: { sceneKey, ready: false, assetError: null };
}

/**
 * The authoring preview: the selected avatar in the selected environment,
 * framed as the Student sees it, head to feet, or on a stage the Instructor
 * can orbit, and speaking the selected voice with lipsync.
 *
 * It owns its scene's readiness and failure (transient, per loaded scene) and
 * never the Student's avatar store, so it can sit beside a practice scene
 * without changing it. The chosen framing belongs to the authoring store.
 */
export function InstructorRoomStakeholderPreview({
	modelPath,
	backgroundImage,
	speechProfile,
	firstMessage,
	framing,
	onFramingChange,
	playback,
	lipsyncDriver,
	onPlaySample,
	onStopSample,
}: {
	modelPath: string;
	backgroundImage: string;
	speechProfile: SpeechProfile;
	firstMessage: string;
	framing: AvatarSceneFraming;
	onFramingChange: (framing: AvatarSceneFraming) => void;
	playback: SpeechProfilePreviewPlayback;
	lipsyncDriver: AvatarLipsyncDriver;
	onPlaySample: (sample: SpeechProfilePreviewSample) => void;
	onStopSample: () => void;
}) {
	const [previewSceneState, setPreviewSceneState] =
		useState<StakeholderPreviewSceneState>({
			sceneKey: "",
			ready: false,
			assetError: null,
		});
	const sceneKey = createAvatarSceneKey(modelPath, backgroundImage);
	const currentSceneState = readStakeholderPreviewSceneState(
		previewSceneState,
		sceneKey,
	);
	const framingChoice =
		STAKEHOLDER_PREVIEW_FRAMING_CHOICES.find(
			(choice) => choice.framing === framing,
		) ?? STAKEHOLDER_PREVIEW_FRAMING_CHOICES[0];
	const hasFirstMessage = firstMessage.trim().length > 0;
	const speakingSample =
		playback.status !== SPEECH_PROFILE_PREVIEW_PLAYBACK_STATUS.IDLE &&
		playback.status !== SPEECH_PROFILE_PREVIEW_PLAYBACK_STATUS.FAILED &&
		playback.speechProfileId === speechProfile.id
			? playback
			: null;

	return (
		<aside className="xl:sticky xl:top-8 xl:self-start">
			<div className="mb-3 flex items-center justify-between gap-3">
				<h3 className="flex items-center gap-2 text-sm font-medium">
					<Box className="size-4" />
					Prévia do stakeholder
				</h3>
				<span className="truncate text-xs text-muted-foreground">
					{speechProfile.voiceName} ·{" "}
					{describeSpeechProfileLanguage(speechProfile.locale)}
				</span>
			</div>
			<fieldset
				aria-label="Enquadramento da prévia"
				className="mb-3 grid min-w-0 grid-cols-3 gap-1 rounded-xl border border-border bg-muted/50 p-1"
			>
				{STAKEHOLDER_PREVIEW_FRAMING_CHOICES.map((choice) => {
					const selected = choice.framing === framing;
					const Icon = choice.icon;
					return (
						<button
							key={choice.framing}
							type="button"
							aria-pressed={selected}
							onClick={() => onFramingChange(choice.framing)}
							className={cn(
								"flex min-h-9 items-center justify-center gap-1.5 rounded-lg px-2 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/40",
								selected
									? "bg-background text-foreground shadow-sm"
									: "text-muted-foreground hover:text-foreground",
							)}
						>
							<Icon className="size-3.5 shrink-0" />
							<span className="truncate">{choice.label}</span>
						</button>
					);
				})}
			</fieldset>
			<div
				className={cn(
					"relative aspect-[4/5] max-h-[min(36rem,70vh)] min-h-80 w-full overflow-hidden rounded-2xl border border-border bg-muted",
					framing === AVATAR_SCENE_FRAMING.ORBIT_STAGE &&
						"cursor-grab active:cursor-grabbing",
				)}
			>
				<AvatarScene
					modelPath={modelPath}
					backgroundImage={backgroundImage}
					lipsync={lipsyncDriver}
					greetingUnlocked={false}
					framing={framing}
					assetError={currentSceneState.assetError}
					onReadinessChange={(ready) =>
						setPreviewSceneState((previous) => ({
							...readStakeholderPreviewSceneState(previous, sceneKey),
							ready,
						}))
					}
					onAssetError={(assetError) =>
						setPreviewSceneState((previous) => ({
							...readStakeholderPreviewSceneState(previous, sceneKey),
							assetError,
						}))
					}
				/>
				{currentSceneState.assetError ? (
					<p
						role="alert"
						className="absolute inset-x-3 bottom-3 rounded-xl bg-background/90 px-3 py-2 text-xs text-destructive"
					>
						Não foi possível carregar a prévia deste avatar ou ambiente.
					</p>
				) : !currentSceneState.ready ? (
					<p className="absolute inset-x-3 bottom-3 rounded-xl bg-background/80 px-3 py-2 text-xs text-muted-foreground">
						Carregando prévia…
					</p>
				) : speakingSample ? (
					<p
						role="status"
						className="pointer-events-none absolute inset-x-3 bottom-3 flex items-center gap-2 rounded-xl bg-background/85 px-3 py-2 text-xs backdrop-blur-sm"
					>
						{speakingSample.status ===
						SPEECH_PROFILE_PREVIEW_PLAYBACK_STATUS.LOADING ? (
							<Spinner className="size-3.5" />
						) : (
							<span aria-hidden className="flex h-3 items-end gap-0.5">
								<span className="h-full w-0.5 animate-pulse rounded-full bg-foreground" />
								<span className="h-2/3 w-0.5 animate-pulse rounded-full bg-foreground [animation-delay:150ms]" />
								<span className="h-full w-0.5 animate-pulse rounded-full bg-foreground [animation-delay:300ms]" />
							</span>
						)}
						{speakingSample.status ===
						SPEECH_PROFILE_PREVIEW_PLAYBACK_STATUS.LOADING
							? "Gerando a voz…"
							: `Falando: ${STAKEHOLDER_PREVIEW_SAMPLE_LABEL[speakingSample.sample]}`}
					</p>
				) : null}
			</div>
			<p className="mt-2 text-xs leading-5 text-muted-foreground">
				{framingChoice.hint}
			</p>
			<div className="mt-4 grid gap-2 sm:grid-cols-2">
				<StakeholderPreviewSampleButton
					icon={<MessageSquareText className="size-4" />}
					label="Ouvir primeira mensagem"
					disabled={!hasFirstMessage}
					active={isSpeechProfilePreviewSampleActive(
						playback,
						speechProfile.id,
						SPEECH_PROFILE_PREVIEW_SAMPLE.FIRST_MESSAGE,
					)}
					onPlay={() =>
						onPlaySample(SPEECH_PROFILE_PREVIEW_SAMPLE.FIRST_MESSAGE)
					}
					onStop={onStopSample}
				/>
				<StakeholderPreviewSampleButton
					icon={<Play className="size-4" />}
					label="Ouvir amostra da voz"
					active={isSpeechProfilePreviewSampleActive(
						playback,
						speechProfile.id,
						SPEECH_PROFILE_PREVIEW_SAMPLE.VOICE_SAMPLE,
					)}
					onPlay={() =>
						onPlaySample(SPEECH_PROFILE_PREVIEW_SAMPLE.VOICE_SAMPLE)
					}
					onStop={onStopSample}
				/>
			</div>
			{!hasFirstMessage ? (
				<p className="mt-2 text-xs leading-5 text-muted-foreground">
					Escreva a primeira mensagem para ouvi-la com a voz e o avatar
					escolhidos.
				</p>
			) : null}
			{playback.status === SPEECH_PROFILE_PREVIEW_PLAYBACK_STATUS.FAILED &&
			playback.speechProfileId === speechProfile.id ? (
				<p role="alert" className="mt-2 text-xs leading-5 text-destructive">
					{playback.message}
				</p>
			) : null}
		</aside>
	);
}

function StakeholderPreviewSampleButton({
	icon,
	label,
	active,
	disabled = false,
	onPlay,
	onStop,
}: {
	icon: React.ReactNode;
	label: string;
	active: boolean;
	disabled?: boolean;
	onPlay: () => void;
	onStop: () => void;
}) {
	return (
		<Button
			type="button"
			variant={active ? "default" : "outline"}
			disabled={disabled}
			onClick={active ? onStop : onPlay}
			className="justify-start rounded-full active:scale-[0.98]"
		>
			{active ? <Square className="size-3.5 fill-current" /> : icon}
			{active ? "Parar" : label}
		</Button>
	);
}
