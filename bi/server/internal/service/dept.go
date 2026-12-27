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
)

// 部门字段取值边界（DOC-04 §3.18）。
const (
	MaxDeptNameLen = 64
	MaxDeptLeader  = 64
	MaxDeptPhone   = 32
	MaxDeptEmail   = 128
)

// DeptItem 是部门节点出参：管理树（#85）与业务下拉（#89 options）共用实体字段，
// children 仅在 Tree 输出中填充。
type DeptItem struct {
	ID        uint       `json:"id"`
	ParentID  uint       `json:"parentId"`
	Name      string     `json:"name"`
	Leader    string     `json:"leader"`
	Phone     string     `json:"phone"`
	Email     string     `json:"email"`
	Sort      int        `json:"sort"`
	Status    int        `json:"status"`
	CreatedAt time.Time  `json:"createdAt"`
	UpdatedAt time.Time  `json:"updatedAt"`
	Children  []DeptItem `json:"children"`
}

// DeptOption 是部门下拉项（#89）：pathName 为自根而来的全路径名，扁平列表即可直接喂 Select。
type DeptOption struct {
	ID       uint   `json:"id"`
	ParentID uint   `json:"parentId"`
	Name     string `json:"name"`
	PathName string `json:"pathName"`
}

// DeptPayload 是新增 / 修改部门的请求体（#86/#87）。
type DeptPayload struct {
	ParentID uint   `json:"parentId"`
	Name     string `json:"name"`
	Leader   string `json:"leader"`
	Phone    string `json:"phone"`
	Email    string `json:"email"`
	Sort     int    `json:"sort"`
	Status   *int   `json:"status"`
}

// DeptService 负责部门树的全部业务规则。
type DeptService struct {
	depts *repository.DeptRepo
}

func NewDeptService(depts *repository.DeptRepo) *DeptService { return &DeptService{depts: depts} }

func errDeptNotFound() *errcode.BizError { return errcode.New(bizcode.B0528) }

// Tree 返回全量部门树（含禁用节点，管理视图）。
func (s *DeptService) Tree(ctx context.Context) ([]DeptItem, error) {
	rows, err := s.depts.ListAll(ctx)
	if err != nil {
		return nil, unexpected(err)
	}
	return toDeptTree(repository.BuildDeptTree(rows)), nil
}

// Options 返回启用部门的扁平下拉列表，pathName 形如「总公司 / 技术部」。
func (s *DeptService) Options(ctx context.Context) ([]DeptOption, error) {
	rows, err := s.depts.ListAll(ctx)
	if err != nil {
		return nil, unexpected(err)
	}

	// id → 自根路径名。ListAll 按 parent_id 升序返回，父节点的路径名必先就绪。
	names := make(map[uint]string, len(rows))
	options := make([]DeptOption, 0, len(rows))
	for i := range rows {
		row := &rows[i]
		path := row.Name
		if parent, ok := names[row.ParentID]; ok && row.ParentID != 0 {
			path = parent + " / " + row.Name
		}
		names[row.ID] = path
		if row.Status != entity.StatusEnabled {
			continue
		}
		options = append(options, DeptOption{
			ID: row.ID, ParentID: row.ParentID, Name: row.Name, PathName: path,
		})
	}
	return options, nil
}

// Create 新增部门（#86）。
func (s *DeptService) Create(ctx context.Context, req *DeptPayload) (*DeptItem, error) {
	if req == nil {
		return nil, ParamErr(FieldError{Field: "body", Message: "请求体不能为空"})
	}
	if fields := s.validatePayload(ctx, req, 0); len(fields) > 0 {
		return nil, ParamErr(fields...)
	}
	if req.ParentID != 0 {
		if _, err := s.depts.FindByID(ctx, req.ParentID); err != nil {
			return nil, errDeptNotFound()
		}
	}

	row := &entity.SysDept{
		ParentID: req.ParentID,
		Name:     strings.TrimSpace(req.Name),
		Leader:   strings.TrimSpace(req.Leader),
		Phone:    strings.TrimSpace(req.Phone),
		Email:    strings.TrimSpace(req.Email),
		Sort:     req.Sort,
		Status:   statusOrDefault(req.Status),
	}
	if err := s.depts.Create(ctx, row); err != nil {
		return nil, unexpected(err)
	}
	return deptItemOf(row), nil
}

// Update 修改部门（#87）。parentId 变更必须落在"非自身且非后代"上（B0531），否则树会成环。
func (s *DeptService) Update(ctx context.Context, id uint, req *DeptPayload) (*DeptItem, error) {
	if req == nil {
		return nil, ParamErr(FieldError{Field: "body", Message: "请求体不能为空"})
	}
	cur, err := s.depts.FindByID(ctx, id)
	if err != nil {
		if biz, hit := notFoundErr(err, "部门", id); hit {
			return nil, biz
		}
		return nil, unexpected(err)
	}
	if fields := s.validatePayload(ctx, req, id); len(fields) > 0 {
		return nil, ParamErr(fields...)
	}
	if req.ParentID != cur.ParentID {
		if req.ParentID == id {
			return nil, errcode.New(bizcode.B0531)
		}
		if req.ParentID != 0 {
			if _, err := s.depts.FindByID(ctx, req.ParentID); err != nil {
				return nil, errDeptNotFound()
			}
			descendant, err := s.isDescendant(ctx, id, req.ParentID)
			if err != nil {
				return nil, unexpected(err)
			}
			if descendant {
				return nil, errcode.New(bizcode.B0531)
			}
		}
	}

	cols := map[string]any{
		"parent_id": req.ParentID,
		"name":      strings.TrimSpace(req.Name),
		"leader":    strings.TrimSpace(req.Leader),
		"phone":     strings.TrimSpace(req.Phone),
		"email":     strings.TrimSpace(req.Email),
		"sort":      req.Sort,
	}
	if req.Status != nil {
		cols["status"] = *req.Status
	}
	if err := s.depts.Update(ctx, id, cols); err != nil {
		return nil, unexpected(err)
	}
	row, err := s.depts.FindByID(ctx, id)
	if err != nil {
		return nil, unexpected(err)
	}
	return deptItemOf(row), nil
}

