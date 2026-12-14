import type { ArticleFormat, Keyword } from "../types";

export type QueueKeywordMetrics = Pick<Keyword, "difficulty" | "volume">;

export interface SaveScheduleInput {
	days: number[];
	hour: number;
	weeklySlots?: unknown;
	timeZone?: unknown;
	keepSchedule?: boolean;
	formats: ArticleFormat[];
	sections: number;
}
