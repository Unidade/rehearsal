import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
export function Pagination({
	currentPage,
	pageCount,
	onPageChange,
	label,
}: {
	currentPage: number;
	pageCount: number;
	onPageChange: (page: number) => void;
	label: string;
}) {
	return (
		<nav aria-label={label} className="flex items-center gap-2">
			<Button
				type="button"
				variant="outline"
				size="sm"
				disabled={currentPage === 1}
				onClick={() => onPageChange(currentPage - 1)}
			>
				<ChevronLeft className="size-4" />
				<span className="sr-only sm:not-sr-only">Anterior</span>
			</Button>
			<span className="min-w-20 text-center text-sm tabular-nums text-muted-foreground">
				{currentPage} de {pageCount}
			</span>
			<Button
				type="button"
				variant="outline"
				size="sm"
				disabled={currentPage === pageCount}
				onClick={() => onPageChange(currentPage + 1)}
			>
				<span className="sr-only sm:not-sr-only">Próxima</span>
				<ChevronRight className="size-4" />
			</Button>
		</nav>
	);
}
