/** Help shown under each Settings input: what the field is and where to get it. */
import { CaretRightIcon } from "@phosphor-icons/react";
import { useState, type ReactNode } from "react";
import type { Provider } from "../../lib/providers";

/** A "See ..." link that opens the description and instructions below it. */
function Help({ see, children, steps }: { see: string; children: ReactNode; steps?: ReactNode[] }) {
	const [open, setOpen] = useState(false);
	return (
		<div className="flex flex-col items-start gap-2">
			<button
				type="button"
				className="flex cursor-pointer items-center gap-1 text-sm text-kumo-link hover:underline"
				aria-expanded={open}
				onClick={() => setOpen(!open)}
			>
				See {see}
				<CaretRightIcon size={12} className={open ? "rotate-90" : ""} />
			</button>
			{open && (
				<div className="flex w-full flex-col gap-2 rounded-lg border border-kumo-line p-3 text-sm text-kumo-default">
					<p>{children}</p>
					{steps && (
						<ol className="flex flex-col gap-1">
							{steps.map((step, i) => (
								<li key={i}>
									{i + 1}. {step}
								</li>
							))}
						</ol>
					)}
				</div>
			)}
		</div>
	);
}

const Out = ({ href, children }: { href: string; children: ReactNode }) => (
	<a className="underline" href={`https://${href}`} target="_blank" rel="noreferrer">
		{children}
	</a>
);

const cloudConsole = <Out href="console.cloud.google.com">console.cloud.google.com</Out>;

export const HELP = {
	trackedCollections: <Help see="where to find collection slugs">Slugs of the content collections to analyze, such as blog. See Content Types in this admin.</Help>,
	locationCode: (
		<Help see="location codes">
			Country used for search results and keyword data. Examples: 2840 US, 2826 UK, 2124 Canada, 2036 Australia, 2276
			Germany, 2702 Singapore, 2704 Vietnam.{" "}
			<Out href="docs.dataforseo.com/v3/serp/google/locations/">Full list</Out>.
		</Help>
	),
	languageCode: <Help see="language code examples">Two-letter language of your content and searches, such as en, de or vi.</Help>,
	draftCollection: (
		<Help see="what the collection needs">
			Collection slug where AI drafts are created. It needs a Portable Text field, or a text field named content or body.
		</Help>
	),
	brandTerms: <Help see="how brand terms are used">Your brand and product names. Used to measure how often AI answers mention you.</Help>,

	backlinks: (
		<Help see="what backlinks add and cost">
			Referring domains, backlinks, anchors and broken backlinks, refreshed monthly. Billed per call. Through Treg it is
			paid from your prepaid balance; with a DataForSEO account the Backlinks API needs its own subscription. A part your
			connection does not offer is hidden.
		</Help>
	),
	keywordLimit: <Help see="how keyword refreshes are billed">DataForSEO bills ranked keywords per row. They are refreshed monthly.</Help>,
	dataforseoVia: (
		<Help see="connection options">
			DataForSEO supplies keywords, rankings, competitors, crawls and AI visibility. Use your own account, or Treg, which
			relays the same requests, bills its own prepaid balance and sees what is sent.
		</Help>
	),
	tregToken: (
		<Help see="how to get a Treg token"
			steps={[
				<>
					Sign up at <Out href="treg.to">treg.to</Out> and make sure the balance has credit.
				</>,
				"In the dashboard, create an API key (or an agent token).",
				"Paste it here. A personal sign-in token does not work.",
			]}
		>
			Team token that Treg bills calls to.
		</Help>
	),
	dataforseoLogin: (
		<Help see="how to get the API login"
			steps={[
				<>
					Sign in at <Out href="app.dataforseo.com">app.dataforseo.com</Out> and add funds.
				</>,
				"Open API Access.",
				"Copy the API login, usually your account email.",
			]}
		>
			Login for the DataForSEO API.
		</Help>
	),
	dataforseoPassword: (
		<Help see="where to find the API password">
			The API password shown under API Access at <Out href="app.dataforseo.com">app.dataforseo.com</Out>. It is not the
			password you sign in to the website with.
		</Help>
	),

	llmProvider: <Help see="what the provider does">Service that writes briefs, drafts and title suggestions. Billed by that provider.</Help>,
	llmBaseUrl: (
		<Help see="endpoint requirements">
			Base address of the API, up to /v1, without /chat/completions. It must use https and be reachable on the public
			internet.
		</Help>
	),
	llmJsonMode: (
		<Help see="which mode to choose">
			How the model is asked for structured answers. Start with JSON schema. If Check connection fails, try JSON object,
			then Prompt only.
		</Help>
	),
	llmModel: <Help see="what this model is used for">Exact model ID as the provider names it. Used for briefs, analysis and suggestions.</Help>,
	writerModel: <Help see="what this model is used for">Model ID used to write article sections, which takes most of the tokens.</Help>,

	gscServiceAccount: (
		<Help see="how to create the service account"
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
		<Help see="how to set the property"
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
		<Help see="how to find the property ID"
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
		<Help see="how to create the API key"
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

	budgetUsd: <Help see="what happens at the cap">When this month's DataForSEO spend reaches this amount, billed calls stop and jobs wait.</Help>,
	budgetTokens: <Help see="what happens at the cap">When this month's AI token use reaches this number, AI calls stop and jobs wait.</Help>,

	digestTo: <Help see="who receives the digest">Email address that receives the weekly summary.</Help>,
	digestDay: <Help see="when it is sent">Weekday the summary is sent, or Off.</Help>,
	mailflareUrl: <Help see="which address to enter">Address of your Mailflare installation, such as https://mail.example.com.</Help>,
	mailflareKey: (
		<Help see="how to create the API key"
			steps={[
				"In Mailflare, open Settings → API keys.",
				"Create a key with the send scope. If you limit it to mailboxes, include the sender's mailbox.",
				"Copy the key here.",
			]}
		>
			Lets the plugin send the digest.
		</Help>
	),
	mailflareFrom: <Help see="which address to use">Address the digest is sent from. It must belong to the mailbox below.</Help>,
	mailflareMailboxId: (
		<Help see="how to find the mailbox ID">
			In Mailflare, open Settings → Mailboxes and select the sender's mailbox. The ID is the end of the page address,
			after settings=mailboxes/ (the / may show as %2F).
		</Help>
	),
};

export const API_KEY_HELP: Record<Provider, ReactNode> = {
	anthropic: (
		<Help see="how to get an API key">
			Create a key at <Out href="platform.claude.com/settings/keys">platform.claude.com</Out> → API keys. The account needs
			credit.
		</Help>
	),
	openai: (
		<Help see="how to get an API key">
			Create a key at <Out href="platform.openai.com/api-keys">platform.openai.com/api-keys</Out>. The account needs
			credit, and a restricted key needs model request permission.
		</Help>
	),
	openrouter: (
		<Help see="how to get an API key">
			Create a key at <Out href="openrouter.ai/settings/keys">openrouter.ai/settings/keys</Out>. The account needs credit
			for paid models.
		</Help>
	),
	custom: <Help see="where the key is sent">API key from your provider, sent only to the endpoint URL below.</Help>,
};
