// Writes dist/index.html, a tiny page that sends visitors from the root of
// the Worker's own test URL to /rfplanner/. On loraaprs.io the Worker only
// answers /rfplanner*, so this page is never reached there.
import { writeFileSync } from 'node:fs';
writeFileSync(
  'dist/index.html',
  '<!doctype html><meta charset="utf-8"><meta http-equiv="refresh" content="0; url=rfplanner/">' +
    '<title>RF Planner</title><a href="rfplanner/">RF Planner</a>\n'
);
