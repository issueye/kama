package migrator

import (
	"fmt"
	"time"

	"gorm.io/gorm"

	"bi/internal/model/entity"
	"bi/internal/model/types"
	"bi/internal/pkg/pubtoken"
)

// demoScreenCode 是演示大屏的稳定投放标识：前端联调与 DOC-04 §8 冒烟清单都按它直链。
const demoScreenCode = "demo-overview"

// 演示大屏的投放令牌（DOC-04 §3.19 的免登录凭据）在种子执行时用 crypto/rand 现场铸造，
// 刻意不写成常量：演示屏会落到每一套 seed=true 的环境，且用户常直接把演示屏改绑真实数据集，
// 仓库里公开的固定令牌等于给这些投放链接发了一把公开钥匙。需要链接时经发布动作
// （PUT /api/screens/{id}/status 置 published）取得，列表/详情不回明文令牌。

// 执行顺序：权限与账号（platform/basic）→ 数据源 20 → 大屏 30（演示屏引用数据集）。
// seedScreenDemo 建 1 张已发布的演示大屏 + 8 个组件，覆盖 DOC-04 §5.2 定义的
// text/stat/pie/ranking/line/bar/table 七类载荷（stat 用了两次：销售额与订单数）。
//
// 组件类型必须取自 §5.2/§5.3 的规范集合：后端不校验类型枚举，写错类型的种子会在
// 前端注册表里查不到实现、直接渲染成未知组件。
//
// 幂等口径：code 是数据库唯一索引且软删不释放，所以判存在用 Unscoped 统计——
// 一张被软删的演示屏若被重新插入会直接撞唯一键、把启动带崩。
// 组件载荷一律用 {"kind":"static","value":{...}} 的静态形态（DOC-04 §5.2），
// 不引用数据集，保证没有任何外部数据源依赖也能开箱渲染。
func SeedScreen(db *gorm.DB) error {
	var existing int64
	if err := db.Unscoped().Model(&entity.BiScreen{}).Where("code = ?", demoScreenCode).Count(&existing).Error; err != nil {
		return fmt.Errorf("检查演示大屏失败: %w", err)
	}
	if existing > 0 {
		return nil
	}

	// §7 要求演示屏开箱即可投放：前端联调与 §8 冒烟清单都按它直链，不必先手动发布。
	// 令牌现场随机铸造（见文件头说明），失败即中止种子——绝不落一张没有令牌的“已发布”屏。
	publishToken, err := pubtoken.New()
	if err != nil {
		return fmt.Errorf("铸造演示大屏投放令牌失败: %w", err)
	}

	publishedAt := time.Now().UTC()
	screen := &entity.BiScreen{
		Name:     "销售数据总览（演示）",
		Code:     demoScreenCode,
		Category: "销售",
		// status/width/height 带 default 标签：零值时 GORM 不落列，必须显式写出想要的具体值。
		Width:           1920,
		Height:          1080,
		BgColor:         "#0b1a33",
		FitMode:         entity.FitScale,
		Theme:           entity.ScreenThemeDark,
		Status:          entity.ScreenPublished,
		PublishAt:       &publishedAt,
		PublishToken:    publishToken,
		Remark:          "系统内置演示大屏，可删除",
		RefreshInterval: 0,
		OwnerID:         demoOwnerID(db),
	}
	if err := db.Create(screen).Error; err != nil {
		return fmt.Errorf("写入演示大屏失败: %w", err)
	}

	widgets := []entity.BiScreenWidget{
		{
			Type: "text", Name: "主标题",
			X: 0, Y: 0, W: 1920, H: 80,
			OptionJSON:     seedScreenJSON(`{"style":{"color":"#e6f0ff","fontSize":28,"lineHeight":40},"align":"center"}`),
			DataConfigJSON: seedScreenJSON(`{"kind":"static","value":{"text":"销售数据中心"}}`),
		},
		{
			Type: "stat", Name: "总销售额",
			X: 20, Y: 100, W: 455, H: 200,
			OptionJSON:     seedScreenJSON(`{"title":{"show":true,"text":"总销售额","color":"#9fb6d6","fontSize":16},"style":{"colors":["#4dd0e1"],"borderRadius":4},"chart":{"unit":"元","decimal":0}}`),
			DataConfigJSON: seedScreenJSON(`{"kind":"static","value":{"label":"总销售额","value":20250,"unit":"元","compare":12.5}}`),
		},
		{
			Type: "stat", Name: "订单总数",
			X: 495, Y: 100, W: 455, H: 200,
			OptionJSON:     seedScreenJSON(`{"title":{"show":true,"text":"订单总数","color":"#9fb6d6","fontSize":16},"style":{"colors":["#ffb74d"],"borderRadius":4},"chart":{"unit":"单","decimal":0}}`),
			DataConfigJSON: seedScreenJSON(`{"kind":"static","value":{"label":"订单总数","value":1842,"unit":"单","compare":-4.8}}`),
		},
		{
			Type: "pie", Name: "品类占比",
			X: 970, Y: 100, W: 455, H: 200,
			OptionJSON:     seedScreenJSON(`{"title":{"show":true,"text":"品类占比","color":"#e6f0ff","fontSize":16},"style":{"colors":["#4dd0e1","#ffb74d","#81c784","#ba68c8"]},"chart":{"showLegend":true,"innerRadius":"55%"}}`),
			DataConfigJSON: seedScreenJSON(`{"kind":"static","value":{"items":[{"name":"家电","value":40},{"name":"服饰","value":28},{"name":"食品","value":19},{"name":"其他","value":13}]}}`),
		},
		{
			Type: "ranking", Name: "区域销售排名",
			X: 1445, Y: 100, W: 455, H: 200,
			OptionJSON:     seedScreenJSON(`{"title":{"show":true,"text":"区域销售排名","color":"#e6f0ff","fontSize":16},"style":{"colors":["#81c784"]},"chart":{"topN":5,"showValue":true}}`),
			DataConfigJSON: seedScreenJSON(`{"kind":"static","value":{"items":[{"name":"华东","value":3030},{"name":"华北","value":2000},{"name":"华南","value":2400},{"name":"西南","value":1120},{"name":"东北","value":640}]}}`),
		},
		{
			Type: "line", Name: "月度销售额",
			X: 20, Y: 320, W: 940, H: 420,
			OptionJSON:     seedScreenJSON(`{"title":{"show":true,"text":"月度销售额","color":"#e6f0ff","fontSize":16},"style":{"colors":["#4dd0e1","#ffb74d"]},"chart":{"smooth":true,"showLegend":true,"showGrid":true,"yUnit":"万元"}}`),
			DataConfigJSON: seedScreenJSON(`{"kind":"static","value":{"categories":["1月","2月","3月","4月","5月","6月"],"series":[{"name":"销售额","data":[120,200,150,260,310,280]},{"name":"目标","data":[150,150,200,200,300,300]}]}}`),
		},
		{
			Type: "bar", Name: "季度销量",
			X: 980, Y: 320, W: 920, H: 420,
			OptionJSON:     seedScreenJSON(`{"title":{"show":true,"text":"季度销量","color":"#e6f0ff","fontSize":16},"style":{"colors":["#81c784"]},"chart":{"showGrid":true,"stack":false,"yUnit":"件"}}`),
			DataConfigJSON: seedScreenJSON(`{"kind":"static","value":{"categories":["Q1","Q2","Q3","Q4"],"series":[{"name":"销量","data":[320,410,388,520]}]}}`),
		},
		{
			Type: "table", Name: "销售明细",
			X: 20, Y: 760, W: 1880, H: 300,
			OptionJSON:     seedScreenJSON(`{"title":{"show":true,"text":"销售明细","color":"#e6f0ff","fontSize":16},"style":{"colors":["#4dd0e1"],"borderRadius":4},"chart":{"zebra":true,"align":"right"}}`),
			DataConfigJSON: seedScreenJSON(`{"kind":"static","value":{"columns":[{"name":"month","label":"月份"},{"name":"region","label":"区域"},{"name":"category","label":"品类"},{"name":"amount","label":"金额"},{"name":"qty","label":"数量"}],"rows":[{"month":"2026-01","region":"华东","category":"电子","amount":1200,"qty":12},{"month":"2026-02","region":"华东","category":"电子","amount":1830,"qty":18},{"month":"2026-01","region":"华北","category":"家居","amount":900,"qty":7},{"month":"2026-02","region":"华北","category":"家居","amount":1100,"qty":9},{"month":"2026-03","region":"华南","category":"食品","amount":2400,"qty":24}]}}`),
		},
	}
	for idx := range widgets {
		widgets[idx].ScreenID = screen.ID
		// z 与全量保存的归一化口径一致：从 1 开始、按数组顺序连续，读回即所见顺序。
		widgets[idx].Z = idx + 1
		widgets[idx].SortHint = idx + 1
		widgets[idx].ID = 0
	}
	if err := db.Create(&widgets).Error; err != nil {
		return fmt.Errorf("写入演示大屏组件失败: %w", err)
	}
	return nil
}

// seedScreenJSON 把 JSON 文本包成列类型；空串留给 JSONRaw.Value() 兜成 "{}"。
func seedScreenJSON(s string) types.JSONRaw { return types.JSONRaw(s) }
