import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Button } from 'chestnut';

/** 404：前端路由兜底；后端未匹配到接口时返回统一信封 A0400，不走这里。 */
export default function NotFoundPage() {
  const { t } = useTranslation('dashboard');
  return (
    <div className="flex min-h-full flex-col items-center justify-center gap-3 px-6 py-16 text-center">
      <p className="text-20 font-semibold text-ink">{t('errorPage.notFoundTitle')}</p>
      <p className="max-w-[360px] text-13 leading-5 text-ink-2">{t('errorPage.notFoundDescription')}</p>
      <div className="mt-2">
        <Link to="/">
          <Button variant="primary">{t('errorPage.backHome')}</Button>
        </Link>
      </div>
    </div>
  );
}
