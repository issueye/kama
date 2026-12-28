package service

import "context"

// 取数白名单的 context 载体（DOC-04 §3.1 #39/#40）。
//
// 为什么放在 context 而不是 gin.Context：白名单由 transport 层在鉴权时算出，
// 但读取它的是 handler / service —— 用 context 传递可以让业务层完全不感知 gin
// （AGENTS.md 红线：service 不得 import gin）。

type datasetScopeKey struct{}

// WithDatasetScope 把「本次请求允许查询的数据集集合」挂到 context 上。
// 只有登录态下**不持有** bi:dataset:query 的账号（如只读访客 viewer）才需要挂：
// 它们只能查询已发布大屏实际引用的数据集。
func WithDatasetScope(ctx context.Context, allowed map[uint]struct{}) context.Context {
	return context.WithValue(ctx, datasetScopeKey{}, allowed)
}

// DatasetScopeFrom 读取取数白名单。
// ok=false 表示本次请求不受范围限制（调用方持有 bi:dataset:query）。
// ok=true 且集合为空表示「一个数据集都不允许」——免登录/受限账号一律失败关闭，
// 绝不把「没算出来」当成「不限制」。
func DatasetScopeFrom(ctx context.Context) (map[uint]struct{}, bool) {
	allowed, ok := ctx.Value(datasetScopeKey{}).(map[uint]struct{})
	return allowed, ok
}

type publishDataSourceScopeKey struct{}

// WithPublishDataSourceScope 把「投放上下文允许 script db.query 访问的数据源集合」
// 挂到 context（P1-4）：集合 = 该屏引用数据集所属数据源，由 QueryBatchScoped
// 现场推导。ok=true 且集合为空表示一个数据源都不允许（失败关闭）。
func WithPublishDataSourceScope(ctx context.Context, allowed map[uint]struct{}) context.Context {
	return context.WithValue(ctx, publishDataSourceScopeKey{}, allowed)
}

// PublishDataSourceScopeFrom 读取投放数据源白名单；ok=false 表示非投放受限上下文。
func PublishDataSourceScopeFrom(ctx context.Context) (map[uint]struct{}, bool) {
	allowed, ok := ctx.Value(publishDataSourceScopeKey{}).(map[uint]struct{})
	return allowed, ok
}
