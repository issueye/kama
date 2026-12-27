import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button, Icon, Spinner } from 'chestnut';
import { useAuthStore } from '@aluka/admin-web';

function clearTicketFromURL(): void {
  if (typeof window !== 'undefined') {
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.hash}`);
  }
}

/** 只兑换后端一次性 ticket；成功后复用 BI 本地 access/refresh 与 profile/menu bootstrap。 */
export function BISsoCallbackPage(): ReactNode {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const exchange = useAuthStore((state) => state.exchangeSsoTicket);
  const ticket = params.get('ticket');
  const redirect = params.get('redirect');
  const [error, setError] = useState('');
  const [exchanging, setExchanging] = useState(false);
  const started = useRef(false);

  const run = useCallback(async (): Promise<void> => {
    if (!ticket) {
      setError('登录票据缺失，请返回登录页重新发起统一身份登录。');
      return;
    }
    setExchanging(true);
    setError('');
    try {
      await exchange(ticket);
      clearTicketFromURL();
      const target = redirect && redirect.startsWith('/') && !redirect.startsWith('//') ? redirect : '/';
      navigate(target, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : '统一身份登录失败，请重试或使用本地账号登录。');
    } finally {
      setExchanging(false);
    }
  }, [exchange, navigate, redirect, ticket]);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void run();
  }, [run]);

  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas px-6 py-12">
      <section className="w-full max-w-[420px] rounded-lg border border-line bg-surface p-8 text-center">
        <div className="mb-4 flex justify-center text-ink-3">
          {error ? <Icon name="warning" size={28} /> : <Spinner size={24} label="登录处理中" />}
        </div>
        <h1 className="text-18 font-semibold text-ink">统一身份登录</h1>
        <p className="mt-2 text-13 leading-relaxed text-ink-3" role={error ? 'alert' : 'status'}>
          {error || '正在完成登录，请稍候…'}
        </p>
        {error ? (
          <div className="mt-5 flex justify-center gap-2">
            <Button type="button" onClick={() => void run()} loading={exchanging}>重试兑换</Button>
            <Button type="button" variant="default" onClick={() => navigate('/login?sso_error=1', { replace: true })}>
              返回登录
            </Button>
          </div>
        ) : null}
      </section>
    </main>
  );
}
