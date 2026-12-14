import { Tooltip } from "@cloudflare/kumo";
import { BookmarkSimpleIcon, QueueIcon } from "@phosphor-icons/react";
import { createContext, useContext, useMemo, type ReactNode } from "react";
import { useView } from "./api";

const KeywordStatus = createContext<{ saved: ReadonlySet<string>; queued: ReadonlySet<string> } | null>(null);

export function KeywordStatusProvider({ children }: { children: ReactNode }) {
	const { data } = useView("keywordStatus", 30_000);
	const status = useMemo(() => data && ({
		saved: new Set(data.saved),
		queued: new Set(data.queued),
	}), [data]);
	return <KeywordStatus.Provider value={status ?? null}>{children}</KeywordStatus.Provider>;
}

export function KeywordLabel({ keyword, keywords, children }: { keyword: string; keywords?: string[]; children?: ReactNode }) {
	const status = useContext(KeywordStatus);
	const primary = keyword.trim().toLowerCase();
	const terms = keywords?.map((term) => term.trim().toLowerCase()) ?? [];
	const directlySaved = status?.saved.has(primary);
	const saved = directlySaved || terms.some((term) => status?.saved.has(term));
	const directlyQueued = status?.queued.has(primary);
	const queued = directlyQueued || terms.some((term) => status?.queued.has(term));
	const label = children ?? keyword;
	if (!saved && !queued) return <>{label}</>;
	const savedLabel = directlySaved ? "Saved" : "Includes a saved keyword";
	const queuedLabel = directlyQueued ? "Queued" : "Includes a queued keyword";
	return (
		<span className="inline-flex max-w-full items-center gap-1.5">
			<span className="min-w-0">{label}</span>
			{saved && <Tooltip content={savedLabel} render={<span tabIndex={0} aria-label={savedLabel} className="inline-flex shrink-0 text-kumo-success" />}>
				<BookmarkSimpleIcon size={14} weight="fill" aria-hidden="true" />
			</Tooltip>}
			{queued && <Tooltip content={queuedLabel} render={<span tabIndex={0} aria-label={queuedLabel} className="inline-flex shrink-0 text-kumo-link" />}>
				<QueueIcon size={14} weight="bold" aria-hidden="true" />
			</Tooltip>}
		</span>
	);
}
