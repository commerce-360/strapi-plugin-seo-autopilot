import { useKumoToastManager } from "@cloudflare/kumo";
import { apiFetch, parseApiResponse } from "emdash/plugin-utils";
import { useCallback, useEffect, useState } from "react";
import type { ActionResult } from "../api";
import { ID } from "../manifest";
import type { ViewName, Views } from "../views";

export const pageHref = (page: string) => `/_emdash/admin/plugins/${ID}/${page}`;
export const contentHref = (collection: string, id: string) => `/_emdash/admin/content/${collection}/${id}`;

/** Changes page without reloading the admin: its router watches history.pushState. */
export const goTo = (page: string) => window.history.pushState({}, "", pageHref(page));

/** What the Writer is opened with. */
export interface Prefill {
	keyword: string;
	cluster?: string[];
	/** Post to queue a refresh audit for, instead of a new draft. */
	refresh?: string;
}

let prefill: Prefill | null = null;

export function openWriter(next: Prefill) {
	prefill = next;
	goTo("writer");
}

export const peekPrefill = () => prefill;
export const clearPrefill = () => {
	prefill = null;
};

const SETTINGS_SAVED = "seo-autopilot:settings-saved";
const NAV_CHANGED = "seo-autopilot:nav-changed";
const KEYWORD_STATUS_CHANGED = "seo-autopilot:keyword-status-changed";
const ACTIVITY_CHANGED = "seo-autopilot:activity-changed";
let navState: Views["nav"] = { backlinks: false, unread: 0 };

/** Cached navigation data, including the unread count on Overview. */
export function useNav() {
	const [nav, setNav] = useState(navState);
	useEffect(() => {
		let stopped = false;
		const load = async () => {
			try {
				navState = await post<Views["nav"]>("view", { name: "nav" });
				if (!stopped) setNav(navState);
			} catch {
				// The page's own request shows the error.
			}
		};
		void load();
		window.addEventListener(SETTINGS_SAVED, load);
		window.addEventListener(NAV_CHANGED, load);
		return () => {
			stopped = true;
			window.removeEventListener(SETTINGS_SAVED, load);
			window.removeEventListener(NAV_CHANGED, load);
		};
	}, []);
	return nav;
}

export async function post<T>(route: string, body: unknown): Promise<T> {
	const response = await apiFetch(`/_emdash/api/plugins/${ID}/${route}`, {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(body),
	});
	return parseApiResponse<T>(response, "Request failed");
}

const message = (error: unknown) => (error instanceof Error ? error.message : "Request failed");

/** One page's data, plus `run` for its buttons and forms. Data is reloaded after every action. */
export function useView<K extends ViewName>(name: K, pollMs = 0) {
	const toasts = useKumoToastManager();
	const [data, setData] = useState<Views[K]>();
	const [error, setError] = useState("");
	/** Key of the action in flight, to show its spinner and block double clicks. */
	const [busy, setBusy] = useState("");

	const reload = useCallback(async () => {
		try {
			const job = name === "writer" ? new URLSearchParams(window.location.search).get("job") : undefined;
			setData(await post<Views[K]>("view", { name, job }));
			setError("");
		} catch (e) {
			setError(message(e));
		}
	}, [name]);

	useEffect(() => {
		void reload();
		if (name === "keywordStatus") {
			window.addEventListener(KEYWORD_STATUS_CHANGED, reload);
			return () => window.removeEventListener(KEYWORD_STATUS_CHANGED, reload);
		}
		if (name !== "activity") return;
		window.addEventListener(ACTIVITY_CHANGED, reload);
		return () => window.removeEventListener(ACTIVITY_CHANGED, reload);
	}, [name, reload]);

	useEffect(() => {
		if (!pollMs) return;
		const refreshVisible = () => {
			if (!document.hidden && !busy) void reload();
		};
		const timer = window.setInterval(refreshVisible, pollMs);
		document.addEventListener("visibilitychange", refreshVisible);
		return () => {
			window.clearInterval(timer);
			document.removeEventListener("visibilitychange", refreshVisible);
		};
	}, [busy, pollMs, reload]);

	const run = async (action_id: string, options: { value?: string; values?: Record<string, unknown> } = {}) => {
		setBusy(`${action_id}:${options.value ?? ""}`);
		try {
			const result = await post<ActionResult>("action", { action_id, ...options });
			toasts.add({ title: result.message, variant: result.type === "error" ? "error" : "default" });
			if (action_id === "save_settings") window.dispatchEvent(new Event(SETTINGS_SAVED));
			if (action_id === "numbers_run") window.dispatchEvent(new Event(ACTIVITY_CHANGED));
			if (action_id.startsWith("mention")) window.dispatchEvent(new Event(NAV_CHANGED));
			if (action_id.startsWith("list_") || action_id.startsWith("queue_")) window.dispatchEvent(new Event(KEYWORD_STATUS_CHANGED));
			await reload();
			return result;
		} catch (e) {
			toasts.add({ title: message(e), variant: "error" });
			return undefined;
		} finally {
			setBusy("");
		}
	};

	return { data, error, busy, run, reload };
}

/** Users on the site now, asked again every minute while the tab is visible. */
export function useLiveUsers(enabled: boolean) {
	const [users, setUsers] = useState<number | null>(null);
	const [error, setError] = useState("");
	useEffect(() => {
		if (!enabled) return;
		let stopped = false;
		const load = async () => {
			if (document.hidden) return;
			try {
				const data = await post<Views["live"]>("view", { name: "live" });
				if (stopped) return;
				setUsers(data.users);
				setError("");
			} catch (e) {
				if (stopped) return;
				setUsers(null);
				setError(message(e));
			}
		};
		void load();
		const timer = setInterval(() => void load(), 60_000);
		document.addEventListener("visibilitychange", load);
		return () => {
			stopped = true;
			clearInterval(timer);
			document.removeEventListener("visibilitychange", load);
		};
	}, [enabled]);
	return { users, error };
}

export type Run = ReturnType<typeof useView>["run"];
