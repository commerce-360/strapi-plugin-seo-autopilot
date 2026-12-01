import { Badge, Button, Input, Tabs } from "@cloudflare/kumo";
import { Fragment, useState, type FormEvent } from "react";
import { day, number, pagePath, percent, position, signed } from "../../lib/format";
import type { PageSnapshot, TrackedPost } from "../../types";
import type { Row, Views } from "../../views";
import { contentHref, useView, type Run } from "../api";
import { ActionButton, BarButton, Card, DataTable, Empty, Note, Page, TaskNote, TextLink } from "../ui";

const TABS = [
	{ value: "pages", label: "Pages" },
	{ value: "queries", label: "Queries" },
	{ value: "conversions", label: "Conversions" },
	{ value: "keywords", label: "Tracked keywords" },
	{ value: "index", label: "Index status" },
	{ value: "guidelines", label: "Learned guidelines" },
];

interface Props {
	data: Views["performance"];
	busy: string;
	run: Run;
}

export function Performance() {
	const { data, error, busy, run } = useView("performance");
	const [tab, setTab] = useState("pages");
	const sync = async (ga4: boolean) => {
		await run("sync_now");
		if (ga4) await run("ga4_now");
	};
	return (
		<Page
			subtitle={data?.syncedAt ? `Search Console, synced ${day(data.syncedAt)}. Last 28 days against the 28 before.` : undefined}
			actions={
				data && (
					<BarButton
						title={data.ga4 ? "Sync Search Console and GA4" : "Sync Search Console"}
						loading={busy === "sync_now:" || busy === "ga4_now:"}
						disabled={Boolean(busy)}
						onClick={() => void sync(data.ga4)}
					>
						Sync
					</BarButton>
				)
			}
			data={data}
			error={error}
		>
			{(data) => {
				const props = { data, busy, run };
				return (
					<>
						<TaskNote label="Search Console sync" status={data.tasks.sync} />
						<Tabs value={tab} onValueChange={setTab} tabs={TABS} />
						{tab === "pages" && <Pages {...props} />}
						{tab === "queries" && <Queries {...props} />}
						{tab === "conversions" && <Conversions {...props} />}
						{tab === "keywords" && <Keywords {...props} />}
						{tab === "index" && <IndexStatus {...props} />}
						{tab === "guidelines" && <Guidelines {...props} />}
					</>
				);
			}}
		</Page>
	);
}

const noData = (gsc: boolean) =>
	gsc ? "No data yet. Click Sync." : "Connect Search Console in Settings to see this.";

function Pages({ data: { pages, posts, gsc }, busy, run }: Props) {
	const [open, setOpen] = useState("");
	const byPath = new Map(posts.map((p) => [pagePath(p.data.url), p]));
	const selected: PageSnapshot | undefined = pages.find((p) => p.path === open);
	return (
		<>
			<Card>
				<DataTable
					empty={noData(gsc)}
					columns={["Page", "Clicks", "Impressions", "CTR", "Position", "Change", "Status", "Top query", "Action"]}
					rows={pages.map((page) => {
						const post = byPath.get(page.path);
						return {
							key: page.path,
							cells: [
								<TextLink href={page.url}>{page.path}</TextLink>,
								number(page.clicks),
								number(page.impressions),
								percent(page.ctr),
								position(page.position),
								page.change === null ? "—" : `${signed(page.change)}%`,
								<Badge variant={page.status === "Decaying" ? "error" : page.status === "Rising" ? "success" : "secondary"}>{page.status}</Badge>,
								page.topQuery || "—",
								<div className="flex gap-2">
									<Button size="sm" variant="secondary" onClick={() => setOpen(open === page.path ? "" : page.path)}>
										{open === page.path ? "Hide" : "Queries"}
									</Button>
									{post?.data.keyword && page.status === "Decaying" && (
										<ActionButton id="audit" value={post.id} busy={busy} run={run}>Refresh audit</ActionButton>
									)}
								</div>,
							],
						};
					})}
				/>
			</Card>
			{selected && (
				<Card title={`Queries for ${selected.path}`}>
					<DataTable
						empty="Google reports no queries for this page."
						columns={["Query", "Clicks", "Impressions", "Position"]}
						rows={selected.queries.map((q) => ({ key: q.query, cells: [q.query, number(q.clicks), number(q.impressions), position(q.position)] }))}
					/>
				</Card>
			)}
		</>
	);
}

function Queries({ data: { queries, gsc } }: Props) {
	return (
		<Card>
			<DataTable
				empty={noData(gsc)}
				columns={["Query", "Best page", "Position", "Clicks", "CTR", "Cannibalization"]}
				rows={queries.map((q) => ({
					key: q.query,
					cells: [
						q.query,
						q.bestPath,
						position(q.position),
						number(q.clicks),
						percent(q.ctr),
						q.competing.length ? (
							<div className="flex flex-col gap-1">
								<Badge variant="error">Split</Badge>
								<Note>Also {q.competing.join(", ")}</Note>
							</div>
						) : "—",
					],
				}))}
			/>
		</Card>
	);
}

function Conversions({ data: { pages, ga4 } }: Props) {
	const rows = pages.filter((p) => p.ga4).sort((a, b) => b.ga4!.keyEvents - a.ga4!.keyEvents || b.ga4!.sessions - a.ga4!.sessions);
	return (
		<Card>
			<DataTable
				empty={ga4 ? "No GA4 data yet. Click Sync." : "Optional: add a GA4 property ID in Settings."}
				columns={["Landing page", "Organic sessions", "Engagement rate", "Key events", "Click change"]}
				rows={rows.map((p) => ({
					key: p.path,
					cells: [p.path, number(p.ga4!.sessions), percent(p.ga4!.engagementRate), number(p.ga4!.keyEvents), p.change === null ? "—" : `${signed(p.change)}%`],
				}))}
			/>
			<Note>Sorted by key events: refresh work on the pages at the top is worth the most.</Note>
		</Card>
	);
}

