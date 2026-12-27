package service

import (
	"context"
	"strconv"
	"strings"
	"time"

	"bi/internal/bizcode"
	"bi/internal/model/entity"
	"bi/internal/repository"
	"kama/backend/pkg/errcode"
	"kama/backend/pkg/pagex"
)

// 字典字段取值边界（DOC-04 §3.17）。
const (
	MaxDictNameLen = 64
	MaxDictCodeLen = 64
	MaxDictRemark  = 255
)

// DictTypeItem 是字典类型出参（DOC-04 §3.17 #90）。
type DictTypeItem struct {
	ID        uint      `json:"id"`
	Name      string    `json:"name"`
	Code      string    `json:"code"`
	Remark    string    `json:"remark"`
	Status    int       `json:"status"`
	CreatedAt time.Time `json:"createdAt"`
	UpdatedAt time.Time `json:"updatedAt"`
}

// DictTypeListQuery 是类型列表入参。
type DictTypeListQuery struct {
	Page    pagex.Page
	Keyword string
	Status  *int
}

// CreateDictTypeReq 对应 #91。code 创建后不可修改，因此 Update 请求不含该字段。
type CreateDictTypeReq struct {
	Name   string `json:"name"`
	Code   string `json:"code"`
	Remark string `json:"remark"`
	Status *int   `json:"status"`
}

// UpdateDictTypeReq 对应 #92：只允许改名称 / 备注 / 状态。
type UpdateDictTypeReq struct {
	Name   string `json:"name"`
	Remark string `json:"remark"`
	Status *int   `json:"status"`
}

// DictDataItem 是字典数据项出参（DOC-04 §3.17 #94）。
type DictDataItem struct {
	ID       uint   `json:"id"`
	DictType string `json:"dictType"`
	Label    string `json:"label"`
	Value    string `json:"value"`
	Sort     int    `json:"sort"`
	Remark   string `json:"remark"`
	Status   int    `json:"status"`
}

// CreateDictDataReq 对应 #95。
type CreateDictDataReq struct {
	DictType string `json:"dictType"`
	Label    string `json:"label"`
	Value    string `json:"value"`
	Sort     int    `json:"sort"`
	Remark   string `json:"remark"`
	Status   *int   `json:"status"`
}

// UpdateDictDataReq 对应 #96：数据项不可换类型，故不含 dictType。
type UpdateDictDataReq struct {
	Label  string `json:"label"`
	Value  string `json:"value"`
	Sort   int    `json:"sort"`
	Remark string `json:"remark"`
	Status *int   `json:"status"`
}

// DictDataOption 是业务下拉项（#98）：只含渲染所需的 label/value。
type DictDataOption struct {
	Label string `json:"label"`
	Value string `json:"value"`
}

// DictService 负责字典类型与数据项的全部业务规则。
type DictService struct {
	dicts *repository.DictRepo
}

func NewDictService(dicts *repository.DictRepo) *DictService { return &DictService{dicts: dicts} }

func errDictTypeNotFound() *errcode.BizError { return errcode.New(bizcode.B0526) }
func errDictDataNotFound() *errcode.BizError { return errcode.New(bizcode.B0527) }

// ListTypes 分页查询字典类型。
func (s *DictService) ListTypes(ctx context.Context, q *DictTypeListQuery) (*pagex.PageResult[DictTypeItem], error) {
	if q == nil {
		q = &DictTypeListQuery{}
	}
	page := q.Page
	page.Normalize()

	rows, total, err := s.dicts.ListTypes(ctx, page, repository.DictFilter{
		Keyword: strings.TrimSpace(q.Keyword),
		Status:  q.Status,
	})
	if err != nil {
		return nil, unexpected(err)
	}
	list := make([]DictTypeItem, 0, len(rows))
	for i := range rows {
		list = append(list, toDictTypeItem(&rows[i]))
	}
	out := pagex.NewPageResult(list, total, page)
	return &out, nil
}

// GetType 返回单个字典类型。
func (s *DictService) GetType(ctx context.Context, id uint) (*DictTypeItem, error) {
	row, err := s.dicts.FindTypeByID(ctx, id)
	if err != nil {
		if biz, hit := notFoundErr(err, "字典类型", id); hit {
			return nil, biz
		}
		return nil, unexpected(err)
	}
	item := toDictTypeItem(row)
	return &item, nil
}

