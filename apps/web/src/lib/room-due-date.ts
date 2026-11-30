/**
 * Room due dates are stored and compared as absolute UTC instants. Two
 * different jobs read them back:
 *
 * - Displaying one to a Student or Instructor renders it in *that viewer's*
 *   timezone, so the deadline reads as the moment it actually is for them.
 * - Authoring or extending one works in the Room's `authoringTimezone`, because
 *   a deadline of "Friday 23:59" belongs to the zone it was set in. Editing it
 *   through the browser's zone would silently move that wall-clock meaning for
 *   an Instructor who travels or who duplicated someone else's Room.
 */

const WALL_TIME_PATTERN = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

/** The viewer's own timezone, used when a Room has no authoring zone yet. */
export function resolveViewerTimeZone() {
	return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

function toDate(value: string) {
	const date = new Date(value);
	return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * A due date as the viewer experiences it, always naming the zone — an
 * unlabelled "23:59" means different moments to different people.
 */
export function formatDueDateForViewer(value: string) {
	const date = toDate(value);
	return date
		? new Intl.DateTimeFormat("pt-BR", {
				day: "2-digit",
				month: "short",
				year: "numeric",
				hour: "2-digit",
				minute: "2-digit",
				timeZoneName: "short",
			}).format(date)
		: "data indisponível";
}

function readZonedParts(instant: Date, timeZone: string) {
	const parts = new Intl.DateTimeFormat("en-US", {
		timeZone,
		hourCycle: "h23",
		year: "numeric",
		month: "2-digit",
		day: "2-digit",
		hour: "2-digit",
		minute: "2-digit",
		second: "2-digit",
	}).formatToParts(instant);
	const read = (type: Intl.DateTimeFormatPartTypes) =>
		Number(parts.find((part) => part.type === type)?.value ?? "0");
	return {
		year: read("year"),
		month: read("month"),
		day: read("day"),
		hour: read("hour"),
		minute: read("minute"),
		second: read("second"),
	};
}

/** How far `timeZone` sits from UTC at a given instant, in milliseconds. */
function zoneOffsetMs(instant: Date, timeZone: string) {
	const zoned = readZonedParts(instant, timeZone);
	const asIfUtc = Date.UTC(
		zoned.year,
		zoned.month - 1,
		zoned.day,
		zoned.hour,
		zoned.minute,
		zoned.second,
	);
	return asIfUtc - instant.getTime();
}

/** An instant rendered as the `YYYY-MM-DDTHH:MM` wall time of one timezone. */
export function formatWallTimeInZone(value: string, timeZone: string) {
	const date = toDate(value);
	if (!date) return null;
	const zoned = readZonedParts(date, timeZone);
	const pad = (part: number) => String(part).padStart(2, "0");
	return `${zoned.year}-${pad(zoned.month)}-${pad(zoned.day)}T${pad(zoned.hour)}:${pad(zoned.minute)}`;
}

/**
 * The inverse: a `YYYY-MM-DDTHH:MM` wall time read in `timeZone`, resolved to
 * the absolute instant it names. The offset is applied twice because the first
 * guess can land on the far side of a DST change from the answer.
 */
export function wallTimeInZoneToInstant(wallTime: string, timeZone: string) {
	const matched = WALL_TIME_PATTERN.exec(wallTime.trim());
	if (!matched) return null;
	const [, year, month, day, hour, minute] = matched;
	const naiveUtc = Date.UTC(
		Number(year),
		Number(month) - 1,
		Number(day),
		Number(hour),
		Number(minute),
	);
	const firstGuess = naiveUtc - zoneOffsetMs(new Date(naiveUtc), timeZone);
	const settled = naiveUtc - zoneOffsetMs(new Date(firstGuess), timeZone);
	const instant = new Date(settled);
	return Number.isNaN(instant.getTime()) ? null : instant.toISOString();
}
