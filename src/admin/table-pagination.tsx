import { Button } from "@cloudflare/kumo";
import { useState } from "react";
import { number } from "../lib/format";

const MAX_PAGE_SIZE = 10;

export function useTablePagination(rowCount: number, size = MAX_PAGE_SIZE) {
	const pageSize = Math.max(1, Math.min(MAX_PAGE_SIZE, size));
	const total = Math.max(1, Math.ceil(rowCount / pageSize));
	const [requestedPage, setPage] = useState(1);
	const page = Math.min(requestedPage, total);
	if (page !== requestedPage) setPage(page);
	const start = (page - 1) * pageSize;
	return { page, total, start, end: start + pageSize, setPage };
}

export function TablePagination({ page, total, setPage }: {
	page: number;
	total: number;
	setPage: (page: number) => void;
}) {
	if (total <= 1) return null;
	return (
		<div className="flex flex-wrap items-center gap-3">
			<Button type="button" size="sm" variant="secondary" aria-label="Previous page" disabled={page === 1} onClick={() => setPage(page - 1)}>
				Prev
			</Button>
			<span className="text-sm text-kumo-subtle" aria-live="polite">
				{number(page)} of {number(total)}
			</span>
			<Button type="button" size="sm" variant="secondary" aria-label="Next page" disabled={page === total} onClick={() => setPage(page + 1)}>
				Next
			</Button>
		</div>
	);
}
