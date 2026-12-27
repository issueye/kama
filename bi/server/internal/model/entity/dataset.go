package entity

import "bi/internal/model/types"

// BiDataSet 数据集：一条只读 SQL + 参数与字段元数据，SQL 必须先过 driver/guard 的白名单。
// params_json: [{"name":"year","label":"年份","defaultValue":"2026","required":true}]
// fields_json: [{"name":"month","dataType":"TEXT"}]，保存时由 analyze 推断，可被人工覆盖。
// 两个 JSON 列的出参键名是 params / fields（DOC-04 §3.6），不是 paramsJson / fieldsJson。
// name 唯一性由 repository 校验（软删场景，DOC-02 §3.3），库层只建普通索引。
type BiDataSet struct {
	Base
	Name         string        `gorm:"column:name;size:64;not null;index" json:"name"`
	DataSourceID uint          `gorm:"column:datasource_id;not null;index" json:"datasourceId"`
	SQLText      string        `gorm:"column:sql_text;type:text" json:"sqlText"`
	ParamsJSON   types.JSONRaw `gorm:"column:params_json;type:text" json:"params"`
	FieldsJSON   types.JSONRaw `gorm:"column:fields_json;type:text" json:"fields"`
	Status       int           `gorm:"column:status;not null;default:1;index" json:"status"`
	Remark       string        `gorm:"column:remark;size:255" json:"remark"`
	CreatorID    uint          `gorm:"column:creator_id;not null;index" json:"creatorId"`
}

func (BiDataSet) TableName() string { return "bi_dataset" }
