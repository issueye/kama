package service

import (
	"context"
	"sort"
	"time"

	"license/internal/model/entity"
	"license/internal/repository"
)

// DashboardService 负责工作台统计：总量/在期/已到期/永久/已撤销、版本与产品分布、
// 临期与最新授权、产品与客户数、密钥状态。接入框架后「最近审计」由框架工作台内核提供。
type DashboardService struct {
	licenses     *repository.LicenseRepo
	keys         *KeyService
	productRepo  *repository.ProductRepo
	customerRepo *repository.CustomerRepo
}

func NewDashboardService(licenses *repository.LicenseRepo, keys *KeyService, products *repository.ProductRepo, customers *repository.CustomerRepo) *DashboardService {
	return &DashboardService{licenses: licenses, keys: keys, productRepo: products, customerRepo: customers}
}

// DashboardStats 是工作台的数字概览。
type DashboardStats struct {
	Total      int            `json:"total"`
	Active     int            `json:"active"`
	Expired    int            `json:"expired"`
	Permanent  int            `json:"permanent"`
	Revoked    int            `json:"revoked"`
	ByEdition  map[string]int `json:"byEdition"`
	ByProduct  map[string]int `json:"byProduct"`
	ExpiringIn int            `json:"expiringInDays"`
	Products   int64          `json:"products"`
	Customers  int64          `json:"customers"`
}

// DashboardResp 对应 GET /api/dashboard 的授权域贡献（recentAudit 由框架内核提供，不在此结构）。
type DashboardResp struct {
	Stats        DashboardStats       `json:"stats"`
	ExpiringSoon []LicenseSummaryView `json:"expiringSoon"`
	Recent       []LicenseSummaryView `json:"recent"`
	Key          *KeyStatusView       `json:"key"`
}

// Overview 一次取齐工作台数据。离线签发场景授权量小，全量读出后内存聚合。
// 已撤销的记录计入 Total/Revoked 与分布，但不算在期、不进临期列表。
func (s *DashboardService) Overview(ctx context.Context) (*DashboardResp, error) {
	now := time.Now()
	horizon := now.AddDate(0, 0, 30)
	out := &DashboardResp{
		Stats:        DashboardStats{ByEdition: map[string]int{}, ByProduct: map[string]int{}, ExpiringIn: 30},
		ExpiringSoon: []LicenseSummaryView{},
		Recent:       []LicenseSummaryView{},
		Key:          s.keys.Status(),
	}

	records, err := s.licenses.ListAll(ctx)
	if err != nil {
		return nil, unexpected(err)
	}
	for i := range records {
		rec := &records[i]
		out.Stats.Total++
		out.Stats.ByEdition[rec.Edition]++
		out.Stats.ByProduct[rec.System]++
		if rec.Status == entity.LicenseStatusRevoked {
			out.Stats.Revoked++
			continue
		}
		sum := newSummary(rec)
		sum.ProductName = rec.System
		switch {
		case rec.ExpiresAt == nil:
			out.Stats.Permanent++
			out.Stats.Active++
		case now.After(*rec.ExpiresAt):
			out.Stats.Expired++
		case rec.ExpiresAt.Before(horizon):
			out.Stats.Active++
			out.ExpiringSoon = append(out.ExpiringSoon, sum)
		default:
			out.Stats.Active++
		}
		out.Recent = append(out.Recent, sum)
	}
	// expiringSoon 按到期时间升序取前 5；recent 按 CreatedAt 倒序取前 5。
	sort.Slice(out.ExpiringSoon, func(i, j int) bool {
		a, b := out.ExpiringSoon[i].ExpiresAt, out.ExpiringSoon[j].ExpiresAt
		return a != nil && b != nil && a.Before(*b)
	})
	if len(out.ExpiringSoon) > 5 {
		out.ExpiringSoon = out.ExpiringSoon[:5]
	}
	sort.Slice(out.Recent, func(i, j int) bool {
		return out.Recent[i].CreatedAt.After(out.Recent[j].CreatedAt)
	})
	if len(out.Recent) > 5 {
		out.Recent = out.Recent[:5]
	}
	if out.Stats.Products, err = s.productRepo.CountAll(ctx); err != nil {
		return nil, unexpected(err)
	}
	if out.Stats.Customers, err = s.customerRepo.CountAll(ctx); err != nil {
		return nil, unexpected(err)
	}
	return out, nil
}
