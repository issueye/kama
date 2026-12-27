package setup

import (
	"context"
	"errors"
	"strings"

	"kama/backend/pkg/adminserver/builtin/rbac"
	"kama/backend/pkg/adminserver/config"
	"kama/backend/pkg/adminserver/model/entity"
	"kama/backend/pkg/adminserver/repository"
	"kama/backend/pkg/adminserver/service"
	"kama/backend/pkg/dbcfg"
	"kama/backend/pkg/errcode"
	"kama/backend/pkg/hashx"
	"kama/backend/pkg/logx"
)

// Service 负责「首次初始化引导」：
// 步骤 1 数据库配置：未配置数据库（引导模式）时，通过 /setup/db 测试并保存配置，
// 保存后服务自动重启使新数据库生效；
// 步骤 2 创建首个管理员账号：通过 /setup 创建并绑定 admin 角色。
type Service struct {
	cfg   *config.Config
	users *rbac.UserRepo
	roles *rbac.RoleRepo
	audit service.AuditLogger
}

func NewService(cfg *config.Config, users *rbac.UserRepo, roles *rbac.RoleRepo, audit service.AuditLogger) *Service {
	return &Service{
		cfg:   cfg,
		users: users,
		roles: roles,
		audit: audit,
	}
}

// SetupStatusResp 对应 GET /api/setup/status。
type SetupStatusResp struct {
	Initialized  bool   `json:"initialized"`
	UserCount    int64  `json:"userCount"`
	DbConfigured bool   `json:"dbConfigured"`
	Driver       string `json:"driver"`
	Display      string `json:"display"`
}

// SetupReq 对应 POST /api/setup。
type SetupReq struct {
	Username string `json:"username"`
	Password string `json:"password"`
	Nickname string `json:"nickname"`
}

// DbTestResp 对应 POST /api/setup/db-test。
type DbTestResp struct {
	Ok        bool   `json:"ok"`
	Driver    string `json:"driver"`
	Display   string `json:"display"`
	LatencyMs int64  `json:"latencyMs"`
}

// DbSaveResp 对应 POST /api/setup/db。
type DbSaveResp struct {
	Saved      bool   `json:"saved"`
	Restarting bool   `json:"restarting"`
	Driver     string `json:"driver"`
	Display    string `json:"display"`
}

// Status 返回初始化状态
func (s *Service) Status(ctx context.Context) (*SetupStatusResp, error) {
	count, err := s.users.CountUsers(ctx)
	if err != nil {
		return nil, service.Unexpected(err)
	}
	return &SetupStatusResp{
		Initialized:  count > 0,
		UserCount:    count,
		DbConfigured: !s.cfg.Bootstrap(),
		Driver:       s.cfg.Database.Driver,
		Display:      s.cfg.Database.Display,
	}, nil
}

// DbTest 按表单参数测试数据库连通性（不落盘）
func (s *Service) DbTest(ctx context.Context, form *dbcfg.Form) (*DbTestResp, error) {
	if form == nil {
		return nil, service.ParamErr(service.FieldError{Field: "body", Message: "请求体不能为空"})
	}
	dsn, err := form.DSN()
	if err != nil {
		return nil, service.ParamErr(service.FieldError{Field: "driver", Message: err.Error()})
	}
	latency, err := dbcfg.Ping(form.Driver, dsn)
	if err != nil {
		return nil, errcode.New(errcode.B0100, errcode.WithMsg("连接测试失败："+err.Error()))
	}
	return &DbTestResp{
		Ok:        true,
		Driver:    strings.ToLower(strings.TrimSpace(form.Driver)),
		Display:   form.Display(),
		LatencyMs: latency.Milliseconds(),
	}, nil
}

// SaveDbConfig 校验并测试数据库配置，随后写入覆盖文件（db.generated.yaml）
func (s *Service) SaveDbConfig(ctx context.Context, form *dbcfg.Form) (*DbSaveResp, error) {
	if form == nil {
		return nil, service.ParamErr(service.FieldError{Field: "body", Message: "请求体不能为空"})
	}
	count, err := s.users.CountUsers(ctx)
	if err != nil {
		return nil, service.Unexpected(err)
	}
	if count > 0 {
		return nil, errcode.New(errcode.B0533)
	}

	dsn, err := form.DSN()
	if err != nil {
		return nil, service.ParamErr(service.FieldError{Field: "driver", Message: err.Error()})
	}
	if _, err := dbcfg.Ping(form.Driver, dsn); err != nil {
		return nil, errcode.New(errcode.B0100, errcode.WithMsg("连接测试失败："+err.Error()))
	}

	driver := strings.ToLower(strings.TrimSpace(form.Driver))
	display := form.Display()
	if err := s.cfg.SaveDbOverlay(driver, dsn, display); err != nil {
		return nil, service.Unexpected(err)
	}
	logx.L().Info("初始化向导保存数据库配置", "driver", driver, "display", display, "overlay", s.cfg.OverlayPath)
	return &DbSaveResp{Saved: true, Driver: driver, Display: display}, nil
}

// Initialize 创建首个超级管理员账号
func (s *Service) Initialize(ctx context.Context, req *SetupReq, ip string) (*rbac.UserView, error) {
	if req == nil {
		return nil, service.ParamErr(service.FieldError{Field: "body", Message: "请求体不能为空"})
	}
	username, fieldErr := service.NormalizeUsername(req.Username)
	if fieldErr != nil {
		return nil, service.ParamErr(*fieldErr)
	}
	if reason := service.PasswordWeakness(req.Password); reason != "" {
		return nil, service.ParamErr(service.FieldError{Field: "password", Message: reason})
	}
	if s.cfg.Bootstrap() {
		return nil, errcode.New(errcode.B0532)
	}

	count, err := s.users.CountUsers(ctx)
	if err != nil {
		return nil, service.Unexpected(err)
	}
	if count > 0 {
		return nil, errcode.New(errcode.B0530)
	}
	dup, err := s.users.CountByUsername(ctx, username, 0)
	if err != nil {
		return nil, service.Unexpected(err)
	}
	if dup > 0 {
		return nil, errcode.New(errcode.A0420)
	}

	adminRole, err := s.roles.FindByCode(ctx, entity.RoleAdmin)
	if err != nil {
		if errors.Is(err, repository.ErrNotFound) {
			return nil, errcode.New(errcode.B0100, errcode.WithMsg("内置 admin 角色缺失，请检查种子数据配置（database.seed）"))
		}
		return nil, service.Unexpected(err)
	}

	hash, err := hashx.Hash(req.Password)
	if err != nil {
		return nil, service.Unexpected(err)
	}
	user := &entity.SysUser{
		Username: username,
		Password: hash,
		Nickname: strings.TrimSpace(req.Nickname),
		Status:   entity.StatusEnabled,
		Remark:   "初始化向导创建的管理员账号",
	}
	if user.Nickname == "" {
		user.Nickname = username
	}
	if err := s.users.Create(ctx, user, []uint{adminRole.ID}); err != nil {
		if errors.Is(err, repository.ErrDuplicate) {
			return nil, errcode.New(errcode.A0420)
		}
		return nil, service.Unexpected(err)
	}
	service.AuditLog(ctx, s.audit, user.Username, service.ActSetupInit, "完成系统初始化，创建管理员 "+user.Username, ip)
	logx.L().Info("系统初始化完成", "admin", user.Username, "role", entity.RoleAdmin)

	briefs, err := s.users.ListRoleBriefByUserID(ctx, user.ID)
	if err != nil {
		return nil, service.Unexpected(err)
	}
	out := rbac.ToUserView(*user, briefs)
	return &out, nil
}
