/** What the site analysis found, shown on Overview and in the setup guide. */
import { Button, Input, InputArea } from "@cloudflare/kumo";
import { useState, type FormEvent } from "react";
import { day } from "../lib/format";
import type { SiteProfile } from "../types";
import type { Run } from "./api";
import { ActionButton, Card, DataTable, Note, Source } from "./ui";

const LIST_FIELDS = [
	["products", "Products and services"],
	["pillars", "Topic pillars"],
	["brandTerms", "Brand terms"],
	["seedKeywords", "Seed keywords"],
	["competitors", "Likely competitors"],
] as const;

export function Profile({ profile, newPosts = 0, untitled, busy, run }: {
	profile: SiteProfile | null;
	/** Leaves out the card title where the page already names it. */
	untitled?: boolean;
	newPosts?: number;
	busy: string;
	run: Run;
}) {
	const [editing, setEditing] = useState(false);
	if (!profile) {
		return (
			<Card title={untitled ? undefined : "Site profile"}>
				<div>
					<ActionButton id="learn_site" busy={busy} run={run} primary>Analyze site (billed)</ActionButton>
				</div>
				<Note>
					Analyze your published posts and search data to find what this site is about. Research, competitor suggestions,
					AI visibility and drafts use it. Two AI requests.
				</Note>
			</Card>
		);
	}
	if (editing) return <ProfileForm profile={profile} untitled={untitled} busy={busy} run={run} close={() => setEditing(false)} />;
	return (
		<Card title={untitled ? undefined : "Site profile"}>
			<DataTable
				empty="The analysis found nothing."
				columns={["Item", "Result"]}
				rows={[
					["Summary", profile.summary],
					["Audience", profile.audience],
					...LIST_FIELDS.map(([key, label]) => [label, profile[key].join(", ")] as const),
				]
					.filter(([, value]) => value)
					.map(([label, value]) => ({
						key: label!,
						cells: [<span className="whitespace-nowrap">{label}</span>, value],
					}))}
			/>
			<div className="flex flex-wrap gap-2">
				{!profile.reviewedAt && <ActionButton id="profile_save" busy={busy} run={run} primary>Looks right</ActionButton>}
				<Button variant="secondary" onClick={() => setEditing(true)}>Edit</Button>
				<ActionButton id="learn_site" busy={busy} run={run} size="base">Analyze again (billed)</ActionButton>
			</div>
			<Note>
				<Source>AI</Source> Analyzed {day(profile.updatedAt)} from {profile.entries} post(s).
				{newPosts > 0 && ` ${newPosts} posts were published since: analyze again to include them.`}
			</Note>
		</Card>
	);
}

function ProfileForm({ profile, untitled, busy, run, close }: {
	profile: SiteProfile;
	untitled?: boolean;
	busy: string;
	run: Run;
	close: () => void;
}) {
	const [values, setValues] = useState<Record<string, string>>(() => ({
		summary: profile.summary,
		audience: profile.audience,
		...Object.fromEntries(LIST_FIELDS.map(([key]) => [key, profile[key].join(", ")])),
	}));
	const field = (name: string) => ({
		value: values[name] ?? "",
		onChange: (event: { target: { value: string } }) => setValues({ ...values, [name]: event.target.value }),
	});
	const submit = async (event: FormEvent) => {
		event.preventDefault();
		const result = await run("profile_save", { values });
		if (result?.type === "success") close();
	};
	return (
		<Card title={untitled ? undefined : "Edit site profile"}>
			<form className="flex flex-col gap-4" onSubmit={(e) => void submit(e)}>
				<InputArea label="Summary" {...field("summary")} />
				<InputArea label="Audience" {...field("audience")} />
				{LIST_FIELDS.map(([key, label]) => (
					<Input key={key} label={`${label} (comma separated)`} {...field(key)} />
				))}
				<div className="flex gap-2">
					<Button type="submit" variant="primary" loading={busy === "profile_save:"} disabled={Boolean(busy)}>Save</Button>
					<Button type="button" variant="secondary" onClick={close}>Cancel</Button>
				</div>
			</form>
		</Card>
	);
}
