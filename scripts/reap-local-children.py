"""Run a foreground RER command in a Linux container without a reaping init."""

import ctypes
import os
import signal
import subprocess
import sys


if len(sys.argv) < 2 or sys.platform != "linux":
    sys.exit("Use on Linux with a foreground command, for example: rer dev --foreground")

PR_SET_CHILD_SUBREAPER = 36
libc = ctypes.CDLL(None, use_errno=True)
if libc.prctl(PR_SET_CHILD_SUBREAPER, 1, 0, 0, 0) != 0:
    raise OSError(ctypes.get_errno(), "Could not enable the Linux child subreaper")

child = subprocess.Popen(sys.argv[1:], start_new_session=True)


def forward(signum, _frame):
    child.send_signal(signum)


for signum in (signal.SIGINT, signal.SIGTERM):
    signal.signal(signum, forward)

while True:
    pid, status = os.wait()
    if pid == child.pid:
        code = os.waitstatus_to_exitcode(status)
        sys.exit(code if code >= 0 else 128 - code)
