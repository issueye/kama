/**
 * OIDC callback：只接收后端签发的一次性 ticket，并兑换成本地登录响应。
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button, Icon, Spinner, ThemeSwitcher } from 'chestnut';
import { useAuthStore } from '@/core/auth';
import { ApiError } from '@/core/http';
import { clearSsoRedirect, readSsoRedirect, safeRedirect } from '@/utils/redirect';

function ssoErrorMessage(error: unknown): string {
  if (error instanceof ApiError && error.message) return error.message;
  return '统一身份登录失败，请重试或返回登录页使用本地账号登录。';
}

function clearCallbackQuery(): void {
  if (typeof window === 'undefined') return;
  window.history.replaceState(null, '', `${window.location.pathname}${window.location.hash}`);
}

export function SsoCallbackPage(): ReactNode {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const exchangeSsoTicket = useAuthStore((state) => state.exchangeSsoTicket);
  const ticket = params.get('ticket');
  const redirectParam = params.get('redirect');
  const [error, setError] = useState('');
  const [exchanging, setExchanging] = useState(false);
  const startedRef = useRef(false);

  const runExchange = useCallback(async (): Promise<void> => {
    if (!ticket) {
      setError('登录票据缺失，请返回登录页重新发起统一身份登录。');
      return;
    }

    setExchanging(true);
    setError('');
    try {
      await exchangeSsoTicket(ticket);
      const target = safeRedirect(redirectParam ?? readSsoRedirect());
      clearSsoRedirect();
      clearCallbackQuery();
      navigate(target, { replace: true });
    } catch (err) {
      setError(ssoErrorMessage(err));
    } finally {
      setExchanging(false);
    }
  }, [exchangeSsoTicket, navigate, redirectParam, ticket]);

  // React StrictMode 会重复执行 effect；ref 在第一次执行前置位，避免重复兑换。
  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;
    void runExchange();
  }, [runExchange]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-6 py-12">
      <ThemeSwitcher className="absolute right-5 top-5" />
      <div className="w-full max-w-[420px] rounded-lg border border-line bg-surface p-6 text-center shadow-sm">
        <div className="mb-4 flex justify-center text-ink-3">
          {error ? <Icon name="warning" size={28} /> : <Spinner size={24} label="登录处理中" />}
        </div>
        <h1 className="text-18 font-semibold text-ink">统一身份登录</h1>
        <p className="mt-2 text-13 leading-relaxed text-ink-3" role={error ? 'alert' : 'status'}>
          {error || '正在完成登录，请稍候…'}
        </p>
        {error ? (
          <div className="mt-5 flex justify-center gap-2">
            <Button type="button" onClick={() => void runExchange()} loading={exchanging}>
              重试兑换
            </Button>
            <Button
              type="button"
              variant="default"
              onClick={() => navigate('/login?sso_error=1', { replace: true })}
            >
              返回登录
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  );
}

export default SsoCallbackPage;
