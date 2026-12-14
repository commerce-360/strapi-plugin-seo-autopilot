export function indexErrorMessage(error: string): string {
	const response = /^Search Console: (HTTP \d{3})(?:\s+([\s\S]*))?$/.exec(error);
	if (!response) return error;

	// The saved response body can be truncated after Google's message.
	const message = response[2]?.match(/"message"\s*:\s*("(?:\\.|[^"\\])*")/)?.[1];
	if (message) {
		try {
			return JSON.parse(message) || response[1];
		} catch {
			return response[1];
		}
	}
	return response[1];
}
