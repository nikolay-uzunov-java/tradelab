# TradeLab contributor instructions

- Work on feature branches and keep local changes from other contributors.
- Stage explicit paths, check the staged diff for secrets, commit meaningful checkpoints, and push without force.
- Run lint, type checking, unit tests and a production build before review.
- Keep this file and the permanent docs in sync with scope and behavior.
- Keep credentials in local environment files. Use Supabase publishable keys in public configuration.
- Enforce ownership in server actions, database grants and RLS. Include owner IDs in foreign keys between tenant-owned records.
- Use decimal strings at financial boundaries and PostgreSQL numeric columns. Round money half-up to cents and test financial behavior.
- Seed only explicitly designated test databases. Production accounts start empty.
- Apply hosted migrations and deploy only when explicitly authorized.
