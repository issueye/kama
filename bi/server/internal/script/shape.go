package script

import (
	"reflect"

	"github.com/dop251/goja/ast"
	"github.com/dop251/goja/parser"
)

// scriptShape 是脚本静态分析得到的执行语义事实。
type scriptShape struct {
	topReturn    bool // 脚本顶层存在 return 语句（需要 IIFE 包装执行）
	declaresMain bool // 脚本顶层声明了 function main
	callsMain    bool // 脚本顶层已有 main(...) 表达式语句调用（不应再自动追加）
}

var astNodeType = reflect.TypeOf((*ast.Node)(nil)).Elem()

// analyzeShape 用 goja 自带 parser 静态解析脚本，精确识别顶层 return / main 声明。
// 做法：把脚本文本包进一层匿名函数再解析，"脚本顶层"即函数体所在深度（target）。
// 相比字符串包含启发式，可正确跳过注释、字符串字面量与嵌套函数中的 return。
// ok=false 表示解析失败（脚本本身有语法错误，运行阶段同样会失败），调用方应回退旧启发式。
func analyzeShape(scriptText string) (shape scriptShape, ok bool) {
	prog, err := parser.ParseFile(nil, "dataset-script.js",
		"(function(params){\n"+scriptText+"\n})", 0)
	if err != nil {
		return scriptShape{}, false
	}
	w := &shapeWalker{target: 1} // 0=外层 Program，1=包装函数体=脚本顶层
	w.walkValue(reflect.ValueOf(prog), 0)
	return w.shape, true
}

type shapeWalker struct {
	target int
	shape  scriptShape
}

// walkValue 泛型下降：接口/指针字段若是 ast.Node 则派发给 walkNode，
// 容器按元素遍历，结构体按导出字段遍历，标量忽略。
func (w *shapeWalker) walkValue(v reflect.Value, depth int) {
	if !v.IsValid() {
		return
	}
	switch v.Kind() {
	case reflect.Interface:
		if v.IsNil() {
			return
		}
		if n, isNode := v.Interface().(ast.Node); isNode {
			w.walkNode(n, depth)
			return
		}
		w.walkValue(v.Elem(), depth)
	case reflect.Pointer:
		if v.IsNil() {
			return
		}
		if v.Type().Implements(astNodeType) {
			w.walkNode(v.Interface().(ast.Node), depth)
			return
		}
		w.walkValue(v.Elem(), depth)
	case reflect.Slice, reflect.Array:
		for i := 0; i < v.Len(); i++ {
			w.walkValue(v.Index(i), depth)
		}
	case reflect.Struct:
		t := v.Type()
		for i := 0; i < v.NumField(); i++ {
			if t.Field(i).IsExported() {
				w.walkValue(v.Field(i), depth)
			}
		}
	}
}

// walkNode 在节点上判定语义事实；进入函数体时子树深度 +1（嵌套函数内 return 不算顶层）。
func (w *shapeWalker) walkNode(n ast.Node, depth int) {
	childDepth := depth
	switch node := n.(type) {
	case *ast.FunctionLiteral: // 函数表达式：进入其体即进入嵌套作用域
		childDepth = depth + 1
	case *ast.ArrowFunctionLiteral:
		childDepth = depth + 1
	case *ast.FunctionDeclaration:
		if depth == w.target && node.Function != nil && node.Function.Name != nil &&
			string(node.Function.Name.Name) == "main" {
			w.shape.declaresMain = true
		}
	case *ast.ReturnStatement:
		if depth == w.target {
			w.shape.topReturn = true
		}
	case *ast.ExpressionStatement:
		if depth == w.target {
			if call, isCall := node.Expression.(*ast.CallExpression); isCall {
				if id, isID := call.Callee.(*ast.Identifier); isID && string(id.Name) == "main" {
					w.shape.callsMain = true
				}
			}
		}
	}

	v := reflect.ValueOf(n)
	if v.Kind() == reflect.Pointer {
		v = v.Elem()
	}
	t := v.Type()
	for i := 0; i < v.NumField(); i++ {
		if t.Field(i).IsExported() {
			w.walkValue(v.Field(i), childDepth)
		}
	}
}
