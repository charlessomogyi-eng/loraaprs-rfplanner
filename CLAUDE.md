# loraaprs-rfplanner

Public repo for the LoRa APRS RF Planner, a fork of the Meshtastic Site Planner (GPL-3.0), served at loraaprs.io/rfplanner/.

- This repo is public. Only code and user-facing docs belong here. Never commit working notes, handoffs, personal thoughts, secrets, webhooks, private keys or home coordinates. Those stay in chats or private places.
- Before every push, check the change for personal notes, secrets and home coordinates.
- The Cloudflare Worker is `loraaprs-rfplanner`, with the route `loraaprs.io/rfplanner*`. It builds with `pnpm build` and deploys `./dist` on every push to `main`. Do not rename the Worker in `wrangler.jsonc`.
- The license is GPL-3.0 and stays that way. Keep `LICENSE` and `NOTICE.md` in place.
- The rest of loraaprs.io is built from a separate private repo. The wardriver has its own public repo.
- Tests: `pnpm test`. Type check and build: `pnpm build`.
