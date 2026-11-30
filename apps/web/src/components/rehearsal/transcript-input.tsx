import { Send } from "lucide-react";
import type React from "react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";

export function TranscriptInput({
	onSend,
	disabled,
	isConversationClosed,
}: {
	onSend: (message: string) => void;
	disabled?: boolean;
	isConversationClosed?: boolean;
}) {
	const [value, setValue] = useState("");
	const textareaRef = useRef<HTMLTextAreaElement>(null);

	useEffect(() => {
		if (textareaRef.current) {
			textareaRef.current.style.height = "auto";
			textareaRef.current.style.height = `${Math.min(textareaRef.current.scrollHeight, 120)}px`;
		}
	}, []);

	const handleSubmit = () => {
		if (!value.trim() || disabled) return;
		onSend(value.trim());
		setValue("");
	};

	const handleKeyDown = (e: React.KeyboardEvent) => {
		if (e.key === "Enter" && !e.shiftKey) {
			e.preventDefault();
			handleSubmit();
		}
	};

	return (
		<div className="border-t border-border/50 bg-card/60 px-4 py-3 backdrop-blur-sm">
			<div className="mx-auto flex max-w-3xl items-end gap-2">
				<div className="flex flex-1 items-end rounded-xl border border-border/40 bg-secondary/60 transition-all focus-within:border-primary/40 focus-within:ring-1 focus-within:ring-primary/20">
					<textarea
						ref={textareaRef}
						value={value}
						onChange={(e) => setValue(e.target.value)}
						onKeyDown={handleKeyDown}
						placeholder={
							isConversationClosed
								? "Conversa encerrada."
								: "Digite sua mensagem..."
						}
						rows={1}
						className="flex-1 resize-none bg-transparent py-2.5 px-2 font-sans text-[13px] leading-relaxed text-foreground placeholder:text-muted-foreground/50 focus:outline-none"
					/>
				</div>

				<Button
					onClick={handleSubmit}
					disabled={!value.trim() || disabled}
					size="icon"
					className="h-10 w-10 shrink-0 rounded-xl bg-primary text-primary-foreground transition-all hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-30"
				>
					<Send className="h-4 w-4" />
					<span className="sr-only">Enviar mensagem</span>
				</Button>
			</div>
			<div className="mt-2 flex items-center justify-center">
				<p className="font-sans text-[10px] text-muted-foreground/40">
					Shift+Enter para nova linha
				</p>
			</div>
		</div>
	);
}
