-- Sign-in is email + password only (internal academy app). The authenticator and recovery codes are retired:
-- their stored secrets are cleared so nothing can ask for them. The columns stay; no other data is touched.
-- Forgot password now works by a one-time link sent to the admin email (only its hash is stored).
update app_auth.users set totp_secret_enc = null, totp_pending_enc = null, recovery_codes = '{}';
alter table app_auth.users add column reset_token_hash text, add column reset_expires_at timestamptz;
