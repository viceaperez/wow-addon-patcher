- **Vendor**: the addon's files exactly as its author shipped them (the *stock* files). Every version you've had is
  kept, so you can always compare against the previous one.
- **Migration**: one change of yours, kept as a patch file with a header (title, who made it, status, upstream PR).
  Migrations apply in the order they were created, like database migrations.
- **Build**: vendor + every *active* migration, applied in order. It is computed, never edited by hand.
- **Deploy**: makes the game folder hold the build. Only files some migration touches are written; everything else in
  the addon folder is left alone.
- **The game folder is a target, not a source of truth.** If someone edits a file there, `status` notices, and
  `deploy` refuses to overwrite the edit until you either keep it (`capture --from-game`) or discard it
  (`deploy --force`).

A **project** is one addon package: every folder its addon manager installs (e.g. `Foo`, `Foo_Data`,
`Foo_Options`). Projects live in the **store** (a folder you choose), one subfolder each. Its layout and the
migration file format are on [Migration files and the store](Migration-Files).

The store contains pieces of other people's code. Keep it out of public repositories. A private git repo of the store
makes a good backup.
