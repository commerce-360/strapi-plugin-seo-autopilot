/** Weekly publishing slots in UTC: chosen weekdays at one hour. Pure. */

const DAY = 86_400_000;

/** Slot times on or after `from`, earliest first. */
export function upcomingSlots(days: number[], hour: number, count: number, from = Date.now()): number[] {
	if (!days.length) return [];
	const found: number[] = [];
	const start = new Date(from).setUTCHours(hour, 0, 0, 0);
	for (let time = start; found.length < count; time += DAY) {
		if (time > from && days.includes(new Date(time).getUTCDay())) found.push(time);
	}
	return found;
}

/** The newest slot that has started. Null without any chosen day. */
export function latestSlot(days: number[], hour: number, now = Date.now()): number | null {
	const start = new Date(now).setUTCHours(hour, 0, 0, 0);
	for (let back = 0; back <= 7; back++) {
		const time = start - back * DAY;
		if (time <= now && days.includes(new Date(time).getUTCDay())) return time;
	}
	return null;
}
