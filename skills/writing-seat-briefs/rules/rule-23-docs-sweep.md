## Rule 23: A brief that changes behaviour names the docs that describe the old behaviour, and a "follow the path where X flows" pointer names which versions it holds for

**TWO BRIEF GAPS THAT COST A SEAT AN EXTRA CALL EACH.** Measured 2026-10-10 (agentic-coding-harness, rows 4 and 5).

- **Discovery greps for docs are claims; give the path or the sweep.** A brief said "find the release doc with `ls docs | grep -i -E 'releas|publish'`". The file was `docs/PACKAGING.md`, so the grep matched nothing. Its lines 3-5 ("does not publish npm") also contradicted the new publish job, and the brief never said so. When a brief adds or changes a job, flag, or default, run `grep -rniE '<old claim words>' docs README* ` yourself and paste the hits as "these lines must change", or name the file.
- **"Follow the path where X flows into Y" is true per version or branch.** The brief said `contextUsagePercentage` flows into token-record `extra`. On v2 that happens only on credit-bearing usage events, which carry the last pct, so the first frame never reached a record and the seat had to add a normalizer field. Cite the symbol that implements the flow (Rule 4) and say which protocol versions or event kinds it covers. If you did not check, mark it `UNVERIFIED`.

