import { useView, type Run } from "../api";

const WRITER_QUEUE_ACTIONS = new Set(["queue_add", "queue_move", "queue_remove", "queue_run"]);

export function useContentQueues(reloadContent: () => Promise<void>) {
	const queue = useView("queue", 10_000);
	const writer = useView("writer", 10_000);

	const run: Run = async (action, options) => {
		const result = await queue.run(action, options);
		if (WRITER_QUEUE_ACTIONS.has(action)) await writer.reload();
		if (action === "autopost_publish") await reloadContent();
		return result;
	};

	return { queue: queue.data, writer: writer.data, queueError: queue.error, writerError: writer.error, busy: queue.busy, run };
}
