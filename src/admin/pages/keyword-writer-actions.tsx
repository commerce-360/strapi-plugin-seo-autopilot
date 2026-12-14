import { Button } from "@cloudflare/kumo";
import { writerJobPage, writerPostPath } from "./writer-utils";
import { goTo } from "../api";
import { cost, CostLabel } from "../billing";
import type { WriterActionsProps } from "./writer-types";

export function KeywordWriterActions({ keyword, cluster = [], posts = [], path, busy, run }: WriterActionsProps) {
	const matched = posts.find(({ data }) => data.entryId && (
		data.keyword.toLowerCase() === keyword.toLowerCase() || (path && writerPostPath(data.url) === writerPostPath(path))
	));
	const start = async (refresh = false) => {
		const result = await run(refresh ? "audit" : "writer_keyword", {
			value: refresh ? matched?.id : keyword,
			values: { keyword, cluster },
		});
		if (result?.jobId) goTo(writerJobPage(result.jobId));
	};
	const queue = async () => {
		const result = await run("queue_add", { value: keyword, values: { items: JSON.stringify([{ keyword, cluster }]) } });
		if (result?.type === "success") goTo("content");
	};

	return (
		<div className="flex flex-wrap gap-2">
			{matched && <Button type="button" size="sm" variant="secondary" title={cost.job} disabled={Boolean(busy)} onClick={() => void start(true)}>Refresh article</Button>}
			<Button type="button" size="sm" variant="primary" title={cost.job} loading={busy === `writer_keyword:${keyword}`} disabled={Boolean(busy)} onClick={() => void start()}><CostLabel>{matched ? "Write new draft now" : "Write draft now"}</CostLabel></Button>
			<Button type="button" size="sm" variant="secondary" loading={busy === `queue_add:${keyword}`} disabled={Boolean(busy)} onClick={() => void queue()}>Add to queue</Button>
		</div>
	);
}
