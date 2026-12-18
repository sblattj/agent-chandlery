## Rule 19: When a verifier finds a new member of the same class twice, the next fix brief asks for a redesign

**A FIX BRIEF THAT SAYS "ALSO HANDLE PHRASING X" AFTER A VERIFIER FOUND X IS A LIST EXTENSION. IF THE ROUND BEFORE WAS ALSO A LIST EXTENSION AND IT ALSO FAILED, THE THIRD BRIEF MUST ASK FOR A DIFFERENT DESIGN, NOT A LONGER LIST.** Measured 2026-10-01 (prxref, issue #69, a text heuristic that told a "missing header" finding from a "missing directive" finding). Rounds 1 and 2 each added the phrasings the previous verifier named. Each verifier then found a new phrasing; the round-2 verifier wrote that the reviewer's own suggested fix *"would itself leave the 'header <directive>' residue"*, so the verdict rested on class members nobody had listed. Round 3 asked for a vocabulary-based classifier (match the known header and directive names, not the sentence shape), and it passed in one pass. Rules:

- **Round 2's brief already asks the seat to name the CLASS**, not the instance: "list every phrasing family this heuristic must handle, and say why the design covers families you did not see". A seat that cannot answer that is extending a list.
- **After the second failed list extension, stop dispatching fixes.** Write the round-3 brief as a redesign: name the input vocabulary or structure the decision should key on, and make the previous verifiers' failing phrasings the test table.
- **Verifiers state whether a NOT_RESOLVED is a new member of an old class or a new class.** The orchestrator cannot tell from a bare verdict whether round N+1 is worth running.

