import type { RehearsalAssetCatalog } from "@rehearsal/shared/contracts/rehearsal-asset";
import { Check, Mars, Search, UserRound, Venus } from "lucide-react";
import { Input } from "@/components/ui/input";
import { INSTRUCTOR_ROOM_DRAFT_COMMAND } from "@/lib/instructor-room-draft";
import { filterInstructorRoomAvatars } from "@/lib/instructor-room-avatar-filter";
import { cn } from "@/lib/utils";
import {
	INSTRUCTOR_ROOM_AVATAR_GENDER_FILTER,
	type InstructorRoomAvatarGenderFilter,
} from "@/stores/instructor-room-authoring-store";
import {
	useInstructorRoomAssets,
	useInstructorRoomAuthoring,
} from "./instructor-room-authoring-context";

type RehearsalAvatarAsset = RehearsalAssetCatalog["avatars"][number];

const AVATAR_GENDER_FILTER_CHOICES = [
	{ filter: INSTRUCTOR_ROOM_AVATAR_GENDER_FILTER.ALL, label: "Todos" },
	{ filter: INSTRUCTOR_ROOM_AVATAR_GENDER_FILTER.FEMALE, label: "Feminino" },
	{ filter: INSTRUCTOR_ROOM_AVATAR_GENDER_FILTER.MALE, label: "Masculino" },
] as const satisfies readonly {
	filter: InstructorRoomAvatarGenderFilter;
	label: string;
}[];

const AVATAR_GENDER_LABEL = {
	male: "Masculino",
	female: "Feminino",
	neutral: "Neutro",
} as const satisfies Record<RehearsalAvatarAsset["gender"], string>;

const AVATAR_GENDER_ICON = {
	male: Mars,
	female: Venus,
	neutral: UserRound,
} as const satisfies Record<RehearsalAvatarAsset["gender"], typeof Mars>;

/** Avatar picker: filter by presentation, search, read each description, see the pick. */
export function InstructorRoomAvatarChoices() {
	const { avatars } = useInstructorRoomAssets();
	const selectedAvatarId = useInstructorRoomAuthoring(
		(state) => state.editor.draft.stakeholder.avatarAssetVersionId,
	);
	const filter = useInstructorRoomAuthoring(
		(state) => state.avatarGenderFilter,
	);
	const search = useInstructorRoomAuthoring((state) => state.avatarSearch);
	const applyDraftCommand = useInstructorRoomAuthoring(
		(state) => state.applyDraftCommand,
	);
	const setFilter = useInstructorRoomAuthoring(
		(state) => state.setAvatarGenderFilter,
	);
	const setSearch = useInstructorRoomAuthoring(
		(state) => state.setAvatarSearch,
	);
	const clearFilters = useInstructorRoomAuthoring(
		(state) => state.clearAvatarFilters,
	);
	const selected = avatars.find((avatar) => avatar.id === selectedAvatarId);
	const visible = filterInstructorRoomAvatars(
		avatars,
		filter === INSTRUCTOR_ROOM_AVATAR_GENDER_FILTER.ALL ? "all" : filter,
		search,
	);
	const SelectedGenderIcon = AVATAR_GENDER_ICON[selected?.gender ?? "neutral"];
	const filtering =
		filter !== INSTRUCTOR_ROOM_AVATAR_GENDER_FILTER.ALL ||
		search.trim().length > 0;

	return (
		<fieldset>
			<legend className="mb-1 flex items-center gap-2 text-sm font-medium">
				<UserRound className="size-4" />
				Avatar
			</legend>
			<p className="mb-3 text-xs leading-5 text-muted-foreground">
				Todos têm animação de fala. A prévia mostra o escolhido.
			</p>
			{selected ? (
				<div
					className="mb-3 flex items-start gap-3 rounded-xl border border-foreground bg-secondary p-3"
					aria-live="polite"
				>
					<SelectedGenderIcon
						className="mt-0.5 size-4 shrink-0"
						aria-label={AVATAR_GENDER_LABEL[selected.gender]}
						role="img"
					/>
					<div className="min-w-0">
						<p className="text-sm font-medium">
							<span className="sr-only">Avatar selecionado: </span>
							{selected.label}
						</p>
						{selected.description ? (
							<p className="mt-0.5 text-xs leading-5 text-muted-foreground">
								{selected.description}
							</p>
						) : null}
					</div>
				</div>
			) : null}
			<div className="relative mb-3">
				<Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
				<Input
					type="search"
					value={search}
					onChange={(event) => setSearch(event.target.value)}
					placeholder="Buscar: óculos, barba, blazer…"
					aria-label="Buscar avatar"
					className="pl-9"
				/>
			</div>
			<div className="mb-3 flex flex-wrap gap-2">
				{AVATAR_GENDER_FILTER_CHOICES.map((choice) => (
					<button
						key={choice.filter}
						type="button"
						aria-pressed={filter === choice.filter}
						onClick={() => setFilter(choice.filter)}
						className={cn(
							"rounded-full border px-3 py-1 text-xs transition-colors focus-visible:ring-3 focus-visible:ring-ring/40",
							filter === choice.filter
								? "border-foreground bg-secondary font-medium"
								: "border-border hover:bg-secondary/60",
						)}
					>
						{choice.label}
					</button>
				))}
			</div>
			<p className="mb-2 text-xs text-muted-foreground" aria-live="polite">
				{filtering
					? `${visible.length} de ${avatars.length} avatares`
					: `${avatars.length} avatares`}
			</p>
			{visible.length === 0 ? (
				<div className="rounded-xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
					Nenhum avatar corresponde à busca.{" "}
					<button
						type="button"
						className="font-medium text-foreground underline underline-offset-2"
						onClick={clearFilters}
					>
						Limpar filtros
					</button>
				</div>
			) : null}
			<div className="grid max-h-[26rem] grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
				{visible.map((avatar) => {
					const isSelected = avatar.id === selectedAvatarId;
					const GenderIcon = AVATAR_GENDER_ICON[avatar.gender];
					return (
						<button
							key={avatar.id}
							type="button"
							aria-pressed={isSelected}
							onClick={() =>
								applyDraftCommand({
									type: INSTRUCTOR_ROOM_DRAFT_COMMAND.UPDATE_STAKEHOLDER,
									change: { avatarAssetVersionId: avatar.id },
								})
							}
							className={cn(
								"rounded-xl border p-3 text-left transition-colors focus-visible:ring-3 focus-visible:ring-ring/40",
								isSelected
									? "border-foreground bg-secondary"
									: "border-border hover:bg-secondary/60",
							)}
						>
							<span className="flex items-center gap-2 text-sm font-medium">
								<GenderIcon
									className="size-4 shrink-0 text-muted-foreground"
									aria-label={AVATAR_GENDER_LABEL[avatar.gender]}
									role="img"
								/>
								<span className="min-w-0 flex-1">{avatar.label}</span>
								{isSelected ? <Check className="size-3.5 shrink-0" /> : null}
							</span>
							{avatar.description ? (
								<span className="mt-1 block pl-6 text-xs leading-5 text-muted-foreground">
									{avatar.description}
								</span>
							) : null}
						</button>
					);
				})}
			</div>
		</fieldset>
	);
}
