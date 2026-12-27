// Package bizcode 定义授权管理系统（license）领域专属业务码。
// B05xx 在 bi 中是数据源域语义（同码不同义），故不入公共 errcode。
// 码表以 docs/02-api-contract.md §0.1 为唯一事实源。
package bizcode

import "kama/backend/pkg/errcode"

// 授权签发域专属码。
var (
	B0500 = errcode.Code{HTTP: 500, Code: "B0500", Msg: "签名私钥不可用"}
	B0510 = errcode.Code{HTTP: 400, Code: "B0510", Msg: "授权校验未通过，禁止签发"}
	B0511 = errcode.Code{HTTP: 400, Code: "B0511", Msg: "授权文件校验失败"}
	B0512 = errcode.Code{HTTP: 409, Code: "B0512", Msg: "授权编号已存在"}
	B0513 = errcode.Code{HTTP: 409, Code: "B0513", Msg: "换钥被拒绝（需显式确认）"}
	B0514 = errcode.Code{HTTP: 409, Code: "B0514", Msg: "产品已被授权记录引用，不能删除"}
	B0515 = errcode.Code{HTTP: 409, Code: "B0515", Msg: "客户已被授权记录引用，不能删除"}
	B0516 = errcode.Code{HTTP: 409, Code: "B0516", Msg: "授权记录已撤销，不能下载"}
	B0517 = errcode.Code{HTTP: 400, Code: "B0517", Msg: "注册文件不合法"}
	B0518 = errcode.Code{HTTP: 409, Code: "B0518", Msg: "授权记录当前状态不允许该操作"}
)
