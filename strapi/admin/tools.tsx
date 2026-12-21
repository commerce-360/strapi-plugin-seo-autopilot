import { useRef, useState } from "react";
import { useForm } from "@strapi/strapi/admin";
import type { PostChecklistSection } from "../../src/ui/post-checklist-types";
import { request } from "./client";

type Command = { action_id: string; label: string; value?: string; confirm?: { text: string } };
type Block = {
	type: string;
	text?: string;
	title?: string;
	description?: string;
	url?: string;
	alt?: string;
	accessory?: Command;
	fields?: {
		action_id: string;
		label: string;
		value: string;
		initial_value?: string;
		options?: { label: string; value: string }[];
	}[];
	submit?: Command;
	elements?: (Command & { target?: { url?: string } })[];
};
type Reply = {
	checks?: PostChecklistSection[];
	toast?: { message: string };
	blocks?: Block[];
	changes?: Record<string, unknown>;
};
export default function Tools({
	site,
	collection,
	entryId,
	show,
}: {
	site: string;
	collection: string;
	entryId: string;
	show: (rows: PostChecklistSection[]) => void;
}) {
	const form = useForm("SEO Autopilot", (s) => s, false);
	const values = useRef(form?.values);
	values.current = form?.values;
	const [pending, set] = useState(false),
		[message, notify] = useState(""),
		[blocks, render] = useState<Block[]>([]);
	if (!form) return null;
	const button = {
		padding: "6px 9px",
		border: "1px solid currentColor",
		fontSize: 13,
		color: "inherit",
		borderRadius: 5,
		margin: "4px 5px 4px 0",
		cursor: "pointer",
	};
	async function run(command?: Command, input?: Record<string, string>) {
		if (!form || pending || (command?.confirm && !window.confirm(command.confirm.text))) return;
		set(true);
		notify("Working…");
		const snapshot = form.values;
		const { title, description, sections, bodyHtml, body } = snapshot as Record<string, unknown>;
		try {
			const res = await request<Reply>(
				"tools",
				{
					collection,
					entryId,
					fields: { title, description, sections, bodyHtml, body },
					command: {
						type: command?.action_id === "check" ? "check" : command ? "panel_action" : "panel_load",
						action_id: command?.action_id,
						value: command?.value,
						values: input,
					},
				},
				site,
			);
			if (res.blocks) render(res.blocks);
			if (res.checks) show(res.checks);
			const patches = Object.entries(res.changes ?? {});
			if (patches.length && values.current !== snapshot) {
				notify("The draft changed. Run the action again.");
				return;
			}
			for (const [key, value] of patches) form.onChange(key, value as any);
			notify(
				patches.length
					? "Applied to the open draft. Review and save your changes."
					: (res.toast?.message ?? (res.checks ? "Checked current draft." : "")),
			);
		} catch {
			notify("Unable to complete this action. Check the selected page and provider settings.");
		} finally {
			set(false);
		}
	}
	const action = (item: Command, index = 0) => (
		<button key={index} type="button" style={button} disabled={pending} onClick={() => run(item)}>
			{item.label}
		</button>
	);
	return (
		<div style={{ marginTop: 10, overflowWrap: "anywhere" }}>
			{action({ label: "Check current draft", action_id: "check" })}
			<button type="button" style={button} disabled={pending} onClick={() => run()}>
				SEO tools
			</button>
			<p role="status">{message}</p>
			{blocks.map((b, i) => (
				<div key={i} style={{ marginBlock: 7 }}>
					{b.type === "divider" ? (
						<hr />
					) : b.type === "header" ? (
						<strong>{b.text}</strong>
					) : b.type === "image" && b.url?.startsWith("https://") ? (
						<img style={{ maxWidth: "100%" }} referrerPolicy="no-referrer" alt={b.alt} src={b.url} />
					) : b.type === "form" && b.submit ? (
						<fieldset style={{ border: 0 }}>
							{b.fields?.map((field) => (
								<label key={field.action_id} style={{ display: "block" }}>
									{field.label}
									{field.options ? (
										<select
											style={{ ...button, maxWidth: "100%" }}
											data-seo={field.action_id}
											defaultValue={field.initial_value}
										>
											{field.options.map((v) => (
												<option key={v.value} value={v.value}>
													{v.label}
												</option>
											))}
										</select>
									) : (
										<input
											style={{ ...button, width: "100%" }}
											data-seo={field.action_id}
											defaultValue={field.initial_value}
											onKeyDown={(e) => {
												if (e.key === "Enter") e.preventDefault();
											}}
										/>
									)}
								</label>
							))}
							<button
								type="button"
								disabled={pending}
								style={button}
								onClick={(e) =>
									run(
										b.submit,
										Object.fromEntries(
											Array.from(
												e.currentTarget.parentElement!.querySelectorAll<HTMLInputElement>("[data-seo]"),
												(f) => [f.dataset.seo!, f.value],
											),
										),
									)
								}
							>
								{b.submit.label}
							</button>
						</fieldset>
					) : (
						<>
							{b.title && <b>{b.title}</b>}
							{b.description}
							{b.text}
							{b.fields?.map((f) => (
								<p key={f.label}>
									{f.label} · {f.value}
								</p>
							))}
							{b.elements?.map((item, n) =>
								item.target
									? item.target.url?.startsWith("https://") && (
											<a key={n} href={item.target.url} rel="noopener noreferrer" target="_blank">
												{item.label}
											</a>
										)
									: action(item, n),
							)}
							{b.accessory && action(b.accessory)}
						</>
					)}
				</div>
			))}
		</div>
	);
}
