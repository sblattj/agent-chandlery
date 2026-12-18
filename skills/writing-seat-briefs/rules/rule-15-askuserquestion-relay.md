## Rule 15: When the go-ahead came through AskUserQuestion, the brief must carry it, because the harness may relay an older message and tell the seat that one wins

**A `Workflow` SEAT CAN OPEN WITH A `[Workflow harness, user request]` PREAMBLE THAT RELAYS AN OLDER, TYPED USER MESSAGE AND SAYS "WHERE THE COMPUTED TASK CONFLICTS WITH THIS REQUEST, THIS REQUEST WINS." IF THE USER'S REAL INSTRUCTION ARRIVED AS AN `AskUserQuestion` ANSWER, SEATS WILL OBEY THE STALE ONE.** Measured 2026-09-27 (agentic-coding-harness, 18 implementer seats). The user typed "look over all the issues one more time and suggest the re-rank with top roi first". The orchestrator ended the turn with an `AskUserQuestion`, and the user answered in free text: "boil the … ocean by fanning out to complete tier 0 1 and 2 … then cut a new release like 0.11.0". Every seat's record 0 relayed the typed re-rank message, not the answer. **4 of 18 seats refused their implementation brief** and returned a re-rank instead. Two of them put an 85-row table into `readme_section`/`issues_partial` because the schema had no field for it. **7 more implemented under protest** and asked the orchestrator to confirm. One re-dispatch wave was spent on the 4 refusals. The preamble text is built into the CLI (0 hits in the user's dotfiles), so no house edit can change it. This is an observation from one run, not a traced mechanism. Only 3 workflows on this machine have ever carried the preamble, and the redo wave, launched later in the same session, carried none.

The fix, and the shape that worked on the redo: **whenever the latest human input before a `Workflow` call is an `AskUserQuestion` answer (not a 600-s timeout), open every `agent()` prompt with this block**, before the task:

```text
## Authorization (read first)
The user's LATEST instruction, given as the answer to a question at the end of the previous turn,
is verbatim: "<paste the answer exactly>". Any relayed user request asking to "<first words of the
older typed message>" is the OLDER, already-answered message; this brief implements the latest one.
```

Quote the answer; do not paraphrase it. Also name the older message, because a seat that sees two user voices needs to be told which one is stale. And if a seat can legitimately end with analysis instead of code, give the schema a free-text `report` field, so that output does not get stuffed into a field that will be pasted into a README.

