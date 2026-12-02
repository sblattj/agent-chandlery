---
name: diagnosing-macos-disk-cpu-and-memory-usage
description: "Diagnose macOS disk space, CPU and memory use with bounded read-only scans. Use for what's using my CPU or RAM, high memory pressure, swap growth, large caches, which process is writing to disk (disk filling up fast), or APFS sizes that differ from free space. Also: fans at max speed, load average near 100, a pile of 'Python quit unexpectedly' dialogs."
---

# Diagnose macOS resource use

Find which processes and directories account for current resource use. Read the system and requested paths; write diagnostic artifacts only. Cleanup and process termination require a separate user instruction.

## Do this

From this skill's directory:

```bash
python3 scripts/scan_macos_resource_usage.py --disk-root "$HOME"
```

Use an absolute helper path when running from another directory. Narrow `--disk-root` to the area the user asked about; repeat it for distinct roots. Use `--skip-disk` for CPU and memory only. The helper prints the artifact directory and progress, with a default 120-second command budget and 15 seconds per disk partition. `--out`, `--deadline-seconds`, `--per-root-seconds` and `--max-entries` override those limits. Root planning and enumeration check the deadline between filesystem operations; an individual metadata call can still wait on its filesystem.

**Which process is filling the disk?** `python3 -I scripts/top_disk_writers.py [seconds=15] [top=10]` ranks processes by MB/s written (two `proc_pid_rusage` samples). Pair it with `df -k` before and after. `fs_usage` needs root; this doesn't.

Read `report.json` and the relevant raw command outputs. Tell the user which measurements completed, which are partial or unknown, and the largest observed contributors. If a large root times out, narrow the next scan to a specific child; retain the first result instead of repeating the same full traversal.

## Interpret the evidence

- **CPU:** use the second `top` sample for interval usage; a single initial sample can show misleading zeroes. Separate load average, total CPU use and individual process percentages. Use PID, parent PID, elapsed time and command arguments to identify a process family. A process above 100% can occupy multiple cores.
- **Memory:** start with memory pressure, compression and swap, then use `top`'s `MEM` values for process attribution. Do not sum RSS across processes and present it as physical RAM in use. Cached memory and swap allocation alone do not establish current pressure; report missing or inaccessible metrics.
- **One system daemon holding tens of GB:** `fseventsd` (the file-change notifier) at 42 GB `MEM`, about 100% CPU and 20 days old, with swap nearly full, while `top_disk_writers.py` showed almost no writes. The cause was its subscribers: 77 `git fsmonitor--daemon` processes, one per worktree, started by a repo-local `core.fsmonitor = true` (see `fixing-a-slow-git-or-zsh-shell-prompt`). Stop the subscribers first, then restart the daemon without a reboot: the user runs `sudo killall fseventsd` and launchd starts a fresh one (expect a short Spotlight and backup rescan). Here it went from 42 GB to 9 MB and swap from 28 GB to 4 GB.
- **Confirm a restart by PID and elapsed time, not by the next sample.** A check right after `killall` still showed the old PID; it had restarted moments later, so a follow-up `sudo kill -9 <old pid>` printed `No such process`. Compare `ps -o pid,etime -p $(pgrep -x <name>)` before suggesting a stronger kill.
- **Process ownership:** group related workers and compare their commands, parents and age before calling them orphaned. A long-running process or a missing parent is evidence to investigate, not authorization to stop it. Inspect specific PIDs with read-only process/open-file queries when attribution remains unclear; keep that follow-up bounded.
- **Disk:** distinguish logical file size, `du` allocation and filesystem free space. APFS clones share storage, so summed directory allocations and matching artifacts do not prove how many bytes deletion would free. Never add overlapping roots or parent and child totals together.
- **Coverage:** permission errors, deadlines and skipped symlinks remain visible. A measured subset is a lower-bound inventory, not the total size of all requested directories. Keep partial stdout and stderr; empty output from an interrupted command is unknown, not zero.

- **Fans at max plus many "Python quit unexpectedly" dialogs:** list crash reports with `ls -t ~/Library/Logs/DiagnosticReports | head` (`Python-<date>.ips`, `"signal":"SIGABRT"`), then rank by CPU with `ps -Ao pid,ppid,pcpu,etime,comm -r | head`. Group the busy rows by parent PID and read the parent's arguments. One case had 24 `python -c "while True: pass"` children under a flaky-test repro script, beside ~10 parallel full test suites, and load near 100. The repro was relaunched by its owner loop within seconds, so killing it once didn't stick; ask its owner to stop the loop, not just the PIDs.
- **Stopping a process family once the user asks:** preview with options before the pattern, `pgrep -l -U "$USER" -f '<exact pattern>'`, then `kill <pid>` per PID. BSD `pkill` stops reading options at the first pattern, so `pkill -f 'x' -n -U $USER` turns `-n`, `-U` and the user name into extra patterns and can kill unrelated sessions.

S-T: Busy CPU, full RAM and large folders are different measurements. Identify the owner of each before deciding whether anything should change.

## Why it's built this way

- Partition disk scans by immediate child so one dependency tree cannot hide every other result behind a timeout. Include hidden entries, stay on the filesystem and avoid traversing symlink children.
- Preserve raw output outside repositories. Process arguments and filenames may contain credentials or private data; sanitize any excerpt before sharing it. Never commit diagnostic artifacts with the skill.
- Stop at the configured deadline and report gaps. Do not install tools, start a model, kill processes, prune Git metadata, remove caches or apply system settings during diagnosis.

- **The rusage struct must be complete** (12-01): a hand-rolled `rusage_info_v2` without the six `child_*` fields read `diskio_written` from the wrong offset, reported a campaign process at about 6 MB/s that was really near zero, and segfaulted (exit 139). Use the shipped script; check any new ctypes struct against `<sys/resource.h>`.

## Related

- `fixing-a-slow-git-or-zsh-shell-prompt`: investigate Git, fsmonitor and shell prompt latency after checking host resource pressure.
