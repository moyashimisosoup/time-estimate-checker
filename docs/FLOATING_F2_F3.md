# F2/F3 floating timer refinement

Builds on PR #81 (D44, F1, one-click update). Windows timer only: smaller native control strip, explicit native drag grip, DPI-scaled control bounds and resize gutter, quiet underlined input focus with high-contrast fallback. No new theme or whole-window alpha policy. The existing mini/micro size, timing layout, opacity rules, record handling and analysis view remain as before (normal native resize gutter standardized).

The Windows timer replaces native datalist display with a local ARIA combobox/listbox sourced from the same existing title options. Typing filters with NFKC case-insensitive substring; click or arrow opens, arrows highlight, Enter on a highlighted candidate selects then focuses time, Enter without highlighted candidate keeps draft and advances, Esc closes without editing, Tab/blur close, composition blocks selection and Enter. No automatic starts, remote data, new storage, or Web behavior changes. Candidate list is opaque, scrollable, limited by existing 30-title history.

Acceptance: hosted dual WebView2 smoke verifies title suggestions, Escape, composition, selection and unchanged direct timer start; native chrome bounds and preexisting timer/work-set recovery checks. Owner Windows must verify actual IME, focus cues (including native Close), drag and resize, light/dark, 100/125/150% and work-set title drafts. No release or version change.

## F4 and first CI follow-up

Windows desktop CI 49554887861 compiled and passed the single-view smoke, but the dual-view smoke returned exit 1 without a reason. The new entry test declared a top-level `key` which can collide with the page's storage key. Scope the complete test in an IIFE, explicitly check its returned value and log synthetic smoke failures to stderr. The exact failing assertion was not observed; new CI must verify the hypothesis. Do not weaken acceptance checks.

F4 adds an immediate compact chrome reveal with a 280 ms pointer-leave grace period and a 160 ms opacity-only entrance on setup/running/result changes. Pause/resume stays in the running phase. Reduced-motion disables the entrance; no change to saved placement, click targets, whole-window opacity, records, or update behavior. Physical visual review remains necessary.
