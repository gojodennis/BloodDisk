![BloodDisk — Storage visualizer for Windows](assets/blooddisk-hero.webp)

# BloodDisk v0.1

BloodDisk maps your Windows folders by size. Scan once, explore the treemap, then query the same snapshot from PowerShell, Codex, or Claude Code.

**Running from source?** [Build the Blood scanner](#build-and-verify) before launching the CLI or desktop app.

## Windows desktop

Extract the entire desktop ZIP and open **BloodDisk.exe**. Keep the executable beside its resources and runtime libraries. The desktop edition bundles Electron 45.8.2 and the native Blood scanner. Click anywhere or press Escape to skip the startup animation. Windows reduced motion skips it automatically.

Use **Browse** to select a local directory, then choose **Start scan**. Desktop and CLI share the latest local snapshot. Closing the desktop window stops its scan and preserves the last completed result.

## Browser and CLI

Windows x64 • Blood 0.0.28 • Node.js 24 (tested with 24.22.3)

Double-click **blooddisk.cmd**. Keep the console open, enter a local folder or drive such as `C:\`, and choose **Start scan**. If the browser does not open, copy the complete URL from the console. Close the console or press Ctrl+C to stop the server. No npm installation or administrator access is needed. Keep the files together.

## Explore

Select a tile or directory row to zoom in. Click a breadcrumb to go back. The map shows the largest 60 children by logical size, with the remainder grouped. Zero-byte entries appear in the list. Search matches full paths across the current scan. Select a file to copy its path. Developer review gives directory-specific advice. Skipped paths includes links and unreadable entries.

![In a generated sample of 12,000 files, Video accounts for 0.8% of files and 61.5% of bytes. Projects accounts for 87.5% of files and 16.1% of bytes.](assets/storage-mix.svg)

## Use from PowerShell

```powershell
.\blooddisk.cmd scan "$env:USERPROFILE\Downloads" --json
.\blooddisk.cmd summary --json
.\blooddisk.cmd tree --json
.\blooddisk.cmd largest --limit 20 --json
.\blooddisk.cmd folders --limit 20 --json
.\blooddisk.cmd search ".zip" --json
.\blooddisk.cmd developers --json
.\blooddisk.cmd cleanup suggest --json
.\blooddisk.cmd issues --json
.\blooddisk.cmd dashboard --no-open
```

Pass an exact absolute folder path after tree to inspect one directory. For paths with shell metacharacters, invoke Node directly with an argument array instead of passing through the batch file. Use `node app.mjs` with the same subcommands. Examples for agents are in AGENTS.md and CLAUDE.md.

## How fast is a repeat lookup?

BloodDisk took **62 ms** to find the 20 largest files in a saved snapshot. PowerShell took **482 ms** to read the live folder and sort the files. Both returned the same 20 sizes. The snapshot reflects the last scan, so rescan when you need to include recent changes.

![Median lookup time across seven runs on 12,000 generated files. BloodDisk snapshot query 62 ms, PowerShell live traversal and sort 482 ms. Initial indexing excluded.](assets/lookup-time.svg)

Building the snapshot took **637 ms** at 12,000 files. The chart shows how scan time changed as the sample grew.

![Median scan times for 1,200, 3,000, 6,000, 9,000 and 12,000 files were 72, 168, 337, 495 and 637 milliseconds.](assets/scan-time.svg)

<details>
<summary>Benchmark setup and commands</summary>

One Windows x64 machine with an Intel Core i7-14650HX, Node.js 24.22.3 and PowerShell 7.6.9. The generated sample contained 10,500 project files, 1,000 photos, 400 audio files and 100 videos, simulated with binary files totaling 66.68 MiB. Each folder held up to 200 files per subdirectory.

For each sample size, one warm-up scan preceded five timed scans. Times use BloodDisk's internal elapsed time through SQLite index creation. The lookup comparison used one warm-up per command, then seven runs each in alternating order, including process startup. These timings describe this sample and machine.

```powershell
node app.mjs largest --limit 20 --json
pwsh -NoProfile -NonInteractive -Command 'Get-ChildItem -LiteralPath work/chart-sample -Recurse -File -Force | Sort-Object Length -Descending | Select-Object -First 20 -ExpandProperty Length | ConvertTo-Json -Compress'
```

</details>

## Scope and storage

- Scans read metadata. Blood walks the directory tree with an explicit stack, measures logical byte totals, classifies developer folders and streams JSON lines in batches. Node manages the CLI, SQLite, recommendation text and localhost dashboard. The treemap runs in the browser.
- The latest successful snapshot lives in `%LOCALAPPDATA%\BloodDisk\index.sqlite` with SQLite sidecars. Set BLOODDISK_HOME to a dedicated local directory to isolate a snapshot. The database includes full paths and modification times in plaintext. Keep it private. A new successful scan replaces the previous snapshot. Failed or cancelled scans roll back. A scan with inaccessible children can complete with partial totals. Check issues.
- The dashboard uses a random local port and per-session access key. Keep the console URL private. There is no telemetry or remote AI service. An agent can send query results to its provider according to its own configuration.
- Folder sizes count file lengths by path. Hard links may count more than once. Compression, sparse files, cloud placeholders and inaccessible locations can make totals differ from physical usage. Available space comes from the volume at scan time. Scanning and SQLite indexing use temporary and persistent disk space. Start small if space is tight.
- Directory names are heuristics. Review bytes exclude nested matches and include potentially important data. They do not predict recoverable space. No deletion, automatic cleanup, duplicate hashing, history, or MCP server is included.
- Use local drive-letter paths. Avoid scanning trees being actively rearranged. Symbolic links and junctions reported as links are skipped. The scanner does not guarantee isolation against concurrent path replacement. SQLite search folds ASCII case. Huge scans and unusual filesystem providers have not been benchmarked.

## Build and verify

From the repository root on Windows x64, use Blood 0.0.28 and Node.js 24 to build the scanner and run the checks.

```powershell
blood check
blood test
blood build --release -o scanner.exe
node test.mjs 10000
```

Run `node app.mjs dashboard` for the browser interface. To launch the desktop window from source, run `npx --yes electron@45.8.2 .` from the same directory.

The integration test creates its own temporary files and database, checks totals, pagination, rollback and Unicode paths, and reports elapsed scan time. Junction creation may be unavailable under restricted accounts.
