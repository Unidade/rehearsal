import { useLayoutEffect, useRef } from "react";
import { observeMicrophoneLevel } from "@/lib/microphone-level";

/**
 * Meters the published microphone track. Its size comes from the canvas, so a
 * height change resizes the bars without restarting the meter.
 */
export function LiveWaveform({
	track,
	height = 44,
}: {
	track: MediaStreamTrack | null;
	height?: number;
}) {
	const ref = useRef<HTMLCanvasElement>(null);
	useLayoutEffect(() => {
		const canvas = ref.current;
		const ctx = canvas?.getContext("2d");
		if (!canvas || !ctx) return;
		const reduced = matchMedia("(prefers-reduced-motion: reduce)");
		let bars = new Float32Array(0);
		let width = 0,
			canvasHeight = 0,
			head = 0,
			quiet = 0;
		function paint(level: number) {
			if (!ctx) return;
			const middle = canvasHeight / 2;
			ctx.clearRect(0, 0, width, canvasHeight);
			ctx.beginPath();
			if (reduced.matches) {
				ctx.rect(0, middle - 2, width * level, 4);
			} else {
				bars[head] = level;
				head = (head + 1) % bars.length;
				const tallest = Math.max(2, canvasHeight - 4);
				for (let i = 0; i < bars.length; i++) {
					const barHeight = Math.max(2, bars[(head + i) % bars.length] * tallest);
					ctx.roundRect(i * 4, middle - barHeight / 2, 2, barHeight, 1);
				}
			}
			ctx.fill();
		}
		const resize = () => {
			width = canvas.clientWidth;
			canvasHeight = canvas.clientHeight;
			const scale = window.devicePixelRatio || 1;
			canvas.width = Math.round(width * scale);
			canvas.height = Math.round(canvasHeight * scale);
			ctx.scale(scale, scale);
			ctx.fillStyle = getComputedStyle(canvas).color;
			bars = new Float32Array(Math.max(1, Math.floor(width / 4)));
			head = quiet = 0;
			paint(0);
		};
		resize();
		const observer = new ResizeObserver(resize);
		observer.observe(canvas);
		reduced.addEventListener("change", resize);
		const stop =
			track &&
			observeMicrophoneLevel(track, (level) => {
				if (level === 0 && quiet >= bars.length) return;
				quiet = level === 0 ? quiet + 1 : 0;
				paint(level);
			});
		return () => {
			stop?.();
			observer.disconnect();
			reduced.removeEventListener("change", resize);
		};
	}, [track]);
	return (
		<canvas
			ref={ref}
			className="block w-full text-primary/80"
			style={{ height }}
		/>
	);
}
