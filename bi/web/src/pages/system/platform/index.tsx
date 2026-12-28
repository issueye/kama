import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from 'chestnut';
import { ErrorState } from 'chestnut';
import { SplitBody, SplitPage, SplitPane, SplitToolbar } from 'chestnut';
import { Field } from 'chestnut';
import { Input } from 'chestnut';
import { NumberInput } from 'chestnut';
import { Select } from 'chestnut';
import { Tag } from 'chestnut';
import { Modal } from 'chestnut';
import { toast } from 'chestnut';
import { PageContainer } from 'chestnut';
import { Icon } from 'chestnut';
import { usePermission } from '@/hooks/usePermission';
import { useRequest } from '@/hooks/useRequest';
import { PERM } from '@/types/permission';
import { getSettings, updateSettings } from '@/api/setting';
import { verifyTiandituToken } from '@/api/map';
import { PRESET_LOCATIONS } from '@/widgets/impl/tianditu';
import {
  getLicenseStatus,
  importLicense,
  getFingerprint,
  getPublicKey,
  updatePublicKey,
  type LicenseStatus,
} from '@/api/license';
import { useLicenseStore } from '@/store/license';

type SettingTab = 'map' | 'general' | 'screen' | 'license';

const EDITION_PRESETS: Record<string, Record<string, number>> = {
  free: { screen: 5, template: 3, composite: 5, datasource: 2, dataset: 5, member: 3, announcement: 1, assetStorageMB: 200, widgetsPerScreen: 30, minRefreshSec: 30 },
  professional: { screen: 50, template: 30, composite: 50, datasource: 20, dataset: 50, member: 20, announcement: 10, assetStorageMB: 5120, widgetsPerScreen: 100, minRefreshSec: 5 },
  enterprise: { screen: -1, template: -1, composite: -1, datasource: -1, dataset: -1, member: -1, announcement: -1, assetStorageMB: -1, widgetsPerScreen: -1, minRefreshSec: 1 },
};

