/**
 * 系统设置与动态特性开关页面
 *
 * 遵循 DOC-05 UED 仪器感高信息密度规范：
 * - 消除卡片嵌套卡片（Card-in-Card），直接在 PageContainer 内部分区排布；
 * - 统一使用 Field 组件规范表单输入、提示与校验；
 * - 顶部 Tab 清爽分栏，主操作（保存）只置于页头 actions 一处，页脚仅作说明栏，避免同一动作重复出现。
 */
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Button, Field, Icon, Input, PageContainer, Switch, Textarea, toast } from 'chestnut';
import { getSetting, updateSetting } from '@/api/admin';
import { useFeatureStore } from '@/core/feature';
import { usePermission } from '@/hooks/usePermission';
import { PERM } from '@/types/permission';
import { cn } from '@/utils/cn';

type SettingTab = 'all' | 'feature' | 'security' | 'ui' | 'general';

interface SettingsForm {
  siteName: string;
  baseUrl: string;
  description: string;
  contact: string;
  docUrl: string;
  features: {
    'feature.audit_enabled': boolean;
    'feature.allow_self_password': boolean;
    'feature.strict_password_policy': boolean;
    'feature.enable_tabs': boolean;
  };
}

const TABS: Array<{ key: SettingTab; label: string; icon?: string }> = [
  { key: 'all', label: '全部设置' },
  { key: 'feature', label: '功能开关', icon: 'dashboard' },
  { key: 'security', label: '安全策略', icon: 'shield' },
  { key: 'ui', label: '界面显示', icon: 'grid' },
  { key: 'general', label: '基础信息', icon: 'settings' },
];

