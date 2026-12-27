/**
 * 组件注册表（DOC-03 §7.1）：单一入口。
 * 新增组件 = 新增 impl/<type>/index.tsx  + 在下方 registerWidgetDef 登记一行。
 */
import { registerWidgetDef } from './registry-core';
import { barDef } from './impl/bar';
import { comboDef } from './impl/combo';
import { borderDef } from './impl/border';
import { datasetDef } from './impl/dataset';
import { decorationDef } from './impl/decoration';
import { eventPipelineDef } from './impl/event-pipeline';
import { funnelDef } from './impl/funnel';
import { gaugeDef } from './impl/gauge';
import { iconDef } from './impl/icon';
import { iframeDef } from './impl/iframe';
import { imageDef } from './impl/image';
import { lineDef } from './impl/line';
import { lineDecorDef } from './impl/line-decor';
import { pieDef } from './impl/pie';
import { radarDef } from './impl/radar';
import { scatterDef } from './impl/scatter';
import { heatmapDef } from './impl/heatmap';
import { sunburstDef } from './impl/sunburst';
import { treemapDef } from './impl/treemap';
import { rankingDef } from './impl/ranking';
import { statDef } from './impl/stat';
import { statCardDef } from './impl/stat-card';
import { tableDef } from './impl/table';
import { textDef } from './impl/text';
import { tiandituDef } from './impl/tianditu';
import { timeDef } from './impl/time';
import { timeSelectDef } from './impl/time-select';
import { timerDef } from './impl/timer';
import { titleBoxDef } from './impl/title-box';
import { videoDef } from './impl/video';
import { ringDecorDef } from './impl/ring-decor';
import { badgeDecorDef } from './impl/badge-decor';
import { baseDecorDef } from './impl/base-decor';

registerWidgetDef(textDef);
registerWidgetDef(statDef);
registerWidgetDef(statCardDef);
registerWidgetDef(timeDef);
registerWidgetDef(timeSelectDef);
registerWidgetDef(timerDef);
registerWidgetDef(datasetDef);
registerWidgetDef(eventPipelineDef);
registerWidgetDef(tiandituDef);
registerWidgetDef(lineDef);
registerWidgetDef(barDef);
registerWidgetDef(comboDef);
registerWidgetDef(pieDef);
registerWidgetDef(gaugeDef);
registerWidgetDef(funnelDef);
registerWidgetDef(radarDef);
registerWidgetDef(scatterDef);
registerWidgetDef(heatmapDef);
registerWidgetDef(treemapDef);
registerWidgetDef(sunburstDef);
registerWidgetDef(rankingDef);
registerWidgetDef(tableDef);
registerWidgetDef(imageDef);
registerWidgetDef(iframeDef);
registerWidgetDef(videoDef);
registerWidgetDef(titleBoxDef);
registerWidgetDef(borderDef);
registerWidgetDef(decorationDef);
registerWidgetDef(lineDecorDef);
registerWidgetDef(ringDecorDef);
registerWidgetDef(badgeDecorDef);
registerWidgetDef(baseDecorDef);
registerWidgetDef(iconDef);

// Re-export for backwards compatibility
export { getWidgetDef, isRegistered, listWidgetDefs, nextWidgetName } from './registry-core';