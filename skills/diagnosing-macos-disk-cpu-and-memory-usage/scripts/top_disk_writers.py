#!/usr/bin/env python3
"""Rank processes by bytes written to disk over an interval (macOS, read-only).

Usage: python3 -I top_disk_writers.py [seconds=15] [top=10]
Reads ri_diskio_bytes_written from proc_pid_rusage (RUSAGE_INFO_V2) twice and prints the deltas.
Processes you can't inspect (other users, SIP) are skipped silently.
"""
import ctypes, subprocess, sys, time

lib = ctypes.CDLL("/usr/lib/libproc.dylib")
# struct rusage_info_v2 from <sys/resource.h>: every field after uuid is uint64.
# Leaving out the child_* fields shifts diskio_* onto the wrong offsets and overflows the buffer (exit 139).
FIELDS = ["user", "system", "pkg_idle_wkups", "interrupt_wkups", "pageins", "wired", "resident",
          "phys_footprint", "start", "exit", "child_user", "child_system", "child_pkg_idle_wkups",
          "child_interrupt_wkups", "child_pageins", "child_elapsed", "diskio_read", "diskio_written"]

class RU(ctypes.Structure):
    _fields_ = [("uuid", ctypes.c_uint8 * 16)] + [(n, ctypes.c_uint64) for n in FIELDS]

def sample():
    out = {}
    for tok in subprocess.run(["ps", "-axo", "pid="], capture_output=True, text=True).stdout.split():
        pid, r = int(tok), RU()
        if lib.proc_pid_rusage(pid, 2, ctypes.byref(r)) == 0:
            out[pid] = r.diskio_written
    return out

secs = float(sys.argv[1]) if len(sys.argv) > 1 else 15
top = int(sys.argv[2]) if len(sys.argv) > 2 else 10
a = sample(); time.sleep(secs); b = sample()
rows = sorted(((b[p] - a.get(p, b[p]), p) for p in b), reverse=True)[:top]
for w, p in rows:
    cmd = subprocess.run(["ps", "-o", "args=", "-p", str(p)], capture_output=True, text=True).stdout.strip()[:150]
    print(f"{w / 1e6 / secs:8.2f} MB/s  pid {p}  {cmd}")
