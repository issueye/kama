package migrator

import (
	"encoding/json"
	"fmt"

	"gorm.io/gorm"

	"bi/internal/model/entity"
	"bi/internal/model/types"
)

// templateWidget 是模板种子内单个组件快照：与 WidgetItem 同构（无 id/screenId）。
type templateWidget struct {
	Type       string `json:"type"`
	Name       string `json:"name"`
	X          int    `json:"x"`
	Y          int    `json:"y"`
	W          int    `json:"w"`
	H          int    `json:"h"`
	Z          int    `json:"z"`
	Locked     bool   `json:"locked"`
	Hidden     bool   `json:"hidden"`
	Option     string `json:"option"`
	DataConfig string `json:"dataConfig"`
}

type templateSpec struct {
	name            string
	category        string
	width           int
	height          int
	bgColor         string
	fitMode         string
	theme           string
	refreshInterval int
	remark          string
	widgets         []templateWidget
}

func tplW(t, name string, x, y, w, h, z int, option, dataConfig string) templateWidget {
	return templateWidget{Type: t, Name: name, X: x, Y: y, W: w, H: h, Z: z, Option: option, DataConfig: dataConfig}
}

// 全部组件类型必须取自注册表已实现类型；静态数据开箱即用，不依赖外部数据源。
var templateSpecs = []templateSpec{
	{
		name: "深色销售驾驶舱", category: "销售", width: 1920, height: 1080,
		bgColor: "#0b1a33", fitMode: entity.FitScale, theme: entity.ScreenThemeDark,
		remark: "系统内置模板：销售驾驶舱（静态演示数据）",
		widgets: []templateWidget{
			tplW("title-box", "主标题", 460, 10, 1000, 90, 1,
				`{"styleType":"wings","mainTitle":"销售数据驾驶舱","subTitle":"SALES DASHBOARD","fontSize":26,"subFontSize":11,"color":"#00f2fe","subColor":"#4facfe","textColor":"#ffffff","textGlow":true,"flow":true,"letterSpacing":4}`,
				`{"kind":"static","value":{"title":"销售数据驾驶舱","subTitle":"SALES DASHBOARD"}}`),
			tplW("stat", "总销售额", 20, 120, 440, 180, 2,
				`{"title":{"show":true,"text":"总销售额","color":"#9fb6d6","fontSize":16},"style":{"colors":["#4dd0e1"],"borderRadius":6}}`,
				`{"kind":"static","value":{"label":"总销售额","value":20250,"unit":"元","compare":12.5}}`),
			tplW("stat", "订单总数", 480, 120, 440, 180, 3,
				`{"title":{"show":true,"text":"订单总数","color":"#9fb6d6","fontSize":16},"style":{"colors":["#ffb74d"],"borderRadius":6}}`,
				`{"kind":"static","value":{"label":"订单总数","value":1842,"unit":"单","compare":-4.8}}`),
			tplW("stat", "客单价", 940, 120, 440, 180, 4,
				`{"title":{"show":true,"text":"客单价","color":"#9fb6d6","fontSize":16},"style":{"colors":["#69f0ae"],"borderRadius":6}}`,
				`{"kind":"static","value":{"label":"客单价","value":328,"unit":"元","compare":6.2}}`),
			tplW("line", "月度趋势", 20, 320, 940, 340, 5,
				`{"title":{"show":true,"text":"月度销售额趋势","color":"#e6f0ff","fontSize":16},"style":{"colors":["#4dd0e1","#ffb74d"],"bgColor":"transparent","borderRadius":4},"chart":{"smooth":true,"area":true,"showLegend":true}}`,
				`{"kind":"static","value":{"categories":["1月","2月","3月","4月","5月","6月"],"series":[{"name":"销售额","data":[120,200,150,280,220,320]},{"name":"订单量","data":[80,120,100,160,140,190]}]}}`),
			tplW("pie", "品类占比", 980, 320, 440, 340, 6,
				`{"title":{"show":true,"text":"品类占比","color":"#e6f0ff","fontSize":16},"style":{"colors":["#4dd0e1","#ffb74d","#69f0ae"],"bgColor":"transparent"},"chart":{"donut":true,"showLegend":true}}`,
				`{"kind":"static","value":{"items":[{"name":"硬件","value":320},{"name":"软件","value":240},{"name":"服务","value":180}]}}`),
			tplW("ranking", "区域排行", 1440, 320, 460, 340, 7,
				`{"title":{"show":true,"text":"区域销售排行","color":"#e6f0ff","fontSize":16}}`,
				`{"kind":"static","value":{"items":[{"name":"华东","value":860},{"name":"华北","value":640},{"name":"华南","value":520},{"name":"西南","value":380},{"name":"华中","value":290}]}}`),
			tplW("table", "明细表", 20, 680, 1880, 380, 8,
				`{"title":{"show":true,"text":"销售明细","color":"#e6f0ff","fontSize":16},"style":{"borderRadius":6}}`,
				`{"kind":"static","value":{"columns":[{"name":"month","label":"月份"},{"name":"region","label":"区域"},{"name":"amount","label":"金额"}],"rows":[{"month":"1月","region":"华东","amount":320},{"month":"2月","region":"华北","amount":280},{"month":"3月","region":"华南","amount":240}]}}`),
		},
	},
	{
		name: "深色运营监控", category: "运维", width: 1920, height: 1080,
		bgColor: "#0b1a33", fitMode: entity.FitScale, theme: entity.ScreenThemeDark,
		remark: "系统内置模板：运营监控（静态演示数据）",
		widgets: []templateWidget{
			tplW("title-box", "主标题", 460, 10, 1000, 90, 1,
				`{"styleType":"cyber-grid","mainTitle":"运营监控中心","subTitle":"OPERATION MONITOR","fontSize":26,"subFontSize":11,"color":"#00f2fe","subColor":"#4facfe","textColor":"#ffffff","textGlow":true,"flow":true,"letterSpacing":4}`,
				`{"kind":"static","value":{"title":"运营监控中心","subTitle":"OPERATION MONITOR"}}`),
			tplW("badge-decor", "运行状态", 20, 20, 280, 48, 2,
				`{"styleType":"live","text":"系统运行正常·ONLINE","fontSize":12,"color":"#10b981","textColor":"#ecfdf5","borderRadius":16,"glow":true}`,
				`{"kind":"static","value":{"text":"系统运行正常·ONLINE","status":"online"}}`),
			tplW("time", "时钟", 1620, 20, 280, 90, 3,
				`{}`,
				`{"kind":"static","value":{"text":""}}`),
			tplW("gauge", "CPU 使用率", 20, 130, 440, 320, 4,
				`{"title":{"show":true,"text":"CPU 使用率","color":"#e6f0ff","fontSize":16},"min":0,"max":100,"unit":"%","color":"#4dd0e1","splitNumber":5}`,
				`{"kind":"static","value":{"label":"CPU 使用率","value":68,"unit":"%"}}`),
			tplW("gauge", "内存使用率", 480, 130, 440, 320, 5,
				`{"title":{"show":true,"text":"内存使用率","color":"#e6f0ff","fontSize":16},"min":0,"max":100,"unit":"%","color":"#ffb74d","splitNumber":5}`,
				`{"kind":"static","value":{"label":"内存使用率","value":52,"unit":"%"}}`),
			tplW("bar", "接口调用", 940, 130, 960, 320, 6,
				`{"title":{"show":true,"text":"接口调用量","color":"#e6f0ff","fontSize":16},"style":{"colors":["#4dd0e1"],"bgColor":"transparent","borderRadius":4},"chart":{"showLegend":false}}`,
				`{"kind":"static","value":{"categories":["00时","04时","08时","12时","16时","20时"],"series":[{"name":"调用量","data":[120,80,320,520,480,260]}]}}`),
			tplW("border", "告警区", 20, 470, 900, 590, 7,
				`{"styleType":"corners","color":"#4dd0e1","subColor":"#0284c7","borderTitle":"实时告警"}`,
				`{"kind":"static","value":{"styleType":"corners","color":"#4dd0e1"}}`),
			tplW("table", "告警列表", 40, 520, 860, 520, 8,
				`{"title":{"show":false},"style":{"borderRadius":4}}`,
				`{"kind":"static","value":{"columns":[{"name":"time","label":"时间"},{"name":"level","label":"级别"},{"name":"msg","label":"内容"}],"rows":[{"time":"10:21","level":"警告","msg":"CPU 使用率超过 80%"},{"time":"09:48","level":"信息","msg":"节点扩容完成"},{"time":"09:02","level":"严重","msg":"磁盘使用率超过 90%"}]}}`),
			tplW("ring-decor", "光环", 940, 470, 300, 300, 9,
				`{"styleType":"radar","color":"#00f2fe","subColor":"#4facfe","glow":true}`,
				`{"kind":"static","value":{"styleType":"radar","color":"#00f2fe"}}`),
			tplW("stat", "今日告警", 1260, 470, 320, 140, 10,
				`{"title":{"show":true,"text":"今日告警","color":"#9fb6d6","fontSize":16},"style":{"colors":["#ff8a80"],"borderRadius":6}}`,
				`{"kind":"static","value":{"label":"今日告警","value":17,"unit":"条","compare":8.1}}`),
			tplW("stat", "在线节点", 1260, 630, 320, 140, 11,
				`{"title":{"show":true,"text":"在线节点","color":"#9fb6d6","fontSize":16},"style":{"colors":["#69f0ae"],"borderRadius":6}}`,
				`{"kind":"static","value":{"label":"在线节点","value":42,"unit":"台","compare":2.4}}`),
		},
	},
	{
		name: "浅色简约看板", category: "通用", width: 1920, height: 1080,
		bgColor: "#f4f6fa", fitMode: entity.FitScale, theme: entity.ScreenThemeLight,
		remark: "系统内置模板：浅色简约看板（静态演示数据）",
		widgets: []templateWidget{
			tplW("text", "主标题", 20, 20, 1880, 80, 1,
				`{"align":"center","lineHeight":1.5}`,
				`{"kind":"static","value":{"text":"月度经营简报"}}`),
			tplW("stat-card", "今日营收", 20, 120, 600, 200, 2,
				`{"title":{"show":false},"style":{"borderRadius":8}}`,
				`{"kind":"static","value":{"label":"今日营收","value":12840,"unit":"元","compare":8.6,"trend":[65,80,72,90,85,110,128]}}`),
			tplW("stat-card", "新增用户", 640, 120, 600, 200, 3,
				`{"title":{"show":false},"style":{"borderRadius":8}}`,
				`{"kind":"static","value":{"label":"新增用户","value":342,"unit":"人","compare":3.1,"trend":[20,28,24,36,30,44,52]}}`),
			tplW("stat-card", "转化率", 1260, 120, 640, 200, 4,
				`{"title":{"show":false},"style":{"borderRadius":8}}`,
				`{"kind":"static","value":{"label":"转化率","value":12.8,"unit":"%","compare":-0.6,"trend":[12,13,12.5,13.2,12.8,13.1,12.8]}}`),
			tplW("line", "营收趋势", 20, 340, 1240, 360, 5,
				`{"title":{"show":true,"text":"近 7 日营收","color":"#1f2937","fontSize":16},"style":{"colors":["#0284c7"],"bgColor":"#ffffff","borderRadius":8},"chart":{"smooth":true,"area":true,"showLegend":false}}`,
				`{"kind":"static","value":{"categories":["周一","周二","周三","周四","周五","周六","周日"],"series":[{"name":"营收","data":[8200,9600,8800,11200,10400,12800,11900]}]}}`),
			tplW("pie", "渠道占比", 1280, 340, 620, 360, 6,
				`{"title":{"show":true,"text":"渠道占比","color":"#1f2937","fontSize":16},"style":{"colors":["#0284c7","#4dd0e1","#94a3b8"],"bgColor":"#ffffff"},"chart":{"donut":true,"showLegend":true}}`,
				`{"kind":"static","value":{"items":[{"name":"线上","value":520},{"name":"门店","value":310},{"name":"分销","value":170}]}}`),
			tplW("table", "门店排行", 20, 720, 1880, 340, 7,
				`{"title":{"show":true,"text":"门店业绩","color":"#1f2937","fontSize":16},"style":{"borderRadius":8}}`,
				`{"kind":"static","value":{"columns":[{"name":"shop","label":"门店"},{"name":"amount","label":"营收"}],"rows":[{"shop":"旗舰店","amount":48200},{"shop":"城西店","amount":36500},{"shop":"城东店","amount":29800}]}}`),
		},
	},
}

