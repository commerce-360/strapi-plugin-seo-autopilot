import { Button, Dialog, Label, type Input } from "@cloudflare/kumo";
import { cloneElement, useId, type ComponentProps, type ReactElement, type ReactNode } from "react";
import type { Provider } from "../../lib/providers";

export const SECRETS_NOTE = "Secrets are encrypted and never shown again. Leave one empty to keep it.";

export const HELP_STYLES = `
.seo-field-help > button { flex-shrink: 0; margin-inline-start: auto; padding-inline: 0; color: var(--text-color-kumo-subtle); }
.seo-field-help > button:hover { background: transparent; text-decoration: underline; }
`;

export function Item({ help, children }: {
	help: ReactNode;
	children: ReactElement<Pick<ComponentProps<typeof Input>, "id" | "label" | "aria-labelledby">>;
}) {
	const generatedId = useId();
	const id = children.props.id ?? generatedId;
	const labelId = `${id}-label`;
	return (
		<div className="flex w-full flex-col gap-2">
			<div className="seo-field-help flex items-center gap-2">
				<Label htmlFor={id}><span id={labelId}>{children.props.label}</span></Label>
				{help}
			</div>
			{cloneElement(children, { id, label: undefined, "aria-labelledby": labelId })}
		</div>
	);
}

function Help({ title, children, steps }: { title: string; children: ReactNode; steps?: ReactNode[] }) {
	return (
		<Dialog.Root>
			<Dialog.Trigger render={(props) => (
				<Button {...props} type="button" size="xs" variant="ghost" aria-description={title}>Details</Button>
			)} />
			<Dialog size="lg" className="p-4">
				<div className="flex flex-col gap-3">
					<Dialog.Title>{title}</Dialog.Title>
					<Dialog.Description>{children}</Dialog.Description>
					{steps && (
						<ol className="flex flex-col gap-1 text-sm">
							{steps.map((step, i) => (
								<li key={i}>{i + 1}. {step}</li>
							))}
						</ol>
					)}
					<div className="flex justify-end">
						<Dialog.Close render={(props) => <Button {...props} size="sm" variant="secondary">Close</Button>} />
					</div>
				</div>
			</Dialog>
		</Dialog.Root>
	);
}

const Out = ({ href, children }: { href: string; children: ReactNode }) => (
	<a className="underline" href={`https://${href}`} target="_blank" rel="noreferrer">
		{children}
	</a>
);

const cloudConsole = <Out href="console.cloud.google.com">console.cloud.google.com</Out>;

