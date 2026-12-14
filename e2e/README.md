# CI and browser regression tests

Adapted from @Nuctori's CI/E2E proposal in #617 and #599. The performance
scanner, reverse reader, sidebar changes, and timing benchmarks are not included.

```sh
npm ci
npx playwright install chromium
npm run test:e2e
```

The script starts and stops its own Turbopack dev server on an available
loopback port. Run it in a checkout without an active dev server; Next.js
shares `.next/dev/lock` within a checkout. All fixtures are created before
startup in a temporary `PI_CODING_AGENT_DIR` and removed on completion.
No model credentials or existing Pi sessions are needed. Git is required for
the linked-worktree fixture.

CI runs lint, type checking, and unit tests in one job. A separate job builds
the application in a clean checkout and runs the same browser tests with
`E2E_SERVER_MODE=start` against `next start`. Do not build in a checkout used
for development.

Coverage:

- Session list/detail responses remain readable over real HTTP with gzip,
  disabled/invalid gzip quality values, and identity encoding. File-watch SSE
  delivers connected/change events without compression or buffering (Next 16.4.6
  transport; the route tests call the handlers, which cannot see it).
- Git Compare defaults to local `main` even when remote `main` refs exist.
  The target shows and compares the checked-out branch in each worktree, or
  `HEAD` when detached. After choosing another target, Current branch resets
  it. A manual base survives reloads and is shared across linked worktrees,
  but separate repositories keep their own preferences.
- A 5,000-message session opens with exactly the last 50 entries, bounded
  detail/context responses, and no browser errors.
- Desktop and mobile scrolling load two consecutive older pages. Each response
  has the expected IDs, no gaps or duplicates, and the messages appear once in
  the chat. A small session checks pagination through the root.
- Branch context follows the selected leaf and excludes the other branch.
- Markdown, code blocks, and real tool-call/tool-result blocks render.
  A reply's Markdown source toggle preserves the original text, wraps long
  lines, and leaves other replies rendered. It works with the keyboard in the
  main chat and by touch in a side chat.
- Assistant links with `#L82` or `#L123-L125` scroll to and highlight the
  referenced source lines, including when the file tab is already open.
- Chat width and font size persist, existing drafts resize, and short settings
  panels keep every language option reachable on desktop and mobile.
- Interface/chat and monospace font lists and weights apply live, survive
  refresh, sync between tabs and reset independently without changing width or
  font size. Headings and Markdown emphasis retain their weights.
- On a desktop the sidebar shows the files below the sessions; Settings ›
  General › File browser brings back the Sessions | Files tabs and returns,
  without remounting the file tree (its file search keeps its query).
- Unknown sessions and paths outside the fixture project are rejected.
- Settings › General's theme swatches (`themes.mjs`, a desktop and two phone
  widths, each in its own context): every theme applies its palette, class and
  `color-scheme`, is stored, and its name fits its swatch. The desktop run also
  checks each palette's text contrast (WCAG AA), a reload keeping the choice,
  System following the browser's scheme, and the arrow keys.
- Sidebar sessions open in browser tabs (`session-navigation.mjs`, desktop
  Chromium, one context so tabs share storage): a plain click and Enter
  select in place without a page load; Ctrl+click, middle-click and the row
  menu's Open in new tab (right-click, ⋯, T; just before Delete) open the clicked row's session in
  a new tab while the original keeps its own; both tabs keep their session
  through reloads; pinned and archived rows link the same way; nothing
  creates, copies or prompts a session; a missing session's link selects none
  in a fresh profile; a keyboard Fork puts focus on the copy row's link.
- Project groups offer Open in new tab (`project-navigation.mjs`, desktop
  and mobile Chromium): the current linked worktree, another project's root,
  and a pinned project without sessions open as fresh composers. Reload keeps
  that destination, not a remembered session. The original tab keeps its
  session, directory, draft, files and group expansion; + still opens in the
  same tab, and no session is created, copied, prompted or stopped. An
  unavailable directory shows the validation error instead of another session.
- The new-session worktree menu lists New worktree first on desktop and
  mobile. It fits a long branch name on desktop and wraps it in the mobile
  sheet without clipping it. Both layouts can select a real linked checkout.
  On POSIX, the GitHub PR form uses a fixture `gh` on PATH to check out a
  real detached worktree without network credentials, then moves the fresh
  composer and its draft there by keyboard on desktop and by touch on mobile.
- Sidebar Archive and Delete ask about an existing linked checkout of a main
  session, never the main checkout. Deleting a subagent or side chat from
  Agents keeps its checkout without asking. Cancel and the unchecked default
  preserve the checkout in the sidebar dialog. Opting in can remove a clean
  checkout without deleting its branch. On touch, Archive shows a scrollable
  list of dirty files, keeps removal disabled until Force delete is checked,
  and clears removal when force is revoked. Bulk archive force-removes a dirty
  checkout only after both boxes are checked, preserves the branch and session
  history, and Undo does not recreate the checkout. A clean checkout with an
  initialized submodule also requires both boxes, with no changed-files list.
