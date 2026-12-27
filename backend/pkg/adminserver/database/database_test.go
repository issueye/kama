package database_test

import (
	"path/filepath"
	"strings"
	"testing"

	"kama/backend/pkg/adminserver/config"
	"kama/backend/pkg/adminserver/database"
)

type DummyModel struct {
	ID   uint   `gorm:"primaryKey"`
	Name string `gorm:"size:64"`
}

func TestOpenMemorySQLite(t *testing.T) {
	db, err := database.OpenMemorySQLite()
	if err != nil {
		t.Fatalf("OpenMemorySQLite failed: %v", err)
	}
	defer database.CloseDB(db)

	if err := db.AutoMigrate(&DummyModel{}); err != nil {
		t.Fatalf("AutoMigrate failed: %v", err)
	}

	record := &DummyModel{Name: "testing"}
	if err := db.Create(record).Error; err != nil {
		t.Fatalf("Create record failed: %v", err)
	}

	var found DummyModel
	if err := db.First(&found, record.ID).Error; err != nil {
		t.Fatalf("First failed: %v", err)
	}
	if found.Name != "testing" {
		t.Fatalf("unexpected name: %s", found.Name)
	}
}

func TestPrepareSQLitePath(t *testing.T) {
	tmpDir := t.TempDir()
	dbPath := filepath.Join(tmpDir, "sub", "dir", "test.db")

	prepared, err := database.PrepareSQLitePath(dbPath)
	if err != nil {
		t.Fatalf("PrepareSQLitePath failed: %v", err)
	}
	if prepared != dbPath {
		t.Fatalf("expected %s, got %s", dbPath, prepared)
	}

	mem, err := database.PrepareSQLitePath(":memory:")
	if err != nil || mem != ":memory:" {
		t.Fatalf("PrepareSQLitePath(:memory:) failed: %v", err)
	}
}

func TestMaskDSN(t *testing.T) {
	mysqlDSN := "root:mypassword@tcp(127.0.0.1:3306)/dbname?charset=utf8mb4"
	maskedMySQL := database.MaskDSN("mysql", mysqlDSN)
	if strings.Contains(maskedMySQL, "mypassword") {
		t.Fatalf("MaskDSN failed to mask mysql password: %s", maskedMySQL)
	}
	if !strings.Contains(maskedMySQL, "root:******@tcp(127.0.0.1:3306)") {
		t.Fatalf("unexpected masked mysql: %s", maskedMySQL)
	}

	pgDSN := "host=localhost port=5432 user=myuser password=secret dbname=mydb"
	maskedPG := database.MaskDSN("postgres", pgDSN)
	if strings.Contains(maskedPG, "secret") {
		t.Fatalf("MaskDSN failed to mask pg password: %s", maskedPG)
	}
	if !strings.Contains(maskedPG, "password=******") {
		t.Fatalf("unexpected masked pg: %s", maskedPG)
	}

	sqlserverDSN := "sqlserver://sa:StrongPwd123@localhost:1433?database=mydb"
	maskedMSSQL := database.MaskDSN("sqlserver", sqlserverDSN)
	if strings.Contains(maskedMSSQL, "StrongPwd123") {
		t.Fatalf("MaskDSN failed to mask sqlserver password: %s", maskedMSSQL)
	}
	if !strings.Contains(maskedMSSQL, "sa:******") {
		t.Fatalf("unexpected masked sqlserver: %s", maskedMSSQL)
	}
}

func TestDisplayFromDSN(t *testing.T) {
	mysqlDSN := "root:pass@tcp(127.0.0.1:3306)/reindeer?charset=utf8mb4"
	disp := database.DisplayFromDSN("mysql", mysqlDSN)
	if !strings.Contains(disp, "MYSQL · 127.0.0.1:3306/reindeer") {
		t.Fatalf("unexpected mysql display: %s", disp)
	}

	pgDSN := "host=127.0.0.1 port=5432 user=postgres password=secret dbname=aluka"
	dispPG := database.DisplayFromDSN("postgres", pgDSN)
	if !strings.Contains(dispPG, "POSTGRES · 127.0.0.1:5432/aluka") {
		t.Fatalf("unexpected pg display: %s", dispPG)
	}

	sqliteDisp := database.DisplayFromDSN("sqlite", "data/test.db")
	if !strings.Contains(sqliteDisp, "SQLite · data/test.db") {
		t.Fatalf("unexpected sqlite display: %s", sqliteDisp)
	}
}

func TestOpenDBFactory(t *testing.T) {
	// Empty driver => Memory SQLite
	db, err := database.OpenDB(config.Database{Driver: ""}, true)
	if err != nil {
		t.Fatalf("OpenDB empty driver failed: %v", err)
	}
	defer database.CloseDB(db)

	sqlDB, err := db.DB()
	if err != nil {
		t.Fatalf("db.DB() failed: %v", err)
	}
	if err := sqlDB.Ping(); err != nil {
		t.Fatalf("ping failed: %v", err)
	}
}
