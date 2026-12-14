import type { ReactNode } from "react";

export const cost = {
	ai: "Your configured AI provider charges for the tokens this action uses.",
	estimate: "Treg Labs charges for the historical ranking estimate.",
	competitors: "Treg Labs charges for competitor suggestions. Your AI provider charges for relevance scoring when available.",
	keywords: "Treg Labs charges for keyword data, including a charge per ranked keyword returned. Your AI provider also charges for scoring when enabled.",
	tracking: "Daily tracking costs one Treg SERP API request per keyword per day.",
	questions: "Treg charges per question and engine through its Google SERP and ChatGPT AI Optimization APIs.",
	visibility: "Treg charges for mention metrics from its AI Optimization API.",
	research: "Treg charges for Labs and SERP requests. Your AI provider also charges for topic clustering when used.",
	job: "When the job runs, Treg charges for search data and your AI provider charges for generated text.",
	mentions: "Treg’s Content Analysis API charges per mention returned.",
	backlinks: "Refreshing backlinks incurs charges for several Treg Backlinks API requests.",
};

export function CostLabel({ children }: { children: ReactNode }) {
	return <span>{children}<sup aria-hidden="true">$</sup></span>;
}
