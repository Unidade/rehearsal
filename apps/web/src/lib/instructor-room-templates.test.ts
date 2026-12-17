import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
	STAKEHOLDER_CONVERSATION_BEHAVIOR_PRESET,
	StakeholderPromptAuthoringSpecificationSchema,
} from "@rehearsal/shared";
import type { RehearsalAssetCatalog } from "@rehearsal/shared/contracts/rehearsal-asset";
import { describe, expect, it } from "vitest";
import {
	chooseInstructorRoomTemplateAssets,
	findInstructorRoomAppliedTemplate,
	INSTRUCTOR_ROOM_TEMPLATE_LOCALES,
	INSTRUCTOR_ROOM_TEMPLATE_SUGGESTED_NAMES,
	INSTRUCTOR_ROOM_TEMPLATES,
} from "./instructor-room-templates";

const ASSETS = {
	avatars: [
		{
			id: "m-1",
			label: "M",
			path: "/assets/m",
			description: null,
			gender: "male",
			provider: "x",
		},
		{
			id: "f-1",
			label: "F",
			path: "/assets/f",
			description: null,
			gender: "female",
			provider: "x",
		},
		{
			id: "avatar-009-formal-feminino:v1",
			label: "F2",
			path: "/assets/f2",
			description: null,
			gender: "female",
			provider: "x",
		},
	],
	backgrounds: [{ id: "b-1", label: "B", path: "/assets/b" }],
	speechProfiles: [
		{
			id: "male-pt-br",
			label: "M PT",
			gender: "male",
			voiceName: "a",
			language: "pt",
			locale: "pt-BR",
		},
		{
			id: "female-pt-br",
			label: "F PT",
			gender: "female",
			voiceName: "b",
			language: "pt",
			locale: "pt-BR",
		},
		{
			id: "male-en-us",
			label: "M EN",
			gender: "male",
			voiceName: "c",
			language: "en",
			locale: "en-US",
		},
		{
			id: "female-en-us",
			label: "F EN",
			gender: "female",
			voiceName: "d",
			language: "en",
			locale: "en-US",
		},
	],
} satisfies RehearsalAssetCatalog;

describe("Instructor Room templates", () => {
	it("offer every case in both languages as a valid generation brief", () => {
		for (const template of INSTRUCTOR_ROOM_TEMPLATES) {
			for (const locale of INSTRUCTOR_ROOM_TEMPLATE_LOCALES) {
				const templateCase = template.cases[locale];
				expect(templateCase.title.trim()).not.toBe("");
				expect(templateCase.stakeholderName.trim()).not.toBe("");
				const brief = StakeholderPromptAuthoringSpecificationSchema.safeParse({
					...templateCase.promptAuthoring,
					speechProfileId: "any",
					conversationBehaviorPreset: template.conversationBehaviorPreset,
				});
				expect(brief.success, `${template.id} ${locale}`).toBe(true);
			}
		}
	});

	it("cover every vibe, each with a drawing that exists", () => {
		expect(
			new Set(
				INSTRUCTOR_ROOM_TEMPLATES.map(
					(template) => template.conversationBehaviorPreset,
				),
			),
		).toEqual(new Set(Object.values(STAKEHOLDER_CONVERSATION_BEHAVIOR_PRESET)));
		for (const template of INSTRUCTOR_ROOM_TEMPLATES) {
			const file = fileURLToPath(
				new URL(`../../public${template.imagePath}`, import.meta.url),
			);
			expect(existsSync(file), template.imagePath).toBe(true);
		}
	});

	it("are recognized in either language", () => {
		const [template] = INSTRUCTOR_ROOM_TEMPLATES;
		for (const locale of INSTRUCTOR_ROOM_TEMPLATE_LOCALES) {
			expect(
				findInstructorRoomAppliedTemplate(
					template.cases[locale].promptAuthoring.businessScenario,
				),
			).toEqual({ template, locale });
		}
		expect(findInstructorRoomAppliedTemplate("Um caso próprio.")).toBeNull();
	});

	it("let another template replace every name they suggest", () => {
		for (const template of INSTRUCTOR_ROOM_TEMPLATES) {
			for (const locale of INSTRUCTOR_ROOM_TEMPLATE_LOCALES) {
				const { roomName, stakeholderName } = template.cases[locale];
				expect(INSTRUCTOR_ROOM_TEMPLATE_SUGGESTED_NAMES).toEqual(
					expect.arrayContaining([roomName, stakeholderName]),
				);
			}
		}
	});

	it("choose a voice in the case's language and the Stakeholder's gender", () => {
		const clinic = INSTRUCTOR_ROOM_TEMPLATES.find(
			(template) => template.id === "clinic-scheduling",
		);
		if (!clinic) throw new Error("clinic template missing");
		expect(
			chooseInstructorRoomTemplateAssets(
				clinic,
				"en-US",
				{ speechProfileId: "male-pt-br", avatarAssetVersionId: "m-1" },
				ASSETS,
			),
		).toEqual({
			speechProfileId: "female-en-us",
			avatarAssetVersionId: "avatar-009-formal-feminino:v1",
		});
	});

	it("keep a voice and avatar that already fit", () => {
		const bakery = INSTRUCTOR_ROOM_TEMPLATES.find(
			(template) => template.id === "bakery-orders",
		);
		if (!bakery) throw new Error("bakery template missing");
		expect(
			chooseInstructorRoomTemplateAssets(
				bakery,
				"pt-BR",
				{ speechProfileId: "male-pt-br", avatarAssetVersionId: "m-1" },
				ASSETS,
			),
		).toEqual({ speechProfileId: undefined, avatarAssetVersionId: undefined });
		// The template's own avatar is not in this catalog; any of the gender fits.
		expect(
			chooseInstructorRoomTemplateAssets(
				bakery,
				"pt-BR",
				{ speechProfileId: "female-pt-br", avatarAssetVersionId: "f-1" },
				ASSETS,
			),
		).toEqual({ speechProfileId: "male-pt-br", avatarAssetVersionId: "m-1" });
	});
});