export default function SettingPage() {
  const perm = usePermission();
  const { t } = useTranslation('system');
  const [activeTab, setActiveTab] = useState<SettingTab>('map');
  const [formData, setFormData] = useState<Record<string, string>>({});
  const [testingMap, setTestingMap] = useState(false);
  const [saving, setSaving] = useState(false);

  const { data, error: settingsError, run } = useRequest(getSettings, { immediate: true });

  // 授权管理状态
  const licenseStore = useLicenseStore();
  const [licenseStatus, setLicenseStatus] = useState<LicenseStatus | null>(null);
  const [licenseLoading, setLicenseLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importText, setImportText] = useState('');
  const [fingerprint, setFingerprint] = useState('');
  const [pubKey, setPubKey] = useState('');
  const [pubKeyFP, setPubKeyFP] = useState('');
  const [pubKeyExists, setPubKeyExists] = useState(false);
  const [pubKeyModal, setPubKeyModal] = useState(false);
  const [pubKeyInput, setPubKeyInput] = useState('');
  const [updatingPubKey, setUpdatingPubKey] = useState(false);

  useEffect(() => {
    // 服务端已把内置默认值与库内覆盖合并好（GET /settings/platform），直接铺进表单。
    if (data?.settings) {
      setFormData({ ...data.settings });
    }
  }, [data]);

  // 加载授权状态
  useEffect(() => {
    if (activeTab !== 'license') return;
    loadLicense();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab]);

  const loadLicense = async () => {
    setLicenseLoading(true);
    try {
      const [status, fp, pub] = await Promise.all([
        getLicenseStatus(),
        getFingerprint().catch(() => ({ fingerprint: '' })),
        getPublicKey().catch(() => ({ publicKey: '', keyFingerprint: '', keyExists: false })),
      ]);
      setLicenseStatus(status);
      setFingerprint(fp.fingerprint);
      setPubKey(pub.publicKey);
      setPubKeyFP(pub.keyFingerprint);
      setPubKeyExists(pub.keyExists);
    } catch {
      /* ignore */
    } finally {
      setLicenseLoading(false);
    }
  };

  const handleImport = async () => {
    if (!importText.trim()) {
      toast.warning(t('settings.license.importRequired'));
      return;
    }
    setImporting(true);
    try {
      const result = await importLicense(importText.trim());
      setLicenseStatus(result);
      setImportText('');
      toast.success(t('settings.license.importSuccess'));
      // 同步更新全局 store
      licenseStore.check().catch(() => undefined);
    } catch (e: any) {
      toast.error(e.message || t('settings.license.importFailed'));
    } finally {
      setImporting(false);
    }
  };

  const handleUpdatePubKey = async () => {
    if (!pubKeyInput.trim()) {
      toast.warning(t('settings.license.pubKeyRequired'));
      return;
    }
    setUpdatingPubKey(true);
    try {
      await updatePublicKey(pubKeyInput.trim());
      toast.success(t('settings.license.pubKeyUpdated'));
      setPubKeyModal(false);
      setPubKeyInput('');
      await loadLicense();
    } catch (e: any) {
      toast.error(e.message || t('settings.license.pubKeyUpdateFailed'));
    } finally {
      setUpdatingPubKey(false);
    }
  };

  const copyToClipboard = async (text: string, label = t('settings.common.copied')) => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(label);
    } catch {
      toast.error(t('settings.common.copyFailed'));
    }
  };

  const updateField = (key: string, value: string) => {
    setFormData((prev) => ({ ...prev, [key]: value }));
  };

  const handleTestTianditu = async () => {
    const token = formData['map.tianditu.token'] ?? '';
    setTestingMap(true);
    try {
      const res = await verifyTiandituToken({ token });
      if (res?.valid) {
        toast.success(t('settings.map.testSuccess', { ms: res.elapsedMs }));
      } else {
        toast.warning(res?.message || t('settings.map.testFailed'));
      }
    } catch (e: any) {
      toast.error(t('settings.map.testError', { message: e.message || t('settings.map.networkFailed') }));
    } finally {
      setTestingMap(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await updateSettings({ settings: formData });
      toast.success(t('settings.saveSuccess', { n: Object.keys(formData).length }));
      void run();
    } catch (e: any) {
      toast.error(t('settings.saveFailed', { message: e.message || t('settings.unknownError') }));
    } finally {
      setSaving(false);
    }
  };

  const layerOptions = [
    { label: t('settings.map.layers.vector'), value: 'vec' },
    { label: t('settings.map.layers.satellite'), value: 'img' },
    { label: t('settings.map.layers.terrain'), value: 'ter' },
  ];

  const filterOptions = [
    { label: t('settings.map.filters.darkTech'), value: 'dark-tech' },
    { label: t('settings.map.filters.aurora'), value: 'aurora' },
    { label: t('settings.map.filters.blueMatrix'), value: 'blue-matrix' },
    { label: t('settings.map.filters.blackGold'), value: 'black-gold' },
    { label: t('settings.map.filters.coolGray'), value: 'gray' },
    { label: t('settings.map.filters.satellite'), value: 'satellite' },
    { label: t('settings.map.filters.normal'), value: 'normal' },
  ];

  const fitModeOptions = [
    { label: t('settings.screen.fitMode.scale'), value: 'scale' },
    { label: t('settings.screen.fitMode.stretch'), value: 'stretch' },
    { label: t('settings.screen.fitMode.width'), value: 'width' },
    { label: t('settings.screen.fitMode.height'), value: 'height' },
  ];

  const tabs: Array<{ id: SettingTab; label: string; icon: string }> = [
    { id: 'map', label: t('settings.tabs.map'), icon: 'map-pin' },
    { id: 'general', label: t('settings.tabs.general'), icon: 'settings' },
    { id: 'screen', label: t('settings.tabs.screen'), icon: 'monitor' },
    { id: 'license', label: t('settings.tabs.license'), icon: 'key' },
  ];

  // 无授权时只显示授权管理 Tab
  const visibleTabs = licenseStatus && !licenseStatus.valid
    ? tabs.filter((t) => t.id === 'license')
    : tabs;

  // 如果当前激活的 Tab 被隐藏了，切到授权管理
  useEffect(() => {
    if (!visibleTabs.find((t) => t.id === activeTab)) {
      setActiveTab('license');
    }
  }, [visibleTabs, activeTab]);

  /** 右栏顶栏标题：取当前分类名（与左栏导航同一批 i18n key） */
  const activeTabLabel = tabs.find((item) => item.id === activeTab)?.label ?? '';

  return (
    <PageContainer
      title={t('settings.title')}
      description={t('settings.description')}
      padded={false}
      actions={
        activeTab !== 'license' ? (
          <div className="flex items-center gap-2">
            <Button variant="default" onClick={() => void run()}>
              {t('actions.reset', { ns: 'common' })}
            </Button>
            {perm.has(PERM.SETTING_UPDATE) ? (
              <Button variant="primary" icon="check" loading={saving} onClick={() => void handleSave()}>
                {t('settings.saveConfig')}
              </Button>
            ) : null}
          </div>
        ) : undefined
      }
    >
      {/* DOC-05 §6.4 分栏：左栏分类导航（narrow 档）+ 右栏配置表单（main 档），分隔由 divide 承担 */}
      <SplitPage>
        <SplitPane width="narrow">
          <SplitToolbar>
            <span className="truncate text-13 font-semibold text-ink">{t('settings.navAriaLabel')}</span>
          </SplitToolbar>
          <SplitBody>
            <nav className="flex flex-col gap-1" aria-label={t('settings.navAriaLabel')}>
              {visibleTabs.map((tab) => {
                const active = activeTab === tab.id;
                const isLicense = tab.id === 'license';
                const hasIssue = isLicense && licenseStatus && !licenseStatus.valid;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`flex items-center gap-2.5 rounded-md px-3 py-2 text-13 font-medium transition-colors whitespace-nowrap ${
                      active ? 'bg-selected text-ink-brand' : 'text-ink-2 hover:bg-hover hover:text-ink'
                    }`}
                  >
                    <Icon name={tab.icon} size={16} />
                    <span>{tab.label}</span>
                    {hasIssue ? (
                      <span className="ml-auto flex h-2 w-2 rounded-full bg-danger" title={t('settings.license.inactive')} />
                    ) : null}
                  </button>
                );
              })}
            </nav>
          </SplitBody>
        </SplitPane>

        <SplitPane>
          <SplitToolbar>
            <span className="truncate text-14 font-semibold text-ink">{activeTabLabel}</span>
          </SplitToolbar>
          <SplitBody>
            {settingsError && !data && activeTab !== 'license' ? (
              <ErrorState
                description={settingsError.message}
                traceId={settingsError.traceId}
                onRetry={() => void run()}
              />
            ) : activeTab === 'map' ? (
              /* ============== 地图与天地图设置 ============== */
              <div className="flex flex-col gap-5">
                <div className="border-b border-line pb-3">
                  <h3 className="text-sm font-semibold text-ink">{t('settings.map.heading')}</h3>
                  <p className="mt-1 text-xs text-ink-3">
                    {t('settings.map.intro')}
                  </p>
                </div>

                <div className="flex flex-col gap-4 max-w-2xl">
                  <Field
                    label={t('settings.map.tokenLabel')}
                    required
                    hint={t('settings.map.tokenHint')}
                  >
                    <div className="flex items-center gap-2">
                      <Input
                        placeholder={t('settings.map.tokenPlaceholder')}
                        value={formData['map.tianditu.token'] ?? ''}
                        onChange={(e) => updateField('map.tianditu.token', e.target.value)}
                        className="flex-1 font-mono"
                      />
                      <Button
                        variant="default"
                        loading={testingMap}
                        onClick={() => void handleTestTianditu()}
                      >
                        {t('settings.map.testButton')}
                      </Button>
                    </div>
                  </Field>

                  <div className="rounded-md bg-canvas p-3 border border-line/60 text-xs leading-relaxed text-ink-2">
                    <p className="font-semibold text-ink mb-1">{t('settings.map.helpTitle')}</p>
                    <p>
                      1. {t('settings.map.helpSite')}
                      <a
                        href="https://www.tianditu.gov.cn"
                        target="_blank"
                        rel="noreferrer"
                        className="text-brand hover:underline ml-1 inline-flex items-center gap-0.5"
                      >
                        tianditu.gov.cn
                        <Icon name="link" size={11} />
                      </a>
                    </p>
                    <p>{t('settings.map.helpApp')}</p>
                    <p>{t('settings.map.helpFallback')}</p>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
                    <Field label={t('settings.map.defaultLocation')}>
                      <Select
                        options={PRESET_LOCATIONS.map((p) => ({ label: p.label, value: p.value }))}
                        value={formData['map.tianditu.defaultLocation'] ?? 'china'}
                        onChange={(v) => updateField('map.tianditu.defaultLocation', v)}
                      />
                    </Field>

                    <Field label={t('settings.map.defaultLayer')}>
                      <Select
                        options={layerOptions}
                        value={formData['map.tianditu.defaultLayer'] ?? 'vec'}
                        onChange={(v) => updateField('map.tianditu.defaultLayer', v)}
                      />
                    </Field>

                    <Field label={t('settings.map.defaultFilter')}>
                      <Select
                        options={filterOptions}
                        value={formData['map.tianditu.defaultFilter'] ?? 'dark-tech'}
                        onChange={(v) => updateField('map.tianditu.defaultFilter', v)}
                      />
                    </Field>
                  </div>
                </div>
              </div>
            ) : activeTab === 'general' ? (
              /* ============== 常规与品牌设置 ============== */
              <div className="flex flex-col gap-5">
                <div className="border-b border-line pb-3">
                  <h3 className="text-sm font-semibold text-ink">{t('settings.general.heading')}</h3>
                  <p className="mt-1 text-xs text-ink-3">{t('settings.general.intro')}</p>
                </div>

                <div className="flex flex-col gap-4 max-w-2xl">
                  <Field label={t('settings.general.titleLabel')} required>
                    <Input
                      placeholder={t('settings.general.titlePlaceholder')}
                      value={formData['general.title'] ?? 'BI 大屏系统'}
                      onChange={(e) => updateField('general.title', e.target.value)}
                    />
                  </Field>

                  <Field label={t('settings.general.copyrightLabel')}>
                    <Input
                      placeholder={t('settings.general.copyrightPlaceholder')}
                      value={formData['general.copyright'] ?? '© 2026 kama. All rights reserved.'}
                      onChange={(e) => updateField('general.copyright', e.target.value)}
                    />
                  </Field>
                </div>
              </div>
            ) : activeTab === 'screen' ? (
              /* ============== 大屏通用偏好 ============== */
              <div className="flex flex-col gap-5">
                <div className="border-b border-line pb-3">
                  <h3 className="text-sm font-semibold text-ink">{t('settings.screen.heading')}</h3>
                  <p className="mt-1 text-xs text-ink-3">{t('settings.screen.intro')}</p>
                </div>

                <div className="flex flex-col gap-4 max-w-2xl">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <Field label={t('settings.screen.defaultWidth')}>
                      <NumberInput
                        min={320}
                        max={7680}
                        value={Number(formData['screen.defaultWidth'] ?? 1920)}
                        onChange={(v) => updateField('screen.defaultWidth', String(v ?? 1920))}
                      />
                    </Field>

                    <Field label={t('settings.screen.defaultHeight')}>
                      <NumberInput
                        min={240}
                        max={4320}
                        value={Number(formData['screen.defaultHeight'] ?? 1080)}
                        onChange={(v) => updateField('screen.defaultHeight', String(v ?? 1080))}
                      />
                    </Field>
                  </div>

                  <Field label={t('settings.screen.defaultBgColor')}>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        aria-label={t('settings.screen.bgColorAriaLabel')}
                        className="h-8 w-12 cursor-pointer rounded border border-line bg-canvas"
                        value={formData['screen.defaultBgColor'] ?? '#0b1a33'}
                        onChange={(e) => updateField('screen.defaultBgColor', e.target.value)}
                      />
                      <Input
                        value={formData['screen.defaultBgColor'] ?? '#0b1a33'}
                        onChange={(e) => updateField('screen.defaultBgColor', e.target.value)}
                        className="w-40 font-mono"
                      />
                    </div>
                  </Field>

                  <Field label={t('settings.screen.defaultFitMode')}>
                    <Select
                      options={fitModeOptions}
                      value={formData['screen.defaultFitMode'] ?? 'scale'}
                      onChange={(v) => updateField('screen.defaultFitMode', v)}
                    />
                  </Field>
                </div>
              </div>
            ) : (
              /* ============== 授权管理 ============== */
              <LicenseTab
                canManageLicense={perm.has(PERM.PLATFORM_UPDATE)}
                licenseStatus={licenseStatus}
                loading={licenseLoading}
                fingerprint={fingerprint}
                pubKey={pubKey}
                pubKeyFP={pubKeyFP}
                pubKeyExists={pubKeyExists}
                importText={importText}
                importing={importing}
                onImportTextChange={setImportText}
                onImport={handleImport}
                onRefresh={loadLicense}
                onCopy={copyToClipboard}
                onOpenPubKey={() => { setPubKeyInput(''); setPubKeyModal(true); }}
                pubKeyModal={pubKeyModal}
                pubKeyInput={pubKeyInput}
                updatingPubKey={updatingPubKey}
                onPubKeyInputChange={setPubKeyInput}
                onUpdatePubKey={handleUpdatePubKey}
                onClosePubKey={() => setPubKeyModal(false)}
              />
            )}
          </SplitBody>
        </SplitPane>
      </SplitPage>
    </PageContainer>
  );
}

