---
name: verify
description: Check finished work the way a buyer or seller will see it, in the running site on this computer. Use after changing a page, a flow, the server or the database, before calling it done, before a commit, and before anything goes to main.
---

# Verify

Open the real thing and use it. Passing tests are not proof. Fix what you find, then look again until a full pass finds nothing.

## Open it

`npm run dev` serves http://localhost:3004 with a database of its own. `scripts/local/people.mjs` lists the test people and their password. Nothing there reaches production, so sign up, invite, upload and break things freely.

- It needs Docker Desktop. Start that from the Terminal panel or the Start menu, never from an app's own shell, where it crashes.
- All worktrees share the one local database. While another one runs its site, take a port of your own for every command: `LOCAL_PORT=3006`. `npm run dev -- reset` starts over; do that after switching to a branch with other migrations. `npm run dev -- stop` frees the memory.

## Look

- Open every page you touched as each person who can reach it: guest, buyer, approved seller, seller waiting for approval, admin.
- Look at 1440, 1100, 768 and 375 wide. At 1100 the results column is only 390 wide, where layouts break first.
- Use what you touched: every button, menu and form, once with the keyboard. See the empty, loading and error states too, and read the console.
- Put it next to the same screen on Zillow or Redfin. Would it pass? `docs/DESIGN.md` says what the owner likes and rejects.

## Run

`npm run check`, half a minute, then `npm run journey`: two minutes on the production build (`-- --built`), up to six on a development server that has just started. While you work, only the walks of what you touch (`npm run journey -- invites`). A schema change also has to survive `npm run dev -- reset`, which builds the database from the migrations.

## Before anything goes to main

1. Run `/code-review medium` on the branch and fix what it confirms. If it touches sign-in, roles, database rules, uploads, messaging or the LOI, run `/security-review` too.
2. Verify again after the fixes, with `npm run check -- build`.
3. Ask the owner for the word, and name any migration. A release with one follows "Production" in `docs/sections/database.md`: when the old code cannot run on the new schema, the new code is built first and the push comes last.
4. After the deploy, run `npm run smoke -- https://liber-one.vercel.app`, open the live site as a guest and read the Vercel runtime errors. Change nothing there.

## Say

What you opened, as whom and at which widths, what was broken and is fixed, and what you did not check. Give one link or one picture, not a list.
