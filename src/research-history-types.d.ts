import type { Topic } from "./services/research";
import type { Research } from "./types";
import type { Row } from "./views";

export interface ResearchHistoryPage {
	items: Row<Pick<Research, "createdAt" | "seed" | "source"> & { keywordCount: number }>[];
	cursor?: string;
}

export interface SavedResearch {
	research: Row<Research>;
	topics: Topic[];
}