/* ==================== 授权管理 Tab ==================== */

function LicenseTab({
  canManageLicense,
  licenseStatus,
  loading,
  fingerprint,
  pubKey,
  pubKeyFP,
  pubKeyExists,
  importText,
  importing,
  onImportTextChange,
  onImport,
  onRefresh,
  onCopy,
  onOpenPubKey,
  pubKeyModal,
  pubKeyInput,
  updatingPubKey,
  onPubKeyInputChange,
  onUpdatePubKey,
  onClosePubKey,
}: {
  canManageLicense: boolean;
  licenseStatus: LicenseStatus | null;
  loading: boolean;
  fingerprint: string;
  pubKey: string;
  pubKeyFP: string;
  pubKeyExists: boolean;
  importText: string;
  importing: boolean;
  onImportTextChange: (v: string) => void;
  onImport: () => void;
  onRefresh: () => void;
  onCopy: (text: string, label?: string) => void;
  onOpenPubKey: () => void;
  pubKeyModal: boolean;
  pubKeyInput: string;
  updatingPubKey: boolean;
  onPubKeyInputChange: (v: string) => void;
  onUpdatePubKey: () => void;
  onClosePubKey: () => void;
}) {
  const { t } = useTranslation('system');

  if (loading) {
    return (
      <div className="flex h-48 items-center justify-center text-xs text-ink-3">{t('settings.license.loading')}</div>
    );
  }

  const editionTag = (edition?: string): ReactNode => {
    switch (edition) {
      case 'free': return <Tag tone="neutral" size="sm">{t('settings.license.edition.free')}</Tag>;
      case 'professional': return <Tag tone="brand" size="sm">{t('settings.license.edition.professional')}</Tag>;
      case 'enterprise': return <Tag tone="success" size="sm">{t('settings.license.edition.enterprise')}</Tag>;
      default: return <Tag tone="neutral" size="sm">{t('settings.license.edition.none')}</Tag>;
    }
  };

  const valid = licenseStatus?.valid ?? false;
  const expired = licenseStatus?.expired ?? false;
  const edition = licenseStatus?.edition ?? '';
  const quotas = licenseStatus?.quotas ?? {};
  const features = licenseStatus?.features ?? [];
  const preset = EDITION_PRESETS[edition] ?? {};
  const quotaLabels: Record<string, string> = {
    screen: t('settings.license.quotas.screen'),
    template: t('settings.license.quotas.template'),
    composite: t('settings.license.quotas.composite'),
    datasource: t('settings.license.quotas.datasource'),
    dataset: t('settings.license.quotas.dataset'),
    member: t('settings.license.quotas.member'),
    announcement: t('settings.license.quotas.announcement'),
    assetStorageMB: t('settings.license.quotas.assetStorageMB'),
    widgetsPerScreen: t('settings.license.quotas.widgetsPerScreen'),
    minRefreshSec: t('settings.license.quotas.minRefreshSec'),
  };
  const featureLabels: Record<string, string> = {
    script_engine: t('settings.license.features.script_engine'),
    http_datasource: t('settings.license.features.http_datasource'),
    screen_export: t('settings.license.features.screen_export'),
    screen_import: t('settings.license.features.screen_import'),
    watermark_free: t('settings.license.features.watermark_free'),
    custom_branding: t('settings.license.features.custom_branding'),
    open_api: t('settings.license.features.open_api'),
  };
  const quotaKeys = Object.keys(quotaLabels);

  return (
    <div className="flex flex-col gap-5">
      {/* 标题 */}
      <div className="flex items-center justify-between border-b border-line pb-3">
        <div>
          <h3 className="text-sm font-semibold text-ink">{t('settings.license.heading')}</h3>
          <p className="mt-1 text-xs text-ink-3">
            {t('settings.license.intro')}
          </p>
        </div>
        <Button variant="ghost" size="sm" icon="refresh" onClick={onRefresh}>
          {t('actions.refresh', { ns: 'common' })}
        </Button>
      </div>

      {/* 授权状态卡片 */}
      <div className={`rounded-lg border p-4 ${valid ? 'border-success-border bg-success-bg/20' : expired ? 'border-danger-border bg-danger-bg/20' : 'border-warning-border bg-warning-bg/20'}`}>
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Icon
              name={valid ? 'success' : expired ? 'error' : 'warning'}
              size={22}
              className={valid ? 'text-success' : expired ? 'text-danger' : 'text-warning'}
            />
            <div>
              <div className="flex items-center gap-2">
                <span className="text-14 font-semibold text-ink">
                  {licenseStatus?.editionName ?? t('settings.license.inactive')}
                </span>
                {editionTag(edition)}
              </div>
              <p className="mt-0.5 text-xs text-ink-3">{licenseStatus?.message ?? t('settings.license.noLicenseFile')}</p>
            </div>
          </div>
          {valid && licenseStatus?.licenseId ? (
            <div className="hidden text-right sm:block">
              <p className="text-xs text-ink-3">{t('settings.license.licenseId')}</p>
              <p className="mono text-xs text-ink-2">{licenseStatus.licenseId}</p>
            </div>
          ) : null}
        </div>
        {valid && licenseStatus?.expiresAt ? (
          <div className="mt-3 flex items-center gap-2 text-xs text-ink-3">
            <span>{t('settings.license.expiresAt', { time: new Date(licenseStatus.expiresAt).toLocaleString('zh-CN') })}</span>
            {expired ? <Tag tone="danger" size="sm">{t('settings.license.expired')}</Tag> : null}
            {licenseStatus?.gracePeriod ? (
              <Tag tone="warning" size="sm">
                {t('settings.license.gracePeriod', { days: licenseStatus.graceRemainingDays ?? 0 })}
              </Tag>
            ) : null}
          </div>
        ) : valid && !licenseStatus?.expiresAt ? (
          <div className="mt-3 flex items-center gap-2 text-xs text-ink-3">
            <Tag tone="success" size="sm">{t('settings.license.permanent')}</Tag>
          </div>
        ) : null}
        {licenseStatus?.expiryWarning && !licenseStatus?.gracePeriod ? (
          <div className="mt-3 flex items-center gap-2 text-xs text-warning">
            <span>{licenseStatus.expiryWarning}</span>
          </div>
        ) : null}
      </div>

      {/* 授权对象 + 签发时间 */}
      {valid && licenseStatus?.licensee ? (
        <div className="flex flex-wrap gap-4 text-xs text-ink-3">
          <span>{t('settings.license.licensee', { name: licenseStatus.licensee })}</span>
          {licenseStatus.issuedAt ? (
            <span>{t('settings.license.issuedAt', { time: new Date(licenseStatus.issuedAt).toLocaleString('zh-CN') })}</span>
          ) : null}
        </div>
      ) : null}

      {/* 配额展示 */}
      {valid && Object.keys(quotas).length > 0 ? (
        <div>
          <h4 className="mb-2 text-13 font-medium text-ink">{t('settings.license.quotaHeading')}</h4>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-5">
            {quotaKeys.map((key) => {
              const val = quotas[key];
              const presetVal = preset[key];
              if (val === undefined) return null;
              const effective = val === -1 ? '∞' : String(val);
              const presetStr = presetVal === -1 ? '∞' : String(presetVal ?? '-');
              const isDifferent = val !== presetVal && presetVal !== undefined;
              return (
                <div key={key} className={`rounded border px-2.5 py-2 text-xs ${isDifferent ? 'border-brand/30 bg-brand/5' : 'border-line'}`}>
                  <p className="text-ink-3">{quotaLabels[key]}</p>
                  <p className="mt-0.5 font-semibold text-ink">
                    {effective}
                    {isDifferent ? (
                      <span className="ml-1 text-ink-3 font-normal">{t('settings.license.preset', { value: presetStr })}</span>
                    ) : null}
                  </p>
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      {/* 功能清单 */}
      {valid && features.length > 0 ? (
        <div>
          <h4 className="mb-2 text-13 font-medium text-ink">{t('settings.license.featuresHeading')}</h4>
          <div className="flex flex-wrap gap-2">
            {features.map((f) => (
              <span key={f} className="inline-flex items-center gap-1 rounded-full bg-success-bg/30 px-2.5 py-1 text-xs text-success">
                <Icon name="check" size={12} />
                {featureLabels[f] ?? f}
              </span>
            ))}
          </div>
        </div>
      ) : null}

      {/* 导入授权 */}
      <div>
        <h4 className="mb-2 text-13 font-medium text-ink">{t('settings.license.importHeading')}</h4>
        <p className="mb-2 text-xs text-ink-3">
          {t('settings.license.importIntro')}
        </p>
        <textarea
          disabled={!canManageLicense}
          className="mono min-h-[80px] w-full rounded border border-line bg-canvas px-3 py-2 text-xs leading-relaxed text-ink outline-none transition-colors focus:border-brand"
          placeholder={t('settings.license.importPlaceholder')}
          value={importText}
          onChange={(e) => onImportTextChange(e.target.value)}
          rows={3}
        />
        <div className="mt-2 flex items-center gap-2">
          {canManageLicense ? (
          <Button variant="primary" icon="upload" loading={importing} onClick={onImport}>
            {t('settings.license.importButton')}
          </Button>
          ) : null}
          {valid && licenseStatus?.token ? (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => onCopy(licenseStatus.token!, t('settings.license.licenseCopied'))}
            >
              {t('settings.license.copyLicense')}
            </Button>
          ) : null}
        </div>
      </div>

      {/* 机器指纹 */}
      <div>
        <h4 className="mb-2 text-13 font-medium text-ink">{t('settings.license.fingerprintHeading')}</h4>
        <p className="mb-2 text-xs text-ink-3">
          {t('settings.license.fingerprintIntro')}
        </p>
        {licenseStatus?.fingerprintWarning ? (
          <div className="mb-2 flex items-start gap-2 rounded border border-warning-border bg-warning-bg/20 px-3 py-2 text-xs text-ink-2">
            <Icon name="warning" size={14} className="mt-0.5 shrink-0 text-warning" />
            <span>{licenseStatus.fingerprintWarning}</span>
          </div>
        ) : null}
        <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-ink-3">
          {licenseStatus?.fingerprintMode ? (
            <Tag tone={licenseStatus.fingerprintMode === 'enforce' ? 'danger' : 'warning'} size="sm">
              {licenseStatus.fingerprintMode === 'enforce'
                ? t('settings.license.fingerprintModeEnforce')
                : t('settings.license.fingerprintModeGrace')}
            </Tag>
          ) : null}
          {licenseStatus?.fingerprintMatched ? (
            <Tag tone="success" size="sm">{t('settings.license.fingerprintMatched')}</Tag>
          ) : null}
          {licenseStatus?.licenseFingerprints?.length ? (
            <span className="mono break-all">
              {t('settings.license.fingerprintBound', { list: licenseStatus.licenseFingerprints.join(', ') })}
            </span>
          ) : null}
        </div>
        <div className="flex items-center gap-2">
          <code className="flex-1 rounded border border-line bg-sunken px-3 py-2 text-xs font-mono break-all">
            {fingerprint || t('settings.license.loadingShort')}
          </code>
          {fingerprint ? (
            <Button variant="ghost" size="sm" icon="copy" onClick={() => onCopy(fingerprint, t('settings.license.fingerprintCopied'))}>
              {t('actions.copy', { ns: 'common' })}
            </Button>
          ) : null}
        </div>
      </div>

      {/* 公钥信息 */}
      <div>
        <h4 className="mb-2 text-13 font-medium text-ink">{t('settings.license.pubKeyHeading')}</h4>
        <p className="mb-2 text-xs text-ink-3">
          {t('settings.license.pubKeyIntro')}
        </p>
        <div className="flex flex-col gap-2 rounded border border-line bg-sunken px-3 py-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs text-ink-3">
              {t('settings.license.statusLabel')}
              {pubKeyExists ? (
                <Tag tone="success" size="sm">{t('settings.license.pubKeyConfigured')}</Tag>
              ) : (
                <Tag tone="warning" size="sm">{t('settings.license.pubKeyMissing')}</Tag>
              )}
            </span>
            {canManageLicense ? (
            <Button variant="ghost" size="sm" onClick={onOpenPubKey}>
              {t('settings.license.updatePubKey')}
            </Button>
            ) : null}
          </div>
          {pubKeyFP ? (
            <div className="flex items-center gap-2 text-xs">
              <span className="text-ink-3">{t('settings.license.sha256Label')}</span>
              <code className="rounded bg-canvas px-1.5 py-0.5 font-mono">{pubKeyFP}</code>
            </div>
          ) : null}
          {pubKey ? (
            <div className="flex items-center gap-2">
              <pre className="max-h-12 flex-1 overflow-y-auto whitespace-pre-wrap break-all text-xs text-ink-2">
                {pubKey}
              </pre>
              <Button variant="ghost" size="sm" icon="copy" onClick={() => onCopy(pubKey, t('settings.license.pubKeyCopied'))} />
            </div>
          ) : null}
        </div>
      </div>

      {/* 更新公钥弹窗 */}
      <Modal
        open={pubKeyModal}
        width="md"
        onClose={onClosePubKey}
        title={t('settings.license.pubKeyModalTitle')}
        footer={
          <div className="flex items-center gap-2">
            <Button variant="default" onClick={onClosePubKey}>{t('actions.cancel', { ns: 'common' })}</Button>
            <Button variant="primary" loading={updatingPubKey} onClick={onUpdatePubKey}>
              {t('actions.save', { ns: 'common' })}
            </Button>
          </div>
        }
      >
        <div className="flex flex-col gap-3">
          <p className="text-13 text-ink-2">
            {t('settings.license.pubKeyModalBody')}
          </p>
          <Field name="pubKey" label={t('settings.license.pubKeyFieldLabel')}>
            <Input
              name="pubKey"
              className="mono"
              placeholder={t('settings.license.pubKeyFieldPlaceholder')}
              value={pubKeyInput}
              onChange={(e) => onPubKeyInputChange(e.target.value)}
            />
          </Field>
        </div>
      </Modal>
    </div>
  );
}