const rank = (post: TrackedPost) =>
	!post.lastCheckedAt ? (post.taskId ? "queued" : "pending") : post.lastError && !post.history.length ? "error" : (post.position ?? "50+");

function Keywords({ data: { posts, tasks }, busy, run }: Props) {
	const tracked = posts.filter((p) => p.data.tracking);
	const others = posts.filter((p) => !p.data.tracking);
	const [editing, setEditing] = useState("");
	const keyword = (post: Row<TrackedPost>) =>
		editing === post.id ? (
			<KeywordForm post={post} busy={busy} run={run} close={() => setEditing("")} />
		) : (
			<Button size="sm" variant="secondary" onClick={() => setEditing(post.id)}>{post.data.keyword || "Set keyword"}</Button>
		);
	return (
		<>
			<Card title={`Tracked daily (${tracked.length})`}>
				<TaskNote label="Rank check" status={tasks.ranks} />
				<DataTable
					empty="No keyword is tracked. Track one below."
					columns={["Post", "Keyword", "Position", "7d", "30d", "AI Overview", "Action"]}
					rows={tracked.map((post) => ({
						key: post.id,
						cells: [
							post.data.title,
							keyword(post),
							rank(post.data),
							signed(post.data.delta7),
							signed(post.data.delta30),
							!post.data.aiOverview ? "—" : post.data.aiOverview.cited ? <Badge variant="success">Cites us</Badge> : post.data.aiOverview.present ? <Badge variant="secondary">Present</Badge> : "None",
							<ActionButton id="untrack" value={post.id} busy={busy} run={run}>Stop</ActionButton>,
						],
					}))}
				/>
				{tracked.filter((p) => p.data.lastError).slice(0, 5).map((p) => (
					<Note key={p.id}>{p.data.title}: {p.data.lastError}</Note>
				))}
				<div>
					<ActionButton id="check_ranks" busy={busy} run={run} primary>Collect and queue checks now</ActionButton>
				</div>
				<Note>One billed Standard queue request per keyword per day, top 50 results. Positive change means the post moved up.</Note>
			</Card>
			<Card title="Published posts">
				<DataTable
					empty="Posts appear here after you publish, or after the on-page check on Site health."
					columns={["Post", "Keyword", "Action"]}
					rows={others.map((post) => ({
						key: post.id,
						cells: [post.data.title, keyword(post), <ActionButton id="track" value={post.id} busy={busy} run={run}>Track</ActionButton>],
					}))}
				/>
				<Note>The default keyword is the post's top Search Console query.</Note>
			</Card>
		</>
	);
}

function KeywordForm({ post, busy, run, close }: { post: Row<TrackedPost>; busy: string; run: Run; close: () => void }) {
	const [value, setValue] = useState(post.data.keyword);
	const submit = async (event: FormEvent) => {
		event.preventDefault();
		const result = await run("set_keyword", { value: post.id, values: { keyword: value } });
		if (result?.type === "success") close();
	};
	return (
		<form className="flex gap-2" onSubmit={(e) => void submit(e)}>
			<Input aria-label="Keyword" value={value} onChange={(e) => setValue(e.target.value)} />
			<Button type="submit" size="sm" disabled={Boolean(busy)}>Save</Button>
			<Button type="button" size="sm" variant="secondary" onClick={close}>Cancel</Button>
		</form>
	);
}

function IndexStatus({ data: { posts, gsc }, busy, run }: Props) {
	// Problems first, then not yet inspected.
	const order = (post: TrackedPost) => (post.index ? (post.index.indexed ? 2 : 0) : 1);
	const sorted = [...posts].sort((a, b) => order(a.data) - order(b.data));
	if (!gsc) return <Empty>Connect Search Console in Settings to inspect URLs.</Empty>;
	return (
		<Card>
			<DataTable
				empty="No published posts yet."
				columns={["Post", "Status", "Google canonical", "Last crawl", "Action"]}
				rows={sorted.map(({ id, data }) => ({
					key: id,
					cells: [
						<Fragment>
							<TextLink href={contentHref(data.collection, data.entryId)}>{data.title}</TextLink>
							{data.lastError && !data.index && <Note>{data.lastError}</Note>}
						</Fragment>,
						data.index ? <Badge variant={data.index.indexed ? "success" : "error"}>{data.index.coverage}</Badge> : "Not checked",
						!data.index?.googleCanonical ? "—" : pagePath(data.index.googleCanonical) === pagePath(data.url) ? "This page" : data.index.googleCanonical,
						data.index?.lastCrawl ? day(data.index.lastCrawl) : "—",
						<ActionButton id="inspect" value={id} busy={busy} run={run}>Inspect</ActionButton>,
					],
				}))}
			/>
			<Note>Runs on publish and weekly, up to 50 URLs a day.</Note>
		</Card>
	);
}

function Guidelines({ data: { guidelines }, busy, run }: Props) {
	return (
		<Card title={`Learned content guidelines (${guidelines.length})`}>
			<Note>Added by refresh audits and used in later drafts. Remove any that look wrong.</Note>
			<DataTable
				empty="None yet."
				columns={["Guideline", "Action"]}
				rows={guidelines.map(({ id, data }) => ({
					key: id,
					cells: [data.text, <ActionButton id="delete_guideline" value={id} busy={busy} run={run}>Remove</ActionButton>],
				}))}
			/>
		</Card>
	);
}
