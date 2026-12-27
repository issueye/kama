package engine

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os/signal"
	"syscall"
	"time"

	"kama/backend/pkg/adminserver/config"
)

// Serve 启动 HTTP 监听，并阻塞等待系统信号（SIGINT, SIGTERM）进行优雅停机。
func Serve(srv *http.Server, cfg *config.Config, logger *slog.Logger) error {
	errCh := make(chan error, 1)
	go func() {
		logger.Info("HTTP 服务已监听", "addr", srv.Addr)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			errCh <- fmt.Errorf("HTTP 服务异常退出: %w", err)
			return
		}
		errCh <- nil
	}()

	sigCtx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	select {
	case err := <-errCh:
		return err
	case <-sigCtx.Done():
	}

	logger.Info("收到退出信号，开始优雅关闭", "timeoutSec", cfg.Server.ShutdownTimeout)
	timeout := time.Duration(cfg.Server.ShutdownTimeout) * time.Second
	if wait := time.Duration(cfg.Server.WriteTimeout) * time.Second; wait > timeout {
		timeout = wait
	}
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()

	if err := srv.Shutdown(ctx); err != nil {
		logger.Error("优雅关闭超时，强制退出", "error", err)
		return srv.Close()
	}
	return <-errCh
}
