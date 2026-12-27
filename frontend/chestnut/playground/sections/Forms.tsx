import { useState } from 'react';
import {
  Button,
  Checkbox,
  ColorInput,
  ComboInput,
  DatePicker,
  Field,
  IconPicker,
  Input,
  MultiSelect,
  NumberInput,
  Radio,
  Segmented,
  Select,
  Slider,
  Switch,
  Textarea,
} from 'chestnut';
import { Demo, Row } from './shared';
export function Forms() {
  const [name, setName] = useState('季度经营分析');
  const [desc, setDesc] = useState('');
  const [refresh, setRefresh] = useState<number | null>(30);
  const [kind, setKind] = useState('screen');
  const [level, setLevel] = useState<number | ''>(2);
  const [region, setRegion] = useState('');
  const [selectedRoles, setSelectedRoles] = useState<string[]>(['admin', 'editor']);
  const [chartType, setChartType] = useState('bar');
  const [dateRange, setDateRange] = useState('7d');
  const [publishDate, setPublishDate] = useState('2026-09-06');
  const [statRange, setStatRange] = useState<[string, string]>(['2026-09-01', '2026-09-07']);
  const [publishAt, setPublishAt] = useState('2026-09-06 09:30');
  const [menuIcon, setMenuIcon] = useState('dashboard');
  const [opacity, setOpacity] = useState(80);
  const [compact, setCompact] = useState(false);
  const [engine, setEngine] = useState('mysql');
  const [tags, setTags] = useState('销售,财务');
  const [enabled, setEnabled] = useState(true);
  const [agree, setAgree] = useState(false);
  const [agree2, setAgree2] = useState(true);
  const [color, setColor] = useState('#1a6ce0');
  const [nameError, setNameError] = useState('名称不能为空');

  return (
    <div className="space-y-6">
      <Demo title="Field + Input / Textarea · 标签、必填、提示与错误态">
        <div className="max-w-xl space-y-4">
          <Field name="name" label="名称" required error={nameError} hint="双击名称可重命名">
            <Input
              id="name"
              value={name}
              placeholder="请输入名称"
              onChange={(e) => {
                setName(e.target.value);
                setNameError(e.target.value.trim() ? '' : '名称不能为空');
              }}
            />
          </Field>
          <Field name="desc" label="描述" hint="留空表示不修改">
            <Textarea id="desc" value={desc} rows={3} placeholder="一句话说明用途" onChange={(e) => setDesc(e.target.value)} />
          </Field>
          <Row>
            <Button variant="primary">保存</Button>
            <Button>取消</Button>
          </Row>
        </div>
      </Demo>

      <Demo title="NumberInput / Select / ComboInput · 尺寸三档">
        <div className="max-w-xl space-y-4">
          <Field name="refresh" label="刷新间隔" hint="单位：秒">
            <NumberInput id="refresh" value={refresh} min={5} max={600} step={5} unit="秒" nullable onChange={setRefresh} />
          </Field>
          <Field name="kind" label="资产类型">
            <Select
              id="kind"
              value={kind}
              onChange={setKind}
              clearable
              options={[
                { value: 'screen', label: '大屏' },
                { value: 'dataset', label: '数据集' },
                { value: 'composite', label: '组合页' },
              ]}
            />
          </Field>
          <Field name="level" label="数值选项（自绘下拉回传原始 number）" hint="↑↓ 循环移动，Enter 选择，Esc 关闭">
            <Select
              id="level"
              value={level}
              onChange={setLevel}
              clearable
              options={[
                { value: 1, label: '一级' },
                { value: 2, label: '二级', disabled: true },
                { value: 3, label: '三级' },
              ]}
            />
          </Field>
          <Field name="region" label="分组选项（optLabel）">
            <Select
              id="region"
              value={region}
              onChange={setRegion}
              placeholder="请选择"
              options={[
                { value: 'north', label: '华北', optLabel: '国内' },
                { value: 'east', label: '华东', optLabel: '国内' },
                { value: 'south', label: '华南', optLabel: '国内' },
                { value: 'apac', label: '亚太', optLabel: '海外' },
                { value: 'emea', label: '欧洲中东', optLabel: '海外' },
              ]}
            />
          </Field>
          <Field name="tags" label="标签（ComboInput 快捷候选）">
            <ComboInput
              value={tags}
              onChange={setTags}
              clearable
              options={[
                { value: '销售', label: '销售' },
                { value: '财务', label: '财务' },
                { value: '运营', label: '运营' },
              ]}
            />
          </Field>
          <Field name="roles" label="权限分配（MultiSelect 多选 + 标签折叠）" hint="支持单项快捷删除、一键全选清空与下拉内搜索">
            <MultiSelect
              value={selectedRoles}
              onChange={setSelectedRoles}
              placeholder="请分配角色"
              maxTagCount={3}
              options={[
                { value: 'admin', label: '超级管理员' },
                { value: 'editor', label: '大屏设计者' },
                { value: 'analyst', label: '数据分析师' },
                { value: 'viewer', label: '只读访客' },
                { value: 'auditor', label: '安全审计员' },
              ]}
            />
          </Field>
        </div>
      </Demo>

      <Demo title="Segmented · 分段控制器（紧凑视图 / 图表类型切换）">
        <div className="space-y-3">
          <Row>
            <span className="text-13 text-ink-3">图表类型：</span>
            <Segmented
              value={chartType}
              onChange={setChartType}
              options={[
                { value: 'bar', label: '柱状图', icon: 'bar' },
                { value: 'line', label: '折线图', icon: 'line' },
                { value: 'pie', label: '饼图', icon: 'pie' },
                { value: 'table', label: '明细表', icon: 'table' },
              ]}
            />
            <span className="font-mono text-13 text-ink-2">选中: {chartType}</span>
          </Row>
          <Row>
            <span className="text-13 text-ink-3">时间跨度（小尺寸）：</span>
            <Segmented
              size="sm"
              value={dateRange}
              onChange={setDateRange}
              options={[
                { value: 'today', label: '今日' },
                { value: '7d', label: '近7天' },
                { value: '30d', label: '近30天' },
                { value: 'custom', label: '自定义', disabled: true },
              ]}
            />
          </Row>
        </div>
      </Demo>

      <Demo title="Switch / Checkbox / Radio">
        <Row className="mb-4">
          <Switch checked={enabled} onChange={setEnabled} label={enabled ? '启用' : '停用'} />
          <Switch checked={compact} onChange={setCompact} size="sm" label={compact ? '紧凑模式开' : '紧凑模式关'} />
          <Switch checked={false} onChange={() => {}} disabled label="禁用项" />
        </Row>
        <Row className="mb-4">
          <Checkbox checked={agree} onChange={setAgree} label="同时删除关联数据集" />
          <Checkbox checked={agree2} onChange={setAgree2} label="默认勾选" />
          <Checkbox checked={false} onChange={() => {}} disabled label="禁用项" />
          <Checkbox checked={false} onChange={() => {}} indeterminate label="半选态" />
        </Row>
        <Radio
          name="engine"
          value={engine}
          onChange={setEngine}
          direction="row"
          options={[
            { value: 'mysql', label: 'MySQL' },
            { value: 'postgres', label: 'PostgreSQL' },
            { value: 'sqlserver', label: 'SQL Server' },
            { value: 'clickhouse', label: 'ClickHouse' },
          ]}
        />
      </Demo>

      <Demo title="ColorInput · 取色器（Hex / HSV / 透明度）">
        <Row>
          <div className="w-72">
            <ColorInput value={color} onChange={setColor} />
          </div>
          <span className="font-mono text-13 text-ink-2">{color}</span>
        </Row>
      </Demo>

      <Demo title="DatePicker · 日期与范围选择（快捷预设 / 零外部库）">
        <div className="max-w-xl space-y-4">
          <Field name="publishDate" label="发布日期（单选）">
            <DatePicker name="publishDate" value={publishDate} onChange={setPublishDate} />
          </Field>
          <Field name="publishAt" label="发布时间（日期 + 时分，showTime）" hint="面板底部为「时 / 分」两列，点日期后不自动收起">
            <DatePicker name="publishAt" showTime value={publishAt} onChange={setPublishAt} />
          </Field>
          <Field name="statRange" label="统计周期（日期范围选择）" hint="支持今日/近7天/近30天/本月等快捷预设">
            <DatePicker name="statRange" range rangeValue={statRange} onRangeChange={setStatRange} />
          </Field>
        </div>
      </Demo>

      <Demo title="IconPicker · 图标选择器（搜索 + 网格 / 值即图标标识名）">
        <div className="max-w-xl space-y-4">
          <Field
            name="menuIcon"
            label="菜单图标"
            hint="值就是后端 icon 字段要存的标识名；96 个内置图标可搜索，鼠标划过网格看名字"
          >
            <IconPicker name="menuIcon" value={menuIcon} onChange={setMenuIcon} />
          </Field>
        </div>
        <Row className="mt-3">
          <span className="text-13 text-ink-3">当前值：</span>
          <span className="font-mono text-13 text-ink-2">{menuIcon || '（空）'}</span>
        </Row>
      </Demo>

      <Demo title="Slider · 滑动输入条（PointerCapture 丝滑拖拽 / 刻度点 / 联动）">
        <div className="max-w-xl space-y-4">
          <div>
            <span className="text-13 font-medium text-ink-2 block mb-2">组件透明度（带输入框联动）：</span>
            <Slider
              value={opacity}
              onChange={setOpacity}
              min={0}
              max={100}
              step={5}
              unit="%"
              showInput
              marks={{ 0: '0%', 50: '50%', 100: '100%' }}
            />
          </div>
        </div>
      </Demo>
    </div>
  );
}
