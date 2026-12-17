import { Radio } from "@base-ui/react/radio";
import { RadioGroup } from "@base-ui/react/radio-group";
import { cn } from "@/lib/utils";

export function ChoiceGroup({
	value,
	onValueChange,
	...props
}: {
	value: string | null | undefined;
	onValueChange: (value: string) => void;
	"aria-label": string;
	className: string;
	children: React.ReactNode;
	disabled?: boolean;
}) {
	return (
		<RadioGroup {...props} value={value ?? ""} onValueChange={onValueChange} />
	);
}

export function ChoiceCard({
	className,
	...props
}: {
	value: string;
	className: string;
	children: React.ReactNode;
	disabled?: boolean;
}) {
	return (
		<Radio.Root
			{...props}
			className={cn(
				"cursor-pointer min-w-0 data-disabled:cursor-not-allowed data-disabled:opacity-50 focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
				className,
			)}
		/>
	);
}
