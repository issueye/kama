// Package types 存放跨数据库可复用的列类型实现，替代 gorm.io/datatypes。
package types

import (
	"database/sql/driver"
	"encoding/json"
	"errors"
	"fmt"
)

// JSONRaw 以文本列存储 JSON，SQLite / MySQL / PostgreSQL / SQL Server 四端通用。
// 空值一律落库为 "{}"（见 Value），因此列可以声明 NOT NULL；
// 代价是读回时无法区分"从未设置"与"设置为空对象"，调用方统一用 IsEmpty 判定。
type JSONRaw []byte

// GormDataType 让四种驱动都把该列建成 text：
// 若省略，GORM 会按 []byte 推成 blob/bytea/varbinary，JSON 文本会被二进制化存储。
func (JSONRaw) GormDataType() string { return "text" }

func (j JSONRaw) Value() (driver.Value, error) {
	if len(j) == 0 {
		return "{}", nil
	}
	if !json.Valid(j) {
		return nil, fmt.Errorf("types: 字段内容不是合法 JSON: %s", j.String())
	}
	return string(j), nil
}

func (j *JSONRaw) Scan(src any) error {
	switch v := src.(type) {
	case nil:
		*j = nil
	case []byte:
		j.set(v)
	case string:
		j.set([]byte(v))
	default:
		return fmt.Errorf("types: JSONRaw 不支持扫描 %T", src)
	}
	return nil
}

func (j JSONRaw) MarshalJSON() ([]byte, error) {
	if len(j) == 0 {
		return []byte("null"), nil
	}
	if !json.Valid(j) {
		return nil, errors.New("types: JSONRaw 内容不是合法 JSON")
	}
	// 原样透传，避免二次编码把 JSON 变成字符串。
	return j, nil
}

func (j *JSONRaw) UnmarshalJSON(data []byte) error {
	if string(data) == "null" {
		*j = nil
		return nil
	}
	if !json.Valid(data) {
		return errors.New("types: 待写入的 JSON 非法")
	}
	j.set(data)
	return nil
}

// ToMap 把对象型 JSON 解成 map；非对象或为空时返回 nil，调用方可据此判定"无配置"。
func (j JSONRaw) ToMap() map[string]any {
	if len(j) == 0 {
		return nil
	}
	var m map[string]any
	if err := json.Unmarshal(j, &m); err != nil {
		return nil
	}
	return m
}

func (j JSONRaw) String() string { return string(j) }

// IsEmpty 表示"未设置"：nil、零长度、空对象、空数组、显式 null 均算空。
func (j JSONRaw) IsEmpty() bool {
	s := string(j)
	if len(j) == 0 {
		return true
	}
	switch s {
	case "null", "{}", "[]", `""`:
		return true
	}
	return false
}

// set 复制底层数组，防止复用数据库缓冲区内存导致数据被后续查询覆盖。
func (j *JSONRaw) set(src []byte) {
	dst := make([]byte, len(src))
	copy(dst, src)
	*j = dst
}