// CreateType 新增字典类型，code 全局唯一（B0532）。
func (s *DictService) CreateType(ctx context.Context, req *CreateDictTypeReq) (*DictTypeItem, error) {
	if req == nil {
		return nil, ParamErr(FieldError{Field: "body", Message: "请求体不能为空"})
	}
	if fields := validateDictType(req.Name, req.Code, req.Remark, req.Status); len(fields) > 0 {
		return nil, ParamErr(fields...)
	}
	code := strings.TrimSpace(req.Code)
	dup, err := s.dicts.CountTypeByCode(ctx, code, 0)
	if err != nil {
		return nil, unexpected(err)
	}
	if dup > 0 {
		return nil, errcode.New(bizcode.B0532, errcode.WithMsg("字典类型编码 "+code+" 已存在"))
	}

	row := &entity.SysDictType{
		Name:   strings.TrimSpace(req.Name),
		Code:   code,
		Remark: strings.TrimSpace(req.Remark),
		Status: statusOrDefault(req.Status),
	}
	if err := s.dicts.CreateType(ctx, row); err != nil {
		return nil, unexpected(err)
	}
	item := toDictTypeItem(row)
	return &item, nil
}

// UpdateType 修改字典类型（不含 code，杜绝悬空数据项，DOC-04 §3.17）。
func (s *DictService) UpdateType(ctx context.Context, id uint, req *UpdateDictTypeReq) (*DictTypeItem, error) {
	if req == nil {
		return nil, ParamErr(FieldError{Field: "body", Message: "请求体不能为空"})
	}
	cur, err := s.dicts.FindTypeByID(ctx, id)
	if err != nil {
		if biz, hit := notFoundErr(err, "字典类型", id); hit {
			return nil, biz
		}
		return nil, unexpected(err)
	}
	status := cur.Status
	if req.Status != nil {
		status = *req.Status
	}
	var fields []FieldError
	if reason := requiredLen(req.Name, MaxDictNameLen, "名称"); reason != "" {
		fields = append(fields, FieldError{Field: "name", Message: reason})
	}
	if len([]rune(strings.TrimSpace(req.Remark))) > MaxDictRemark {
		fields = append(fields, FieldError{Field: "remark", Message: "备注长度不能超过 255"})
	}
	if status != entity.StatusEnabled && status != entity.StatusDisabled {
		fields = append(fields, FieldError{Field: "status", Message: "status 仅接受 0（禁用）或 1（启用）"})
	}
	if len(fields) > 0 {
		return nil, ParamErr(fields...)
	}

	cols := map[string]any{
		"name":   strings.TrimSpace(req.Name),
		"remark": strings.TrimSpace(req.Remark),
	}
	if req.Status != nil {
		cols["status"] = *req.Status
	}
	if err := s.dicts.UpdateType(ctx, id, cols); err != nil {
		return nil, unexpected(err)
	}
	return s.GetType(ctx, id)
}

// DeleteType 删除字典类型，仓储层在同一事务内级联软删数据项。
func (s *DictService) DeleteType(ctx context.Context, id uint) error {
	if _, err := s.GetType(ctx, id); err != nil {
		return err
	}
	if err := s.dicts.DeleteType(ctx, id); err != nil {
		return unexpected(err)
	}
	return nil
}

// ListData 返回某类型的全部数据项（管理视图，含禁用）。
func (s *DictService) ListData(ctx context.Context, dictType string) ([]DictDataItem, error) {
	dictType = strings.TrimSpace(dictType)
	if dictType == "" {
		return nil, ParamErr(FieldError{Field: "type", Message: "type 不能为空"})
	}
	if _, err := s.dicts.FindTypeByCode(ctx, dictType); err != nil {
		return nil, errDictTypeNotFound()
	}
	rows, err := s.dicts.ListDataByType(ctx, dictType)
	if err != nil {
		return nil, unexpected(err)
	}
	items := make([]DictDataItem, 0, len(rows))
	for i := range rows {
		items = append(items, toDictDataItem(&rows[i]))
	}
	return items, nil
}

