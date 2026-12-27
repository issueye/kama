import { describe, it, expect } from 'vitest';
import { normalizeTextOption, textDef } from './text';
import { normalizeStatOption, statDef } from './stat';
import { timeDef } from './time';
import { parseChartExtras } from './chartBase';
import { radarDef } from './radar';
import { rankingDef } from './ranking';
import { tableDef } from './table';
import { imageDef } from './image';
import { iframeDef } from './iframe';

describe('组件高级属性与深度配置 (M20)', () => {
  it('text 组件支持渐变、霓虹发光、跑马灯与修饰标规整', () => {
    expect(textDef.type).toBe('text');
    const opt = normalizeTextOption({
      gradient: true,
      gradientStart: '#ff0000',
      glow: true,
      glowRadius: 15,
      marquee: true,
      prefixMark: 'bar',
    });
    expect(opt.gradient).toBe(true);
    expect(opt.gradientStart).toBe('#ff0000');
    expect(opt.glow).toBe(true);
    expect(opt.glowRadius).toBe(15);
    expect(opt.marquee).toBe(true);
    expect(opt.prefixMark).toBe('bar');
  });

  it('stat 组件支持千分位、字体形态与阈值变色配置', () => {
    expect(statDef.type).toBe('stat');
    const opt = normalizeStatOption({
      useGrouping: true,
      decimals: 2,
      fontStyle: 'heavy',
      enableThreshold: true,
      thresholdMax: 5000,
    });
    expect(opt.useGrouping).toBe(true);
    expect(opt.decimals).toBe(2);
    expect(opt.fontStyle).toBe('heavy');
    expect(opt.enableThreshold).toBe(true);
    expect(opt.thresholdMax).toBe(5000);
  });

  it('time 组件支持部件与排版模式', () => {
    expect(timeDef.type).toBe('time');
    const defaults = timeDef.defaults();
    expect(defaults.option).toHaveProperty('part');
    expect(defaults.option).toHaveProperty('layout');
  });

  it('chartBase parseChartExtras 正确解析拐点大小、柱宽、网格线与数值标签', () => {
    const ex = parseChartExtras({
      symbolSize: 8,
      barMaxWidth: 36,
      showDataLabel: true,
      dataLabelPos: 'inside',
      splitLine: false,
      xAxisRotate: 45,
      showYAxis2: true,
      yAxis2Name: '同比增速',
      yAxis2Unit: '%',
    });
    expect(ex.symbolSize).toBe(8);
    expect(ex.barMaxWidth).toBe(36);
    expect(ex.showDataLabel).toBe(true);
    expect(ex.dataLabelPos).toBe('inside');
    expect(ex.splitLine).toBe(false);
    expect(ex.xAxisRotate).toBe(45);
    expect(ex.showYAxis2).toBe(true);
    expect(ex.yAxis2Name).toBe('同比增速');
    expect(ex.yAxis2Unit).toBe('%');
  });

  it('radar / ranking / table / image / iframe 各组件具有完备的物料规格与默认值', () => {
    expect(radarDef.type).toBe('radar');
    expect(rankingDef.type).toBe('ranking');
    expect(tableDef.type).toBe('table');
    expect(imageDef.type).toBe('image');
    expect(iframeDef.type).toBe('iframe');

    const imageDefaults = imageDef.defaults();
    expect(imageDefaults.option).toHaveProperty('fit');
    expect(imageDefaults.option.style?.borderRadius).toBe(6);

    const iframeDefaults = iframeDef.defaults();
    expect(iframeDefaults.option).toHaveProperty('scrolling');
    expect(iframeDefaults.option).toHaveProperty('zoom');
  });
});