export const HELP = {
	trackedCollections: <Help title="Where to find collection slugs">Slugs of the content collections to analyze, such as blog. See Content Types in this admin.</Help>,
	locationCode: (
		<Help title="Location codes">
			Country used for search results and keyword data. Examples: 2840 US, 2826 UK, 2124 Canada, 2036 Australia, 2276
			Germany, 2702 Singapore, 2704 Vietnam.
		</Help>
	),
	languageCode: <Help title="Language code examples">Two-letter language of your content and searches, such as en, de or vi.</Help>,
	draftCollection: (
		<Help title="What the collection needs">
			Collection slug where AI drafts are created. It needs a Portable Text field, or a text field named content or body.
		</Help>
	),
	brandTerms: <Help title="How brand terms are used">Your brand and product names. Used to measure how often AI answers mention you.</Help>,
	numbersHour: <Help title="When the SEO numbers update">Overview, Keywords, Audit and the other stored numbers refresh at this UTC hour, every day or every week. Opening a page or saving this setting does not start a refresh. Run now starts the same jobs immediately. Keyword and backlink refreshes still wait until they are due.</Help>,

	backlinks: (
		<Help title="What backlinks add and cost">
			Referring domains, backlinks, anchors and broken backlinks, refreshed monthly. Treg bills each call against your prepaid
			balance. Reports unavailable through Treg are hidden.
		</Help>
	),
	keywordLimit: <Help title="How keyword refreshes are billed">Treg bills ranked keywords per row. They are refreshed monthly.</Help>,
	tregToken: (
		<Help title="How to get a Treg token"
			steps={[
				<>
					Sign up at <Out href="treg.to">treg.to</Out> and make sure the balance has credit.
				</>,
				"In the dashboard, create an API key (or an agent token).",
				"Paste it here. A personal sign-in token does not work.",
			]}
		>
			Treg bills SEO data requests to the team's prepaid balance.
		</Help>
	),

	llmProvider: <Help title="What the provider does">Service that writes briefs, drafts and title suggestions. Billed by that provider.</Help>,
	llmBaseUrl: (
		<Help title="Endpoint requirements">
			Base address of the API, up to /v1, without /chat/completions. It must use https and be reachable on the public
			internet.
		</Help>
	),
	llmJsonMode: (
		<Help title="Which mode to choose">
			How the model is asked for structured answers. Start with JSON schema. If Check connection fails, try JSON object,
			then Prompt only.
		</Help>
	),
	llmModel: <Help title="What this model is used for">Exact model ID as the provider names it. Used for briefs, analysis and suggestions.</Help>,
	writerModel: <Help title="What this model is used for">Model ID used to write article sections, which takes most of the tokens.</Help>,

	gscServiceAccount: (
		<Help title="How to create the service account"
			steps={[
				<>At {cloudConsole}, create or select a project.</>,
				"APIs & Services → Library: enable Google Search Console API. For GA4, also enable Google Analytics Data API.",
				"IAM & Admin → Service Accounts → Create service account. No project role is needed.",
				"Open it → Keys → Add key → Create new key → JSON.",
				"Paste the whole downloaded file here.",
				"Add the account's email to Search Console (and GA4), as described on the fields below.",
			]}
		>
			Key the plugin uses to read your Google data. It only requests read-only access.
		</Help>
	),
	gscSiteUrl: (
		<Help title="How to set the property"
			steps={[
				<>
					Open <Out href="search.google.com/search-console">Search Console</Out> and select your property.
				</>,
				"Domain property: enter sc-domain:example.com. URL-prefix property: enter the full address, such as https://example.com/.",
				"Settings → Users and permissions → Add user: the service account email (client_email in the JSON), permission Full. Restricted may refuse index inspection.",
			]}
		>
			The site whose search data is read.
		</Help>
	),
	ga4PropertyId: (
		<Help title="How to find the property ID"
			steps={[
				<>
					In <Out href="analytics.google.com">Google Analytics</Out>, open Admin → Property settings.
				</>,
				"Copy the numeric Property ID (not the G-XXXX measurement ID).",
				"Admin → Property access management → add the service account email as Viewer.",
			]}
		>
			Optional. Adds landing page traffic.
		</Help>
	),
	pagespeedKey: (
		<Help title="How to create the API key"
			steps={[
				<>At {cloudConsole}, open APIs & Services → Library.</>,
				"Enable Chrome UX Report API and PageSpeed Insights API.",
				"Credentials → Create credentials → API key.",
				"Restrict the key to those two APIs. Do not restrict it by website: requests come from your server.",
			]}
		>
			Optional. Adds speed data (Core Web Vitals).
		</Help>
	),

	budgetUsd: <Help title="What happens at the cap">When this month's Treg spend reaches this amount, billed calls stop and jobs wait.</Help>,
	budgetTokens: <Help title="What happens at the cap">When this month's AI token use reaches this number, AI calls stop and jobs wait.</Help>,

	digestTo: <Help title="Who receives the digest">Email address that receives the weekly summary.</Help>,
	digestDay: <Help title="When it is sent">Weekday the summary is sent, or Off.</Help>,
	mailflareUrl: <Help title="Which address to enter">Address of your Mailflare installation, such as https://mail.example.com.</Help>,
	mailflareKey: (
		<Help title="How to create the API key"
			steps={[
				"In Mailflare, open Settings → API keys.",
				"Create a key with the send scope. If you limit it to mailboxes, include the sender's mailbox.",
				"Copy the key here.",
			]}
		>
			Lets the plugin send the digest.
		</Help>
	),
	mailflareFrom: <Help title="Which address to use">Address the digest is sent from. It must belong to the mailbox below.</Help>,
	mailflareMailboxId: (
		<Help title="How to find the mailbox ID">
			In Mailflare, open Settings → Mailboxes and select the sender's mailbox. The ID is the end of the page address,
			after settings=mailboxes/ (the / may show as %2F).
		</Help>
	),
};

export const API_KEY_HELP: Record<Provider, ReactNode> = {
	anthropic: (
		<Help title="How to get an API key">
			Create a key at <Out href="platform.claude.com/settings/keys">platform.claude.com</Out> → API keys. The account needs
			credit.
		</Help>
	),
	openai: (
		<Help title="How to get an API key">
			Create a key at <Out href="platform.openai.com/api-keys">platform.openai.com/api-keys</Out>. The account needs
			credit, and a restricted key needs model request permission.
		</Help>
	),
	openrouter: (
		<Help title="How to get an API key">
			Create a key at <Out href="openrouter.ai/settings/keys">openrouter.ai/settings/keys</Out>. The account needs credit
			for paid models.
		</Help>
	),
	custom: <Help title="Where the key is sent">API key from your provider, sent only to the endpoint URL below.</Help>,
};
