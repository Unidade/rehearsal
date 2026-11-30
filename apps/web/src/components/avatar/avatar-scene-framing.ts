/**
 * How an avatar scene's camera frames the Stakeholder. The Student's practice
 * always uses the Student view; the authoring preview may also show the whole
 * body or let the Instructor orbit a small stage around the avatar.
 *
 * Positions are in scene units. The avatar stands at z = 5 with its feet at
 * y = -5 and, at scale 3, its head near y = 0.4.
 */
export const AVATAR_SCENE_FRAMING = {
	STUDENT_VIEW: "student-view",
	FULL_BODY: "full-body",
	ORBIT_STAGE: "orbit-stage",
} as const;

export type AvatarSceneFraming =
	(typeof AVATAR_SCENE_FRAMING)[keyof typeof AVATAR_SCENE_FRAMING];

type AvatarSceneVector = readonly [number, number, number];

export const AVATAR_SCENE_FEET_Y = -5;
export const AVATAR_SCENE_AVATAR_POSITION: AvatarSceneVector = [
	0,
	AVATAR_SCENE_FEET_Y,
	5,
];

/** The practice camera; the Student view must stay exactly this. */
export const AVATAR_SCENE_STUDENT_CAMERA = {
	position: [0, 0, 8],
	target: [0, 0, 0],
	fov: 42,
} as const;

/** Where each framing's camera rests and what it looks at. */
export const AVATAR_SCENE_FRAMING_CAMERA = {
	[AVATAR_SCENE_FRAMING.STUDENT_VIEW]: AVATAR_SCENE_STUDENT_CAMERA,
	// Head to feet with a margin, in a portrait preview at the practice fov.
	[AVATAR_SCENE_FRAMING.FULL_BODY]: {
		position: [0, -2.3, 13.6],
		target: [0, -2.3, 5],
	},
	// A three-quarter view the Instructor can then orbit.
	[AVATAR_SCENE_FRAMING.ORBIT_STAGE]: {
		position: [4.4, -1.2, 12.4],
		target: [0, -2.4, 5],
	},
} as const satisfies Record<
	AvatarSceneFraming,
	{ position: AvatarSceneVector; target: AvatarSceneVector }
>;

/**
 * Orbit limits: the backdrop is a photograph, so the camera stays in front of
 * the avatar, never below the floor, and never inside the model.
 */
export const AVATAR_SCENE_ORBIT_LIMITS = {
	minDistance: 3.5,
	maxDistance: 14,
	minPolarAngle: Math.PI * 0.28,
	maxPolarAngle: Math.PI * 0.54,
	minAzimuthAngle: -Math.PI * 0.42,
	maxAzimuthAngle: Math.PI * 0.42,
} as const;

/** The framings that show the feet, and so need a contact shadow to stand on. */
export function avatarSceneFramingShowsFloor(
	framing: AvatarSceneFraming,
): boolean {
	return framing !== AVATAR_SCENE_FRAMING.STUDENT_VIEW;
}
