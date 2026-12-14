import { cost, CostLabel } from "../billing";
import { Badge, Button, Input } from "@cloudflare/kumo";
import { useState, type FormEvent } from "react";
import { day, number } from "../../lib/format";
import type { Prompt, PromptCheck } from "../../types";
import type { CitedDomain, Rate, Views } from "../../views";
import { openWriter, useView, type Run } from "../api";
import { ActionButton, Card, DataTable, Note, Page, PageLink, Source, Stat, TaskNote } from "../ui";

interface Props {
	data: Views["visibility"];
	busy: string;
	run: Run;
}

export function Visibility() {
	const { data, error, busy, run } = useView("visibility");
	return (
		<Page subtitle="Whether AI answers cite this site, and who they cite instead." data={data} error={error}>
			{(data) => {
				const props = { data, busy, run };
				return (
					<>
						<div className="grid grid-cols-1 gap-4 md:grid-cols-2">
							<RateStat label="Questions citing us, Google AI Overviews" rate={data.google} />
							<RateStat label="Questions citing us, ChatGPT" rate={data.chatgpt} />
						</div>
						<Questions {...props} />
						<Domains domains={data.domains} target={data.targetDomain} />
						<Mentions {...props} />
					</>
				);
			}}
		</Page>
	);
}

const RateStat = ({ label, rate }: { label: string; rate: Rate }) => (
	<Stat
		label={label}
		value={rate.checked ? `${Math.round((rate.cited / rate.checked) * 100)}%` : "—"}
		note={rate.checked ? `${rate.cited} of ${rate.checked} checked, ${rate.answered} showed an AI answer` : "Not checked yet"}
	/>
);

function Result({ check }: { check?: PromptCheck }) {
	if (!check) return <span>—</span>;
	return (
		<div className="flex flex-col gap-1">
			{check.error ? (
				<Badge variant="error">Failed</Badge>
			) : check.cited ? (
				<Badge variant="success">Cites us</Badge>
			) : (
				<Badge variant="secondary">{check.answered ? "Not cited" : "No AI answer"}</Badge>
			)}
			<Note>{check.error || day(check.checkedAt)}</Note>
		</div>
	);
}

function Questions({ data: { prompts, auto, hasProfile, tasks }, busy, run }: Props) {
	const [text, setText] = useState("");
	const [editing, setEditing] = useState("");
	const add = async (event: FormEvent) => {
		event.preventDefault();
		const result = await run("prompt_add", { values: { text } });
		if (result?.type === "success") setText("");
	};
	return (
		<Card title={`Buyer questions (${prompts.length})`}>
			<TaskNote label="Question check" status={tasks.prompts} />
			{!hasProfile && (
				<Note>
					Questions can be written for you once the site is analyzed. <PageLink page="setup#analyze">Analyze your site</PageLink>
				</Note>
			)}
			<div className="flex flex-wrap gap-2">
				{hasProfile && <ActionButton title={cost.ai} id="prompts_generate" busy={busy} run={run}><CostLabel>Suggest questions</CostLabel></ActionButton>}
				<ActionButton title={cost.questions} id="prompts_check" busy={busy} run={run} primary><CostLabel>Check next questions</CostLabel></ActionButton>
			</div>
			<form className="flex flex-wrap items-end gap-3" onSubmit={(e) => void add(e)}>
				<div className="flex min-w-0 flex-1 flex-col">
					<Input label="Add a question" placeholder="What a buyer would ask an AI assistant" value={text} onChange={(e) => setText(e.target.value)} />
				</div>
				<Button type="submit" disabled={Boolean(busy) || !text.trim()}>Add</Button>
			</form>
			<DataTable
				empty="No questions yet."
				columns={["Question", "Google", "ChatGPT", "Action"]}
				rows={prompts.map((prompt) => ({
					key: prompt.id,
					cells: [
						editing === prompt.id ? <EditForm prompt={prompt} busy={busy} run={run} close={() => setEditing("")} /> : prompt.text,
						<Result check={prompt.google} />,
						<Result check={prompt.chatgpt} />,
						<div className="flex gap-2">
							<Button size="sm" variant="secondary" onClick={() => openWriter({ keyword: prompt.text })}>Write</Button>
							<Button size="sm" variant="secondary" onClick={() => setEditing(prompt.id)}>Edit</Button>
							<ActionButton id="prompt_remove" value={prompt.id} busy={busy} run={run}>Remove</ActionButton>
						</div>,
					],
				}))}
			/>
			<Note>
				Each question is one billed request per engine, four checks per click. Editing a question clears its results.
				{auto ? " Questions are checked again monthly." : " Monthly checks start after the first one."}
			</Note>
		</Card>
	);
}

function EditForm({ prompt, busy, run, close }: { prompt: Prompt; busy: string; run: Run; close: () => void }) {
	const [text, setText] = useState(prompt.text);
	const submit = async (event: FormEvent) => {
		event.preventDefault();
		const result = await run("prompt_edit", { value: prompt.id, values: { text } });
		if (result?.type === "success") close();
	};
	return (
		<form className="flex flex-wrap gap-2" onSubmit={(e) => void submit(e)}>
			<Input aria-label="Question" value={text} onChange={(e) => setText(e.target.value)} />
			<Button type="submit" size="sm" disabled={Boolean(busy)}>Save</Button>
			<Button type="button" size="sm" variant="secondary" onClick={close}>Cancel</Button>
		</form>
	);
}

function Domains({ domains, target }: { domains: CitedDomain[]; target: string }) {
	const ours = (domain: string) => Boolean(target) && (domain === target || domain.endsWith(`.${target}`));
	return (
		<Card title="Domains AI answers cite">
			<DataTable
				empty="Check some questions first."
				columns={["Domain", "Answers"]}
				rows={domains.map((d) => ({
					key: d.domain,
					cells: [
						<span className="flex flex-wrap items-center gap-2">
							{d.domain}
							{ours(d.domain) && <Badge variant="success">You</Badge>}
						</span>,
						number(d.answers),
					],
				}))}
			/>
		</Card>
	);
}

function Mentions({ data: { mentions }, busy, run }: Props) {
	return (
		<Card title="Mentions in AI answers">
			<div>
				<ActionButton title={cost.visibility} id="visibility_refresh" busy={busy} run={run}><CostLabel>Refresh</CostLabel></ActionButton>
			</div>
			{mentions && <Note>Updated {day(mentions.updatedAt)}</Note>}
			<DataTable
				empty="Not checked yet."
				columns={["Name", "Mentions", "AI search volume", "By platform"]}
				rows={(mentions?.rows ?? []).map((row) => ({
					key: row.name,
					cells: [
						row.name,
						number(row.mentions),
						number(row.searchVolume),
						Object.entries(row.platforms).map(([name, count]) => `${name}: ${number(count)}`).join(" · ") || "—",
					],
				}))}
			/>
			<Note>
				<Source>Treg</Source> How often your domain, brand terms (Settings) and saved competitors appear in Google AI Overviews and
				ChatGPT answers. Perplexity and AI Mode are not covered.
			</Note>
		</Card>
	);
}