// Delete 软删部门（#88）：存在子部门（B0529）或仍有用户归属（B0530）均拒绝。
func (s *DeptService) Delete(ctx context.Context, id uint) error {
	if _, err := s.depts.FindByID(ctx, id); err != nil {
		if _, hit := notFoundErr(err, "部门", id); hit {
			return errDeptNotFound()
		}
		return unexpected(err)
	}
	children, err := s.depts.CountChildren(ctx, id)
	if err != nil {
		return unexpected(err)
	}
	if children > 0 {
		return errcode.New(bizcode.B0529)
	}
	users, err := s.depts.CountUsers(ctx, id)
	if err != nil {
		return unexpected(err)
	}
	if users > 0 {
		return errcode.New(bizcode.B0530, errcode.WithMsg(
			"部门下仍有 "+strconv.FormatUint(uint64(users), 10)+" 个用户，请先转移"))
	}
	if err := s.depts.Delete(ctx, id); err != nil {
		return unexpected(err)
	}
	return nil
}

// validatePayload 收集部门字段校验错误。excludeID 用于更新时把自身排除出同级重名检查。
func (s *DeptService) validatePayload(ctx context.Context, req *DeptPayload, excludeID uint) []FieldError {
	var fields []FieldError
	if reason := requiredLen(req.Name, MaxDeptNameLen, "名称"); reason != "" {
		fields = append(fields, FieldError{Field: "name", Message: reason})
	}
	if r := []rune(strings.TrimSpace(req.Leader)); len(r) > MaxDeptLeader {
		fields = append(fields, FieldError{Field: "leader", Message: "负责人长度不能超过 64"})
	}
	if r := []rune(strings.TrimSpace(req.Phone)); len(r) > MaxDeptPhone {
		fields = append(fields, FieldError{Field: "phone", Message: "联系电话长度不能超过 32"})
	}
	if r := []rune(strings.TrimSpace(req.Email)); len(r) > MaxDeptEmail {
		fields = append(fields, FieldError{Field: "email", Message: "邮箱长度不能超过 128"})
	}
	if req.Status != nil && *req.Status != entity.StatusEnabled && *req.Status != entity.StatusDisabled {
		fields = append(fields, FieldError{Field: "status", Message: "status 仅接受 0（禁用）或 1（启用）"})
	}
	if name := strings.TrimSpace(req.Name); name != "" {
		dup, err := s.depts.CountByName(ctx, req.ParentID, name, excludeID)
		if err != nil {
			fields = append(fields, FieldError{Field: "name", Message: "同级部门重名校验失败"})
		} else if dup > 0 {
			fields = append(fields, FieldError{Field: "name", Message: "同级部门下已存在同名部门"})
		}
	}
	return fields
}

// isDescendant 判断 target 是否位于 root 的子树中（root != target 场景由调用方先排除）。
// 数据量级是"部门数"，全量载入内存逐层下探即可，无需递归 SQL（四种方言写法还各不相同）。
func (s *DeptService) isDescendant(ctx context.Context, root, target uint) (bool, error) {
	rows, err := s.depts.ListAll(ctx)
	if err != nil {
		return false, err
	}
	childrenOf := make(map[uint][]uint, len(rows))
	for _, d := range rows {
		childrenOf[d.ParentID] = append(childrenOf[d.ParentID], d.ID)
	}
	stack := append([]uint(nil), childrenOf[root]...)
	for len(stack) > 0 {
		id := stack[len(stack)-1]
		stack = stack[:len(stack)-1]
		if id == target {
			return true, nil
		}
		stack = append(stack, childrenOf[id]...)
	}
	return false, nil
}

func deptItemOf(d *entity.SysDept) *DeptItem {
	return &DeptItem{
		ID: d.ID, ParentID: d.ParentID, Name: d.Name,
		Leader: d.Leader, Phone: d.Phone, Email: d.Email,
		Sort: d.Sort, Status: d.Status,
		CreatedAt: d.CreatedAt, UpdatedAt: d.UpdatedAt,
		Children: []DeptItem{},
	}
}

func toDeptTree(nodes []repository.DeptTreeNode) []DeptItem {
	out := make([]DeptItem, 0, len(nodes))
	for _, n := range nodes {
		item := deptItemOf(&n.Dept)
		item.Children = toDeptTree(n.Children)
		out = append(out, *item)
	}
	return out
}
