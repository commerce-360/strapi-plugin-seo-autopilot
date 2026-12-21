import type { ContentManagerPlugin } from "@strapi/content-manager/strapi-admin";
import { lazy, Suspense, useState, useEffect } from "react";
import { useRBAC, type StrapiApp } from "@strapi/strapi/admin";
import { permissions, request } from "./client";

const id = "seo-autopilot";
const Panel = lazy(() => import("./panel"));
function Icon() {
	return (
		<svg
			width="20"
			height="20"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="1.8"
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden
		>
			<path d="M3 3v18h18M7 15l5-6 4 3 5-8m-6 0h6v6" />
		</svg>
	);
}

type Match = { tools?: boolean; site: string; collection: string; entryId: string };
function EditorPanel({
	model,
	documentId,
	document,
}: {
	model: string;
	documentId?: string;
	document?: object;
}) {
	const { allowedActions } = useRBAC(permissions);
	const locale =
		document && "locale" in document && typeof document.locale === "string" ? document.locale : undefined;
	const [match, setMatch] = useState<Match | null>(null);
	useEffect(() => {
		let active = true;
		setMatch(null);
		if (allowedActions.canManage && documentId && model.startsWith("api::")) {
			request<Match | null>("editor", { uid: model, documentId, locale })
				.then((data) => {
					if (active) setMatch(data);
				})
				.catch(() => {});
		}
		return () => {
			active = false;
		};
	}, [model, documentId, locale, allowedActions.canManage]);
	if (!allowedActions.canManage || !match) return null;
	return {
		title: "SEO Autopilot",
		content: (
			<Suspense fallback={null}>
				<Panel key={match.entryId} {...match} />
			</Suspense>
		),
	};
}

export default {
	register(app: StrapiApp) {
		app.addMenuLink({
			to: "plugins/" + id,
			icon: Icon,
			intlLabel: { id: id + ".title", defaultMessage: "SEO Autopilot" },
			permissions: [...permissions,{action:"plugin::seo-autopilot.read",subject:null}],
			Component: () => import("./workspace"),
		});
		app.registerPlugin({ id, name: "SEO Autopilot" });
	},
	bootstrap(app: StrapiApp) {
		const manager = app.getPlugin("content-manager");
		(manager.apis as Pick<ContentManagerPlugin, "addEditViewSidePanel">).addEditViewSidePanel([EditorPanel]);
	},
};
