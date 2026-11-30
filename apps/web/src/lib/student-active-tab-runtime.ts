type StudentActiveTabRuntimeRelease = () => void;

const studentActiveTabRuntimeReleases =
	new Set<StudentActiveTabRuntimeRelease>();

export function registerStudentActiveTabRuntimeRelease(
	releaseRuntime: StudentActiveTabRuntimeRelease,
): () => void {
	studentActiveTabRuntimeReleases.add(releaseRuntime);
	return () => studentActiveTabRuntimeReleases.delete(releaseRuntime);
}

/**
 * Stops browser-owned Student work before active-tab ownership moves.
 * Registrations must synchronously disable reconnects and begin resource teardown.
 */
export function releaseStudentActiveTabRuntime(): void {
	const failures: unknown[] = [];
	// Cleanup can unregister callbacks; snapshot the registry before invoking them.
	const releases = [...studentActiveTabRuntimeReleases];
	for (const releaseRuntime of releases) {
		try {
			releaseRuntime();
		} catch (error) {
			failures.push(error);
		}
	}
	if (failures.length > 0) {
		throw new AggregateError(failures, "Student runtime release failed");
	}
}
