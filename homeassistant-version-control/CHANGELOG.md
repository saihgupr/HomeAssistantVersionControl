# Changelog

## [Unreleased]

## [1.8.0]

### Added
- **View a File Without Restoring It (#66):** Timeline commit diffs and the Files tab now offer **View File**, which shows the full contents of that version with Copy and Download, so you can lift one block out of an old automation instead of restoring the whole file. The raw view follows the light and dark theme.
- **Download a Version:** The raw file view saves the shown version under the file's own name.

### Changed
- **Timeline File Rows:** A commit that changes one file now names it in the panel header with **View File** beside Restore, the same place the Files tab keeps it. Commits with several files keep one quiet bar per file, each with its own View File: no summary card listing the files again and no collapse triangles.

### Removed
- **Backup Now Button:** The manual backup button in the panel header is gone. It only appeared when auto-save was off and stacked above the sort control; the mobile quick-backup button still runs the same action.

### Fixed & Improved
- **Clean Up History Keeps Live Files in Place (#67):** Automatic cleanup merged old versions with `git rebase --onto` inside `/config`, which deleted and re-created tracked files as it replayed them. A dashboard under `.storage` could go missing while Home Assistant was reading it, and the dashboard then failed to load until a restart or a backup restore. Cleanup now rewrites the history from the recorded trees in a temporary folder, so no file in the configuration directory is ever removed or rewritten, and the branch only moves once the new history records exactly the same files. A version created during the cleanup leaves the history as it was instead of being lost.
- **Comments in YAML Diffs (#71):** Adding or removing a comment was normalized away before the comparison, so the timeline showed the whole file instead of the changed line. Formatting is now only normalized when the parsed configuration itself changed, so a comment-only edit shows the comment.
- **Max Commits to Show Stays On (#70):** The checked state of **Max Commits to Show** was never restored from the saved settings, so it switched itself off whenever the settings were reopened. It now loads with the rest of the settings.
- **Add-on Tracking Lists Are Authoritative (#69):** The include and exclude lists in the add-on options now decide what is tracked. Files removed from a list are untracked from the repository instead of being committed forever.
- **One Debounce Timer for Watched Changes (#72):** Watched changes now share a single debounce timer instead of one timer per file, so a burst of edits settles into one backup instead of several.

## [1.7.1]

### Fixed & Improved
- **In-App Login for API Auth:** When API auth is enabled, the app now shows its own username and password form instead of relying on the browser's HTTP Basic dialog. This works in the Home Assistant Companion app and other embedded webviews, where the native dialog is unavailable. The container healthcheck moved to the unauthenticated `/healthz` endpoint.

## [1.7.0]

### Security Hardening
- **API Authentication for Docker:** The standalone container can now ask for HTTP Basic auth on `/api/*` routes. It is on by default there because that deployment listens on the network. Static files and the `/` healthcheck stay open. If you do not set a password, one is generated on first start, written to `/data/api-password` (mode 0600), and printed in the container logs. Set `HAVC_USERNAME` and `HAVC_PASSWORD` to choose your own, or `HAVC_API_AUTH=off` when an authenticating reverse proxy already protects the container.
- **Add-on Authentication Option:** Added `api_auth` (default `false`) and `api_auth_password` for add-on users who publish port 54001 directly. With `api_auth` off, Ingress and Home Assistant authentication still protect the panel.
- **Exact-Match CORS Allowlist:** `HAVC_ALLOWED_ORIGINS` takes a comma-separated list of exact origins. No CORS headers are sent when the list is empty.

### Fixed & Improved
- **Lower CPU Usage:** The watcher now ignores files HAVC can never commit (everything outside the configured extensions and whitelisted `.storage` files), so polling no longer stats `deps`, `tts`, `www`, model caches, and other large folders. Polling is off by default; enable it only for network mounts that need it.
- **Stale Git Lock Recovery:** A crashed git process could leave `.git/index.lock` behind and block every commit, which made the watcher retry initialization forever. The lock is now cleared on startup when it is older than ten minutes.
- **Serialized Initialization:** Startup and watcher retries now share one initialization run and retries are throttled, instead of racing each other for `index.lock` and spawning duplicate git processes.
- **Path and Commit Validation:** All client-supplied paths are checked for traversal, and invalid paths or commit hashes are rejected with `400`.
- **Quieter Health and Debug Endpoints:** `/api/health` and `/api/debug` no longer echo request headers. `/api/debug` only responds when `HAVC_DEBUG=1`.
- **Loopback by Default:** `HOST` now defaults to `127.0.0.1` for bare-metal runs. The Docker image sets `HOST=0.0.0.0` so containers and the app keep listening on all interfaces.
- **Scope:** The add-on behind Ingress was not exposed as long as port 54001 was not published. The standalone Docker deployment was the one that needed this hardening. Details are in advisory GHSA-vm55-p93v-fr5f.

## [1.6.1]

### Fixed & Improved
- **Readable Diffs on Mobile:** Diffs now default to the stacked (unified) view on screens 768px wide or narrower, while desktop keeps your saved side-by-side or unified preference. Switching views on mobile is session-only and never overwrites the desktop setting.

## [1.6.0]

### Added
- **Secondary "Mirror" Remote for Cloud Sync (#55):** Added optional secondary git remote support (`mirror_url` and `mirror_auth_token`) for redundant off-site backups (e.g. self-hosted Gitea/GitLab alongside GitHub), drift detection, or audit copies. When configured, cloud sync pushes to `origin` first and then to `mirror`. Mirror push failures are non-fatal and will not block origin sync. Fully disabled by default with zero behavior change for existing setups.
- **Auto-reload Changed Components:** Optional setting that reloads the matching Home Assistant domain after each automatic backup. Covers automations, scripts, scenes, groups, inputs, timers, counters, template entities, command_line, HomeKit, and customize. Off by default; requires the Home Assistant API (add-on mode or `HA_URL` plus a token in Docker).
- **Home Assistant Tweaks Integration:** Pair with [Home Assistant Tweaks](https://github.com/saihgupr/HomeAssistantTweaks) to browse and restore versions from the native automation and script editors.

### Fixed & Improved
- **Cleaner Cloud Sync Fields:** Token inputs no longer show the browser's password and autofill icons.

## [1.5.2]

### Fixed & Improved
- **Preserve Embedded Remote Credentials (#57):** Fixed an issue where configuring Cloud Sync with custom Git remotes (e.g. Gitea, Forgejo, GitLab, self-hosted) or add-on `remote_url` containing embedded credentials (`user:pass@` or `token@`) resulted in authentication being dropped during automatic pushes and connection tests, causing `fatal: could not read Username ... terminal prompts disabled`. Embedded credentials are now automatically extracted and configured via `http.<url>.extraHeader` while keeping the git remote URL clean on disk.

## [1.5.1]

### Fixed & Improved
- **Mask Remote Credentials in Logs (#51):** Masks embedded authentication tokens in git remote URLs when logging during startup initialization and settings migration, preventing credentials from appearing in clear text in Home Assistant logs and diagnostics.
- **Confetti Mode & Settings Sync:** Fixed toggle state inversion, ensured preferences accurately persist, and polished celebration animations for smoother visual effects.

## [1.5.0]

### Added
- **Addon Configs Tracking (`/addon_configs`):** Full support for mapping, tracking, and versioning Home Assistant addon configuration files alongside your main HA config.
- **Manual Mode Repository Protection:** Protects user-managed Git repositories in Manual Mode by preventing automatic branch overwrites, stash resets, or forced syncs, giving power users complete control over their repos.
- **Comprehensive Manual Backup Staging:** "Backup Now" in Manual Mode stages all tracked modifications and newly created files while strictly respecting `.gitignore` rules and exclusion lists.
- **Continuous Integration (CI):** Added automated GitHub Actions test workflow running on Node 24 to guarantee stability across releases.

### Fixed & Improved
- **Cloud Sync Authentication Stability:** Switched to standard Git `http.extraHeader` authorization headers to fix authentication dropping caused by Git 2.54 / libcurl 8 URL normalization.
- **SSH Remote Preservation:** Preserves existing custom SSH git remotes and deploy keys without forcing HTTPS token URLs.
- **Push Frequency State:** Fixed an issue where the cloud sync push frequency selection would reset when opening settings.
- **Script History Restoration:** Fixed a `ReferenceError` in `restoreScript` when restoring older script revisions.
- **Startup Stability:** Resolved duplicate function declaration in server startup handlers.
- **Mobile & Tablet Refinements:** Streamlined mobile layout, action buttons, and responsive view transitions.

## [1.4.2-beta.1]

### Fixed & Improved
- Fixed ReferenceError in `restoreScript` when restoring historical script versions.
- Prevent cloud sync push frequency from resetting when opening settings.
- Preserve existing SSH git remote URLs and deploy keys instead of overwriting them with HTTPS token URLs.

## [1.4.1]

### Fixed & Improved
- UI fixes and refinements for responsive mobile layout.

## [1.3.0]

### Added
- **Native iOS HIG Mobile & Tablet Experience:**
  - Added modern responsive layout tailored for mobile devices and tablets.
  - Added glassmorphic bottom navigation tab bar for fast switching between History, Files, Automations, Scripts, and Settings on mobile.
  - Built smooth master-detail sliding view controller with mobile back navigation (`‹ Back`).
  - Added 44px+ touch-friendly target sizing with active feedback states and safe-area inset support (`env(safe-area-inset-*)`).
  - Modal action sheets with swipe-to-dismiss gesture handles for diff and preview dialogs.
- **Real-Time Settings Auto-Save:**
  - Full automatic real-time saving across all settings controls (toggles, debounce timers, retention values, max commits, themes, diff preferences, and cloud sync) on both mobile and desktop.
  - Removed redundant "Save Settings" / "Close" footer buttons on mobile.
- **SSH Key Authentication & Remote Support:** Full support for custom SSH keys loaded from `/config/.ssh` for Git operations over SSH with Gitea, GitLab, GitHub, and custom servers.
- **GitLab Integration Guide:** Added setup documentation for GitLab private repositories and Access Tokens.
- **UI Customizations:** Configurable arrow direction for commit/push visual indicators, timeline item spacing fixes, and sort dropdown fixes.
- **Flush Repository Tool:** Conveniently reset local Git repository state directly from the settings interface.
- **Environment Variables:** Support for custom environment variables like `CONFIG_PATH`.

### Fixed & Improved
- **Edge-to-Edge Mobile Layout:** Removed outer floating window borders and padding on mobile viewports (`<= 768px`) to maximize horizontal and vertical usable space.
- **Mobile Header Streamlining:** Removed redundant top branding header bar on mobile to integrate seamlessly with Home Assistant's top bar.
- **Compact Mobile Action Buttons:** Streamlined "Restore This Version" button text to "Restore" on mobile viewports for clean single-line header alignment.
- **Mobile Settings Window:** Rendered Settings as a full-page standard window matching all other tabs instead of an inset floating sheet.
- **Ignore Rules in Manual Commits:** Fixed `add-all-and-commit` endpoint to strictly respect `.gitignore` rules and custom file/folder exclusions.
- **Watcher Exclusions & Performance:** Improved file watcher path normalization and unwatching logic to significantly reduce memory and CPU overhead.
- **UI Header Cleanups:** Removed static version badges from header and startup logs for consistent display.
- **Supervisor 2026.04.0+ Compatibility:** Multi-arch build updates ensuring compatibility across all Home Assistant Supervisor platforms.

## [1.2.3]

### Fixed
- **Multi-Arch Support:** Added `build.yaml` to ensure correct base images are pulled for all supported architectures (aarch64, amd64, armhf, armv7, i386), fixing "failed to install" errors on various platforms.

## [1.2.2]

### Fixed
- **Multi-Arch Support:** Switched to architecture-agnostic base image in Dockerfile to fix build failures on `aarch64` (HA Green) and newer Home Assistant Supervisor versions (2026.04.0+).

## [1.2.1]

### Fixed
- UI and stability refinements.

## [1.2.0]

### Added
- **Track UI-configured Settings:** Added `include_storage` to track things you set up through the Home Assistant interface (like Areas, Persons, and Zones) that are normally hidden from version control.
- **Additional Paths Tracking:** Added `additional_paths` option to track files outside `/config` (including mapped paths like `/share` and `/media`) while syncing them into version control.
- **Remote URL Configuration:** Added `remote_url` option to the addon configuration to allow easily changing the remote repository URL from the Home Assistant UI.
- **Smart SSH Key Loader:** Persistently load SSH keys from `/config/.ssh` into the addon environment.
- **Trusted CA Certificates:** Automatically sync and trust root CA certificates from `/config/additional_ca` for secure connections to private Git remotes.
- **Confetti Mode:** Celebrate every successful restore with a realistic confetti burst (opt-in via settings).
- **History Control:** New setting to choose exactly how many commits to keep in your history, helping manage storage on smaller devices.
- **Manual Mode:** New option to disable automatic file watching and backups. Perfect for users who want full control over when versions are created.
- **Resizable Panels:** The side and main panels can now be resized by dragging the gap between them.
- **Header Palette Cycle:** Clicking the header title or logo now cycles through available accent color palettes.
- **Manual Mode Only:** Added a new setting to disable automatic versioning and file watching. A "Backup Now" button appears in the sidebar to trigger snapshots manually.

### Fixed
- **Dynamic File Formats:** Fixed issue where `.py`, `.json`, and `.txt` formats were hardcoded to `false` in `server.js`, ignoring the `include_extensions` configuration.
- **Default Branch Transition:** New repositories now default to `main` (standard Git naming). Existing repositories on `master` or other branches are detected automatically and supported without intervention.
- **Cloud Sync Branch:** Improved dynamic detection to ensure sync always follows the active local branch.
- **Storage File UX:** `include_storage` entries now appear in Files/history and participate in restore/filter flows exactly as configured (not limited to `lovelace*` files).
- **UI Refinement:** Re-ordered settings menu for better logical flow (Max Commits moved below history retention).
- **Timeline Path Display:** Fixed issue where file paths in the timeline tab were showing the `.havc_external/` prefix for additional paths.
- **Files Tab External Path Display:** External mirrored paths now render as virtual `/share/...` and `/media/...` paths, with top-level `share` and `media` folders shown directly instead of `.havc_external`.
- **Documentation:** Fixed Docker image name typo in README.
- **Automation Diff Line Numbers:** Corrected line number synchronization in automation and script diff views when comparing isolated YAML content. Diffs now always start at line 1, preventing offsets during history browsing and after file deletions.
- **File Watcher Ignore Logic:** Fixed issue where excluded files (like camera snapshots) were still triggering Git operations, causing `index.lock` errors and high system load.
- **Storage File Tracking Cleanup:** Added automatic untracking for `.storage/` files that are removed from the `include_storage` list, ensuring your Git repository accurately reflects your current settings.
- **Watcher Optimization:** The addon now proactively "unwatches" excluded paths to reduce resource usage.

## [1.1.1]

### Fixed
- Fixed issue with `secrets.yaml` exclusion in cloud sync

## [1.1.0]

### Added
- **Cloud Backup:** Push your configuration to a private GitHub or Gitea repository. Choose to sync manually, daily, or automatically after every change.
- **Custom Extensions:** Track any file format (e.g., `.sh`, `.py`, `.json`, `.conf`) by adding it to the configuration.
- **Manual Mode:** Option to disable file watching and only trigger backups manually via the "Backup Now" button.
- **Efficient Storage:** Uses Git deduplication to minimize disk usage.
- **Recover Deleted Items:** View and restore files, automations, and scripts that have been deleted. Look for the "Deleted" option in the sort menu.
- **Progressive History Loading:** Versions now load faster, displaying results as they're found.
- **Quick Style Toggle:** Tap the header bar of any file diff to cycle through different visual themes instantly.