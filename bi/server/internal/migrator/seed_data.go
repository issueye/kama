// seed_data.go 写入数据域种子（DOC-04 §7）：示例 sqlite 数据源 + 示例数据集，
// 并在 demo 库缺失时自建示例表与数据，保证空库首启即可完成"建源→建集→取数"链路。
// 由 data 模块的 Seeds 调用（platform/basic 之后，演示账号与部门已就绪）。
package migrator

import (
	"errors"
	"fmt"
	"math"
	"os"
	"path/filepath"

	"github.com/glebarez/sqlite"
	"gorm.io/gorm"
	gormlogger "gorm.io/gorm/logger"

	"bi/internal/model/entity"
	"bi/internal/model/types"
	"kama/backend/pkg/logx"
)

const (
	demoDSName    = "本地演示库"
	demoDSFile    = "data/demo.db"
	demoCreatorID = uint(1) // admin
)

type demoDataset struct {
	name   string
	sql    string
	params string // params_json 原文
	fields string // fields_json 原文
}

var demoDatasets = []demoDataset{
	{
		name:   "月度销售额",
		sql:    "SELECT month, amount FROM sales WHERE year = :year ORDER BY month",
		params: `[{"name":"year","label":"年份","defaultValue":"2026","required":true}]`,
		fields: `[{"name":"month","label":"month","dataType":"STRING"},{"name":"amount","label":"amount","dataType":"NUMBER"}]`,
	},
	{
		name:   "区域销售排名",
		sql:    "SELECT region, SUM(amount) AS total FROM sales GROUP BY region ORDER BY total DESC",
		params: `[]`,
		fields: `[{"name":"region","label":"region","dataType":"STRING"},{"name":"total","label":"total","dataType":"NUMBER"}]`,
	},
	{
		name:   "品类占比",
		sql:    "SELECT category, SUM(amount) AS total FROM sales GROUP BY category ORDER BY total DESC",
		params: `[]`,
		fields: `[{"name":"category","label":"category","dataType":"STRING"},{"name":"total","label":"total","dataType":"NUMBER"}]`,
	},
	{
		name:   "全国城市网点分布",
		sql:    "SELECT city, lng, lat, amount, region FROM city_points ORDER BY amount DESC",
		params: `[]`,
		fields: `[{"name":"city","label":"城市","dataType":"STRING"},{"name":"lng","label":"经度","dataType":"NUMBER"},{"name":"lat","label":"纬度","dataType":"NUMBER"},{"name":"amount","label":"销售额","dataType":"NUMBER"},{"name":"region","label":"区域","dataType":"STRING"}]`,
	},
}

func SeedData(db *gorm.DB) error {
	ds, err := ensureDemoDataSource(db)
	if err != nil {
		return err
	}
	ensureDemoBizFile(ds.FilePath) // 失败只告警：数据源/数据集记录仍须落库，链接不通由取数接口报错
	for _, d := range demoDatasets {
		if err := ensureDemoDataset(db, ds.ID, d); err != nil {
			return err
		}
	}

	// 初始化内置脚本引擎数据源
	scriptDS, sErr := ensureScriptDataSource(db)
	if sErr == nil && scriptDS != nil {
		_ = ensureDemoDataset(db, scriptDS.ID, demoDataset{
			name: "实时动态Mock指标(脚本)",
			sql: `// 脚本数据集示例：基于当前时间和入参生成动态大屏指标
const base = Number(params.base || 1000);
const now = new Date();
const months = ['1月', '2月', '3月', '4月', '5月', '6月'];
const result = months.map((m, idx) => ({
  month: m,
  sales: Math.round(base * (1 + idx * 0.15) + Math.sin(idx) * 80),
  target: Math.round(base * (1 + idx * 0.18))
}));
console.log('动态生成指标条数:', result.length);
return result;`,
			params: `[{"name":"base","label":"基准额","defaultValue":"1000","required":false}]`,
			fields: `[{"name":"month","label":"月份","dataType":"STRING"},{"name":"sales","label":"销售额","dataType":"NUMBER"},{"name":"target","label":"目标额","dataType":"NUMBER"}]`,
		})
	}
	return nil
}

const scriptDSName = "内置脚本引擎"

func ensureScriptDataSource(db *gorm.DB) (*entity.BiDataSource, error) {
	var existing entity.BiDataSource
	err := db.Where("name = ?", scriptDSName).First(&existing).Error
	if err == nil {
		return &existing, nil
	}
	if !errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, err
	}
	ds := &entity.BiDataSource{
		Name: scriptDSName, Type: entity.DSScript,
		Status: entity.StatusEnabled, Remark: "系统内置 JavaScript 脚本执行引擎数据源", CreatorID: demoCreatorID,
	}
	if err := db.Create(ds).Error; err != nil {
		return nil, fmt.Errorf("创建内置脚本数据源失败: %w", err)
	}
	return ds, nil
}

// ensureDemoDataSource 按名称幂等：存在即复用（含被禁用/改过路径的情况，不越权重写）。
func ensureDemoDataSource(db *gorm.DB) (*entity.BiDataSource, error) {
	var existing entity.BiDataSource
	err := db.Where("name = ?", demoDSName).First(&existing).Error
	if err == nil {
		return &existing, nil
	}
	if !errors.Is(err, gorm.ErrRecordNotFound) {
		return nil, err
	}
	ds := &entity.BiDataSource{
		Name: demoDSName, Type: entity.DSSqlite, FilePath: demoDSFile,
		Status: entity.StatusEnabled, Remark: "启动自动创建的演示数据源", CreatorID: demoCreatorID,
	}
	if err := db.Create(ds).Error; err != nil {
		return nil, fmt.Errorf("创建演示数据源失败: %w", err)
	}
	return ds, nil
}

