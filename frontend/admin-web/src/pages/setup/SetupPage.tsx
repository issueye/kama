/**
 * 初始化引导向导（两步）：
 *   ① 数据库配置 —— 选择驱动（SQLite/MySQL/PostgreSQL/SQL Server）+ 连接参数 + 测试连接；
 *      保存后服务自动重启（server.autoRestart=true）使新数据库生效，前端轮询等待恢复；
 *   ② 管理员账号 —— 创建首个管理员（绑定 admin 角色），完成后跳转登录页。
 * 已初始化（存在账号）时直接跳登录页。
 */
import { useEffect, useState, type ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { ApiError } from '@/core/http';
import { getSetupStatus, runSetup, saveDb, testDb } from '@/api/auth';
import type { DbConfigForm, DbDriver, SetupStatus } from '@/types/auth';
import { BrandLogo, Button, Field, Icon, Input, Select, ThemeSwitcher } from 'chestnut';
import { cn } from '@/utils/cn';

const DB_DRIVER_OPTIONS: Array<{ value: DbDriver; label: string }> = [
  { value: 'sqlite', label: 'SQLite（单文件，零部署）' },
  { value: 'mysql', label: 'MySQL' },
  { value: 'postgres', label: 'PostgreSQL' },
  { value: 'sqlserver', label: 'SQL Server' },
];

const DEFAULT_PORTS: Record<DbDriver, number> = { sqlite: 0, mysql: 3306, postgres: 5432, sqlserver: 1433 };

/** 重启等待上限：服务自重启通常数秒内完成 */
const RESTART_WAIT_MS = 90_000;

export interface SetupPageProps {
  brand?: {
    title?: string;
    logo?: ReactNode;
  };
  defaultDbName?: string;
}

export function SetupPage({ brand, defaultDbName = 'app' }: SetupPageProps): ReactNode {
  const brandTitle = brand?.title ?? '管理系统';
  const [checking, setChecking] = useState(true);
  const [status, setStatus] = useState<SetupStatus | null>(null);
  const [step, setStep] = useState<1 | 2>(1);

  // 数据库配置表单
  const [dbForm, setDbForm] = useState<DbConfigForm>({ driver: 'sqlite', path: `data/${defaultDbName}.db` });
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [savingDb, setSavingDb] = useState(false);
  const [restarting, setRestarting] = useState(false);
  const [restartWaitStart, setRestartWaitStart] = useState(0);

  // 管理员账号表单
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [nickname, setNickname] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  const loadStatus = (): Promise<SetupStatus> =>
    getSetupStatus().then((s) => {
      setStatus(s);
      return s;
    });

  useEffect(() => {
    let cancelled = false;
    loadStatus()
      .then((s) => {
        if (cancelled) return;
        setStep(s.dbConfigured ? 2 : 1);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setChecking(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // 保存数据库配置后轮询服务恢复
  useEffect(() => {
    if (!restarting) return;
    const timer = window.setInterval(async () => {
      try {
        const s = await loadStatus();
        if (s.dbConfigured && !s.initialized) {
          setRestarting(false);
          setStep(2);
          return;
        }
      } catch {
        /* 服务重启中，继续轮询 */
      }
      if (Date.now() - restartWaitStart > RESTART_WAIT_MS) {
        setRestarting(false);
        setError('服务重启等待超时，请手动重启服务后刷新页面继续初始化');
      }
    }, 2000);
    return () => window.clearInterval(timer);
  }, [restarting, restartWaitStart]);

  if (checking) {
    return (
      <div className="flex h-screen items-center justify-center bg-canvas text-13 text-ink-3">
        正在检查系统状态…
      </div>
    );
  }
  if (status?.initialized) {
    return <Navigate to="/login" replace />;
  }
  if (done) {
    return <Navigate to="/login?setup=1" replace />;
  }
  if (restarting) {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-4 bg-canvas">
        <div className="flex size-10 items-center justify-center rounded-full bg-brand-subtle text-ink-brand">
          <Icon name="refresh" size={20} spin />
        </div>
        <p className="text-14 font-medium text-ink">数据库配置已保存，服务重启中…</p>
        <p className="text-xs text-ink-3">请稍候，新数据库生效后将继续初始化向导</p>
      </div>
    );
  }

  const updateDbField = (patch: Partial<DbConfigForm>): void => {
    setDbForm((f) => {
      const next = { ...f, ...patch };
      if (patch.driver && patch.driver !== 'sqlite' && (!next.port || next.port <= 0)) {
        next.port = DEFAULT_PORTS[patch.driver];
      }
      return next;
    });
    setTestResult(null);
  };

  const runDbTest = async (): Promise<void> => {
    setTesting(true);
    setTestResult(null);
    try {
      const resp = await testDb(dbForm);
      setTestResult({ ok: true, text: `连接成功（${resp.latencyMs ?? 0} ms）` });
    } catch (err) {
      setTestResult({
        ok: false,
        text: err instanceof ApiError ? err.message : '连接数据库失败，请检查参数',
      });
    } finally {
      setTesting(false);
    }
  };

  const submitDb = async (): Promise<void> => {
    setSavingDb(true);
    setError('');
    try {
      const resp = await saveDb(dbForm);
      if (resp && resp.restarting) {
        setRestarting(true);
        setRestartWaitStart(Date.now());
      } else {
        setRestarting(true);
        setRestartWaitStart(Date.now());
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '保存配置失败');
    } finally {
      setSavingDb(false);
    }
  };

  const submitAdmin = async (): Promise<void> => {
    if (!username.trim() || !password) {
      setError('请填写账号与密码');
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      await runSetup({ username: username.trim(), password, nickname: nickname.trim() });
      setDone(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : '初始化失败');
      setPassword('');
    } finally {
      setSubmitting(false);
    }
  };

  const isSqlite = dbForm.driver === 'sqlite';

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
          <span className="text-16 font-semibold tracking-tight">{brandTitle} · 初始化向导</span>
        </div>

        <div className="relative flex flex-col gap-6">
          <h1 className="text-30 font-semibold leading-snug tracking-tight">
            首次使用？
            <br />
            一分钟完成系统初始化。
          </h1>
          <ul className="flex flex-col gap-3 text-14 text-screen-sub">
            {[
              { icon: 'database', text: '配置数据库（SQLite / MySQL / PostgreSQL / SQL Server）' },
              { icon: 'user', text: '创建超级管理员账号，绑定 admin 角色' },
              { icon: 'tree', text: '自动初始化菜单 / 权限 / 内置角色' },
            ].map((item) => (
              <li key={item.text} className="flex items-center gap-2.5">
                <span className="flex size-6 shrink-0 items-center justify-center rounded border border-screen-line bg-screen-panel text-screen-text">
                  <Icon name={item.icon} size={13} />
                </span>
                {item.text}
              </li>
            ))}
          </ul>
        </div>

        <p className="relative text-12 text-screen-sub">{brandTitle} · 请妥善保管初始管理员口令</p>
      </aside>

      {/* 右：表单区 */}
      <main className="relative flex flex-1 items-center justify-center px-6 py-12">
        <ThemeSwitcher className="absolute right-5 top-5" />
        <div className="w-full max-w-[min(100%,440px)]">
          {/* 步骤指示 */}
          <div className="mb-8 flex items-center gap-2">
            <StepDot index={1} label="数据库配置" active={step === 1} done={step === 2} />
            <div className="h-px flex-1 bg-line" />
            <StepDot index={2} label="管理员账号" active={step === 2} />
          </div>

          {step === 1 ? (
            /* ============ 步骤 1：数据库配置 ============ */
            <form
              noValidate
              className="flex flex-col gap-4"
              onSubmit={(event) => {
                event.preventDefault();
                void submitDb();
              }}
            >
              <div className="mb-2">
                <h2 className="text-18 font-semibold tracking-tight text-ink">数据库配置</h2>
                <p className="mt-1 text-13 text-ink-3">选择数据库并测试连接，保存后服务自动重启生效</p>
              </div>

              <Field name="driver" label="数据库类型" required>
                <Select
                  name="driver"
                  options={DB_DRIVER_OPTIONS}
                  value={dbForm.driver}
                  onChange={(v) => updateDbField({ driver: v as DbDriver })}
                />
              </Field>

              {isSqlite ? (
                <Field name="path" label="数据库文件路径" required hint="相对进程工作目录，会自动创建父目录">
                  <Input
                    name="path"
                    value={dbForm.path ?? ''}
                    placeholder={`data/${defaultDbName}.db`}
                    onChange={(e) => updateDbField({ path: e.target.value })}
                  />
                </Field>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-4">
                    <Field name="host" label="主机地址" required className="col-span-2">
                      <Input
                        name="host"
                        placeholder="127.0.0.1"
                        value={dbForm.host ?? ''}
                        onChange={(e) => updateDbField({ host: e.target.value })}
                      />
                    </Field>
                    <Field name="port" label="端口" required>
                      <Input
                        name="port"
                        type="number"
                        value={String(dbForm.port ?? DEFAULT_PORTS[dbForm.driver])}
                        onChange={(e) => updateDbField({ port: Number(e.target.value) || 0 })}
                      />
                    </Field>
                    <Field name="database" label="数据库名" required>
                      <Input
                        name="database"
                        placeholder={defaultDbName}
                        value={dbForm.database ?? ''}
                        onChange={(e) => updateDbField({ database: e.target.value })}
                      />
                    </Field>
                    <Field name="username" label="用户名" required>
                      <Input
                        name="username"
                        autoComplete="username"
                        value={dbForm.username ?? ''}
                        onChange={(e) => updateDbField({ username: e.target.value })}
                      />
                    </Field>
                    <Field name="password" label="密码">
                      <Input
                        name="password"
                        type="password"
                        autoComplete="current-password"
                        value={dbForm.password ?? ''}
                        onChange={(e) => updateDbField({ password: e.target.value })}
                      />
                    </Field>
                  </div>
                </>
              )}

              {testResult ? (
                <p
                  role="status"
                  className={cn(
                    'flex items-start gap-2 rounded border px-3 py-2 text-13',
                    testResult.ok
                      ? 'border-success-border bg-success-bg text-success'
                      : 'border-danger-border bg-danger-bg text-danger',
                  )}
                >
                  <Icon name={testResult.ok ? 'success' : 'error'} size={15} className="mt-0.5 shrink-0" />
                  {testResult.text}
                </p>
              ) : null}

              <div className="flex items-center gap-2 pt-1">
                <Button type="button" variant="default" icon="link" loading={testing} onClick={() => void runDbTest()}>
                  测试连接
                </Button>
                <Button type="submit" variant="primary" loading={savingDb}>
                  保存并继续
                </Button>
              </div>

              {error ? (
                <p role="alert" className="text-12 text-danger">
                  {error}
                </p>
              ) : null}
            </form>
          ) : (
            /* ============ 步骤 2：管理员账号 ============ */
            <form
              noValidate
              className="flex flex-col gap-4"
              onSubmit={(event) => {
                event.preventDefault();
                void submitAdmin();
              }}
            >
              <div className="mb-2">
                <h2 className="text-18 font-semibold tracking-tight text-ink">创建管理员账号</h2>
                <p className="mt-1 text-13 text-ink-3">该账号自动绑定超级管理员角色，拥有系统全部权限</p>
              </div>

              <Field name="username" label="管理员账号" required hint="4~32 位字母/数字/下划线">
                <Input
                  name="username"
                  autoComplete="username"
                  value={username}
                  placeholder="admin"
                  onChange={(e) => setUsername(e.target.value)}
                />
              </Field>

              <Field
                name="password"
                label="登录密码"
                required
                hint={
                  <span className="flex items-center gap-2">
                    <span>至少 8 位，包含字母与数字</span>
                    <button
                      type="button"
                      tabIndex={-1}
                      className="text-12 text-ink-3 hover:text-ink"
                      onClick={() => setShowPassword((v) => !v)}
                    >
                      {showPassword ? '隐藏' : '显示'}
                    </button>
                  </span>
                }
              >
                <Input
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </Field>

              <Field name="nickname" label="管理员昵称" hint="选填，展示在顶栏">
                <Input
                  name="nickname"
                  value={nickname}
                  placeholder="超级管理员"
                  onChange={(e) => setNickname(e.target.value)}
                />
              </Field>

              <div className="pt-2">
                <Button type="submit" variant="primary" loading={submitting} className="w-full">
                  完成初始化并前往登录
                </Button>
              </div>

              {error ? (
                <p role="alert" className="text-12 text-danger">
                  {error}
                </p>
              ) : null}
            </form>
          )}
        </div>
      </main>
    </div>
  );
}

function StepDot({
  index,
  label,
  active,
  done,
}: {
  index: number;
  label: string;
  active?: boolean;
  done?: boolean;
}): ReactNode {
  return (
    <div className="flex items-center gap-2">
      <span
        className={cn(
          'flex size-6 items-center justify-center rounded-full text-12 font-medium',
          done
            ? 'bg-success text-on-solid'
            : active
              ? 'bg-brand text-on-solid'
              : 'border border-line bg-surface text-ink-3',
        )}
      >
        {done ? <Icon name="check" size={13} /> : index}
      </span>
      <span className={cn('text-13', active ? 'font-medium text-ink' : 'text-ink-3')}>{label}</span>
    </div>
  );
}

export default SetupPage;
