export function columnStorageKey(columns: string[]): string {
	const page = typeof window === "undefined" ? "" : window.location.pathname+":"+new URLSearchParams(window.location.search).get("site");
	return `seo-autopilot:table-columns:${page}:${JSON.stringify([...columns].sort())}`;
}

export function readHiddenColumns(key: string, defaultHidden: readonly string[] = []): ReadonlySet<string> {
	try {
		const saved: unknown = JSON.parse(localStorage.getItem(key) ?? "null");
		if (Array.isArray(saved)) return new Set(saved.filter((column): column is string => typeof column === "string"));
	} catch {
		// Invalid or unavailable storage falls back to the table defaults.
	}
	return new Set(defaultHidden);
}

export function saveHiddenColumns(key: string, hidden: ReadonlySet<string>): void {
	try {
		localStorage.setItem(key, JSON.stringify([...hidden]));
	} catch {
		// The selection still works for the current table when storage is unavailable.
	}
}