// CreateData 新增数据项：类型必须存在（B0526），同类型内 value 唯一（B0533）。
func (s *DictService) CreateData(ctx context.Context, req *CreateDictDataReq) (*DictDataItem, error) {
	if req == nil {
		return nil, ParamErr(FieldError{Field: "body", Message: "请求体不能为空"})
	}
	if fields := validateDictData(req.DictType, req.Label, req.Value, req.Remark, req.Status); len(fields) > 0 {
		return nil, ParamErr(fields...)
	}
	dictType := strings.TrimSpace(req.DictType)
	if _, err := s.dicts.FindTypeByCode(ctx, dictType); err != nil {
		return nil, errDictTypeNotFound()
	}
	value := strings.TrimSpace(req.Value)
	dup, err := s.dicts.CountDataByValue(ctx, dictType, value, 0)
	if err != nil {
		return nil, unexpected(err)
	}
	if dup > 0 {
		return nil, errcode.New(bizcode.B0533, errcode.WithMsg("键值 "+value+" 在该字典类型下已存在"))
	}

	row := &entity.SysDictData{
		DictType: dictType,
		Label:    strings.TrimSpace(req.Label),
		Value:    value,
		Sort:     req.Sort,
		Remark:   strings.TrimSpace(req.Remark),
		Status:   statusOrDefault(req.Status),
	}
	if err := s.dicts.CreateData(ctx, row); err != nil {
		return nil, unexpected(err)
	}
	item := toDictDataItem(row)
	return &item, nil
}

// UpdateData 修改数据项（不可换类型，DOC-04 §3.17）。
func (s *DictService) UpdateData(ctx context.Context, id uint, req *UpdateDictDataReq) (*DictDataItem, error) {
	if req == nil {
		return nil, ParamErr(FieldError{Field: "body", Message: "请求体不能为空"})
	}
	cur, err := s.dicts.FindDataByID(ctx, id)
	if err != nil {
		if biz, hit := notFoundErr(err, "字典数据", id); hit {
			return nil, biz
		}
		return nil, unexpected(err)
	}
	status := cur.Status
	if req.Status != nil {
		status = *req.Status
	}
	var fields []FieldError
	if reason := requiredLen(req.Label, MaxDictNameLen, "显示名称"); reason != "" {
		fields = append(fields, FieldError{Field: "label", Message: reason})
	}
	if reason := requiredLen(req.Value, MaxDictNameLen, "键值"); reason != "" {
		fields = append(fields, FieldError{Field: "value", Message: reason})
	}
	if len([]rune(strings.TrimSpace(req.Remark))) > MaxDictRemark {
		fields = append(fields, FieldError{Field: "remark", Message: "备注长度不能超过 255"})
	}
	if status != entity.StatusEnabled && status != entity.StatusDisabled {
		fields = append(fields, FieldError{Field: "status", Message: "status 仅接受 0（禁用）或 1（启用）"})
	}
	if len(fields) > 0 {
		return nil, ParamErr(fields...)
	}

	value := strings.TrimSpace(req.Value)
	dup, err := s.dicts.CountDataByValue(ctx, cur.DictType, value, id)
	if err != nil {
		return nil, unexpected(err)
	}
	if dup > 0 {
		return nil, errcode.New(bizcode.B0533, errcode.WithMsg("键值 "+value+" 在该字典类型下已存在"))
	}

	cols := map[string]any{
		"label":  strings.TrimSpace(req.Label),
		"value":  value,
		"sort":   req.Sort,
		"remark": strings.TrimSpace(req.Remark),
	}
	if req.Status != nil {
		cols["status"] = *req.Status
	}
	if err := s.dicts.UpdateData(ctx, id, cols); err != nil {
		return nil, unexpected(err)
	}
	row, err := s.dicts.FindDataByID(ctx, id)
	if err != nil {
		return nil, unexpected(err)
	}
	item := toDictDataItem(row)
	return &item, nil
}

// DeleteData 软删数据项。
func (s *DictService) DeleteData(ctx context.Context, id uint) error {
	if _, err := s.dicts.FindDataByID(ctx, id); err != nil {
		if _, hit := notFoundErr(err, "字典数据", id); hit {
			return errDictDataNotFound()
		}
		return unexpected(err)
	}
	if err := s.dicts.DeleteData(ctx, id); err != nil {
		return unexpected(err)
	}
	return nil
}

