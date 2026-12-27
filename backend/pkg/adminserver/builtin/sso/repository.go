package sso

import (
	"context"
	"time"

	"gorm.io/gorm"
	"kama/backend/pkg/adminserver/repository"
)

type store struct{ db *gorm.DB }

func (s *store) putTransaction(ctx context.Context, txn *SysSSOTransaction) error {
	return repository.Wrap(s.db.WithContext(ctx).Create(txn).Error)
}

func (s *store) consumeTransaction(ctx context.Context, stateHash string, now time.Time) (*SysSSOTransaction, error) {
	var out SysSSOTransaction
	err := s.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Where("state_hash = ? AND used_at IS NULL AND expires_at > ?", stateHash, now).First(&out).Error; err != nil {
			return err
		}
		result := tx.Model(&SysSSOTransaction{}).Where("id = ? AND used_at IS NULL AND expires_at > ?", out.ID, now).Update("used_at", now)
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected != 1 {
			return repository.ErrNotFound
		}
		out.UsedAt = &now
		return nil
	})
	return &out, repository.Wrap(err)
}

func (s *store) findLink(ctx context.Context, providerID, issuer, subject string) (*SysIdentityLink, error) {
	var link SysIdentityLink
	err := s.db.WithContext(ctx).Where("provider_id = ? AND issuer = ? AND subject = ?", providerID, issuer, subject).First(&link).Error
	return &link, repository.Wrap(err)
}

func (s *store) createLink(ctx context.Context, link *SysIdentityLink) error {
	return repository.Wrap(s.db.WithContext(ctx).Create(link).Error)
}

func (s *store) putTicket(ctx context.Context, ticket *SysSSOTicket) error {
	return repository.Wrap(s.db.WithContext(ctx).Create(ticket).Error)
}

func (s *store) consumeTicket(ctx context.Context, ticketHash string, now time.Time) (*SysSSOTicket, error) {
	var out SysSSOTicket
	err := s.db.WithContext(ctx).Transaction(func(tx *gorm.DB) error {
		if err := tx.Where("ticket_hash = ? AND used_at IS NULL AND expires_at > ?", ticketHash, now).First(&out).Error; err != nil {
			return err
		}
		result := tx.Model(&SysSSOTicket{}).Where("id = ? AND used_at IS NULL AND expires_at > ?", out.ID, now).Update("used_at", now)
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected != 1 {
			return repository.ErrNotFound
		}
		out.UsedAt = &now
		return nil
	})
	return &out, repository.Wrap(err)
}
