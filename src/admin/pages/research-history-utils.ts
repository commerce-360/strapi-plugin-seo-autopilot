import { useEffect, useState } from "react";
import type { Views } from "../../views";
import { post } from "../api";

export function useResearchArchive<K extends "researchHistory" | "savedResearch">(
	name: K,
	field: "cursor" | "researchId",
	value?: string,
) {
	const [data, setData] = useState<Views[K]>();
	const [error, setError] = useState("");
	const [attempt, setAttempt] = useState(0);

	useEffect(() => {
		let active = true;
		void post<Views[K]>("view", { name, [field]: value }).then(
			(result) => { if (active) setData(result); },
			(problem) => { if (active) setError(problem instanceof Error ? problem.message : "Could not load saved research."); },
		);
		return () => { active = false; };
	}, [name, field, value, attempt]);

	const retry = () => {
		setError("");
		setAttempt((previous) => previous + 1);
	};

	return { data, error, retry };
}
