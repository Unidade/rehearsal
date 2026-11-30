import { describe, expect, it } from "vitest";
import { filterInstructorRoomAvatars } from "./instructor-room-avatar-filter";

const avatar = (
	id: string,
	label: string,
	description: string,
	gender: "male" | "female",
) => ({ id, label, path: `/assets/${id}`, description, gender, provider: "x" });

const AVATARS = [
	avatar("a", "Terno cinza", "Cabelo preto e óculos finos.", "male"),
	avatar("b", "Ruiva de blazer", "Cabelo ruivo ondulado.", "female"),
	avatar("c", "Coque preto", "Camisa escura.", "female"),
];

describe("Instructor Room avatar filter", () => {
	it("keeps everything without a filter or search", () => {
		expect(filterInstructorRoomAvatars(AVATARS, "all", "  ")).toHaveLength(3);
	});

	it("filters by presentation", () => {
		expect(
			filterInstructorRoomAvatars(AVATARS, "female", "").map((a) => a.id),
		).toEqual(["b", "c"]);
	});

	it("matches every typed word in the name or description, ignoring accents and case", () => {
		expect(
			filterInstructorRoomAvatars(AVATARS, "all", "OCULOS preto").map(
				(a) => a.id,
			),
		).toEqual(["a"]);
		expect(
			filterInstructorRoomAvatars(AVATARS, "all", "ruivo blazer"),
		).toHaveLength(1);
	});

	it("combines the filter with the search", () => {
		expect(filterInstructorRoomAvatars(AVATARS, "male", "ruivo")).toEqual([]);
	});
});
