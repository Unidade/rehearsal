import { expect, it } from "vitest";
import { createAvatarFrameBudget } from "./avatar-frame-budget";

it("adapts only after sustained visible delays and restores slowly", () => {
	const sample = createAvatarFrameBudget();
	for (let i = 0; i < 100; i++) expect(sample(0.2, false)).toBeUndefined();
	for (let i = 0; i < 15; i++) expect(sample(0.1, true)).toBeUndefined();
	expect(sample(0.1, true)).toBe(true);
	for (let i = 0; i < 239; i++) expect(sample(0.016, true)).toBeUndefined();
	expect(sample(0.016, true)).toBe(false);
});
it("keeps a normal 30 Hz scene and ignores isolated stalls", () => {
	const sample = createAvatarFrameBudget();
	for (let i = 0; i < 160; i++)
		expect(sample(i % 12 === 0 ? 0.3 : 1 / 30, true)).toBeUndefined();
});