func ensureDemoDataset(db *gorm.DB, dsID uint, d demoDataset) error {
	var cnt int64
	if err := db.Model(&entity.BiDataSet{}).Where("name = ?", d.name).Count(&cnt).Error; err != nil {
		return err
	}
	if cnt > 0 {
		return nil
	}
	dset := &entity.BiDataSet{
		Name: d.name, DataSourceID: dsID, SQLText: d.sql,
		ParamsJSON: types.JSONRaw(d.params), FieldsJSON: types.JSONRaw(d.fields),
		Status: entity.StatusEnabled, Remark: "启动自动创建的示例数据集", CreatorID: demoCreatorID,
	}
	if err := db.Create(dset).Error; err != nil {
		return fmt.Errorf("创建示例数据集 %s 失败: %w", d.name, err)
	}
	return nil
}

// ensureDemoBizFile 建 demo 库 + sales 表 + 两年示例数据。
// 与业务代码同用 glebarez/sqlite（纯 Go），文件缺失时开箱可查。
func ensureDemoBizFile(path string) {
	if path == "" {
		return
	}
	log := logx.L()
	// SQLite 不创建缺失的父目录（同 di.prepareSQLitePath 的处理），先保证 data/ 存在。
	if dir := filepath.Dir(path); dir != "" && dir != "." {
		if err := os.MkdirAll(dir, 0o750); err != nil {
			log.Warn("演示库目录创建失败，跳过示例表初始化", "path", path, "error", err)
			return
		}
	}
	biz, err := gorm.Open(sqlite.Open(path), &gorm.Config{
		Logger: gormlogger.Default.LogMode(gormlogger.Silent),
	})
	if err != nil {
		log.Warn("演示库打开失败，跳过示例表初始化", "path", path, "error", err)
		return
	}
	defer func() {
		if sqlDB, e := biz.DB(); e == nil {
			_ = sqlDB.Close()
		}
	}()

	if err := biz.Exec(`CREATE TABLE IF NOT EXISTS sales (
		year INTEGER NOT NULL, month TEXT NOT NULL, region TEXT NOT NULL,
		category TEXT NOT NULL, amount REAL NOT NULL)`).Error; err != nil {
		log.Warn("演示库建表失败", "path", path, "error", err)
		return
	}
	if err := biz.Exec(`CREATE TABLE IF NOT EXISTS city_points (
		city TEXT NOT NULL, lng REAL NOT NULL, lat REAL NOT NULL,
		amount REAL NOT NULL, region TEXT NOT NULL)`).Error; err != nil {
		log.Warn("演示库建城市点位表失败", "path", path, "error", err)
	} else {
		var cn int64
		if err := biz.Table("city_points").Count(&cn).Error; err == nil && cn == 0 {
			cities := []struct {
				City   string
				Lng    float64
				Lat    float64
				Amount float64
				Region string
			}{
				{"北京", 116.4074, 39.9042, 9820, "华北"},
				{"天津", 117.2008, 39.0842, 5420, "华北"},
				{"上海", 121.4737, 31.2304, 12600, "华东"},
				{"杭州", 120.1551, 30.2741, 8950, "华东"},
				{"南京", 118.7969, 32.0603, 7600, "华东"},
				{"广州", 113.2644, 23.1291, 10800, "华南"},
				{"深圳", 114.0579, 22.5431, 11500, "华南"},
				{"成都", 104.0665, 30.5723, 8300, "西南"},
				{"重庆", 106.5516, 29.5630, 7900, "西南"},
				{"武汉", 114.3054, 30.5928, 7100, "华中"},
				{"西安", 108.9398, 34.3416, 6800, "西北"},
				{"沈阳", 123.4315, 41.8057, 4900, "东北"},
				{"哈尔滨", 126.5350, 45.8038, 4300, "东北"},
			}
			for _, c := range cities {
				_ = biz.Exec("INSERT INTO city_points VALUES (?, ?, ?, ?, ?)",
					c.City, c.Lng, c.Lat, c.Amount, c.Region)
			}
		}
	}

	var n int64
	if err := biz.Table("sales").Count(&n).Error; err != nil || n > 0 {
		return
	}
	regions := []string{"华东", "华北", "华南", "西南", "东北"}
	categories := []string{"硬件", "软件", "服务", "配件"}
	base := map[string]float64{"硬件": 860, "软件": 620, "服务": 410, "配件": 180}
	yearFactor := map[int]float64{2025: 1.0, 2026: 1.18}
	rows := 0
	for _, year := range []int{2025, 2026} {
		for m := 1; m <= 12; m++ {
			for ri, region := range regions {
				for ci, category := range categories {
					season := 1 + 0.25*float64(int(math.Sin(float64(m)/12*2*math.Pi)*2))
					amount := math.Round(base[category]*yearFactor[year]*season*(1+0.12*float64(ri)) + float64(ci)*25)
					if err := biz.Exec("INSERT INTO sales VALUES (?, ?, ?, ?, ?)",
						year, fmt.Sprintf("%d-%02d", year, m), region, category, amount).Error; err != nil {
						log.Warn("演示库写入失败", "error", err)
						return
					}
					rows++
				}
			}
		}
	}
	log.Info("演示业务库初始化完成", "path", path, "rows", rows)
}
