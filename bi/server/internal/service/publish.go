package service

import "context"

// 本文件是投放免登录通道（DOC-04 §3.19）的业务编排：三个只读端点都以
// 「大屏状态 + 投放令牌」自证身份（ScreenService.PublishScreen），取数额外受
// 「该大屏组件实际引用的数据集」白名单约束。
//
// 三端点一律不写库、不碰鉴权上下文（context.Context 而非 gin.Context，DOC-02 §2.1 红线）。

// PublishBatchReq 是投放通道的批量取数请求体（#100）：= 现有 BatchReq 全字段 + 顶层 token。
type PublishBatchReq struct {
	Token string `json:"token"`
	BatchReq
}

// ScreenAnnouncements 声明投放通道需要的公告能力，由同包的 *AnnouncementService 实现。
// 与 OwnerNames 同口径：域之间靠窄接口耦合，投放编排不感知公告的实现细节。
type ScreenAnnouncements interface {
	ActiveForScreen(ctx context.Context, screenID uint) ([]ActiveAnnouncementItem, error)
}

// PublishService 编排 #99 投放视图 / #100 匿名批量取数 / #101 投放页公告。
type PublishService struct {
	screens       *ScreenService
	queries       *QueryService
	announcements ScreenAnnouncements
}

// NewPublishService 由 di 装配（announcements 可为 nil：此时公告端点返回空列表语义由调用方兜底）。
func NewPublishService(screens *ScreenService, queries *QueryService, announcements ScreenAnnouncements) *PublishService {
	return &PublishService{screens: screens, queries: queries, announcements: announcements}
}

// View 投放视图（#99）：出参与 GET /api/screens/{id}/view 逐字段一致。
func (s *PublishService) View(ctx context.Context, codeOrID, token string) (*ScreenView, error) {
	return s.screens.PublishView(ctx, codeOrID, token)
}

// QueryBatch 匿名批量取数（#100）：datasetId 必须落在该大屏引用的数据集集合内，
// 越界项不执行查询、只降级为 {"error":{"code":"B0542",...}}，同批其它项照常返回（§4.3 逐项降级）。
// 白名单由服务端现场从组件推导，前端无法传入。
func (s *PublishService) QueryBatch(ctx context.Context, codeOrID, token string, items []BatchItem) (map[string]any, error) {
	row, err := s.screens.PublishScreen(ctx, codeOrID, token)
	if err != nil {
		return nil, err
	}
	allowed, err := s.screens.ReferencedDatasetIDs(ctx, row.ID)
	if err != nil {
		return nil, err
	}
	return s.queries.QueryBatchScoped(ctx, items, allowed), nil
}

// Announcements 投放页公告（#101）：语义与 #84 /api/announcements/active?screenId= 完全一致。
func (s *PublishService) Announcements(ctx context.Context, codeOrID, token string) ([]ActiveAnnouncementItem, error) {
	row, err := s.screens.PublishScreen(ctx, codeOrID, token)
	if err != nil {
		return nil, err
	}
	if s.announcements == nil {
		return []ActiveAnnouncementItem{}, nil
	}
	return s.announcements.ActiveForScreen(ctx, row.ID)
}
