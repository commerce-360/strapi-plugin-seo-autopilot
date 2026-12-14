export interface WeeklyQueueSlot {
	/** Sunday is 0. */
	day: number;
	/** Minutes since midnight in the schedule's time zone. */
	minute: number;
}

export interface PublishedCalendarPost {
	id: string;
	collection: string;
	title: string;
	description: string;
	publishedAt: string;
	scheduledAt?: string | null;
	locale?: string | null;
}