- Ctrl+B opens or focuses Sessions, and hides the sidebar when the list has
  focus. Up/Down moves focus without navigating; Enter opens the session
  in place, dismisses the mobile drawer and puts the caret in its composer.
  Enter on an already-open session also focuses its composer without sending.
- Ctrl+S opens Agents from the composer and closes it on the next press,
  returning lost focus to the toolbar without closing tabs. A held chord does
  not toggle again. Arrow keys move between rows, Enter opens the selected
  session in the main chat like a click, and Alt+Enter opens or focuses its
  split tab while leaving the main session and draft intact.
  Ctrl+A still selects the draft text.
- Cmd+Shift+N opens one empty side chat from the current main session and
  keeps the main draft. Holding the chord or pressing it from search or the
  side composer does not create another chat.
- A row's Rename action persists the side chat or subagent's title without
  navigating. Escape cancels, failed saves keep the typed name, and an open
  tab changes its label without losing the draft. The wider list stays within
  the viewport on a phone.
- A side chat or subagent can move from its tab to the main chat via the
  panel toolbar. Its draft stays with it, the duplicate tab closes, and
  other tabs remain open when leaving desktop full-screen mode.
- A successful subagent, including one with a blue dot saved by an older
  build, leaves no unread dot in the sidebar or Agents. A running sibling's
  spinner stays to the right of More actions and any red failure dot. Opening
  the parent keeps the dot; viewing the failed subagent clears it in both places.
- A main-session completion appears in a browser opened after it finishes,
  without using the original browser's storage. A passive open keeps the dot;
  an attended read clears it in both contexts. Old replies are not marked.
- A side chat's background reply replaces the spinner with a blue dot in the
  sidebar and in an already open Agents list. Clicking its dot clears it in
  both places and records a shared read without opening the chat. The next
  reply can still be unread, and reopening the chat clears it as before.
- Ctrl+L follows focus between the main chat and an open side chat (including
  its tab), and opens only that chat's model picker.
- The model picker, with a synthetic catalog: on a phone, a simulated keyboard
  (visual viewport shrink, pan, a late height with no event) keeps the same
  filter focused and the list in the visible viewport, sideways pan included.
  Native phone keyboards and iOS auto-zoom still need real-device verification.
- Settings › Models drags a custom provider's models within it (never into
  another provider) and moves them with Alt+↑/↓, keeps the moved row focused,
  keeps the selected model open and its row mounted while it is edited, sorts
  shown names once with A–Z, appends later additions, and saves only the changed array order
  while preserving rename tracking (`model-order.mjs`, desktop and phone widths,
  mocked config routes).
- `/compact` leaves the composer focused and accepts the next draft while its
  POST is pending, on desktop and phone widths. The compaction response is mocked;
  no model is called (`composer-focus.mjs`).
- In touch Chromium, native-style selection changes without a transcript
  `pointerup` show and dismiss the quote toolbar, and Ask uses the latest range
  even if it clears before the tap completes (`quote-selection.mjs`). The
  browser's native Android menu still needs device testing.

- Text typed at full speed reaches the composer with no character lost
  (`composer-focus.mjs`).
- A local extension checks dialog keyboard navigation, Esc cancellation,
  collapse/expand draft preservation, countdown display, server-side expiry,
  and that `setEditorText` replaces the composer's draft while `pasteToEditor`
  inserts at the caret.
- A session whose folder is gone shows the "Project folder not found" banner
  with Fork into another folder…; the directory picker's choice forks it there
  (pi 1.5.2's Fork), the copy opens with the refused prompt still in its
  composer, and the source stays (`missing-cwd-fork.mjs`, 1280 and 390px). A
  chat in a removed worktree, whose models load from its repository, shows the
  banner too, before any prompt.
- A new session never starts in a folder the sidebar knows is gone
  (`missing-cwd-new-session.mjs`, 1280 and 390px): from a removed
  `<repo>-worktrees/` worktree's session, New starts in the repository at
  once; from a removed plain project folder's session, New (its tooltip says
  the folder is gone), the project's "+" and Ctrl+Alt+N open "Select
  directory". Cancel keeps the session selected and gives focus back; the
  chosen folder gets the fresh composer. Another project's "+" and New in a
  folder that exists start at once. No session is created.
- The production assistant header keeps its height and numeric columns when streaming metrics appear, update and disappear. Static component renders cover digit boundaries with proportional and monospace fonts, without a live model. Run this check alone with `node e2e/streaming-metrics.mjs` (1280, 390 and 320px).

Model prompts, live model streaming, and agent execution are outside this suite.
Failures save a screenshot, Playwright trace, and server log under
`test-results/e2e/`; CI uploads that directory. Open a trace with
`npx playwright show-trace test-results/e2e/trace.zip`.
