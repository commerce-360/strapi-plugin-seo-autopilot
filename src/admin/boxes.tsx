/** Number boxes that can be dragged into a new order, remembered in this browser. */
import { useState, type ReactNode } from "react";

export interface Box {
	id: string;
	node: ReactNode;
	/** Two columns wide where the grid has three. */
	wide?: boolean;
}

const KEY = "seo-autopilot:boxes" + ":" + (new URLSearchParams(globalThis.location?.search).get("site")??"all");

function load(): string[] {
	try {
		const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
		return Array.isArray(saved) ? saved.filter((id) => typeof id === "string") : [];
	} catch {
		return [];
	}
}

function save(order: string[]) {
	try {
		localStorage.setItem(KEY, JSON.stringify(order));
	} catch {
		// Storage can be blocked; the order then lasts until the page is left.
	}
}

/**
 * The saved order, with any box it lacks placed after its neighbour in the default order. Ids
 * of boxes that are hidden for now stay in it, so they return to the same place.
 */
function merge(saved: string[], ids: string[]): string[] {
	const order = [...saved];
	ids.forEach((id, i) => {
		if (!order.includes(id)) order.splice(i ? order.indexOf(ids[i - 1]!) + 1 : 0, 0, id);
	});
	return order;
}

export function Boxes({ boxes }: { boxes: Box[] }) {
	const [saved, setSaved] = useState(load);
	const [dragged, setDragged] = useState("");
	const [over, setOver] = useState("");
	const order = merge(saved, boxes.map((box) => box.id));
	const sorted = [...boxes].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
	const end = () => {
		setDragged("");
		setOver("");
	};
	/** The dragged box takes the target's place; the ones in between shift by one. */
	const drop = (target: string) => {
		const next = order.filter((id) => id !== dragged);
		next.splice(order.indexOf(target), 0, dragged);
		setSaved(next);
		save(next);
		end();
	};
	return (
		<div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
			{sorted.map((box) => (
				<div
					key={box.id}
					data-box={box.id}
					className={`grid min-w-0 rounded-lg${box.wide ? " lg:col-span-2" : ""}`}
					draggable
					style={{
						cursor: "grab",
						opacity: dragged === box.id ? 0.4 : 1,
						outline: over === box.id && dragged !== box.id ? "2px dashed var(--color-kumo-line)" : undefined,
					}}
					onDragStart={(event) => {
						event.dataTransfer.effectAllowed = "move";
						event.dataTransfer.setData("text/plain", box.id);
						setDragged(box.id);
					}}
					onDragOver={(event) => {
						// Files and text dragged in from elsewhere are left to the browser.
						if (!dragged) return;
						event.preventDefault();
						setOver(box.id);
					}}
					onDrop={(event) => {
						if (!dragged) return;
						event.preventDefault();
						drop(box.id);
					}}
					onDragEnd={end}
				>
					{box.node}
				</div>
			))}
		</div>
	);
}
