// Package bizcode 定义 bi（BI 服务）领域专属业务码。
// B0500-B0525 在 license 签发端中是其他域语义（同码不同义），故不入公共 errcode。
package bizcode

import "kama/backend/pkg/errcode"

// bi 数据源 / 查询 / 大屏 / 模板 / 组合 / 公告 / 基础管理（字典·部门）域专属码。
var (
	B0500 = errcode.Code{HTTP: 400, Code: "B0500", Msg: "数据源连接失败"}
	B0501 = errcode.Code{HTTP: 404, Code: "B0501", Msg: "数据源不存在"}
	B0502 = errcode.Code{HTTP: 400, Code: "B0502", Msg: "数据源已禁用"}
	B0503 = errcode.Code{HTTP: 409, Code: "B0503", Msg: "数据源被数据集引用，无法删除"}
	B0510 = errcode.Code{HTTP: 400, Code: "B0510", Msg: "SQL 语句为空"}
	B0511 = errcode.Code{HTTP: 400, Code: "B0511", Msg: "SQL 不被允许（非只读/多语句）"}
	B0512 = errcode.Code{HTTP: 400, Code: "B0512", Msg: "缺少必填查询参数"}
	B0513 = errcode.Code{HTTP: 504, Code: "B0513", Msg: "查询执行超时"}
	B0514 = errcode.Code{HTTP: 500, Code: "B0514", Msg: "查询执行失败"}
	B0520 = errcode.Code{HTTP: 404, Code: "B0520", Msg: "大屏不存在"}
	B0521 = errcode.Code{HTTP: 403, Code: "B0521", Msg: "大屏未发布或已下线"}
	B0522 = errcode.Code{HTTP: 404, Code: "B0522", Msg: "模板不存在"}
	B0523 = errcode.Code{HTTP: 404, Code: "B0523", Msg: "组合不存在"}
	B0524 = errcode.Code{HTTP: 404, Code: "B0524", Msg: "资源不存在"}
	B0525 = errcode.Code{HTTP: 404, Code: "B0525", Msg: "公告不存在"}
	B0526 = errcode.Code{HTTP: 404, Code: "B0526", Msg: "字典类型不存在"}
	B0527 = errcode.Code{HTTP: 404, Code: "B0527", Msg: "字典数据不存在"}
	B0528 = errcode.Code{HTTP: 404, Code: "B0528", Msg: "部门不存在"}
	B0529 = errcode.Code{HTTP: 409, Code: "B0529", Msg: "存在子部门，无法删除"}
	B0530 = errcode.Code{HTTP: 409, Code: "B0530", Msg: "部门下存在用户，无法删除"}
	B0531 = errcode.Code{HTTP: 400, Code: "B0531", Msg: "目标上级部门不合法（不能选择自身或其后代）"}
	B0532 = errcode.Code{HTTP: 409, Code: "B0532", Msg: "字典类型编码已存在"}
	B0533 = errcode.Code{HTTP: 409, Code: "B0533", Msg: "同一字典类型下数据项键值已存在"}
	B0540 = errcode.Code{HTTP: 403, Code: "B0540", Msg: "超出授权配额限制"}
	// B0541/B0542 属投放免登录通道（DOC-04 §3.19）：一律不返回任何大屏字段。
	B0541 = errcode.Code{HTTP: 403, Code: "B0541", Msg: "投放令牌无效或已失效"}
	B0542 = errcode.Code{HTTP: 403, Code: "B0542", Msg: "请求的数据集未被该大屏引用"}
	B0543 = errcode.Code{HTTP: 403, Code: "B0543", Msg: "当前授权版本未包含该功能"}
	// B0544 属投放收紧（P1-4）：script/http 下游目标越出该屏引用范围或命中非公网地址。
	B0544 = errcode.Code{HTTP: 403, Code: "B0544", Msg: "投放取数目标超出该屏引用范围"}
)
