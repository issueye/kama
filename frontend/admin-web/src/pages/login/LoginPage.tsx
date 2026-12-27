/**
 * 标配登录页（向导感知、登录表单、品牌区）
 */
import { useEffect, useState, type ReactNode } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuthStore } from '@/core/auth';
import { getSetupStatus, getSsoStartUrl } from '@/api/auth';
import { ApiError } from '@/core/http';
import { ERR } from '@/types/common';
import { BrandLogo, Button, Field, Icon, Input, ThemeSwitcher } from 'chestnut';
import { rememberSsoRedirect, safeRedirect } from '@/utils/redirect';

function loginErrorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.code === ERR.LOGIN_FAILED) return '账号或密码错误';
    if (err.code === ERR.ACCOUNT_DISABLED) return '账号已被禁用，请联系管理员';
    if (err.code === ERR.BAD_REQUEST) return err.message || '参数校验失败';
    return err.message || '登录失败';
  }
  return '网络异常，请确认服务已启动';
}

export interface LoginPageProps {
  brand?: {
    title?: string;
    logo?: ReactNode;
  };
}

export function LoginPage({ brand }: LoginPageProps): ReactNode {
  const brandTitle = brand?.title ?? '管理系统';
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const login = useAuthStore((state) => state.login);
  const loadProviders = useAuthStore((state) => state.loadProviders);
  const providers = useAuthStore((state) => state.providers);
  const providersLoading = useAuthStore((state) => state.providersLoading);
  const localLoginEnabled = useAuthStore((state) => state.localLoginEnabled);
  const status = useAuthStore((state) => state.status);
  const accessToken = useAuthStore((state) => state.accessToken);

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [setupPending, setSetupPending] = useState(false);
  const [redirectToSetup, setRedirectToSetup] = useState(false);

  // 初始化状态检查：未初始化时直接进向导
  useEffect(() => {
    let cancelled = false;
    getSetupStatus()
      .then((s) => {
        if (!cancelled && !s.initialized) setRedirectToSetup(true);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  // 身份源失败不阻塞本地账号登录；重复 effect 由 store 内部合并。
  useEffect(() => {
    void loadProviders();
  }, [loadProviders]);

  // 向导完成后回跳登录页提示
  useEffect(() => {
    if (params.get('setup') === '1') {
      setError('');
      setSetupPending(true);
    }
    if (params.get('sso_error') === '1') {
      setError('统一身份登录未完成，请重试或使用本地账号登录。');
    }
  }, [params]);

  if (redirectToSetup) {
    return <Navigate to="/setup" replace />;
  }
  if (status === 'ready' && accessToken) {
    return <Navigate to={safeRedirect(params.get('redirect'))} replace />;
  }

  const submit = async (): Promise<void> => {
    if (!username.trim() || !password) {
      setError('请输入账号与密码');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      await login({ username: username.trim(), password });
      navigate(safeRedirect(params.get('redirect')), { replace: true });
    } catch (err) {
      setError(loginErrorMessage(err));
      setPassword('');
    } finally {
      setSubmitting(false);
    }
  };

  const startSso = (provider: (typeof providers)[number]): void => {
    if (submitting || providersLoading) return;
    setError('');
    const redirect = safeRedirect(params.get('redirect'));
    rememberSsoRedirect(redirect);
    window.location.assign(getSsoStartUrl(provider, redirect));
  };

  return (
    <div data-scope="admin" className="flex min-h-screen bg-canvas">
      {/* 左：品牌区 */}
      <aside
        data-screen-theme="dark"
        className="relative hidden w-[46%] max-w-[620px] shrink-0 flex-col justify-between gap-10 overflow-hidden p-12 text-screen-text lg:flex"
        style={{
          background: 'linear-gradient(180deg, rgb(var(--screen-bg-from)) 0%, rgb(var(--screen-bg-to)) 100%)',
        }}
      >
        <div
          aria-hidden
          className="absolute inset-0 opacity-25"
          style={{
            backgroundImage:
              'linear-gradient(rgb(var(--screen-grid)) 1px, transparent 1px), linear-gradient(90deg, rgb(var(--screen-grid)) 1px, transparent 1px)',
            backgroundSize: '48px 48px',
          }}
        />

        <div className="relative flex items-center gap-2.5">
          <span className="flex size-9 items-center justify-center rounded-lg border border-screen-line bg-screen-panel text-screen-text">
            {brand?.logo ?? <BrandLogo size={21} strokeWidth={2.4} />}
          </span>
          <span className="text-16 font-semibold tracking-tight">{brandTitle}</span>
        </div>

        <div className="relative flex flex-col gap-4">
          <h1 className="text-32 font-semibold leading-snug tracking-tight">
            高可用 · 极简 · 专业
            <br />
            企业级后台管理平台
          </h1>
          <p className="text-14 leading-relaxed text-screen-sub">
            遵循 DOC-05 测量仪器感规范，全场景三维统一内边距，双令牌静默刷新与完备权限管控体系。
          </p>
        </div>

        <p className="relative text-12 text-screen-sub">Aluka Cloud · 企业生产力基础设施</p>
      </aside>

      {/* 右：表单区 */}
      <main className="relative flex flex-1 items-center justify-center px-6 py-12">
        <ThemeSwitcher className="absolute right-5 top-5" />
        <div className="w-full max-w-[min(100%,380px)]">
          <div className="mb-6 flex flex-col gap-1">
            <h2 className="text-20 font-semibold tracking-tight text-ink">登录系统</h2>
            <p className="text-13 text-ink-3">输入账号与口令以进入控制台</p>
          </div>

          {setupPending ? (
            <p
              role="status"
              className="mb-4 flex items-center gap-2 rounded border border-success-border bg-success-bg px-3 py-2 text-13 text-success"
            >
              <Icon name="check" size={15} />
              系统初始化完成，请使用刚刚创建的超级管理员账号登录
            </p>
          ) : null}

          {providers.length > 0 ? (
            <div className="mb-5 flex flex-col gap-2">
              {providers.map((provider) => (
                <Button
                  key={provider.id}
                  type="button"
                  variant="default"
                  icon="shield"
                  className="w-full"
                  disabled={providersLoading || submitting}
                  onClick={() => startSso(provider)}
                >
                  统一身份登录{provider.name ? ` · ${provider.name}` : ''}
                </Button>
              ))}
              {localLoginEnabled ? (
                <div className="flex items-center gap-3 py-1 text-12 text-ink-3">
                  <span className="h-px flex-1 bg-line" />
                  <span>或使用本地账号</span>
                  <span className="h-px flex-1 bg-line" />
                </div>
              ) : null}
            </div>
          ) : null}

          {localLoginEnabled ? (
            <form
              noValidate
              className="flex flex-col gap-4"
              onSubmit={(event) => {
                event.preventDefault();
                void submit();
              }}
            >
              <Field name="username" label="账号" required>
                <Input
                  name="username"
                  autoComplete="username"
                  autoFocus
                  placeholder="请输入用户名"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                />
              </Field>

              <Field
                name="password"
                label="密码"
                required
                hint={
                  <span className="flex items-center gap-2">
                    <button
                      type="button"
                      tabIndex={-1}
                      className="text-12 text-ink-3 hover:text-ink"
                      onClick={() => setShowPassword((v) => !v)}
                    >
                      {showPassword ? '隐藏密码' : '显示密码'}
                    </button>
                  </span>
                }
              >
                <Input
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  placeholder="请输入密码"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </Field>

              <div className="pt-2">
                <Button type="submit" variant="primary" loading={submitting} className="w-full">
                  登录
                </Button>
              </div>
            </form>
          ) : (
            <p className="text-13 text-ink-3">本地账号登录已关闭，请使用上方统一身份登录。</p>
          )}

          {error ? (
            <p role="alert" className="mt-3 text-12 text-danger">
              {error}
            </p>
          ) : null}
        </div>
      </main>
    </div>
  );
}

export default LoginPage;
