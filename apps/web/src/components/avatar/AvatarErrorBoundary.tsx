import { Component, type ErrorInfo, type ReactNode } from "react";

interface Props {
	children: ReactNode;
	fallback?: ReactNode;
	/** Reports the failure so the boot machine can enter its AssetError phase. */
	onError?: (message: string) => void;
}

interface State {
	hasError: boolean;
	error: Error | null;
}

export class AvatarErrorBoundary extends Component<Props, State> {
	public state: State = {
		hasError: false,
		error: null,
	};

	public static getDerivedStateFromError(error: Error): State {
		return { hasError: true, error };
	}

	public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
		console.error("Avatar 3D Scene Error:", error, errorInfo);
		this.props.onError?.(error.message || "Falha ao carregar o cenário 3D.");
	}

	private handleRetry = () => {
		this.setState({ hasError: false, error: null });
	};

	public render() {
		if (this.state.hasError) {
			if (this.props.fallback) {
				return this.props.fallback;
			}

			return (
				<div className="w-full h-full flex flex-col items-center justify-center bg-[#2d2d2d] text-white p-8">
					<div className="w-16 h-16 mb-4 rounded-full bg-red-500/20 flex items-center justify-center">
						<svg
							className="w-8 h-8 text-red-400"
							fill="none"
							viewBox="0 0 24 24"
							stroke="currentColor"
						>
							<title>Erro ao carregar avatar</title>
							<path
								strokeLinecap="round"
								strokeLinejoin="round"
								strokeWidth={2}
								d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
							/>
						</svg>
					</div>
					<h3 className="text-lg font-semibold mb-2">
						Falha ao carregar avatar 3D
					</h3>
					<p className="text-sm text-gray-400 mb-4 text-center max-w-xs">
						Ocorreu um erro ao carregar o modelo do avatar. Isso pode ter sido
						causado por problema de rede ou arquivos ausentes.
					</p>
					<button
						type="button"
						onClick={this.handleRetry}
						className="px-4 py-2 bg-blue-600 hover:bg-blue-700 rounded-lg text-sm font-medium transition-colors"
					>
						Tentar novamente
					</button>
				</div>
			);
		}

		return this.props.children;
	}
}
