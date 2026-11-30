import { describe, expect, test } from "vitest";
import {
	formatWallTimeInZone,
	wallTimeInZoneToInstant,
} from "../src/lib/room-due-date";

describe("Room due-date authoring timezone", () => {
	test("round-trips a São Paulo wall time as an absolute instant", () => {
		const instant = wallTimeInZoneToInstant(
			"2026-08-15T23:59",
			"America/Sao_Paulo",
		);
		expect(instant).toBe("2026-08-16T02:59:00.000Z");
		expect(formatWallTimeInZone(instant ?? "", "America/Sao_Paulo")).toBe(
			"2026-08-15T23:59",
		);
	});

	test("uses the New York offset before and after the DST boundary", () => {
		expect(
			wallTimeInZoneToInstant("2026-03-07T12:00", "America/New_York"),
		).toBe("2026-03-07T17:00:00.000Z");
		expect(
			wallTimeInZoneToInstant("2026-03-09T12:00", "America/New_York"),
		).toBe("2026-03-09T16:00:00.000Z");
	});
});
