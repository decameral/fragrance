ALTER TABLE users
  ADD COLUMN email_verified_at datetime DEFAULT NULL,
  ADD COLUMN email_pending tinyint(1) NOT NULL DEFAULT 0,
  ADD COLUMN mail_token_hash binary(32) DEFAULT NULL,
  ADD COLUMN mail_token_expires_at datetime DEFAULT NULL,
  ADD COLUMN session_version int unsigned NOT NULL DEFAULT 0,
  ADD UNIQUE KEY users_mail_token_hash (mail_token_hash);
