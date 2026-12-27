import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { Button, Field, Input, Icon } from 'chestnut';
import { useAuthStore, type AuthProvider } from '@aluka/admin-web';
import { getBIProviders, getBISsoStartUrl } from '@/api/sso';

let providersPromise: Promise<AuthProvider[]> | null = null;

function loadProviders(): Promise<AuthProvider[]> {
  if (!providersPromise) {
    providersPromise = getBIProviders()
      .then((response) => response.providers)
      .catch(() => [])
      .finally(() => {
        providersPromise = null;
      });
  }
  return providersPromise;
}

function safeRedirect(value: string | null): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.includes('\\')) return '/';
  return value;
}

/** BI 兼容登录页：统一身份入口失败时不阻塞既有本地账号 fallback。 */
export function BILoginPage(): ReactNode {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const login = useAuthStore((state) => state.login);
  const status = useAuthStore((state) => state.status);
  const accessToken = useAuthStore((state) => state.accessToken);
  const [providers, setProviders] = useState<AuthProvider[]>([]);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    void loadProviders().then((items) => {
      if (active) setProviders(items);
    });
    return () => {
      active = false;
    };
  }, []);

  if (status === 'ready' && accessToken) {
    return <Navigate to={safeRedirect(params.get('redirect'))} replace />;
  }

  const submit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    if (!username.trim() || !password) {
      setError('请输入账号与口令');
      return;
    }
    setLoading(true);
    setError('');
    try {
      await login({ username: username.trim(), password });
      navigate(safeRedirect(params.get('redirect')), { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : '登录失败，请核对账号与口令');
    } finally {
      setLoading(false);
    }
  };

  const startSso = (provider: AuthProvider): void => {
    if (loading) return;
    setError('');
    window.location.assign(getBISsoStartUrl(provider, safeRedirect(params.get('redirect'))));
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-canvas px-6 py-12">
      <section className="w-full max-w-[420px] rounded-lg border border-line bg-surface p-8">
        <div className="mb-6 flex items-center gap-3 border-b border-line pb-5">
          <span className="flex size-9 items-center justify-center rounded border border-line text-ink-2">
            <Icon name="shield" size={18} />
          </span>
          <div>
            <h1 className="text-20 font-semibold text-ink">BI 大屏系统</h1>
            <p className="text-12 text-ink-3">数据大屏平台</p>
          </div>
        </div>

        {providers.length > 0 ? (
          <div className="mb-5 flex flex-col gap-2">
            {providers.map((provider) => (
              <Button key={provider.id} type="button" icon="shield" onClick={() => startSso(provider)}>
                统一身份登录{provider.name ? ` · ${provider.name}` : ''}
              </Button>
            ))}
            <div className="flex items-center gap-3 py-1 text-12 text-ink-3">
              <span className="h-px flex-1 bg-line" />
              <span>或使用本地账号</span>
              <span className="h-px flex-1 bg-line" />
            </div>
          </div>
        ) : null}

        <form className="flex flex-col gap-4" onSubmit={(event) => void submit(event)}>
          <Field name="username" label="账号" required>
            <Input
              name="username"
              autoComplete="username"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
            />
          </Field>
          <Field name="password" label="口令" required>
            <Input
              name="password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </Field>
          <Button type="submit" variant="primary" loading={loading}>登录</Button>
        </form>
        {error ? <p className="mt-4 text-12 text-danger" role="alert">{error}</p> : null}
      </section>
    </main>
  );
}
