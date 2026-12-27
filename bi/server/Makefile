GO      ?= go
VERSION ?= dev
EXE     := $(shell $(GO) env GOEXE)
BIN     := bi-server$(EXE)
CONFIG  ?= configs/config.yaml
LDFLAGS := -s -w -X bi/internal/transport/http.Version=$(VERSION)

.PHONY: run build build-web build-all test tidy fmt vet

## build-web: 构建前端并同步静态资源到 internal/static/dist
build-web:
	cd ../web && npm run build
	mkdir -p internal/static/dist
	cp -r ../web/dist/* internal/static/dist/

## build-all: 一键构建前端并打包内嵌单二进制文件
build-all: build-web build

## run: 本地启动（工作目录须为 server/）
run:
	$(GO) run ./cmd/server -config $(CONFIG)

## build: 产出可执行文件 ./bi-server（已内嵌静态资源）
build:
	$(GO) build -ldflags "$(LDFLAGS)" -o $(BIN) ./cmd/server

## test: 全量单测与集成测试
test:
	$(GO) test ./... -count=1

## tidy: 整理依赖
tidy:
	$(GO) mod tidy

## fmt: 格式化全部 Go 源码
fmt:
	$(GO) fmt ./...

## vet: 静态检查
vet:
	$(GO) vet ./...
