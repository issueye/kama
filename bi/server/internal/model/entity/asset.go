package entity

// AssetKind 是资源类型（DOC-04 §3.15）：由上传时魔数检测判定。
const (
	AssetKindImage = "image"
	AssetKindVideo = "video"
	AssetKindAudio = "audio"
)

// BiAsset 资源：上传到本地磁盘的图片 / 视频 / 音频文件（DOC-04 §3.15）。
// FileName 为服务端重生成的 UUID 落盘文件名（不信任用户原名）；
// URL 恒为 /api/files/asset/{fileName} 形态，免鉴权直连。
type BiAsset struct {
	Base
	Name      string `gorm:"column:name;size:128;not null;index" json:"name"`
	FileName  string `gorm:"column:file_name;size:128;not null;uniqueIndex:uk_asset_file_name" json:"fileName"`
	Kind      string `gorm:"column:kind;size:16;not null;index" json:"kind"`
	MimeType  string `gorm:"column:mime_type;size:64;not null" json:"mimeType"`
	Size      int64  `gorm:"column:size;not null" json:"size"`
	URL       string `gorm:"column:url;size:255;not null" json:"url"`
	CreatorID uint   `gorm:"column:creator_id;not null;index" json:"creatorId"`
}

func (BiAsset) TableName() string { return "bi_asset" }
