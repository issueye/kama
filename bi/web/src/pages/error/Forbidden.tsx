import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Button } from 'chestnut';

/** 403：权限不足的落地页。路由守卫与接口 A0301 都跳这里（DOC-03 §3.1）。 */
export default function ForbiddenPage() {
  const { t } = useTranslation('dashboard');
  const from = useLocation().pathname;
  return (
    <div className="flex min-h-full flex-col items-center justify-center gap-3 px-6 py-16 text-center">
      <p className="text-20 font-semibold text-ink">{t('errorPage.forbiddenTitle')}</p>
      <p className="max-w-[360px] text-13 leading-5 text-ink-2">
        {t('errorPage.forbiddenBefore')} <code className="font-mono text-12 text-ink-3">{from}</code> {t('errorPage.forbiddenAfter')}
      </p>
      <div className="mt-2 flex items-center gap-2">
        <Link to="/">
          <Button variant="primary">{t('errorPage.backHome')}</Button>
        </Link>
        <Link to="/bi/screen">
          <Button>{t('errorPage.myScreens')}</Button>
        </Link>
      </div>
    </div>
  );
}
