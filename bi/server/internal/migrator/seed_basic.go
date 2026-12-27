package migrator

import (
	"fmt"

	"gorm.io/gorm"

	"bi/internal/model/entity"
	adminentity "kama/backend/pkg/adminserver/model/entity"
)

// 本文件属于基础管理域：内置字典、部门树与种子账号的部门绑定（DOC-04 §7）。
//
// order=15 晚于 rbac(10)：账号先落库，这里才能把 admin/dev/viewer 绑到部门上。
// 幂等基线与 seed_rbac 相同：按 code（字典）/ name+parent（部门）判存在，存在即跳过；
// 账号绑定只在 dept_id=0（从未分配过）时补写，不覆盖管理员的后续手工调整。

// dictTypeSpec 是一个内置字典类型及其数据项。
type dictTypeSpec struct {
	name   string
	code   string
	remark string
	items  []dictItemSpec
}

type dictItemSpec struct {
	label string
	value string
	sort  int
}

// dictTypeSpecs 与 DOC-04 §7「内置字典」逐条对应。
var dictTypeSpecs = []dictTypeSpec{
	{
		name: "性别", code: "sys_gender", remark: "人员性别枚举",
		items: []dictItemSpec{
			{label: "男", value: "male", sort: 1},
			{label: "女", value: "female", sort: 2},
			{label: "未知", value: "unknown", sort: 3},
		},
	},
	{
		name: "是否", code: "sys_yes_no", remark: "通用布尔语义枚举",
		items: []dictItemSpec{
			{label: "是", value: "yes", sort: 1},
			{label: "否", value: "no", sort: 2},
		},
	},
	{
		name: "大屏主题", code: "bi_screen_theme", remark: "bi_screen.theme 取值说明",
		items: []dictItemSpec{
			{label: "深色", value: "dark", sort: 1},
			{label: "浅色", value: "light", sort: 2},
		},
	},
}

// deptSpec 是一个内置部门，parent 为父部门 name（空串表示根）。
type deptSpec struct {
	name   string
	parent string
	leader string
	sort   int
}

// deptSpecs 与 DOC-04 §7「部门」一致：总公司 → 技术部 / 运营部。
var deptSpecs = []deptSpec{
	{name: "总公司", sort: 1},
	{name: "技术部", parent: "总公司", leader: "dev", sort: 10},
	{name: "运营部", parent: "总公司", sort: 20},
}

// userDeptBinding 是种子账号的默认部门归属（username → 部门 name）。
var userDeptBinding = map[string]string{
	"admin":  "总公司",
	"dev":    "技术部",
	"viewer": "运营部",
}

func SeedBasic(db *gorm.DB) error {
	if err := seedDictTypes(db); err != nil {
		return err
	}
	if err := seedDepts(db); err != nil {
		return err
	}
	return bindSeedUserDepts(db)
}

// seedDictTypes 幂等写入内置字典类型与数据项：类型按 code、数据项按 (dict_type, value) 判存在。
func seedDictTypes(db *gorm.DB) error {
	for _, spec := range dictTypeSpecs {
		var typ entity.SysDictType
		err := db.Unscoped().Where("code = ?", spec.code).First(&typ).Error
		switch {
		case err == nil:
			// 类型已存在：只补缺失的数据项，已删/已改的项不回滚（人工调整不覆盖）。
		case err != gorm.ErrRecordNotFound:
			return fmt.Errorf("读取字典类型 %s 失败: %w", spec.code, err)
		default:
			typ = entity.SysDictType{
				Name:   spec.name,
				Code:   spec.code,
				Remark: spec.remark,
				Status: entity.StatusEnabled,
			}
			if err := db.Create(&typ).Error; err != nil {
				return fmt.Errorf("写入字典类型 %s 失败: %w", spec.code, err)
			}
		}

		for _, item := range spec.items {
			var count int64
			if err := db.Unscoped().Model(&entity.SysDictData{}).
				Where("dict_type = ? AND value = ?", spec.code, item.value).
				Count(&count).Error; err != nil {
				return fmt.Errorf("读取字典 %s 的数据项 %s 失败: %w", spec.code, item.value, err)
			}
			if count > 0 {
				continue
			}
			row := entity.SysDictData{
				DictType: spec.code,
				Label:    item.label,
				Value:    item.value,
				Sort:     item.sort,
				Status:   entity.StatusEnabled,
			}
			if err := db.Create(&row).Error; err != nil {
				return fmt.Errorf("写入字典 %s 的数据项 %s 失败: %w", spec.code, item.value, err)
			}
		}
	}
	return nil
}

// seedDepts 幂等写入部门树：按 name 判存在（种子部门名全站唯一）。
func seedDepts(db *gorm.DB) error {
	ids := make(map[string]uint, len(deptSpecs))
	for _, spec := range deptSpecs {
		var dept entity.SysDept
		err := db.Unscoped().Where("name = ?", spec.name).First(&dept).Error
		switch {
		case err == nil:
			ids[spec.name] = dept.ID
			continue
		case err != gorm.ErrRecordNotFound:
			return fmt.Errorf("读取部门 %s 失败: %w", spec.name, err)
		}

		parentID := ids[spec.parent] // 父部门在本轮先写入，map 里一定有；根部门缺省即 0
		dept = entity.SysDept{
			ParentID: parentID,
			Name:     spec.name,
			Leader:   spec.leader,
			Sort:     spec.sort,
			Status:   entity.StatusEnabled,
		}
		if err := db.Create(&dept).Error; err != nil {
			return fmt.Errorf("写入部门 %s 失败: %w", spec.name, err)
		}
		ids[spec.name] = dept.ID
	}
	return nil
}

// bindSeedUserDepts 把种子账号绑到默认部门：仅当账号存在且 dept_id=0（未分配）时补写。
func bindSeedUserDepts(db *gorm.DB) error {
	for username, deptName := range userDeptBinding {
		var user adminentity.SysUser
		err := db.Unscoped().Where("username = ?", username).First(&user).Error
		if err == gorm.ErrRecordNotFound {
			continue // 账号未种子化（如关闭 seed）时静默跳过
		}
		if err != nil {
			return fmt.Errorf("读取账号 %s 失败: %w", username, err)
		}
		if user.DeptID != 0 {
			continue // 已有归属（含管理员后续调整），不覆盖
		}

		var dept entity.SysDept
		if err := db.Unscoped().Where("name = ?", deptName).First(&dept).Error; err != nil {
			if err == gorm.ErrRecordNotFound {
				continue
			}
			return fmt.Errorf("读取部门 %s 失败: %w", deptName, err)
		}
		if err := db.Model(&adminentity.SysUser{}).Where("id = ?", user.ID).
			Update("dept_id", dept.ID).Error; err != nil {
			return fmt.Errorf("绑定账号 %s 与部门 %s 失败: %w", username, deptName, err)
		}
	}
	return nil
}
