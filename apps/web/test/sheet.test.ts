import { describe, expect, test } from "vitest";
import {
	resolveNextSheetDetent,
	resolveSheetDetentSnapPoints,
} from "../src/components/ui/sheet";

describe("canonical Sheet detents", () => {
	test("maps Content and Full only for a bottom sheet", () => {
		expect(resolveSheetDetentSnapPoints("bottom", ["content", "full"])).toEqual([
			0.58,
			1,
		]);
		expect(resolveSheetDetentSnapPoints("left", ["full"])).toBeUndefined();
	});

	test("the accessible handle steps through and wraps the configured detents", () => {
		expect(resolveNextSheetDetent(["content", "full"], "content")).toBe("full");
		expect(resolveNextSheetDetent(["content", "full"], "full")).toBe("content");
	});
});
