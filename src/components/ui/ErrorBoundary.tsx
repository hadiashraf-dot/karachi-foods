import React from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { Link } from 'react-router-dom';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  fallbackTitle?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return {
      hasError: true,
      message: error instanceof Error ? error.message : 'An unexpected rendering error occurred.',
    };
  }

  componentDidCatch(error: unknown) {
    console.error('UI ErrorBoundary caught an error:', error);
  }

  handleReset = () => {
    this.setState({ hasError: false, message: '' });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="mx-auto my-8 max-w-xl rounded-2xl border border-[#F3CACA] bg-[#FFFFFF] p-6 text-center shadow-xs sm:p-8">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#FDF1F1] text-[#9F2B2B]">
            <AlertCircle className="h-6 w-6" />
          </div>
          <h2 className="font-heading text-lg font-semibold text-[#252A25]">
            {this.props.fallbackTitle || 'Unable to display this page'}
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-[#5C635C]">
            {this.state.message || 'Something went wrong while loading this section.'}
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={this.handleReset}
              className="btn-accent inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-medium"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Try Again
            </button>
            <Link
              to="/dashboard"
              className="rounded-xl border border-[#E5EDE3] bg-[#F3F8F1] px-4 py-2 text-xs font-medium text-[#244B32] hover:bg-[#E6F4E7]"
            >
              Back to Dashboard
            </Link>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
