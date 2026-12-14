import type { ContentRow, Views } from "../../views";
import type { Run } from "../api";
import type { useContentQueues } from "./content-queue-state";

export interface ContentInventoryProps {
	data: Views["content"];
	busy: string;
	run: Run;
	onOpen: (row: ContentRow) => void;
	queues: ReturnType<typeof useContentQueues>;
}
