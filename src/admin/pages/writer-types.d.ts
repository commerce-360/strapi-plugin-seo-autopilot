import type { TrackedPost } from "../../types";
import type { Row, Views } from "../../views";
import type { Run } from "../api";

export interface WriterActionsProps {
	keyword: string;
	cluster?: string[];
	path?: string;
	posts?: Row<TrackedPost>[];
	busy: string;
	run: Run;
}

export interface WriterWorkspaceProps {
	jobId: string;
	data: Views["writer"];
	busy: string;
	run: Run;
}
