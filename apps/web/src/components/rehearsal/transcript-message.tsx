import { Bot, Copy, ThumbsDown, ThumbsUp, User } from "lucide-react";
import { memo } from "react";
import {
	presentRehearsalTypedMessageDelivery,
	REHEARSAL_TYPED_MESSAGE_PRESENTATION,
	REHEARSAL_TYPED_MESSAGE_TRANSPORT,
	type RehearsalTypedMessageDelivery,
	type RehearsalTypedMessagePresentation,
} from "@/lib/rehearsal-typed-message";
import { cn } from "@/lib/utils";
import type { ChatMessage as Message } from "@/stores/chat-store";

/** Delivery is never worded as saved; only "Registrada" claims stored Evidence. */
const REHEARSAL_TYPED_MESSAGE_PRESENTATION_LABEL = {
	[REHEARSAL_TYPED_MESSAGE_PRESENTATION.SENDING]: "Enviando…",
	[REHEARSAL_TYPED_MESSAGE_PRESENTATION.SEND_FAILED]: "Não enviada",
	[REHEARSAL_TYPED_MESSAGE_PRESENTATION.SENT]: "Enviada",
	[REHEARSAL_TYPED_MESSAGE_PRESENTATION.STORED]: "Registrada",
	[REHEARSAL_TYPED_MESSAGE_PRESENTATION.REPLY_MISSING]: "Registrada",
} satisfies Record<RehearsalTypedMessagePresentation, string>;

const TypedMessageDeliveryStatus = memo(function TypedMessageDeliveryStatus({
	clientMessageId,
	delivery,
	retryAvailable,
	onRetry,
}: {
	clientMessageId: string;
	delivery: RehearsalTypedMessageDelivery;
	retryAvailable: boolean;
	onRetry: (clientMessageId: string) => void;
}) {
	const presentation = presentRehearsalTypedMessageDelivery(delivery);
	const showsFailure =
		presentation === REHEARSAL_TYPED_MESSAGE_PRESENTATION.SEND_FAILED ||
		presentation === REHEARSAL_TYPED_MESSAGE_PRESENTATION.REPLY_MISSING;
	const label =
		presentation === REHEARSAL_TYPED_MESSAGE_PRESENTATION.SENT &&
		delivery.transport === REHEARSAL_TYPED_MESSAGE_TRANSPORT.LIVE
			? "Enviada · aguardando registro"
			: REHEARSAL_TYPED_MESSAGE_PRESENTATION_LABEL[presentation];
	return (
		<div className="flex flex-col items-end gap-1">
			<span
				aria-live="polite"
				className={cn(
					"font-sans text-[10px]",
					presentation === REHEARSAL_TYPED_MESSAGE_PRESENTATION.SEND_FAILED
						? "text-destructive"
						: "text-muted-foreground/70",
				)}
			>
				{label}
			</span>
			{showsFailure && delivery.failureMessage ? (
				<div className="flex max-w-xs flex-col items-end gap-1 text-right">
					<span role="alert" className="font-sans text-[11px] text-destructive">
						{delivery.failureMessage}
					</span>
					<button
						type="button"
						className="rounded-md px-1.5 py-0.5 font-sans text-[11px] font-medium text-primary underline-offset-2 hover:underline disabled:cursor-not-allowed disabled:opacity-50"
						disabled={!retryAvailable}
						onClick={() => onRetry(clientMessageId)}
					>
						Tentar novamente
					</button>
				</div>
			) : null}
		</div>
	);
});

const MessageActions = memo(function MessageActions() {
	return (
		<div className="flex items-center gap-0.5 opacity-0 transition-opacity duration-200 group-hover:opacity-100">
			<button
				type="button"
				className="rounded-md p-1 transition-colors hover:bg-secondary"
				aria-label="Copiar mensagem"
			>
				<Copy className="h-3 w-3 text-muted-foreground" />
			</button>
			<button
				type="button"
				className="rounded-md p-1 transition-colors hover:bg-secondary"
				aria-label="Curtir"
			>
				<ThumbsUp className="h-3 w-3 text-muted-foreground" />
			</button>
			<button
				type="button"
				className="rounded-md p-1 transition-colors hover:bg-secondary"
				aria-label="Não curtir"
			>
				<ThumbsDown className="h-3 w-3 text-muted-foreground" />
			</button>
		</div>
	);
});

export const TranscriptMessage = memo(function TranscriptMessage({
	message,
	typedMessageRetryAvailable,
	onRetryTypedMessage,
}: {
	message: Message;
	typedMessageRetryAvailable: boolean;
	onRetryTypedMessage: (clientMessageId: string) => void;
}) {
	const isUser = message.role === "user";
	const formatTime = (date: Date) => {
		return date.toLocaleTimeString("pt-BR", {
			hour: "2-digit",
			minute: "2-digit",
		});
	};

	return (
		<div
			className={cn(
				"group flex gap-3",
				isUser ? "flex-row-reverse" : "flex-row",
			)}
		>
			<div className="mt-0.5 shrink-0">
				<div
					className={cn(
						"flex h-7 w-7 items-center justify-center rounded-lg",
						isUser
							? "border border-primary/20 bg-primary/10"
							: "border border-border bg-secondary",
					)}
				>
					{isUser ? (
						<User className="h-3.5 w-3.5 text-primary" />
					) : (
						<Bot className="h-3.5 w-3.5 text-muted-foreground" />
					)}
				</div>
			</div>

			<div
				className={cn(
					"flex max-w-[80%] flex-col",
					isUser ? "items-end" : "items-start",
				)}
			>
				<div
					className={cn(
						"rounded-2xl px-4 py-2.5 font-sans text-[13px] leading-relaxed",
						isUser
							? "rounded-tr-sm bg-primary text-primary-foreground"
							: "rounded-tl-sm border border-border bg-card text-foreground shadow-sm",
					)}
				>
					{message.content}
				</div>
				<div
					className={cn(
						"mt-1 flex items-center gap-2 px-1",
						isUser ? "flex-row-reverse" : "flex-row",
					)}
				>
					<span className="font-sans text-[10px] text-muted-foreground/50">
						{formatTime(new Date(message.createdAt))}
					</span>
					{!isUser && <MessageActions />}
				</div>
				{message.typedDelivery && message.clientMessageId ? (
					<TypedMessageDeliveryStatus
						clientMessageId={message.clientMessageId}
						delivery={message.typedDelivery}
						retryAvailable={typedMessageRetryAvailable}
						onRetry={onRetryTypedMessage}
					/>
				) : null}
			</div>
		</div>
	);
});
