import { Radio } from "@base-ui/react/radio";
import { RadioGroup } from "@base-ui/react/radio-group";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * One choice among cards, with radio semantics and arrow-key movement. An
 * unset `value` selects no card.
 */
export function ChoiceGroup<Value extends string>({
	value,
	...props
}: Omit<RadioGroup.Props<Value>, "value" | "className"> & {
	value: Value | null | undefined;
	"aria-label": string;
	className?: string;
}) {
	return <RadioGroup<Value> {...props} value={value ?? ("" as Value)} />;
}

/** A card in a `ChoiceGroup`. Style its selected state with `data-checked:`. */
export function ChoiceCard({
	className,
	...props
}: Omit<Radio.Root.Props, "className"> & { className?: string }) {
	return (
		<Radio.Root
			{...props}
			className={cn(
				"min-w-0 cursor-pointer text-left focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/40 data-disabled:cursor-not-allowed data-disabled:opacity-50",
				className,
			)}
		/>
	);
}

/** A check mark shown only on the selected card. */
export function ChoiceCheck() {
	return (
		<Radio.Indicator className="flex shrink-0">
			<Check className="size-3.5" />
		</Radio.Indicator>
	);
}