// DataOptions 业务下拉取数（#98）：仅启用项，类型不存在或为空时返回空切片而非报错。
func (s *DictService) DataOptions(ctx context.Context, dictType string) ([]DictDataOption, error) {
	dictType = strings.TrimSpace(dictType)
	if dictType == "" {
		return []DictDataOption{}, nil
	}
	rows, err := s.dicts.ListEnabledDataByType(ctx, dictType)
	if err != nil {
		return nil, unexpected(err)
	}
	items := make([]DictDataOption, 0, len(rows))
	for _, row := range rows {
		items = append(items, DictDataOption{Label: row.Label, Value: row.Value})
	}
	return items, nil
}

func toDictTypeItem(t *entity.SysDictType) DictTypeItem {
	return DictTypeItem{
		ID: t.ID, Name: t.Name, Code: t.Code,
		Remark: t.Remark, Status: t.Status,
		CreatedAt: t.CreatedAt, UpdatedAt: t.UpdatedAt,
	}
}

func toDictDataItem(d *entity.SysDictData) DictDataItem {
	return DictDataItem{
		ID: d.ID, DictType: d.DictType, Label: d.Label, Value: d.Value,
		Sort: d.Sort, Remark: d.Remark, Status: d.Status,
	}
}

// statusOrDefault：Status 指针缺省即启用（与"建了就能用"的直觉一致，禁用须显式传 0）。
func statusOrDefault(status *int) int {
	if status != nil {
		return *status
	}
	return entity.StatusEnabled
}

// requiredLen 校验"必填 + 最大长度"，返回空串表示通过。
func requiredLen(s string, max int, field string) string {
	s = strings.TrimSpace(s)
	switch {
	case s == "":
		return field + "不能为空"
	case len([]rune(s)) > max:
		return field + "长度不能超过 " + strconv.Itoa(max)
	}
	return ""
}

// validateDictType 收集字典类型字段校验错误；code 规则见 DOC-04 §3.17。
func validateDictType(name, code, remark string, status *int) []FieldError {
	var fields []FieldError
	if reason := requiredLen(name, MaxDictNameLen, "名称"); reason != "" {
		fields = append(fields, FieldError{Field: "name", Message: reason})
	}
	if reason := validateDictCode(code); reason != "" {
		fields = append(fields, FieldError{Field: "code", Message: reason})
	}
	if len([]rune(strings.TrimSpace(remark))) > MaxDictRemark {
		fields = append(fields, FieldError{Field: "remark", Message: "备注长度不能超过 255"})
	}
	if status != nil && *status != entity.StatusEnabled && *status != entity.StatusDisabled {
		fields = append(fields, FieldError{Field: "status", Message: "status 仅接受 0（禁用）或 1（启用）"})
	}
	return fields
}

// validateDictCode 校验类型编码：字母开头、仅字母/数字/下划线、≤64。
// 编码会出现在前端枚举引用与日志里，收紧字符集避免下游转义与误用。
func validateDictCode(code string) string {
	code = strings.TrimSpace(code)
	if code == "" {
		return "编码不能为空"
	}
	if len(code) > MaxDictCodeLen {
		return "编码长度不能超过 " + strconv.Itoa(MaxDictCodeLen)
	}
	for i := 0; i < len(code); i++ {
		c := code[i]
		ok := c >= 'a' && c <= 'z' || c >= 'A' && c <= 'Z' || c >= '0' && c <= '9' || c == '_'
		if !ok {
			return "编码只允许字母、数字与下划线"
		}
		if i == 0 && c >= '0' && c <= '9' {
			return "编码必须以字母开头"
		}
	}
	return ""
}

func validateDictData(dictType, label, value, remark string, status *int) []FieldError {
	var fields []FieldError
	if strings.TrimSpace(dictType) == "" {
		fields = append(fields, FieldError{Field: "dictType", Message: "字典类型不能为空"})
	}
	if reason := requiredLen(label, MaxDictNameLen, "显示名称"); reason != "" {
		fields = append(fields, FieldError{Field: "label", Message: reason})
	}
	if reason := requiredLen(value, MaxDictNameLen, "键值"); reason != "" {
		fields = append(fields, FieldError{Field: "value", Message: reason})
	}
	if len([]rune(strings.TrimSpace(remark))) > MaxDictRemark {
		fields = append(fields, FieldError{Field: "remark", Message: "备注长度不能超过 255"})
	}
	if status != nil && *status != entity.StatusEnabled && *status != entity.StatusDisabled {
		fields = append(fields, FieldError{Field: "status", Message: "status 仅接受 0（禁用）或 1（启用）"})
	}
	return fields
}