// seedScreenTemplate 写入 3 套内置设计模板，幂等：按 name 判存在（Unscoped，软删不释放索引）。
func SeedTemplate(db *gorm.DB) error {
	for _, spec := range templateSpecs {
		var existing int64
		if err := db.Unscoped().Model(&entity.BiScreenTemplate{}).Where("name = ?", spec.name).Count(&existing).Error; err != nil {
			return fmt.Errorf("检查模板 %s 失败: %w", spec.name, err)
		}
		if existing > 0 {
			continue
		}
		row := &entity.BiScreenTemplate{
			Name: spec.name, Category: spec.category,
			Width: spec.width, Height: spec.height,
			BgColor: spec.bgColor,
			FitMode: spec.fitMode, Theme: spec.theme,
			RefreshInterval: spec.refreshInterval, Remark: spec.remark,
			CreatorID:   demoOwnerID(db),
			WidgetsJSON: seedTemplateWidgets(spec.widgets),
		}
		if err := db.Create(row).Error; err != nil {
			return fmt.Errorf("写入模板 %s 失败: %w", spec.name, err)
		}
	}
	return nil
}

func seedTemplateWidgets(widgets []templateWidget) types.JSONRaw {
	if len(widgets) == 0 {
		return types.JSONRaw("[]")
	}
	out := make([]map[string]any, 0, len(widgets))
	for i, w := range widgets {
		out = append(out, map[string]any{
			"type": w.Type, "name": w.Name,
			"x": w.X, "y": w.Y, "w": w.W, "h": w.H, "z": i + 1,
			"locked": w.Locked, "hidden": w.Hidden,
			"option":     seedTemplateJSON(w.Option),
			"dataConfig": seedTemplateJSON(w.DataConfig),
		})
	}
	buf, err := json.Marshal(out)
	if err != nil {
		return types.JSONRaw("[]")
	}
	return types.JSONRaw(buf)
}

func seedTemplateJSON(s string) map[string]any {
	var m map[string]any
	if err := json.Unmarshal([]byte(s), &m); err != nil {
		return map[string]any{}
	}
	return m
}
