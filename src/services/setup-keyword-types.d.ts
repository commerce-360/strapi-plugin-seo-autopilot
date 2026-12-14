import type { KeywordRecord } from "../types";

export type SetupKeywordMetrics = Pick<KeywordRecord, "keyword" | "intent" | "volume" | "difficulty" | "traffic">;
