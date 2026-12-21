import { useState } from "react";
import type { QueueDrawerMode } from "./content-calendar-types";

const KEY = "seo-autopilot:calendar-writing-queue-open" + ":" + (new URLSearchParams(globalThis.location?.search).get("site")??"all");
const TOGGLE_MODE: Record<QueueDrawerMode, QueueDrawerMode> = {
	closed: "overlay",
	overlay: "closed",
	docked: "closed-docked",
	"closed-docked": "docked",
};

function readQueueDrawer(): QueueDrawerMode {
	try {
		const stored = window.localStorage.getItem(KEY);
		if (stored === "overlay" || stored === "closed-docked") return stored;
		if (stored === "docked" || stored === "true") return "docked";
	} catch {
		// Browser storage can be unavailable.
	}
	return "closed";
}

export function useQueueDrawer() {
	const [mode, setMode] = useState(readQueueDrawer);
	const open = mode === "overlay" || mode === "docked";
	const pinned = mode === "docked" || mode === "closed-docked";
	const save = (next: QueueDrawerMode) => {
		setMode(next);
		try {
			window.localStorage.setItem(KEY, next);
		} catch {
			// The drawer still works when browser storage is unavailable.
		}
	};
	return {
		mode: open ? mode : "closed",
		open,
		pinned,
		label: open ? "Hide writing queue" : "Show writing queue",
		toggle: () => save(TOGGLE_MODE[mode]),
		togglePin: () => save(pinned ? "overlay" : "docked"),
	};
}
