import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { extractFriendlyFirestoreMessage } from '../lib/firebase';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: extractFriendlyFirestoreMessage(error),
    };
  }

  componentDidCatch(error: Error) {
    console.error('CaseTrace UI ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#0B1120] text-slate-100 flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-[#111827] border border-[#1E2D45] rounded-lg p-6 space-y-4">
            <div className="flex items-center gap-3 text-rose-400">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h1 className="text-base font-semibold">Application Error</h1>
            </div>
            <p className="text-sm text-slate-300 leading-relaxed">
              {this.state.errorMessage || 'An unexpected error interrupted this workspace view.'}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-blue-600 hover:bg-blue-500 text-white rounded-md transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
              Reload CaseTrace
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
