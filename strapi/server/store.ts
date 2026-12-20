import { createHash, randomUUID } from "node:crypto";
import type { Knex } from "knex";
import { STORAGE } from "../../src/manifest";

export const table = "seo_autopilot_records";
export const record = {
	schema: {
		kind: "collectionType",
		collectionName: table,
		info: { singularName: "record", pluralName: "records", displayName: "Autopilot record" },
		options: { draftAndPublish: false },
		pluginOptions: { "content-manager": { visible: false }, "content-type-builder": { visible: false } },
		attributes: {
			identity: { type: "string", unique: true, required: true },
			bucket: { type: "string", required: true },
			revision: { type: "string", required: true },
			payload: { type: "text", required: true, private: true },
		},
		indexes: [
			{ name: "seo_autopilot_identity", columns: ["identity"], type: "unique" },
			{ name: "seo_autopilot_bucket", columns: ["bucket"] },
		],
	},
};

type Row = { identity: string; bucket: string; revision: string; payload: string };
type Item = { id: string; data: any };
type Query = { where?: Record<string, any>; orderBy?: Record<string, string>; limit?: number; cursor?: string };
function matches(data: Item["data"], where: Query["where"]) {
	return Object.entries(where ?? {}).every(([field, condition]) => {
		const actual = data[field];
		if (!condition || typeof condition !== "object") return actual === condition;
		return Object.entries(condition).every(([key, v]: [string, any]) => {
			switch (key) {
				case "gt":
					return actual > v;
				case "lt":
					return actual < v;
				case "gte":
					return actual >= v;
				case "lte":
					return actual <= v;
				case "eq":
					return actual === v;
				default:
					throw new Error("Unsupported storage filter");
			}
		});
	});
}

// The plugin consumes bounded key/value collections. Load each bucket at most once
// per view, then page it in a stable order across PostgreSQL and SQLite.
export function collection(db: Knex, site: string, name: string) {
	const bucket = site + ":" + name;
	const key = (id: string) =>
		createHash("sha256")
			.update(JSON.stringify([site, name, id]))
			.digest("hex");
	const row = (id: string, data: unknown): Row => ({
		identity: key(id),
		bucket,
		revision: randomUUID(),
		payload: JSON.stringify({ id, data }),
	});
	const unpack = (r: Row): Item => JSON.parse(r.payload);
	const rows = () => db<Row>(table).where({ bucket });
	let snapshot: Promise<Item[]> | undefined;
	async function getVersioned(id: string) {
		const result = await rows()
			.where({ identity: key(id) })
			.first();
		return result ? { revision: result.revision, value: unpack(result).data } : null;
	}
	async function putMany(items: Item[]) {
		for (let i = 0; i < items.length; i += 80) {
			await db<Row>(table)
				.insert(items.slice(i, i + 80).map(({ id, data }) => row(id, data)))
				.onConflict("identity")
				.merge(["payload", "revision"]);
		}
		snapshot = undefined;
	}
	async function compareAndSet(id: string, expected: string | null, value: unknown) {
		const next = row(id, value);
		if (expected === null) {
			await db<Row>(table).insert(next).onConflict("identity").ignore();
			const applied = (await getVersioned(id))?.revision === next.revision;
			snapshot = undefined;
			return { applied, revision: next.revision };
		}
		const changed = await rows()
			.where({ identity: key(id), revision: expected })
			.update({ payload: next.payload, revision: next.revision });
		snapshot = undefined;
		return { applied: changed === 1, revision: next.revision };
	}
	async function deleteMany(ids: string[]) {
		snapshot = undefined;
		return rows().whereIn("identity", ids.map(key)).delete();
	}
	return {
		getVersioned,
		compareAndSet,
		putMany,
		deleteMany,
		get: async (id: string) => (await getVersioned(id))?.value ?? null,
		put: (id: string, data: unknown) => putMany([{ id, data }]),
		set: (id: string, data: unknown) => putMany([{ id, data }]),
		delete: (id: string) => deleteMany([id]),
		async getMany(ids: string[]) {
			const result = new Map<string, unknown>();
			for (let i = 0; i < ids.length; i += 400) {
				const found = await rows().whereIn("identity", ids.slice(i, i + 400).map(key));
				for (const { id, data } of found.map(unpack)) result.set(id, data);
			}
			return result;
		},
		async query({ where, orderBy, limit = 100, cursor }: Query = {}) {
			snapshot ??= rows()
				.select()
				.then((all) => all.map(unpack));
			const found = (await snapshot).filter(({ data }) => matches(data, where));
			found.sort((a, b) => {
				for (const [field, direction] of Object.entries(orderBy ?? {})) {
					if (a.data[field] === b.data[field]) continue;
					return (a.data[field] > b.data[field] ? 1 : -1) * (direction === "desc" ? -1 : 1);
				}
				return a.id.localeCompare(b.id);
			});
			const start = Number(cursor || 0);
			if (!Number.isSafeInteger(start) || start < 0) throw new Error("Invalid page");
			const end = start + Math.max(0, limit);
			return {
				items: found.slice(start, end),
				cursor: end < found.length && end > start ? String(end) : undefined,
			};
		},
		async updateIf(
			id: string,
			{ where, delta }: { where: Query["where"]; delta: Record<string, { inc: number }> },
		) {
			for (let i = 0; i < 10; i++) {
				const r = await getVersioned(id);
				if (!r || !matches(r.value, where)) return { applied: false };
				const next = { ...r.value };
				for (const [field, { inc }] of Object.entries(delta)) next[field] = (next[field] ?? 0) + inc;
				if ((await compareAndSet(id, r.revision, next)).applied) return { applied: true };
			}
			throw new Error("Busy spend record. Try again.");
		},
	};
}

export function storage(db: Knex, site: string) {
	return Object.fromEntries(Object.keys(STORAGE).map((name) => [name, collection(db, site, name)]));
}
