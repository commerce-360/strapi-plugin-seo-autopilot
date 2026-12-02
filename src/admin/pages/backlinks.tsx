import { Button, Tabs } from "@cloudflare/kumo";
import { useState, type ReactNode } from "react";
import { day, number } from "../../lib/format";
import type { Backlinks as Data } from "../../types";
import { useView } from "../api";
import { LinkChangeChart, MonthTrend } from "../charts";
import { BarButton, Card, Count, Note, Page, PagedTable, PageLink, Stat, TextLink } from "../ui";

const SECTIONS: Record<string, string> = {
	summary: "Summary",
	domains: "Referring domains",
	links: "Backlinks",
	recent: "Recent backlinks",
	broken: "Broken backlinks",
	anchors: "Anchors",
	monthly: "New and lost",
	intersect: "Link intersect",
};

/** Addresses come from other sites, so only web addresses become links. */
const web = (url: string, text = url): ReactNode => (/^https?:\/\//.test(url) ? <TextLink href={url}>{text}</TextLink> : text);

export function Backlinks() {
	const { data, error, busy, run } = useView("backlinks");
	return (
		<Page
			data={data}
			error={error}
			actions={
				data?.enabled && (
					<BarButton
						title="Fetch backlinks again. Several billed requests."
						loading={busy === "backlinks_refresh:"}
						disabled={Boolean(busy)}
						onClick={() => void run("backlinks_refresh")}
					>
						Refresh
					</BarButton>
				)
			}
		>
			{({ enabled, direct, data }) => {
				if (!enabled) {
					return (
						<Card title="Backlinks are off">
							<Note>Turn them on in Settings, under DataForSEO.</Note>
							<div>
								<PageLink page="settings#dataforseo">Open Settings</PageLink>
							</div>
						</Card>
					);
				}
				return (
					<>
						{data && <Totals data={data} />}
						{data && <Report data={data} />}
						<div className="flex flex-col gap-1">
							{data &&
								Object.entries(data.unavailable).map(([name, reason]) => (
									<Note key={name}>
										{SECTIONS[name] ?? name} could not be read: {reason}
									</Note>
								))}
							<Note>
								{data ? `DataForSEO, refreshed ${day(data.updatedAt)} for ${data.domain}.` : "Nothing fetched yet."} Each refresh
								makes several billed requests. It repeats monthly after the first one.
							</Note>
							{direct && <Note>A DataForSEO account needs its own Backlinks API subscription, which has a monthly minimum.</Note>}
						</div>
					</>
				);
			}}
		</Page>
	);
}

type Link = Data["links"][number];

/** Title over address on the left, anchor in its sentence over the target on the right. */
const CELL = { minWidth: 240, whiteSpace: "normal", wordBreak: "break-word" } as const;

const address = (url: string) => <span className="text-xs text-kumo-success" style={{ wordBreak: "break-all" }}>{url}</span>;

type Row = Partial<Link> & { domain: string };

const COLUMNS = ["Rank", "Referring page", "Anchor and target URL"];

/** The linking page: its title over its address, then what else is worth saying. */
function PageCell({ link, meta, children }: { link: Row; meta: (string | false | undefined)[]; children?: ReactNode }) {
	const from = link.from || `https://${link.domain}`;
	return (
		<div className="flex flex-col gap-1" style={CELL}>
			{web(from, link.title || link.domain)}
			{address(from)}
			<span className="text-xs text-kumo-subtle">{meta.filter(Boolean).join(" · ")}</span>
			{children}
		</div>
	);
}

/** The anchor within its sentence, over the address it points to. */
function AnchorCell({ link }: { link: Row }) {
	if (!link.to) return <span>—</span>;
	return (
		<div className="flex flex-col gap-1" style={CELL}>
			<span>
				{link.before && `${link.before} `}
				{web(link.to, link.anchor || "(no text)")}
				{link.after && ` ${link.after}`}
			</span>
			{address(link.to)}
		</div>
	);
}

/** Newest links first. Data from before they were fetched apart is sorted from the main list. */
function RecentTable({ data: { recent, links } }: { data: Data }) {
	const rows = recent?.length ? recent : [...links].sort((a, b) => b.firstSeen.localeCompare(a.firstSeen)).slice(0, 100);
	return (
		<PagedTable
			empty="No backlinks found."
			columns={["First seen", ...COLUMNS]}
			rows={rows.map((link, i) => ({
				key: `${link.from}:${link.to}:${i}`,
				cells: [
					<span className="whitespace-nowrap">{link.firstSeen ? day(link.firstSeen) : "—"}</span>,
					typeof link.rank === "number" ? number(link.rank) : "—",
					<PageCell link={link} meta={[link.domain]} />,
					<AnchorCell link={link} />,
				],
			}))}
		/>
	);
}

/**
 * Links grouped by the site they come from, strongest site first. A site shows its newest link;
 * the others open under it. Without the link list, the linking domains stand in.
 */
function LinkTable({ data: { links, domains } }: { data: Data }) {
	const [open, setOpen] = useState<string[]>([]);
	const byDomain = new Map(domains.map((d) => [d.domain, d]));
	const sites = new Map<string, Row[]>();
	for (const link of links.length ? links : (domains as Row[])) {
		const list = sites.get(link.domain);
		if (list) list.push(link);
		else sites.set(link.domain, [link]);
	}
	const sorted = [...sites]
		.map(([name, list]) => {
			const ranks = list.map((l) => l.rank).filter((r): r is number => typeof r === "number");
			return {
				name,
				rank: ranks.length ? Math.max(...ranks) : byDomain.get(name)?.rank,
				list: [...list].sort((a, b) => (b.firstSeen ?? "").localeCompare(a.firstSeen ?? "")),
			};
		})
		.sort((a, b) => (b.rank ?? -1) - (a.rank ?? -1));
	const rows = sorted.flatMap(({ name, rank, list }) => {
		const shown = open.includes(name) ? list : list.slice(0, 1);
		const total = byDomain.get(name)?.backlinks ?? list.length;
		return shown.map((link, i) => {
			return {
				key: `${name}:${link.from ?? ""}:${link.to ?? ""}:${i}`,
				cells: [
					// The rank and the site's totals are said once per group.
					i > 0 ? "" : rank === undefined ? "—" : number(rank),
					<PageCell
						link={{ ...link, domain: name }}
						meta={[link.firstSeen && `First seen ${day(link.firstSeen)}`, i === 0 && `${number(total)} link${total === 1 ? "" : "s"} from ${name}`]}
					>
						{i === 0 && list.length > 1 && (
							<div>
								<Button
									size="sm"
									variant="secondary"
									aria-expanded={open.includes(name)}
									onClick={() => setOpen(open.includes(name) ? open.filter((n) => n !== name) : [...open, name])}
								>
									{open.includes(name) ? "Hide" : `Show ${list.length - 1} more`}
								</Button>
							</div>
						)}
					</PageCell>,
					<AnchorCell link={link} />,
				],
			};
		});
	});
	return <PagedTable empty="No backlinks found." columns={COLUMNS} rows={rows} />;
}

/** Total backlinks and linking websites, each with what changed month by month. */
function Totals({ data: { summary, monthly } }: { data: Data }) {
	const latest = monthly.at(-1);
	const box = (label: string, value: number | undefined, added: "newLinks" | "newDomains", lost: "lostLinks" | "lostDomains", extra: string) => (
		<Stat
			label={label}
			value={value === undefined ? "—" : <Count value={value} />}
			change={
				latest && (
					<>
						<span className="text-kumo-success">+{number(latest[added])}</span>{" "}
						<span className="text-kumo-danger">−{number(latest[lost])}</span>
					</>
				)
			}
			note={value === undefined ? "Total not available from this connection" : `${extra}${latest ? ` · change in ${latest.month}` : ""}`}
			chart={<MonthTrend name={`New ${label.toLowerCase()}`} months={monthly.map((m) => ({ month: m.month, value: m[added] }))} />}
		/>
	);
	return (
		<div className="grid grid-cols-2 gap-4">
			{box("Backlinks", summary?.backlinks, "newLinks", "lostLinks", `Broken: ${number(summary?.broken ?? 0)}`)}
			{box("Linking websites", summary?.referringDomains, "newDomains", "lostDomains", `Your domain rank: ${number(summary?.rank ?? 0)}`)}
		</div>
	);
}

function Report({ data }: { data: Data }) {
	const { monthly, unavailable } = data;
	// A section that failed and has nothing kept from before is left out.
	const has = (name: "domains" | "links" | "broken" | "anchors") => data[name].length > 0 || !unavailable[name];
	const tabs = [
		...(has("links") || has("domains") ? [{ value: "links", label: SECTIONS.links! }] : []),
		...(data.recent?.length || data.links.length ? [{ value: "recent", label: SECTIONS.recent! }] : []),
		...(has("broken") ? [{ value: "broken", label: SECTIONS.broken! }] : []),
	];
	const [chosen, setTab] = useState("links");
	const tab = tabs.find((t) => t.value === chosen)?.value ?? tabs[0]?.value;
	return (
		<>
			{tab && (
				<>
					{tabs.length > 1 && <Tabs value={tab} onValueChange={setTab} tabs={tabs} />}
					{tab === "links" && (
						<div className="flex flex-col gap-3">
							<LinkTable data={data} />
							<Note>Sites by rank, highest first, from up to 500 links. Rank is DataForSEO's score from 0 to 100.</Note>
						</div>
					)}
					{tab === "recent" && (
						<div className="flex flex-col gap-3">
							<RecentTable data={data} />
							<Note>The newest 100 links, by the date DataForSEO first saw them.</Note>
						</div>
					)}
					{tab === "broken" && (
						<div className="flex flex-col gap-3">
							<PagedTable
								empty="No broken backlinks found."
								columns={["From", "Broken address", "Status"]}
								rows={data.broken.map((l, i) => ({ key: `${l.from}:${l.to}:${i}`, cells: [web(l.from), web(l.to), l.status] }))}
							/>
							<Note>Redirect each broken address to the closest live page to keep the link's value.</Note>
						</div>
					)}
				</>
			)}
			{has("anchors") && (
				<Card>
					<details>
						<summary className="cursor-pointer text-sm font-medium text-kumo-default">{SECTIONS.anchors} ({data.anchors.length})</summary>
						<div className="mt-3">
							<PagedTable
								empty="No anchors found."
								columns={["Anchor", "Backlinks", "Domains"]}
								rows={data.anchors.map((a, i) => ({ key: `${a.anchor}:${i}`, cells: [a.anchor || "(no text)", number(a.backlinks), number(a.domains)] }))}
							/>
						</div>
					</details>
				</Card>
			)}
			{monthly.length > 0 && (
				<Card title="New and lost referring domains">
					<LinkChangeChart monthly={monthly} />
				</Card>
			)}
		</>
	);
}
