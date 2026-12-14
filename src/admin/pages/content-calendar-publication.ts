import { apiFetch, parseApiResponse } from "emdash/plugin-utils";
import type { PublishedCalendarPost } from "../../lib/queue-schedule-types";

export async function savePublicationSchedule(post: PublishedCalendarPost, time: number | null): Promise<void> {
	const entryUrl = `/_emdash/api/content/${encodeURIComponent(post.collection)}/${encodeURIComponent(post.id)}`;
	const query = post.locale ? `?${new URLSearchParams({ locale: post.locale })}` : "";
	const { item, _rev } = await parseApiResponse<{
		item: { status?: string; scheduledAt?: string | null };
		_rev: string;
	}>(await apiFetch(entryUrl + query), "Could not read the post");

	if (item.status !== "published") throw new Error("This post is no longer published");
	if ((item.scheduledAt ?? null) !== (post.scheduledAt ?? null)) throw new Error("The schedule changed. Reloaded the latest date.");
	await parseApiResponse(await apiFetch(`${entryUrl}/schedule${query}`, {
		method: time === null ? "DELETE" : "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(time === null ? { _rev } : { _rev, scheduledAt: new Date(time).toISOString() }),
	}), time === null ? "Could not remove the update schedule" : "Could not schedule the update");
}
