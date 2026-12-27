import { describe, it, expect } from 'vitest';
import { titleBoxDef, DEFAULT_TITLE_BOX_OPT } from './title-box';
import { ringDecorDef, DEFAULT_RING_DECOR_OPT } from './ring-decor';
import { badgeDecorDef, DEFAULT_BADGE_DECOR_OPT } from './badge-decor';
import { baseDecorDef, DEFAULT_BASE_DECOR_OPT } from './base-decor';

describe('科技装饰物料族群 (M19)', () => {
  it('titleBoxDef 具备标准规范与默认选项', () => {
    expect(titleBoxDef.type).toBe('title-box');
    expect(titleBoxDef.group).toBe('decor');
    expect(titleBoxDef.size.w).toBe(600);
    expect(titleBoxDef.size.h).toBe(80);

    const defaults = titleBoxDef.defaults();
    const opt = defaults.option as unknown as typeof DEFAULT_TITLE_BOX_OPT;
    expect(opt.mainTitle).toBe(DEFAULT_TITLE_BOX_OPT.mainTitle);
    expect(defaults.dataConfig.kind).toBe('static');
  });

  it('ringDecorDef 具备标准规范与默认选项', () => {
    expect(ringDecorDef.type).toBe('ring-decor');
    expect(ringDecorDef.group).toBe('decor');
    expect(ringDecorDef.size.w).toBe(260);
    expect(ringDecorDef.size.h).toBe(260);

    const defaults = ringDecorDef.defaults();
    const opt = defaults.option as unknown as typeof DEFAULT_RING_DECOR_OPT;
    expect(opt.styleType).toBe(DEFAULT_RING_DECOR_OPT.styleType);
    expect(opt.direction).toBe(DEFAULT_RING_DECOR_OPT.direction);
  });

  it('badgeDecorDef 具备标准规范与默认选项', () => {
    expect(badgeDecorDef.type).toBe('badge-decor');
    expect(badgeDecorDef.group).toBe('decor');
    expect(badgeDecorDef.size.w).toBe(180);
    expect(badgeDecorDef.size.h).toBe(36);

    const defaults = badgeDecorDef.defaults();
    const opt = defaults.option as unknown as typeof DEFAULT_BADGE_DECOR_OPT;
    expect(opt.text).toBe(DEFAULT_BADGE_DECOR_OPT.text);
    expect(opt.dotMode).toBe('pulse');
  });

  it('baseDecorDef 具备标准规范与默认选项', () => {
    expect(baseDecorDef.type).toBe('base-decor');
    expect(baseDecorDef.group).toBe('decor');
    expect(baseDecorDef.size.w).toBe(360);
    expect(baseDecorDef.size.h).toBe(140);

    const defaults = baseDecorDef.defaults();
    const opt = defaults.option as unknown as typeof DEFAULT_BASE_DECOR_OPT;
    expect(opt.styleType).toBe(DEFAULT_BASE_DECOR_OPT.styleType);
    expect(opt.beamGlow).toBe(true);
  });
});
