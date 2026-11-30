import { useEffect, useMemo, useSyncExternalStore } from "react";

import {
	deriveStudentActiveTabGateView,
	StudentActiveTabCoordinator,
	type ReleaseStudentActiveTabRuntime,
	type StudentActiveTabGateView,
} from "@/lib/single-active-tab";

export type UseStudentActiveTabResult = {
	readonly gateView: StudentActiveTabGateView;
	readonly claimStudentActiveTab: StudentActiveTabCoordinator["claimStudentActiveTab"];
};

/** Mount this once, at the application shell/root. */
export function useStudentActiveTab(
	releaseStudentRuntime: ReleaseStudentActiveTabRuntime,
): UseStudentActiveTabResult {
	const coordinator = useMemo(
		() => new StudentActiveTabCoordinator(releaseStudentRuntime),
		[releaseStudentRuntime],
	);

	const snapshot = useSyncExternalStore(
		coordinator.subscribeToStudentActiveTab,
		coordinator.getStudentActiveTabSnapshot,
		coordinator.getStudentActiveTabSnapshot,
	);

	useEffect(() => {
		coordinator.startStudentActiveTabCoordination();
		return () => coordinator.stopStudentActiveTabCoordination();
	}, [coordinator]);

	return {
		gateView: deriveStudentActiveTabGateView(snapshot),
		claimStudentActiveTab: coordinator.claimStudentActiveTab.bind(coordinator),
	};
}
