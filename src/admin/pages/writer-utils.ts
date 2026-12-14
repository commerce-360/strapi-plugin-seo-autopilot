import type { JobSummary } from "../../views";
import { contentHref } from "../api";

export function writerStatus(job: JobSummary): string {
	if (job.status === "brief_ready") return "Brief ready";
	if (job.status === "failed") return "Failed";
	if (job.status === "done") return job.kind === "draft" ? "Draft ready" : "Refresh ready";
	const locked = job.lockedUntil > Date.now();
	if (locked && (job.processing || !job.error)) {
		if (job.step === "write") return `Writing section ${(job.section ?? 0) + 1} of ${job.brief?.outline.length ?? job.sections ?? "?"}`;
		return { serp: "Researching search results", pages: "Reading competitor outlines", brief: "Preparing the brief", save: "Saving draft", analyze: "Preparing refresh proposal" }[job.step];
	}
	if (job.error) return "Waiting to retry";
	return { serp: "Queued for research", pages: "Queued for competitor research", brief: "Queued for brief", write: "Queued to write", save: "Queued to save draft", analyze: "Queued for refresh analysis" }[job.step];
}

export function writerPostPath(url: string): string {
	try {
		return new URL(url, "https://example.invalid").pathname.replace(/\/+$/, "") || "/";
	} catch {
		return url;
	}
}

export function refreshHref(job: JobSummary): string | undefined {
	const [collection, id] = job.postKey?.split(":") ?? [];
	return collection && id ? contentHref(collection, id) : undefined;
}

export function writerStage(job: JobSummary): number {
	if (job.kind === "audit") return job.status === "done" ? 2 : job.step === "analyze" ? 1 : 0;
	if (job.status === "done") return 3;
	if (job.status === "brief_ready" || job.step === "brief") return 1;
	return job.step === "write" || job.step === "save" ? 2 : 0;
}

export const writerJobPage = (id: string) => `writer-job?job=${encodeURIComponent(id)}`;
