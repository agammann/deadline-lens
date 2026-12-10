# Deadline Lens · Devpost submission

**Category** — Developer Tooling & Host Tools

## Project description

A deadline miss tells you when a cycle finished late. Deadline Lens shows how that cycle spent its time. It reads QNX 8.0 `slog2info` captures from instrumented tasks and plots wake delay and work time against the deadline. Developers can filter to misses, inspect cycle timings, and export the current view and original timestamps to CSV. The dashboard opens locally in a Windows browser and processes captures on the device.

The included C probe uses `slog2_register()` and `slog2f()` to record absolute monotonic timestamps for each cycle. Its demo mode injects both work overruns and late starts so those patterns are easy to compare. The host parser recognizes QNX buffer set, PID, and buffer columns and keeps each stream's runs distinct. The [README](README.md) links the native source, QNX SDP 8.0 build instructions, and x86-64 QEMU capture workflow.

## Windows demo · 44 seconds

The [submitted YouTube demo](https://www.youtube.com/watch?v=hBDFp7wloaE) shows the Windows dashboard importing the [native `slog2info` capture](samples/qnx-8-guest-slog2info.txt). The C probe was built with QNX SDP 8.0 and generated the capture in `--demo` mode in an x86-64 QEMU guest running QNX OS 8.0.0. The run contains 48 cycles and eight misses against an 8 ms deadline: four long executions and four late starts.

| Time | Show |
| --- | --- |
| 0:00–0:04 | Introduce Deadline Lens in a Windows browser. |
| 0:04–0:16 | Import `qnx-8-guest-slog2info.txt` and show the native run summary. |
| 0:16–0:25 | Select **Misses only** and inspect cycle 9. It starts 0.79 ms after release and takes 16.01 ms to execute. |
| 0:25–0:36 | Inspect cycle 16. It starts 10.45 ms after release, already past the deadline, and executes in 4.14 ms. |
| 0:36–0:44 | Download the eight filtered misses with **Export CSV**. The export preserves the original nanosecond timestamps and calculated timings. |

## Submission

[Devpost entry](https://devpost.com/software/deadline-lens-5woxu0) · [QNX Global Hackathon rules](https://qnx.devpost.com/rules)
