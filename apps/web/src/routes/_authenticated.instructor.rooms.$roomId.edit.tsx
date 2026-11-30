import { createFileRoute, useRouter } from "@tanstack/react-router";
import { InstructorRoomWizard } from "@/components/instructor/instructor-room-wizard";
import {
	getRehearsalAssetCatalog,
	getScenarioDraft,
	updateScenarioDraft,
} from "@/api/scenarios";
import { requireRehearsalApiData } from "@/lib/api-client";
import { requireRouteRehearsalApiData } from "@/lib/route-api-data";
import {
	instructorRoomAuthoringPageDictionary,
	usePageTranslations,
} from "@/localization";

export const Route = createFileRoute(
	"/_authenticated/instructor/rooms/$roomId/edit",
)({
	// The editor needs the draft and the catalog it picks assets from together.
	loader: async ({ abortController, location, params }) => {
		const [draft, assets] = await Promise.all([
			getScenarioDraft(params.roomId, abortController.signal),
			getRehearsalAssetCatalog(abortController.signal),
		]);
		return {
			draft: requireRouteRehearsalApiData(draft, location.href),
			assets: requireRouteRehearsalApiData(assets, location.href),
		};
	},
	head: ({ match }) => ({
		meta: [
			{
				title: `${instructorRoomAuthoringPageDictionary[match.context.locale].instructorRoomAuthoringEditPageTitle} | Rehearsal`,
			},
		],
	}),
	component: EditRoomDraftPage,
});

function EditRoomDraftPage() {
	const t = usePageTranslations(instructorRoomAuthoringPageDictionary);
	const { assets, draft } = Route.useLoaderData();
	const { roomId } = Route.useParams();
	const router = useRouter();

	return (
		<InstructorRoomWizard
			key={roomId}
			assets={assets}
			initialDraft={draft}
			localDraft={false}
			title={t.instructorRoomAuthoringEditPageTitle}
			description={t.instructorRoomAuthoringEditPageDescription}
			submitLabel={t.instructorRoomAuthoringEditSubmitActionLabel}
			submittingLabel={t.instructorRoomAuthoringEditSubmittingStatusLabel}
			onSave={async (updatedDraft) => {
				requireRehearsalApiData(
					await updateScenarioDraft(roomId, updatedDraft),
				);
				await router.invalidate();
				await router.navigate({ to: "/instructor/rooms" });
			}}
		/>
	);
}
