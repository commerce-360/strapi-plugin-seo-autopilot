import type { ContentManagerPlugin } from "@strapi/content-manager/strapi-admin";
import { lazy, Suspense } from "react";
import type { StrapiApp } from "@strapi/strapi/admin";
import { permissions } from "./client";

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

export default {
	register(app: StrapiApp) {
		app.addMenuLink({
			to: "plugins/" + id,
			icon: Icon,
			intlLabel: { id: id + ".title", defaultMessage: "SEO Autopilot" },
			permissions,
			Component: () => import("./workspace"),
		});
		app.registerPlugin({ id, name: "SEO Autopilot" });
	},
	bootstrap(app: StrapiApp) {
		const manager = app.getPlugin("content-manager");
		(manager.apis as Pick<ContentManagerPlugin, "addEditViewSidePanel">).addEditViewSidePanel([
			({ model, documentId }: { model: string; documentId?: string }) =>
				documentId && model.startsWith("api::")
					? {
							title: "SEO Autopilot",
							content: (
								<Suspense fallback={null}>
									<Panel uid={model} id={documentId} />
								</Suspense>
							),
						}
					: null,
		]);
	},
};
