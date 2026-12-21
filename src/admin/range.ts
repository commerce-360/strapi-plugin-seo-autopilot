/** The date range and compare switch the dashboard pages share, remembered in this browser. */
import { useSyncExternalStore } from "react";

export const RANGES: Record<string, string> = { "7": "7 days", "30": "30 days", "90": "90 days", "365": "12 months" };
const KEY = "seo-autopilot:dash" + ":" + (new URLSearchParams(globalThis.location?.search).get("site")??"all");
const EVENT = "seo-autopilot:dash-changed";

interface State {
	days: number;
	compare: boolean;
}

const read = (): State => {
	try {
		const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<State>;
		return { days: Object.hasOwn(RANGES, String(saved.days)) ? Number(saved.days) : 30, compare: saved.compare !== false };
	} catch {
		return { days: 30, compare: true };
	}
};

let snapshot = read();

const subscribe = (notify: () => void) => {
	const sync = (event: StorageEvent) => {
		if (event.key !== KEY && event.key !== null) return;
		snapshot = read();
		notify();
	};
	window.addEventListener(EVENT, notify);
	window.addEventListener("storage", sync);
	return () => {
		window.removeEventListener(EVENT, notify);
		window.removeEventListener("storage", sync);
	};
};

export function setDash(change: Partial<State>) {
	snapshot = { ...snapshot, ...change };
	try {
		localStorage.setItem(KEY, JSON.stringify(snapshot));
	} catch {
		// Storage can be blocked; the choice then lasts until the page is left.
	}
	window.dispatchEvent(new Event(EVENT));
}

export const useDash = () => useSyncExternalStore(subscribe, () => snapshot);
