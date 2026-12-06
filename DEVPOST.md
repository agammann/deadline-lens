# Deadline Lens · Devpost draft

**Category** — Developer Tooling & Host Tools

## Project description

A deadline miss tells you when a cycle finished late. Deadline Lens shows how that cycle spent its time. It reads QNX 8.0 `slog2info` captures from instrumented tasks and plots wake delay and work time against the deadline. Developers can filter to misses, inspect cycle timings, and export the current view and original timestamps to CSV. The dashboard opens locally in a Windows browser and processes captures on the device.

The included C probe uses `slog2_register()` and `slog2f()` to record absolute monotonic timestamps for each cycle. Its demo mode injects both work overruns and late starts so those patterns are easy to compare. The host parser recognizes QNX buffer set, PID, and buffer columns and keeps each stream's runs distinct. The [README](README.md) links the native source, QNX SDP 8.0 build instructions, and x86-64 QEMU capture workflow.

## Demo recording outline · 1 minute 45 seconds

| Time | Show |
| --- | --- |
| 0:00–0:12 | Open Deadline Lens in a Windows browser. Introduce the two intervals it measures. |
| 0:12–0:32 | Load the synthetic demo. Point to 8 misses out of 48 cycles against an 8 ms budget. Keep the synthetic label visible. |
| 0:32–0:55 | Turn on **Misses only**. Compare cycle 9, where work exceeds the budget, with cycle 16, where work starts after the deadline. |
| 0:55–1:30 | After verifying the native build, record the probe on a QNX 8.0 guest, export its `slog2info` output, and import that file into the Windows dashboard. Show the actual results from that run. |
| 1:30–1:45 | Export the filtered CSV and show the repository's build and run instructions. |

## Submission status

This is a local project draft with a synthetic demo. The probe still needs a licensed QNX SDP 8.0 build and a target smoke test. The official entry requires a public, open-source repository URL on GitHub, GitLab, or Bitbucket, and a public YouTube video under three minutes showing the project in use. The deadline is December 15, 2026 at 11:00 a.m. Pacific. [Devpost requirements and rules](https://qnx.devpost.com/rules)
