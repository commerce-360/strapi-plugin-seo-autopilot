import type { PluginContext } from "emdash";

export class ServiceError extends Error {
	constructor(
		readonly service: string,
		message: string,
		readonly status = 0,
	) {
		super(`${service}: ${message}`);
		this.name = "ServiceError";
	}
}

export class RateLimitError extends ServiceError {
	constructor(service: string, readonly retryAfterSeconds: number) {
		super(service, `rate limited, retry in ${retryAfterSeconds}s`, 429);
		this.name = "RateLimitError";
	}
}

/** Remember a rate limit so later invocations do not hit the API again too early. */
export async function setCooldown(ctx: PluginContext, service: string, seconds: number): Promise<never> {
	await ctx.kv.set(`cooldown:${service}`, Date.now() + seconds * 1000);
	throw new RateLimitError(service, seconds);
}

interface RequestOptions {
	/** Keeps one invocation within about 30s in total. */
	timeoutMs?: number;
	/** Retries for 5xx only. Keep at 0 for calls that cost money and are not idempotent. */
	retries?: number;
}

function withTimeout<T>(promise: Promise<T>, ms: number, service: string): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const timeout = new Promise<never>((_, reject) => {
		timer = setTimeout(() => reject(new ServiceError(service, `no response within ${ms / 1000}s`)), ms);
	});
	return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

export async function requestJson<T>(
	ctx: PluginContext,
	service: string,
	url: string,
	init: RequestInit,
	{ timeoutMs = 20_000, retries = 0 }: RequestOptions = {},
): Promise<T> {
	if (!ctx.http) throw new ServiceError(service, "network access is disabled for this site");
	const until = await ctx.kv.get<number>(`cooldown:${service}`);
	if (until && until > Date.now()) throw new RateLimitError(service, Math.ceil((until - Date.now()) / 1000));

	for (let attempt = 0; ; attempt++) {
		const response = await withTimeout(ctx.http.fetch(url, init), timeoutMs, service);
		if (response.status === 429 || response.status === 529) {
			const retryAfter = Number(response.headers.get("retry-after")) || 60;
			return setCooldown(ctx, service, Math.min(retryAfter, 3600));
		}
		if (response.status >= 500 && attempt < retries) {
			await new Promise((resolve) => setTimeout(resolve, 500 * 2 ** attempt));
			continue;
		}
		const body = await response.text();
		if (!response.ok) {
			// Response bodies do not echo our credentials; truncate anyway.
			throw new ServiceError(service, `HTTP ${response.status} ${body.slice(0, 200)}`, response.status);
		}
		try {
			return JSON.parse(body) as T;
		} catch {
			throw new ServiceError(service, "response was not JSON", response.status);
		}
	}
}

export const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));
