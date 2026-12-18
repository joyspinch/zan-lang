# Integration tests

Service tests are maintained in the independent [data](https://github.com/joyspinch/zan-data/tree/main/tests/integration) and [network](https://github.com/joyspinch/zan-net/tree/main/tests/integration) repositories. Template linking is an SDK integration check.

## Template linking

The repeatable acceptance runner enumerates the same 39 two-level templates as
CMake plus `examples/html_gallery/zan.proj` (40 projects in the current tree).
It delegates each exact selection to `tests/run_templates.cmake`, preserving
complete EXE/DLL linking. Run the entire runner inside one shared build gate:

```powershell
& ./scripts/build_gate.ps1 -Name build -Script {
    & python -I tests/run_template_acceptance.py
}
```

The runner acquires no locks itself. It defaults to two workers and accepts only
`--workers 1` or `--workers 2`. Each project has an independent working directory;
compiler timeout is 600 seconds and outer CMake timeout is 660 seconds by default.
Override with `--timeout` and `--outer-timeout`. The outer timeout terminates the
project's process tree. Any failed, timed-out or interrupted item makes the runner
exit nonzero.

Use `--filter` with a case-sensitive **Python** regex to select remaining projects,
or `--list` to preview without executing or writing anything:

```powershell
python -I tests/run_template_acceptance.py --list
python -I tests/run_template_acceptance.py --filter '^gui/' --list
# Inside the same external build gate:
python -I tests/run_template_acceptance.py --filter '^gui/'
```

An empty selection fails. Every selected project rebuilds: there is no automatic
resume or reuse of prior passes. Exclude completed items explicitly only after
checking the prior result and nonempty artifact, and only while the build inputs
remain unchanged. Results go to a new run directory under
`build/test-out/template-acceptance/` (or a new `--output` directory). It contains
an atomically updated `results.json`, an append-only `journal.jsonl`, and per-item
CMake logs plus compiler logs/results. `complete` means every selected item reached
a terminal status; inspect `failed` and each row's status to determine success.

The underlying single-batch template harness also supports bounded linking in
partitions. It substitutes template names and preserves project target handling.
Use the shared build gate around the following command:

```powershell
cmake -DZANC=D:/project/zan-lang/build/zanc.exe `
  -DTEMPLATES=D:/project/zan-lang/templates `
  -DEXTRA_PROJECTS=D:/project/zan-lang/examples/html_gallery/zan.proj `
  -DSTDLIB=D:/project/zan-lang/stdlib -DDRIVER_DIR=D:/project/zan-lang/build `
  -DWORK=D:/project/zan-lang/build/templates_build -DEXE_EXT=.exe `
  '-DFILTER=^gui/' -DCOMPILE_TIMEOUT=600 -P tests/run_templates.cmake
```

Adjust the repository paths for the checkout. `FILTER` is a case-sensitive CMake
regular expression over paths such as `gui/gui-wechat`; an empty selection fails.
The timeout applies to each compiler invocation. Each selected project gets
`stdout.log`, `stderr.log` and `result.json`; `WORK/results.json` describes the
current partition. Selected projects always rebuild. A pass requires exit code 0
and a nonempty output artifact. Unselected project directories are retained, so
save batch reports separately when running several partitions. A successful link
does not prove interactive behavior of a GUI or game.

Harness-only regressions do not require a shared compiler build:

```powershell
python -I tests/test_run_templates.py
```
