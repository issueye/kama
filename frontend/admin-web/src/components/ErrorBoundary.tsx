/**
 * 全局页面错误边界组件（捕获渲染异常，提供友好重试）
 */
import { Component, type ErrorInfo, type ReactNode } from 'react';
import { ErrorState } from 'chestnut';

export interface ErrorBoundaryProps {
  children: ReactNode;
}

export interface ErrorBoundaryState {
  error: Error | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('页面渲染异常:', error, info.componentStack);
  }

  override render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="flex h-full min-h-[60vh] items-center justify-center p-8">
        <ErrorState
          title="页面出现异常"
          description={error.message}
          retryText="重试"
          onRetry={() => this.setState({ error: null })}
        />
      </div>
    );
  }
}
