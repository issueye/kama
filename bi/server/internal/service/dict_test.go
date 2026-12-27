package service_test

import (
	"context"
	"errors"
	"testing"

	"bi/internal/bizcode"
	"bi/internal/repository"
	"bi/internal/service"
	"bi/internal/testutil"
	"kama/backend/pkg/errcode"
)

// 本文件与 dept_test.go 同属外部测试包（service_test），与内部测试包（package service）的
// ptrStatus / requireBiz 等助手互不可见，因此这里自备一份最小实现。

func ptrStatus(v int) *int { return &v }

func errOf[T any](_ T, err error) error { return err }

// requireBiz 断言错误是 *errcode.BizError 且业务码符合预期。
func requireBiz(t *testing.T, err error, want string) *errcode.BizError {
	t.Helper()

	if err == nil {
		t.Fatalf("期望业务错误 %s，实际无错误", want)
	}
	var biz *errcode.BizError
	if !errors.As(err, &biz) {
		t.Fatalf("错误必须是 *errcode.BizError，got %T: %v", err, err)
	}
	if biz.Code.Code != want {
		t.Fatalf("业务码 = %s（%s），期望 %s", biz.Code.Code, biz.Msg, want)
	}
	return biz
}

// requireFieldErr 断言 A0100 且 data.fieldErrors 命中指定字段（DOC-04 §1.3）。
func requireFieldErr(t *testing.T, err error, fields ...string) *errcode.BizError {
	t.Helper()

	biz := requireBiz(t, err, errcode.A0100.Code)
	data, ok := biz.Data.(service.FieldErrorsData)
	if !ok {
		t.Fatalf("A0100 必须携带 FieldErrorsData，got %T", biz.Data)
	}
	for _, field := range fields {
		if _, hit := data.FieldErrors[field]; !hit {
			t.Fatalf("fieldErrors 缺少 %q，got %v", field, data.FieldErrors)
		}
	}
	return biz
}

func setupDict(t *testing.T) (context.Context, *service.DictService) {
	t.Helper()
	db := testutil.OpenSQLite(t)
	return context.Background(), service.NewDictService(repository.NewDictRepo(db))
}

func dictTypePayload(name, code string) *service.CreateDictTypeReq {
	return &service.CreateDictTypeReq{Name: name, Code: code, Remark: "测试类型", Status: ptrStatus(1)}
}

func dictDataPayload(dictType, label, value string) *service.CreateDictDataReq {
	return &service.CreateDictDataReq{DictType: dictType, Label: label, Value: value, Sort: 1, Status: ptrStatus(1)}
}

func TestDictTypeCreateAndGet(t *testing.T) {
	ctx, svc := setupDict(t)

	out, err := svc.CreateType(ctx, dictTypePayload("性别", "sys_gender"))
	if err != nil {
		t.Fatalf("创建字典类型失败: %v", err)
	}
	if out.Code != "sys_gender" || out.Name != "性别" || out.Status != 1 {
		t.Fatalf("出参不正确: %+v", out)
	}

	got, err := svc.GetType(ctx, out.ID)
	if err != nil || got.Code != "sys_gender" {
		t.Fatalf("按 ID 读取失败: %+v, %v", got, err)
	}
}

func TestDictTypeDuplicateCode(t *testing.T) {
	ctx, svc := setupDict(t)

	if _, err := svc.CreateType(ctx, dictTypePayload("性别", "sys_gender")); err != nil {
		t.Fatalf("首次创建失败: %v", err)
	}
	// code 唯一索引不随软删释放，重复创建必须报 B0532
	_, err := svc.CreateType(ctx, dictTypePayload("性别二号", "sys_gender"))
	requireBiz(t, err, bizcode.B0532.Code)
}

func TestDictTypeCodeValidation(t *testing.T) {
	ctx, svc := setupDict(t)

	for _, code := range []string{"", "9lead", "has-dash", "has space"} {
		err := errOf(svc.CreateType(ctx, &service.CreateDictTypeReq{Name: "X", Code: code}))
		if err == nil {
			t.Fatalf("code=%q 应被拒绝", code)
		}
		requireFieldErr(t, err, "code")
	}
}

