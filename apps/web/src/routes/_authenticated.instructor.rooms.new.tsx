import { createFileRoute, useRouter } from "@tanstack/react-router";
import {
	instructorRoomAuthoringPageDictionary,
	usePageTranslations,
} from "@/localization";
import { InstructorRoomWizard } from "@/components/instructor/instructor-room-wizard";
import { createInstructorRoomDefaultScenarioDraft } from "@/lib/instructor-room-draft";
import { createScenarioDraft, getRehearsalAssetCatalog } from "@/api/scenarios";
import { requireRehearsalApiData } from "@/lib/api-client";
import { requireRouteRehearsalApiData } from "@/lib/route-api-data";

export const Route = createFileRoute("/_authenticated/instructor/rooms/new")({
	loader: async ({ abortController, location }) => ({
		assets: requireRouteRehearsalApiData(
			await getRehearsalAssetCatalog(abortController.signal),
			location.href,
		),
	}),
	head: ({ match }) => ({
		meta: [
			{
				title: `${instructorRoomAuthoringPageDictionary[match.context.locale].instructorRoomAuthoringCreatePageTitle} | Rehearsal`,
			},
		],
	}),
	component: CreateRoomPage,
});

function CreateRoomPage() {
	const t = usePageTranslations(instructorRoomAuthoringPageDictionary);
	const { assets } = Route.useLoaderData();
	const router = useRouter();
	const initialDraft = createInstructorRoomDefaultScenarioDraft(assets);

	return (
		<InstructorRoomWizard
			assets={assets}
			initialDraft={initialDraft}
			localDraft
			title={t.instructorRoomAuthoringCreatePageTitle}
			description={t.instructorRoomAuthoringCreatePageDescription}
			submitLabel={t.instructorRoomAuthoringCreateSubmitActionLabel}
			submittingLabel={t.instructorRoomAuthoringCreateSubmittingStatusLabel}
			onSave={async (draft) => {
				requireRehearsalApiData(await createScenarioDraft(draft));
				await router.invalidate();
				await router.navigate({ to: "/instructor/rooms" });
			}}
		/>
	);
}
