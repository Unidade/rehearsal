import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import ReactDOM from "react-dom/client";
import { createRehearsalRouter } from "./router";
import "./styles.css";

const router = createRehearsalRouter();

const rootElement = document.getElementById("app");
if (!rootElement) throw new Error("index.html must provide the #app element");
ReactDOM.createRoot(rootElement).render(
	<StrictMode>
		<RouterProvider router={router} />
	</StrictMode>,
);
