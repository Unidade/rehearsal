import type { RehearsalAssetCatalog } from "@rehearsal/shared/contracts/rehearsal-asset";

type RehearsalAvatarAsset = RehearsalAssetCatalog["avatars"][number];

/** Lowercase and strip accents so "oculos" finds "óculos". */
function normalizeAvatarSearchText(text: string) {
	return text
		.normalize("NFD")
		.replace(/\p{Diacritic}/gu, "")
		.toLowerCase();
}

/**
 * The avatars matching a presentation filter (`"all"` keeps every one) and a
 * free-text search: every typed word must appear in the name or description.
 */
export function filterInstructorRoomAvatars(
	avatars: readonly RehearsalAvatarAsset[],
	genderFilter: RehearsalAvatarAsset["gender"] | "all",
	search: string,
) {
	const terms = normalizeAvatarSearchText(search).split(/\s+/).filter(Boolean);
	return avatars.filter((avatar) => {
		if (genderFilter !== "all" && avatar.gender !== genderFilter) return false;
		const text = normalizeAvatarSearchText(
			`${avatar.label} ${avatar.description ?? ""}`,
		);
		return terms.every((term) => text.includes(term));
	});
}
