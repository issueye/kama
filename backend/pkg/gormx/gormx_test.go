package gormx

import "testing"

type demoRow struct {
	ID   uint   `gorm:"primaryKey"`
	Name string `gorm:"size:64"`
}

func TestOpenSQLiteMemory(t *testing.T) {
	db, err := Open(Options{Driver: "sqlite", DSN: ":memory:", LogLevel: "silent"})
	if err != nil {
		t.Fatalf("Open(sqlite :memory:): %v", err)
	}
	defer func() { _ = Close(db) }()

	if err := db.AutoMigrate(&demoRow{}); err != nil {
		t.Fatalf("AutoMigrate: %v", err)
	}
	if err := db.Create(&demoRow{Name: "a"}).Error; err != nil {
		t.Fatalf("Create: %v", err)
	}
	var n int64
	if err := db.Model(&demoRow{}).Count(&n).Error; err != nil || n != 1 {
		t.Fatalf("Count = %d, err = %v，应为 1", n, err)
	}
}

func TestOpenRejectsUnknownDriver(t *testing.T) {
	if _, err := Open(Options{Driver: "oracle", LogLevel: "silent"}); err == nil {
		t.Fatal("未知驱动应报错")
	}
}

func TestOpenEmptyDriverIsBootstrapSQLite(t *testing.T) {
	db, err := Open(Options{LogLevel: "silent"})
	if err != nil {
		t.Fatalf("引导模式应得到进程内 SQLite: %v", err)
	}
	_ = Close(db)
}
