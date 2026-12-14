import { Button, DropdownMenu } from "@cloudflare/kumo";
import { contentHref, goTo, type Run } from "../api";
import { cost, CostLabel } from "../billing";
import type { DraftActionsProps, InventoryActionsMenuProps, WriterQueueActionsProps } from "./content-queue-types";
import { writerJobPage } from "./writer-utils";

async function runSelected(run: Run, action: string, ids: string[]) {
	for (const value of ids) await run(action, { value });
}

function InventoryActionsMenu({ count, busy, clear, children }: InventoryActionsMenuProps) {
	return (
		<DropdownMenu>
			<DropdownMenu.Trigger render={<Button size="sm" variant="secondary" disabled={Boolean(busy)}>Actions ({count})</Button>} />
			<DropdownMenu.Content align="end">
				{children}
				<DropdownMenu.Item onClick={clear}>Clear selection</DropdownMenu.Item>
			</DropdownMenu.Content>
		</DropdownMenu>
	);
}

export function WriterQueueActions({ queue, writer, busy, run, selection }: WriterQueueActionsProps) {
	const waiting = queue?.queue.items ?? writer?.waiting ?? [];
	const queued = waiting.filter(({ id }) => selection.keys.includes(`waiting:${id}`)).map(({ id }) => id);
	const jobs = (writer?.jobs ?? []).filter(({ id }) => selection.keys.includes(`job:${id}`)).map(({ id }) => id);
	const count = queued.length + jobs.length;
	if (!count) return null;
	const single = count === 1 ? queued[0] ?? jobs[0] : undefined;
	const index = single ? waiting.findIndex(({ id }) => id === single) : -1;
	return (
		<InventoryActionsMenu count={count} busy={busy} clear={() => selection.onChange([])}>
			{single && <DropdownMenu.Item onClick={() => goTo(writerJobPage(single))}>Open job</DropdownMenu.Item>}
			{single && index >= 0 && (
				<>
					<DropdownMenu.Item disabled={index === 0} onClick={() => void run("queue_move", { value: single, values: { by: -1 } })}>Move up</DropdownMenu.Item>
					<DropdownMenu.Item disabled={index === waiting.length - 1} onClick={() => void run("queue_move", { value: single, values: { by: 1 } })}>Move down</DropdownMenu.Item>
				</>
			)}
			{queued.length > 0 && (
				<>
					<DropdownMenu.Item title={cost.job} onClick={() => void runSelected(run, "queue_run", queued)}>
						<CostLabel>{count === 1 ? "Start now" : `Start ${queued.length} now`}</CostLabel>
					</DropdownMenu.Item>
					<DropdownMenu.Item variant="danger" onClick={() => void runSelected(run, "queue_remove", queued)}>
						{count === 1 ? "Remove from queue" : `Remove ${queued.length} from queue`}
					</DropdownMenu.Item>
				</>
			)}
		</InventoryActionsMenu>
	);
}

export function DraftActions({ posts, busy, run, selection }: DraftActionsProps) {
	const selected = posts.filter(({ id }) => selection.keys.includes(id));
	if (!selected.length) return null;
	const single = selected.length === 1 ? selected[0] : undefined;
	const publishable = selected.filter((post) => post.entryId && post.state !== "published");
	return (
		<InventoryActionsMenu count={selected.length} busy={busy} clear={() => selection.onChange([])}>
			{single?.entryId && <DropdownMenu.LinkItem href={contentHref(single.collection, single.entryId)}>Open entry</DropdownMenu.LinkItem>}
			{single && !single.entryId && <DropdownMenu.Item onClick={() => goTo(writerJobPage(single.id))}>Open job</DropdownMenu.Item>}
			{publishable.length > 0 && (
				<DropdownMenu.Item onClick={() => void runSelected(run, "autopost_publish", publishable.map(({ id }) => id))}>
					{selected.length === 1 ? "Publish now" : `Publish ${publishable.length} draft${publishable.length === 1 ? "" : "s"} now`}
				</DropdownMenu.Item>
			)}
		</InventoryActionsMenu>
	);
}
