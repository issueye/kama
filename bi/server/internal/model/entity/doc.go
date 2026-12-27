// Package entity 只描述存储结构：列名、类型、索引、默认值与软删除标记。
// 业务规则（唯一名校验、状态机流转、引用计数、事务边界）一律在 service 层实现，实体不承载行为。
package entity