export function SettingPage(): ReactNode {
  const { has } = usePermission();
  const canEdit = has(PERM.SYSTEM_SETTING_UPDATE);

  const [activeTab, setActiveTab] = useState<SettingTab>('all');
  const [form, setForm] = useState<SettingsForm>({
    siteName: '',
    baseUrl: '',
    description: '',
    contact: '',
    docUrl: '',
    features: {
      'feature.audit_enabled': true,
      'feature.allow_self_password': true,
      'feature.strict_password_policy': false,
      'feature.enable_tabs': true,
    },
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    getSetting()
      .then((data) => {
        const featMap: Record<string, string> = data.map || {};
        if (data.list) {
          data.list.forEach((item) => {
            featMap[item.key] = item.value;
          });
        }
        setForm({
          siteName: data.siteName || featMap['site.name'] || '',
          baseUrl: data.baseUrl || featMap['site.base_url'] || '',
          description: data.description || featMap['site.description'] || '',
          contact: data.contact || featMap['site.contact'] || '',
          docUrl: data.docUrl || featMap['site.doc_url'] || '',
          features: {
            'feature.audit_enabled': featMap['feature.audit_enabled'] !== 'false',
            'feature.allow_self_password': featMap['feature.allow_self_password'] !== 'false',
            'feature.strict_password_policy': featMap['feature.strict_password_policy'] === 'true',
            'feature.enable_tabs': featMap['feature.enable_tabs'] !== 'false',
          },
        });
      })
      .catch((err: Error) => {
        toast.error(err.message || '加载配置失败');
      })
      .finally(() => {
        setLoading(false);
      });
  }, []);

  const patchBasic = (key: keyof Omit<SettingsForm, 'features'>, val: string): void => {
    setForm((prev) => ({ ...prev, [key]: val }));
  };

  const patchFeature = (key: keyof SettingsForm['features'], val: boolean): void => {
    setForm((prev) => ({
      ...prev,
      features: { ...prev.features, [key]: val },
    }));
  };

  const submit = async (e?: FormEvent): Promise<void> => {
    if (e) e.preventDefault();
    if (!canEdit) return;
    setSaving(true);
    try {
      await updateSetting({
        siteName: form.siteName,
        baseUrl: form.baseUrl,
        description: form.description,
        contact: form.contact,
        docUrl: form.docUrl,
        settings: {
          'site.name': form.siteName,
          'site.base_url': form.baseUrl,
          'site.description': form.description,
          'site.contact': form.contact,
          'site.doc_url': form.docUrl,
          'feature.audit_enabled': form.features['feature.audit_enabled'] ? 'true' : 'false',
          'feature.allow_self_password': form.features['feature.allow_self_password'] ? 'true' : 'false',
          'feature.strict_password_policy': form.features['feature.strict_password_policy'] ? 'true' : 'false',
          'feature.enable_tabs': form.features['feature.enable_tabs'] ? 'true' : 'false',
        },
      });
      toast.success('配置已保存并全站生效');
      void useFeatureStore.getState().fetchFeatures();
    } catch (err: unknown) {
      toast.error((err as Error).message || '保存失败');
    } finally {
      setSaving(false);
    }
  };

  const showFeatures = activeTab === 'all' || activeTab === 'feature';
  const showSecurity = activeTab === 'all' || activeTab === 'security';
  const showUI = activeTab === 'all' || activeTab === 'ui';
  const showGeneral = activeTab === 'all' || activeTab === 'general';

  return (
    <PageContainer
      title="系统设置"
      description="配置系统的全局动态参数、功能特性开关、安全策略与基础信息"
      icon="settings"
      padded={false}
      scrollable={false}
      actions={
        canEdit ? (
          <Button variant="primary" icon="save" loading={saving} onClick={() => void submit()}>
            保存全部设置
          </Button>
        ) : null
      }
      footer={
        canEdit ? (
          // 保存动作只保留页头 actions 一处（页头常驻可见，长表单滚动时也够得着），页脚仅留说明
          <span className="text-12 text-ink-3">提示：动态参数与功能开关修改后即刻生效，系统无需重启。</span>
        ) : null
      }
      bodyClassName="p-0"
    >
      <div className="flex h-full min-h-0 flex-col">
        {/* 顶部轻量分类切换条 */}
        <div className="flex shrink-0 items-center gap-1 border-b border-line px-5 py-2.5 bg-surface">
          {TABS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-13 font-medium transition-colors duration-150',
                activeTab === tab.key
                  ? 'bg-hover text-ink shadow-sm'
                  : 'text-ink-3 hover:bg-hover hover:text-ink',
              )}
            >
              {tab.icon ? <Icon name={tab.icon} size={14} /> : null}
              <span>{tab.label}</span>
            </button>
          ))}
        </div>

        {/* 主内容表单区域 */}
        <form
          className="flex-1 min-h-0 overflow-y-auto px-6 py-5 flex flex-col gap-8 max-w-4xl"
          onSubmit={(e) => void submit(e)}
        >
          {/* 功能开关分类 */}
          {showFeatures && (
            <section className="flex flex-col">
              <div className="flex items-center gap-2 border-b border-line pb-2.5">
                <Icon name="dashboard" size={16} className="text-brand" />
                <h3 className="text-14 font-semibold text-ink">功能开关（Feature Flags）</h3>
              </div>
              <div className="divide-y divide-line">
                <div className="flex items-center justify-between gap-6 py-3.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-13 font-medium text-ink">操作审计开关</span>
                      <code className="rounded bg-hover px-1.5 py-0.5 text-11 text-ink-3">
                        feature.audit_enabled
                      </code>
                    </div>
                    <p className="mt-1 text-12 text-ink-3">
                      控制写操作是否落审计库。开启时用户所有增删改动作落库留痕；关闭后自动放行跳过写入。
                    </p>
                  </div>
                  <Switch
                    checked={form.features['feature.audit_enabled']}
                    disabled={loading || !canEdit}
                    onChange={(checked) => patchFeature('feature.audit_enabled', checked)}
                    label={form.features['feature.audit_enabled'] ? '已开启' : '已关闭'}
                  />
                </div>
              </div>
            </section>
          )}

          {/* 安全策略分类 */}
          {showSecurity && (
            <section className="flex flex-col">
              <div className="flex items-center gap-2 border-b border-line pb-2.5">
                <Icon name="shield" size={16} className="text-brand" />
                <h3 className="text-14 font-semibold text-ink">安全策略（Security Policy）</h3>
              </div>
              <div className="divide-y divide-line">
                <div className="flex items-center justify-between gap-6 py-3.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-13 font-medium text-ink">允许用户自助修改密码</span>
                      <code className="rounded bg-hover px-1.5 py-0.5 text-11 text-ink-3">
                        feature.allow_self_password
                      </code>
                    </div>
                    <p className="mt-1 text-12 text-ink-3">
                      控制普通用户是否可在顶栏菜单中修改本人密码。关闭后入口自动隐藏且后端接口拦截。
                    </p>
                  </div>
                  <Switch
                    checked={form.features['feature.allow_self_password']}
                    disabled={loading || !canEdit}
                    onChange={(checked) => patchFeature('feature.allow_self_password', checked)}
                    label={form.features['feature.allow_self_password'] ? '允许' : '禁用'}
                  />
                </div>

                <div className="flex items-center justify-between gap-6 py-3.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-13 font-medium text-ink">严格密码强度策略</span>
                      <code className="rounded bg-hover px-1.5 py-0.5 text-11 text-ink-3">
                        feature.strict_password_policy
                      </code>
                    </div>
                    <p className="mt-1 text-12 text-ink-3">
                      控制用户设置与修改密码时，是否强制要求同时包含大写字母、小写字母、数字及特殊字符。
                    </p>
                  </div>
                  <Switch
                    checked={form.features['feature.strict_password_policy']}
                    disabled={loading || !canEdit}
                    onChange={(checked) => patchFeature('feature.strict_password_policy', checked)}
                    label={form.features['feature.strict_password_policy'] ? '强策略' : '标准'}
                  />
                </div>
              </div>
            </section>
          )}

          {/* 界面显示分类 */}
          {showUI && (
            <section className="flex flex-col">
              <div className="flex items-center gap-2 border-b border-line pb-2.5">
                <Icon name="grid" size={16} className="text-brand" />
                <h3 className="text-14 font-semibold text-ink">界面显示（UI & Display）</h3>
              </div>
              <div className="divide-y divide-line">
                <div className="flex items-center justify-between gap-6 py-3.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-13 font-medium text-ink">默认开启多标签页（PageTabs）</span>
                      <code className="rounded bg-hover px-1.5 py-0.5 text-11 text-ink-3">
                        feature.enable_tabs
                      </code>
                    </div>
                    <p className="mt-1 text-12 text-ink-3">
                      控制系统是否默认显示顶部多标签栏。关闭后全屏布局将自动收起标签栏，专注单页面展示。
                    </p>
                  </div>
                  <Switch
                    checked={form.features['feature.enable_tabs']}
                    disabled={loading || !canEdit}
                    onChange={(checked) => patchFeature('feature.enable_tabs', checked)}
                    label={form.features['feature.enable_tabs'] ? '开启' : '隐藏'}
                  />
                </div>
              </div>
            </section>
          )}

          {/* 基础配置分类 */}
          {showGeneral && (
            <section className="flex flex-col">
              <div className="flex items-center gap-2 border-b border-line pb-2.5">
                <Icon name="settings" size={16} className="text-brand" />
                <h3 className="text-14 font-semibold text-ink">基础信息（General Settings）</h3>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-4 pt-3.5">
                <Field name="siteName" label="站点名称" required hint="展示在工作台、登录页与浏览器标题栏">
                  <Input
                    name="siteName"
                    value={form.siteName}
                    disabled={loading || !canEdit}
                    placeholder="请输入站点名称"
                    onChange={(e) => patchBasic('siteName', e.target.value)}
                  />
                </Field>

                <Field
                  name="baseUrl"
                  label="对外服务基准地址"
                  hint="外部客户端访问此服务的标准 URL（如 http://127.0.0.1:7810）"
                >
                  <Input
                    name="baseUrl"
                    value={form.baseUrl}
                    disabled={loading || !canEdit}
                    placeholder="http://127.0.0.1:7810"
                    onChange={(e) => patchBasic('baseUrl', e.target.value)}
                  />
                </Field>

                <Field name="contact" label="维护联系方式" hint="系统异常时的支持邮箱或群组">
                  <Input
                    name="contact"
                    value={form.contact}
                    disabled={loading || !canEdit}
                    placeholder="admin@example.com"
                    onChange={(e) => patchBasic('contact', e.target.value)}
                  />
                </Field>

                <Field name="docUrl" label="接入文档地址" hint="帮助中心或 API 接口文档外部链接">
                  <Input
                    name="docUrl"
                    value={form.docUrl}
                    disabled={loading || !canEdit}
                    placeholder="https://docs.example.com"
                    onChange={(e) => patchBasic('docUrl', e.target.value)}
                  />
                </Field>

                <div className="md:col-span-2">
                  <Field name="description" label="系统描述" hint="用于工作台或概览展示">
                    <Textarea
                      name="description"
                      rows={3}
                      value={form.description}
                      disabled={loading || !canEdit}
                      placeholder="请输入系统简要描述"
                      onChange={(e) => patchBasic('description', e.target.value)}
                    />
                  </Field>
                </div>
              </div>
            </section>
          )}
        </form>
      </div>
    </PageContainer>
  );
}

export default SettingPage;
