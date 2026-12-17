import { UI_LOCALE, type UiLocale } from "@rehearsal/shared";
import { useRouter } from "@tanstack/react-router";
import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import {
	NativeSelect,
	NativeSelectOption,
} from "@/components/ui/native-select";
import { authClient } from "@/lib/auth-client";
import { useUiLocale } from "@/localization";

export type SettingsPageContent = {
	settingsPageTitle: string;
	settingsPageDescription: string;
	settingsPageLanguageFieldLabel: string;
	settingsPageLanguageFieldDescription: string;
	settingsPageEnglishOptionLabel: string;
	settingsPageBrazilianPortugueseOptionLabel: string;
	settingsPageSavingStatusLabel: string;
	settingsPageLanguageSavedMessage: string;
	settingsPageLanguageSaveFailureMessage: string;
};

export function SettingsPage({ content }: { content: SettingsPageContent }) {
	const router = useRouter();
	const locale = useUiLocale();
	const [isSaving, setSaving] = useState(false);
	const [feedback, setFeedback] = useState<"saved" | "error" | null>(null);

	async function updateLocale(nextLocale: UiLocale) {
		if (nextLocale === locale) return;
		setSaving(true);
		setFeedback(null);
		const result = await authClient.updateUser({
			locale: nextLocale,
		} as Parameters<typeof authClient.updateUser>[0]);
		if (result.error) setFeedback("error");
		else {
			// Re-run the root route's session lookup so route context, page
			// titles and `<html lang>` all follow the value we just persisted,
			// instead of drifting apart until the next full page load.
			await router.invalidate();
			setFeedback("saved");
		}
		setSaving(false);
	}

	return (
		<div className="mx-auto max-w-2xl space-y-8">
			<header>
				<h1 className="text-3xl font-semibold tracking-tight text-foreground">
					{content.settingsPageTitle}
				</h1>
				<p className="mt-2 text-sm leading-6 text-muted-foreground">
					{content.settingsPageDescription}
				</p>
			</header>
			<Card>
				<CardHeader>
					<CardTitle>{content.settingsPageLanguageFieldLabel}</CardTitle>
					<p className="text-sm text-muted-foreground">
						{content.settingsPageLanguageFieldDescription}
					</p>
				</CardHeader>
				<CardContent className="space-y-3">
					<Field>
						<FieldLabel className="sr-only">
							{content.settingsPageLanguageFieldLabel}
						</FieldLabel>
						<NativeSelect
							value={locale}
							disabled={isSaving}
							onChange={(event) =>
								void updateLocale(event.target.value as UiLocale)
							}
							className="w-full"
						>
							<NativeSelectOption value={UI_LOCALE.BRAZILIAN_PORTUGUESE}>
								{content.settingsPageBrazilianPortugueseOptionLabel}
							</NativeSelectOption>
							<NativeSelectOption value={UI_LOCALE.ENGLISH}>
								{content.settingsPageEnglishOptionLabel}
							</NativeSelectOption>
						</NativeSelect>
					</Field>
					{isSaving ? (
						<p className="text-sm text-muted-foreground">
							{content.settingsPageSavingStatusLabel}
						</p>
					) : null}
					{feedback === "saved" ? (
						<p role="status" className="text-sm text-emerald-700">
							{content.settingsPageLanguageSavedMessage}
						</p>
					) : null}
					{feedback === "error" ? (
						<p role="alert" className="text-sm text-destructive">
							{content.settingsPageLanguageSaveFailureMessage}
						</p>
					) : null}
				</CardContent>
			</Card>
		</div>
	);
}