func TestDictTypeUpdateKeepsCode(t *testing.T) {
	ctx, svc := setupDict(t)

	created, err := svc.CreateType(ctx, dictTypePayload("性别", "sys_gender"))
	if err != nil {
		t.Fatalf("创建失败: %v", err)
	}

	// 更新请求体不含 code（契约 §3.17 #92），只能改名称/备注/状态
	updated, err := svc.UpdateType(ctx, created.ID, &service.UpdateDictTypeReq{
		Name: "性别（新）", Remark: "已改", Status: ptrStatus(0),
	})
	if err != nil {
		t.Fatalf("更新失败: %v", err)
	}
	if updated.Name != "性别（新）" || updated.Status != 0 || updated.Code != "sys_gender" {
		t.Fatalf("更新出参不正确: %+v", updated)
	}
}

func TestDictTypeDeleteCascadesData(t *testing.T) {
	ctx, svc := setupDict(t)

	created, err := svc.CreateType(ctx, dictTypePayload("性别", "sys_gender"))
	if err != nil {
		t.Fatalf("创建失败: %v", err)
	}
	if _, err := svc.CreateData(ctx, dictDataPayload("sys_gender", "男", "male")); err != nil {
		t.Fatalf("创建数据项失败: %v", err)
	}

	if err := svc.DeleteType(ctx, created.ID); err != nil {
		t.Fatalf("删除类型失败: %v", err)
	}
	// 类型与数据项一并消失
	err = errOf(svc.GetType(ctx, created.ID))
	requireBiz(t, err, "A0400")
	err = errOf(svc.ListData(ctx, "sys_gender"))
	requireBiz(t, err, bizcode.B0526.Code)
}

func TestDictDataUniqueValuePerType(t *testing.T) {
	ctx, svc := setupDict(t)

	if _, err := svc.CreateType(ctx, dictTypePayload("性别", "sys_gender")); err != nil {
		t.Fatalf("创建类型失败: %v", err)
	}
	if _, err := svc.CreateData(ctx, dictDataPayload("sys_gender", "男", "male")); err != nil {
		t.Fatalf("创建数据项失败: %v", err)
	}

	// 同类型内同 value → B0533
	_, err := svc.CreateData(ctx, dictDataPayload("sys_gender", "男性", "male"))
	requireBiz(t, err, bizcode.B0533.Code)

	// 未定义的类型 → B0526
	_, err = svc.CreateData(ctx, dictDataPayload("sys_nothing", "任意", "any"))
	requireBiz(t, err, bizcode.B0526.Code)

	// options 只回启用项
	disabled := dictDataPayload("sys_gender", "未知", "unknown")
	disabled.Status = ptrStatus(0)
	if _, err := svc.CreateData(ctx, disabled); err != nil {
		t.Fatalf("创建禁用项失败: %v", err)
	}
	opts, err := svc.DataOptions(ctx, "sys_gender")
	if err != nil {
		t.Fatalf("DataOptions 失败: %v", err)
	}
	if len(opts) != 1 || opts[0].Value != "male" {
		t.Fatalf("options 应只含启用项 male: %+v", opts)
	}

	// 管理视图 ListData 含禁用项
	items, err := svc.ListData(ctx, "sys_gender")
	if err != nil {
		t.Fatalf("ListData 失败: %v", err)
	}
	if len(items) != 2 {
		t.Fatalf("ListData 应含禁用项共 2 条: %+v", items)
	}
	if _, err := svc.UpdateData(ctx, items[0].ID, &service.UpdateDictDataReq{
		Label: "男性", Value: "male", Sort: 5, Status: ptrStatus(0),
	}); err != nil {
		t.Fatalf("UpdateData 失败: %v", err)
	}

	// 删除数据项后不可再读取
	if err := svc.DeleteData(ctx, items[1].ID); err != nil {
		t.Fatalf("DeleteData 失败: %v", err)
	}
	requireBiz(t, svc.DeleteData(ctx, items[1].ID), bizcode.B0527.Code)
}
