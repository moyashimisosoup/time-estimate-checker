# Desktop timer selection regression

2026-12-15: user reported accidental text highlighting after a double-click in the micro timer. The timer should behave as a control surface, not a text document.

- Scope: desktop timer in normal/mini/micro sizes, setup chrome, running and completion. Text entry remains selectable; history/analysis remains copyable, including single-window fallback. No pointer/keyboard event cancellation, no new tray lifecycle, no storage or updater changes.
- Acceptance: double-click/drag readout, caption, progress labels, pause/finish and completion; no selection highlight. Verify input select/copy/paste, clock toggle via click and keyboard, pause/resume/finish, window drag, analysis copying. Windows smoke checks actual WebView2 computed styles in all sizes. Physical interaction remains owner verification.
- Branch based on PR #65 head, inheriting #62–65 and the v0.6.13 application source. Version/publication remains a separate gate. No tag changes.
- Tray icon request: no custom icon resource or NotifyIcon was found in the inherited source tree/TimerWindow host. Distinguish taskbar executable icon from a notification-area icon; avoid silently introducing background residency or close-to-tray behavior.
