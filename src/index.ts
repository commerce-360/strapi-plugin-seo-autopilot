/** Build-time descriptor for the site's `emdash({ plugins: [...] })` list. */
import type { PluginDescriptor } from "emdash";
import * as meta from "./manifest";

const descriptor: PluginDescriptor = {
	id: meta.ID,
	displayName: meta.NAME,
	description: meta.DESCRIPTION,
	version: meta.VERSION,
	format: "native",
	entrypoint: `${meta.ID}/plugin`,
	adminEntry: `${meta.ID}/admin`,
	capabilities: [...meta.CAPABILITIES],
	// The descriptor type omits composite indexes, which storage supports.
	storage: meta.STORAGE as unknown as PluginDescriptor["storage"],
	adminPages: meta.PAGES,
	editorPanels: meta.EDITOR_PANELS,
	settingsSchema: { ...meta.SETTINGS_SCHEMA } as unknown as PluginDescriptor["settingsSchema"],
};

export default descriptor;
