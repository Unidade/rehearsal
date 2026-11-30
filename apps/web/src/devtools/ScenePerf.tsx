import { useFrame, useThree } from "@react-three/fiber";
import { useRef } from "react";
import { publishDevTelemetry } from "./telemetry";

/** Low-overhead renderer telemetry using only standardized WebGL APIs. */
export function ScenePerf() {
	const gl = useThree((state) => state.gl);
	const lastPublishedAtRef = useRef(0);
	const framesRef = useRef(0);
	const windowStartedAtRef = useRef(performance.now());
	const rendererRef = useRef<string | null>(null);

	useFrame(() => {
		framesRef.current += 1;
		const now = performance.now();
		if (now - lastPublishedAtRef.current < 500) return;

		const elapsed = now - windowStartedAtRef.current;
		if (!rendererRef.current) {
			const context = gl.getContext();
			rendererRef.current = String(context.getParameter(context.RENDERER));
		}
		publishDevTelemetry("scene", {
			fps: elapsed > 0 ? Math.round((framesRef.current * 1000) / elapsed) : 0,
			calls: gl.info.render.calls,
			triangles: gl.info.render.triangles,
			geometries: gl.info.memory.geometries,
			textures: gl.info.memory.textures,
			renderer: rendererRef.current,
		});

		lastPublishedAtRef.current = now;
		windowStartedAtRef.current = now;
		framesRef.current = 0;
	});

	return null;
}
