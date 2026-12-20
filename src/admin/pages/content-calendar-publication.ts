import type { PublishedCalendarPost } from "../../lib/queue-schedule-types";
import { post } from "../api";

export async function savePublicationSchedule(entry: PublishedCalendarPost, time: number | null): Promise<void> {
  await post("schedule", {collection:entry.collection,id:entry.id,expected:entry.scheduledAt ?? null,time});
}
