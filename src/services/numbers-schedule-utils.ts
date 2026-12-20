/** When Overview, Keywords, Audit and the other stored SEO numbers refresh. */

export const NUMBER_TASKS = ["audit", "sync", "ga4", "keywords", "backlinks"] as const;

export type NumbersFrequency = "daily" | "weekly";

export function numbersHour(value: unknown): number {
	if (value === null || value === undefined || value === "") return 1;
	const hour = Number(value);
	return Number.isInteger(hour) && hour >= 0 && hour <= 23 ? hour : 1;
}

export function numbersWeekday(value: unknown): number {
	if (value === null || value === undefined || value === "") return 1;
	const day = Number(value);
	return Number.isInteger(day) && day >= 0 && day <= 6 ? day : 1;
}

export function numbersFrequency(value: unknown): NumbersFrequency {
	return value === "weekly" ? "weekly" : "daily";
}

export function numbersClock(hour: number): string {
	const value = numbersHour(hour);
	const suffix = value < 12 ? "AM" : "PM";
	const twelve = value % 12 === 0 ? 12 : value % 12;
	return `${twelve}:00 ${suffix} UTC`;
}

export const NUMBER_HOURS = Object.fromEntries(
	Array.from({ length: 24 }, (_, hour) => [String(hour), numbersClock(hour)]),
);

export const NUMBER_FREQUENCIES = {
	daily: "Every day",
	weekly: "Every week",
} as const;

export const NUMBER_WEEKDAYS = {
	"1": "Monday",
	"2": "Tuesday",
	"3": "Wednesday",
	"4": "Thursday",
	"5": "Friday",
	"6": "Saturday",
	"0": "Sunday",
} as const;

export function numbersLabel(frequency: unknown, hour: unknown, weekday: unknown): string {
	const clock = numbersClock(numbersHour(hour));
	if (numbersFrequency(frequency) === "weekly") {
		return `Every ${NUMBER_WEEKDAYS[String(numbersWeekday(weekday)) as keyof typeof NUMBER_WEEKDAYS]} at ${clock}`;
	}
	return `Every day at ${clock}`;
}

export function formatNumbersRun(at: string | null | undefined): string {
	if (!at) return "Not scheduled yet";
	const date = new Date(at);
	if (Number.isNaN(date.getTime())) return "Not scheduled yet";
	return `${date.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "UTC" })} UTC`;
}

/** Jobs that rewrite the stored dashboard numbers. Billed jobs still skip until they are due. */
export function numbersSchedules(
	hour: number,
	frequency: unknown = "daily",
	weekday: unknown = 1,
): Record<(typeof NUMBER_TASKS)[number], string> {
	const value = numbersHour(hour);
	const day = numbersFrequency(frequency) === "weekly" ? String(numbersWeekday(weekday)) : "*";
	return {
		audit: `0 ${value} * * ${day}`,
		sync: `10 ${value} * * ${day}`,
		ga4: `20 ${value} * * ${day}`,
		keywords: `30 ${value} * * ${day}`,
		backlinks: `40 ${value} * * ${day}`,
	};
}
