-- Per-user access-token revocation counter. Existing rows start at 0; tokens
-- without the matching `tv` claim are rejected by AuthGuard and force a fresh
-- login after deploy. Incremented on logout and password reset.
ALTER TABLE "User" ADD COLUMN "tokenVersion" INTEGER NOT NULL DEFAULT 0;
