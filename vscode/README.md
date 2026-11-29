# Cloud sync with Android

This repository adds real-time Firebase cloud boards, shared boards, and **Migrate to cloud** to the existing extension. See [Cloud sync setup and limitations](CLOUD_SYNC.md). Local file boards continue to work.

# Code Kanban Boards

Select lines in a text editor and run **Code Kanban: Add Selection as Work Items** (`Ctrl+Alt+Shift+W`) or **Code Kanban: Add Selection as Tasks in a Work Item** (`Ctrl+Alt+Shift+T`). On macOS, use Command instead of Ctrl. Both shortcuts can be changed in Keyboard Shortcuts. Blank lines are skipped and surrounding whitespace is trimmed.

Selections are added to the board currently selected in the Board pane, including master and downstream boards. Set `code-kanban.default-column` to a column name or ID; an empty or unmatched value uses the first column. The tasks command prompts for a work item title with the local timestamp (`MM-DD-YY HH:mm:ss`) fully selected for replacement. Cancel to leave the board unchanged.

[![VSCode Marketplace](https://img.shields.io/visual-studio-marketplace/v/marcover9000.code-kanban?label=VSCode%20Marketplace&color=007ACC)](https://marketplace.visualstudio.com/items?itemName=marcover9000.code-kanban)
[![Installs](https://img.shields.io/visual-studio-marketplace/i/marcover9000.code-kanban?label=installs&color=007ACC)](https://marketplace.visualstudio.com/items?itemName=marcover9000.code-kanban)
[![Open VSX](https://img.shields.io/open-vsx/v/marcover9000/code-kanban?label=Open%20VSX&color=A41E11)](https://open-vsx.org/extension/marcover9000/code-kanban)
[![Open VSX Downloads](https://img.shields.io/open-vsx/dt/marcover9000/code-kanban?label=downloads&color=A41E11)](https://open-vsx.org/extension/marcover9000/code-kanban)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

> Simple, hackable kanban for VSCode.

Personal to-do boards that live alongside your code. Toggle them open with one keystroke, drag cards while you think, and keep everything in a `.kanban` JSON file that ships with your repo (or stays out of it).

![Code Kanban Boards hero shot](./media/hero.png)

---

## Why

- **No accounts, no sync, no service.** Boards are plain JSON files in your workspace.
- **Two modes for two moods.** A keyboard-driven toggle when you just want to capture a thought, or a sidebar panel when you want the board next to your code while you work.
- **Customisable, not bloated.** Per-column colours, configurable default lists, configurable card density. Settings, not menus.
- **Native VSCode look.** Follows your theme (light, dark, system) and reuses VSCode tokens for surfaces and text.

## Changes in 0.2.92

- Right-click a file bookmark and choose **Rename** to change its title.

## Changes in 0.2.91

- Use **Add TODO items as bookmarks** from an editor's context menu to add TODOs in the active file to a work item, using their text as bookmark titles.

## Changes in 0.2.90

- Add file bookmarks using a work item dropdown and a custom bookmark title.

## Changes in 0.2.89

- File bookmark buttons show the filename and line number with theme-aware styling.

## Changes in 0.2.88

- Updated the extension author to Chayse Smith.

## Changes in 0.2.87

- Restored cross-board column and board group header styling.

## Changes in 0.2.86

- Right-click a board column, cross-board column or board group, or the Workspace or Master button to start or clear **User Preference**. Choose between pairs to rank active work items; Dismiss the comparison to pause and resume it later from the same scope; choose Undo to revisit earlier choices or Cancel to discard the unfinished session. New and removed work items are reconciled when resuming, and work items moved between boards in the same cross-board column keep their choices. Confirm Save ranking when comparisons are complete. The calculated rank appears under **Fields** and is available for searching, filtering, and sorting.

## Changes in 0.2.85

- Right-click in a text editor and choose **Add Work Item Bookmark** to save the current file and cursor location to a work item on the selected board. Open or remove bookmarks under **Relational** in the work item editor.

## Changes in 0.2.84

- Board navigation counts now use the color of their corresponding column.

## Changes in 0.2.83

- Workspaces using the same master board share board locations and automatically refresh cross-board work items when a source board changes.

## Changes in 0.2.82

- Unified deadline and due date into one date-and-time field, with overdue and no-due-date filters.

## Changes in 0.2.81

- Work item title, description, and labels are shown at the top of the editor without a collapsible Info section.

## Changes in 0.2.80

- Toggle **Group by Board** in the cross-board view to show cards together within each column. Dragging a card updates its own board.

## Features at a glance

### One-click toggle from the status bar

`Ctrl+Alt+K` (or `Cmd+Alt+K`) opens or closes your project's `.todo.kanban` in the main editor. There's also a status-bar button if you prefer the mouse. No sidebar, no flash — just the file opens.

![Status-bar toggle](./media/status-bar-toggle.png)

### Vertical board in the sidebar

Switch `code-kanban.activity-bar-mode` to `panel` and the activity-bar icon opens a compact vertical board in the sidebar. Glance, drag, add — without leaving the file you're editing.

![Sidebar panel mode](./media/sidebar-panel.png)

Drag cards between lists right in the sidebar — even into collapsed lists, which expand on hover so you never lose the drop target.

Click a sidebar card to edit its title, description, labels, due date, checklist, and comments in place. Changes save automatically. Close the editor to return to the sidebar. Right-click a card on either board view for **Edit**, **Move to board…**, and **Delete**. Delete requires **Delete permanently** confirmation; **Cancel** or Escape leaves the card unchanged. The menu also opens with Shift+F10 or the keyboard Menu key, supports arrow-key navigation, and closes on Escape or an outside click. Dragging cards still moves them between lists.

### Master board and nested board navigation

The sidebar header has **Workspace** and **Master** buttons. Use the settings button (or **Code Kanban: Configure Master Board**) to select an existing master `.kanban` file or choose a location for a new one. Selecting a new location does not create the file until you click **Create board** and confirm. You can also set `code-kanban.master-board` directly.

Workspace mode starts at the selected workspace folder's `.todo.kanban` and remembers the last workspace board you visited. Master mode opens only the configured file directly, without breadcrumbs or recursive searching. Multi-root workspaces also get a workspace-folder selector.

When the current workspace board is missing, the sidebar defaults to Master. Clicking **Workspace** creates its missing board immediately from your JSON template, without a separate creation button or confirmation dialog. Existing boards are opened without replacement. Choosing a workspace folder in a multi-root workspace follows the same behavior. An invalid template prevents creation and shows an error so you can fix it and click Workspace again.

```text
Workspace | Master | Settings | Refresh
Workspace Root ▾ › team ▾ › project / tasks.kanban
```

In Workspace mode, breadcrumb buttons jump to parent boards. Their dropdowns list boards recursively beneath that folder, including other `.kanban` filenames and boards several levels deeper. Folders without boards are combined into the next breadcrumb label. Root dropdowns let you jump directly to any discovered descendant. Master mode has no breadcrumb row; Refresh reloads the selected board and the combined workspace/master task catalog.

Discovery includes ignored personal boards, skips symbolic links and common dependency/cache folders, and updates when board files appear or disappear. Use **Refresh** to search again. Customize skipped folder names with `code-kanban.board-search.excluded-folders`.

Card edits and deletions always target the selected board file. List-collapse state is stored per file. Switching waits for queued saves, and a delayed save from a previously selected board is rejected. Changes made in an open board editor are synchronized with the sidebar.

### JSON template for every new board

Run **Code Kanban: Configure Default Template**, then edit `code-kanban.default-template` in Settings JSON. Supply a complete board object in the same format as a `.kanban` file. All board creation paths copy this template, including workspace boards, master boards, and **Create new Kanban**. You can include colors, starter cards, descriptions, labels, checklists, comments, dates, archive entries, and settings. Every new board gets an independent copy. Invalid templates prevent file creation and show an error. Existing boards are not changed.

```json
{
  "code-kanban.default-template": {
    "lists": [
      { "id": "todo", "title": "To Do", "color": "#FFAA00", "cards": [] },
      { "id": "done", "title": "Done", "color": "#008800", "cards": [] }
    ],
    "archive": { "lists": [], "cards": [] },
    "settings": { "labels": [] }
  }
}
```

Set the template to `null` to use the legacy `code-kanban.default-lists` setting instead.

![Drag and drop in the sidebar](./media/drag-demo.gif)

### Per-column colours

Pick a colour for any list from its menu — 8 presets that match the brand palette. The accent shows up on the column header, the card-selection border in the sidebar, and the inline "Add card" input.

![Per-column color picker](./media/color-picker.png)

### Rich card editor

Click a card to open the full editor: description (Markdown), labels, due date, task list with progress bar, and threaded comments. Everything saves to disk as you type — no "did you want to save?" dialog when you close the tab.

![Edit card modal](./media/edit-card.png)

### Dark mode and theme awareness

Pick `light`, `dark`, or `system`. In `system` the kanban canvas pulls from your VSCode editor background, so it always matches the rest of the workbench.

![Dark mode](./media/dark-mode.png)

---

## Install

Code Kanban Boards is published to both extension galleries, so it works in VSCode, VSCodium, Code OSS, Cursor and any editor that pulls from Open VSX.

| Editor | Gallery | Link |
|---|---|---|
| VSCode (official Microsoft build) | Visual Studio Marketplace | [marketplace.visualstudio.com](https://marketplace.visualstudio.com/items?itemName=marcover9000.code-kanban) |
| VSCodium / Code OSS / Cursor / Theia / Gitpod | Open VSX | [open-vsx.org](https://open-vsx.org/extension/marcover9000/code-kanban) |

From inside your editor:

1. Open Extensions (`Ctrl+Shift+X`)
2. Search for **Code Kanban Boards**
3. Install

From the command line:

```bash
code --install-extension marcover9000.code-kanban
```

## Quick start

1. Press `Ctrl+Alt+K` in any workspace. A dialog will offer to create `.todo.kanban` at the workspace root. By default it also appends `*.kanban` to your `.gitignore` so personal to-dos stay out of source control — flip `code-kanban.gitignore-todo` off if you'd rather track the board in git and share it with your team.

   ![Quick start modal](./media/quick-start-modal.png)

2. The board opens. Click `+ Add Card` in any list, type a title, press Enter.
3. Drag cards between columns.
4. Click a card to add labels, due date, description, tasks, or comments.

That's it. No tutorial.

## Configuration

All settings live under `code-kanban.*` in VSCode settings.

### Interaction

| Setting | Default | Description |
|---|---|---|
| `code-kanban.activity-bar-mode` | `shortcut` | `shortcut` toggles the file in the main editor. `panel` opens a vertical board in the sidebar. |
| `code-kanban.shortcut-mode.button-location` | `status-bar` | Where the toggle button lives in shortcut mode. `activity-bar` re-enables the lateral icon with a small (~50ms) visible flash. |
| Keyboard shortcut | `Ctrl+Alt+K` / `Cmd+Alt+K` | Rebind in VSCode Keyboard Shortcuts UI. |

### Defaults

| Setting | Default | Description |
|---|---|---|
| `code-kanban.default-lists` | `["Backlog", "To Do", "Doing", "Done"]` | Column titles used when creating a new board. |
| `code-kanban.theme` | `system` | `light`, `dark`, or `system` (follow VSCode). |
| `code-kanban.gitignore-todo` | `true` | Append `*.kanban` to `.gitignore` when auto-creating `.todo.kanban`. Set to `false` to share the board with your team via git. |

### Card density

| Setting | Default | Description |
|---|---|---|
| `code-kanban.show-description` | `true` | First line of the description on cards. |
| `code-kanban.show-task-list` | `true` | Task list summary on cards. |
| `code-kanban.sidebar.show-labels` | `true` | Label pills on cards in the sidebar. |
| `code-kanban.sidebar.show-due-date` | `true` | Due-date icon on cards in the sidebar. |
| `code-kanban.sidebar.show-checkbox-count` | `true` | Show checklist tasks with clickable completion checkboxes on sidebar cards (unchecked first). |
| `code-kanban.master-board` | empty | Master `.kanban` file path: absolute, `file://` URI, `~/` path, or relative to the first workspace folder. The picker saves this as a user-level machine setting. |
| `code-kanban.default-template` | `null` | Complete JSON board template used for every new board. Overrides `default-lists` when set. |
| `code-kanban.board-search.excluded-folders` | `.git`, `node_modules`, `.terraform`, `.venv`, `venv`, `__pycache__` | Folder names omitted from recursive discovery. Set to `[]` to search all ordinary folders; symbolic links are always skipped. |

## File format

Boards are `.kanban` files — plain JSON. Easy to diff, version-control, share, or hand-edit. Per-list color is stored next to the list title; everything else looks like you'd expect.

```jsonc
{
  "lists": [
    { "id": "…", "title": "Backlog", "color": "#9CA3AF", "cards": [/* … */] }
  ],
  "archive": { "lists": [], "cards": [] },
  "settings": { "labels": [/* … */] }
}
```

## Keyboard shortcuts

| Action | Shortcut |
|---|---|
| Toggle Code Kanban Boards | `Ctrl+Alt+K` / `Cmd+Alt+K` |
| Open command palette | `Ctrl+Shift+P` |
| Confirm inline input | `Enter` |
| Add several cards in one go | `Enter` between titles in the bulk-add input |
| Cancel inline input / close modal | `Escape` |

## Development

Prerequisites: Node.js 22+, VSCode 1.101+.

```bash
git clone https://github.com/marcover9000/code-kanban.git
cd code-kanban
npm install
npm run watch       # webpack watch mode
```

Then open the folder in VSCode and press `F5` to launch an Extension Development Host with the latest build.

Useful scripts:

```bash
npm run build       # one-shot production build
npm run package     # builds the .vsix
npm test            # xo + vitest
```

## Contributing

Issues and PRs welcome at [marcover9000/code-kanban](https://github.com/marcover9000/code-kanban/issues).

If you're proposing a UX change, screenshots of before/after help a lot.

## Roadmap

Loose collection of ideas, not commitments:

- Sync with GitHub Projects / Trello
- Card templates
- Time tracking on cards
- Export to PDF / CSV
- Multi-root workspace support
- Reactive setting refresh (today, theme/density changes need a webview reload)

## License

MIT — see [LICENSE](LICENSE).

Originally based on [harehare/portable-kanban](https://github.com/harehare/portable-kanban) (also MIT). The codebase has since been substantially rewritten — Activity-bar entry points, sidebar panel mode, palette refresh, EditCard polish, configurable defaults — and is now maintained independently as Code Kanban Boards.

### Sidebar search and task overview (0.2.8)

Search cached boards using the field above **Board**. Search matches all work-item fields, including descriptions, comments, labels and checklist tasks; multiple words must all match. Results open the matching work item. The shared cache includes boards discovered in all current workspace folders plus the configured master board, regardless of the selected mode. Master directories are never recursively scanned. Boards present in both sources appear once. Refresh discovers newly added boards and reloads cached contents; unreadable files are reported below search.

**Board** and **Tasks** are independently collapsible, with their state remembered for the workspace. Tasks groups all checklist items by work-item title (natural alphabetical order), then puts incomplete items before completed items. Search filters both work-item results and task groups. Click a task checkbox to save its completion status in its source file; click its text to select the owning board without opening the editor, switching modes and workspace folders when needed. A master board also discovered in the workspace always opens in Workspace mode. Open the work item from the Board section to edit it. Navigation preserves Board's collapsed state and briefly flashes its header when the board changes. Archived work items are searchable and their tasks are shown read-only, matching the archived card editor.

### Native sidebar views (0.2.12)

**Board**, **Tasks**, and **Taskless Work Items** are separate native VS Code views, like Source Control's Repositories and Changes. Drag the divider between them to resize either view. Use their native chevrons to collapse or expand them. VS Code manages their layout, visibility and order; use the view header context menu to show/hide views or restore the layout.

Board contains workspace/master navigation, breadcrumbs and cards. Tasks contains shared search and checklist tasks across the workspace and master. Each scrolls independently. Task clicks still select and highlight the owning story/column in Board without opening the editor or forcing a collapsed view open. The old in-webview section collapse settings are no longer used by these native views.

### Workspace work item in the window title (0.2.15)

Set **Code Kanban: Window Title Bar Column** (`code-kanban.window-title-bar-column`) to `Active`, `In Progress`, or another column name. The default empty string disables it. When exactly one matching column contains exactly one work item, the window title becomes `Work-item title — existing window title`. Column matching ignores case and surrounding whitespace. Duplicate matching columns, missing/invalid boards, blank card titles, or zero/multiple cards restore the original format.

This reads only the main `.todo.kanban` in the first workspace folder, independently of the sidebar's Master/Workspace mode, selected nested board, or whether the sidebar is open. Changes to the file, open document, work-item title, column setting and title template update automatically. Multi-root workspaces use the first folder to keep the window's work-item identity stable while switching editors.

The extension manages a workspace-level `window.title` override while active. It remembers and restores any previous workspace override; otherwise it removes its override so your user/default title format applies again. User-level settings are not changed. Existing VS Code title placeholders remain intact. Set the column to an empty string to disable and restore your prior title. Enable it in User Settings for all workspaces or Workspace Settings for one window.

### Work-item reminders (0.2.16)

Open a work item and use **Reminders**:

- **Remind me in**: enter a duration in seconds, minutes, hours or days (default 30 minutes).
- **Remind me at**: select a local calendar date and time. Date-only use defaults to 09:00; change the time for an appointment such as tomorrow at 15:00.
- **Add reminder** saves it with the work item. A work item can have multiple reminders. Live countdowns appear in the editor and on board cards.
- **Snooze** reschedules a reminder from now; **Remove** cancels it. A due VS Code popup offers Snooze and Dismiss. Dismissing or closing a popup leaves that occurrence marked Notified; it will not repeat unless snoozed.

`code-kanban.reminder-snooze-minutes` controls both kinds of reminder and defaults to `10`. You can snooze from a popup or the work-item editor, including after a reminder was notified.

The scheduler runs independently of the sidebar and watches all `.kanban` boards in open workspace folders (excluding common dependency/generated directories) plus the configured master file. Reminders are stored as absolute instants in board JSON, so they survive reloads. VS Code must be running to display a notification; overdue reminders are delivered when their workspace/master board is next loaded. It is not a background operating-system alarm while VS Code is closed.

Archived work items pause reminders. Restoring an unnotified overdue reminder makes it eligible again. Moving a card preserves its reminders; deleting/removing cancels them; copying a card omits reminders so it does not create accidental duplicate alarms. Windows sharing extension storage use atomic occurrence records to suppress duplicate notifications for the same board/card/reminder/time. The source board must be writable to record notification/snooze state.

Notification state is saved before the popup is requested. An abrupt crash between those operations can leave an occurrence marked notified. Shared delivery records remain in extension storage. Context-based triggers such as a completed Terraform plan are not included.


### Reminder alarms

Version 0.2.18 adds persistent alarms. When a reminder is due, the **Code Kanban Alarm** panel opens and plays a gentle bell on a loop. Choose **Snooze** or **Dismiss** to respond. Closing the alarm tab reopens it; **Silence sound** stops the audio while leaving reminders active. Multiple alarms share one player and can be handled individually.

Run **Code Kanban: Preview Alarm Sounds** from the Command Palette to listen and choose from seven original, bundled sounds: gentle bell, wind chimes, soft piano, woodblock, digital pulse, warm gong, and rising drops. The sound selector and volume slider save your preferences.

Settings:

- `code-kanban.reminder-presentation`: `alarm` (default) or `notification` for the previous quiet notification behavior.
- `code-kanban.alarm-popup-dialog`: also show a native modal popup (default `false`). Cancel/Escape leaves the alarm active; Snooze and Dismiss respond to it.
- `code-kanban.alarm-sound`: defaults to `gentle-bell`.
- `code-kanban.alarm-volume`: 0–100, default 35. Set 0 for silent visual alarms.
- `code-kanban.reminder-snooze-minutes`: controls the Snooze interval.

Alarms require VS Code to be running. Unacknowledged reminders remain due and resume on reopening VS Code; this is not an operating-system wake-up alarm. On a local Windows extension host, alarm audio uses a hidden native Windows player and starts without a browser gesture, including on newly opened alarm tabs. Sound stops on Snooze, Dismiss, Silence sound, or extension shutdown. Other extension hosts retain webview playback; if autoplay is blocked there, use **Play sound**. Sound depends on your system output and volume. Archived or deleted reminders stop ringing when the scheduler refreshes.


### Work item references and moving between boards

Work items have two optional fields:

- **ADO WorkItem** (under **Relational**): enter a positive whole work item number. Set **Code Kanban: ADO URL** to the URL prefix for your work items (for example, `https://dev.azure.com/org/project/_workitems/edit/`). The work item number is appended to this prefix. Cards show the number when no prefix is configured.
- **SM Item** (under **Relational**): enter a string such as `RITM8176321`. The card displays the value under **SM Item**; clicking the value copies that exact string to the clipboard.

Both references appear on full-board and sidebar cards. Empty fields are hidden, and existing boards remain compatible.

To move an active work item, open it and choose **Move to board...**. Select a workspace board or the configured master board, or browse for another `.kanban` file. The item moves to a column with exactly the same name as its current column. If no column matches, it moves to the destination's first column. The move retains the item's ID, references, description, labels, checklist, comments, due date, and reminders, and removes it from the source board. Restore an archived item before moving it.

A destination without columns must have a column added first. If either board cannot be saved, the extension attempts to restore both documents and reports any recovery that needs attention.


### Background reminder monitoring

Reminder monitoring starts when VS Code starts; it does not require the Code Kanban sidebar or a board editor to be visible. It monitors workspace boards, the configured master board, and `.kanban` files opened in VS Code. Opened boards are remembered for later sessions and watched for changes even outside the workspace.

The scheduler refreshes board discovery at least once a minute, catches up when window focus changes, and checks overdue reminders after startup or wake. On Windows, native alarm sound continues independently of the active application and alarm tab visibility. The alarm panel opens in the VS Code window that delivers the alarm; duplicate windows do not ring the same occurrence twice.

Run **Code Kanban: Reminder Status** to verify the monitored board paths, pending/ringing counts, next due time, and any files that are unavailable or invalid. VS Code must remain running with the extension enabled, and Windows must be awake. Closing VS Code or putting the computer to sleep suspends alarms; overdue items are checked on return. Archived work items remain paused.


### Multiple VS Code windows

Windows using the same extension storage coordinate each reminder occurrence through a shared exclusive claim. Only the claiming window opens the alarm and plays its sound. After claiming, the scheduler rechecks saved board data so a stale window cannot replay a reminder that was already dismissed, snoozed, or removed. Local file aliases are resolved to the same physical-board identity.

A window closing with an unanswered alarm waits for its native player to stop before releasing ownership. Another running window can then pick up the unanswered alarm on its next check. Claims from crashed extension-host processes can be recovered. Repeated cleanup calls cannot release another window's newer claim. Snoozing creates a new occurrence at the new due time.

Coordination applies to windows sharing the same local extension storage; separate computers or isolated VS Code profiles/installations are not a distributed alarm service.

### Tasks directly on cards (0.2.24)

Work-item cards now display their checklist tasks instead of only the completed/total counter, in both the sidebar and full board editor. Unchecked tasks appear first; checked tasks appear below them with strikethrough text. Original task order is preserved within each group and in the board file.

Click a checkbox to save completion directly without opening the work-item editor. Task rows are separate from the full-board card link. Read-only/archived cards show disabled checkboxes. The existing `code-kanban.sidebar.show-checkbox-count` setting now controls the sidebar checklist's visibility.

### Taskless Work Items (0.2.28)

The native **Taskless Work Items** view uses the same workspace/master catalog, story ordering, source-board/column labels and full-field search as Tasks. It lists stories with no checklist items and stories whose checklist items are all complete. Stories with any unchecked task are excluded. Archived entries are shown read-only.

Click an entry to prepare a task list. Enter each title and use **Add another task** or Enter to add a draft row; rows can also be removed. **Submit** trims titles, skips blank rows, and appends all entered tasks as unchecked tasks to the source story in one save. At least one nonempty task is required. Existing tasks and other fields are preserved. Once saved, the story leaves this view and its new pending tasks appear in Tasks.

**Cancel** discards every draft row without modifying the board. Drafts are kept during catalog refreshes and after a save failure, so you can retry. The source story can move to another column while editing; removed or archived stories and targets outside the catalog are rejected. Adding tasks does not switch your selected board or mode.

This view has its own native resize divider and collapse controls. If hidden, run **Code Kanban: Show Taskless Work Items**. Reload the entire VS Code window after installing to register the new view.


### Search, filter, and sort work items

Boards, Cross-Board Column View, Audit History, and the full board editor provide search across work item fields, including Story Points, Priority, Difficulty Estimation, ADO WorkItem, and SM Item. Use **Add filter** to combine field comparisons; all filters must match. Numeric fields support equals and lower/upper bounds, and **Is empty** / **Is filled** distinguish missing values from zero.

Choose a field and direction under **Sort by**. Cards sort within their existing columns and source-board groups, with empty values last. Sorting does not change saved board order. Clear search, filters, and sorting to resume card dragging; context-menu moves are still available while filtering.

Audit History also searches and sorts action and time. Its existing start/end time controls remain inclusive and work together with field filters. **Clear filters** resets all query controls and the audit time range. Use **Export JSON** or **Export CSV** to save the currently matching entries in their displayed order. JSON includes complete audit entries; CSV includes common fields and the complete work-item snapshot as JSON in the card column.


### Compact work item editor and deadlines

Work items use independently collapsible **Info**, **Time**, **Fields**, **Relational**, and **Comments** sections. The first four start collapsed; Comments starts expanded. Work item history has its own collapsed section inside Time. Reopening the editor restores these defaults.

Under **Time**, **Due date** accepts a local date and time. Use **Clear due date** to remove it. Search, sort, and filter by due date, including **Overdue** and **No due date**. Existing deadline values remain available; if both older fields are set, deadline takes precedence until the due date is edited.


### Recurring work items

Enable **Recurring** in **Time** to repeat an item when it moves from another column into the board's last column. The completed original stays in place as iteration **0**; a new item appears in the first column as iteration **1**. Completing that successor creates iteration **2**, and so on. The counter appears in Time and on cards.

Each successor retains the title, description, fields, dates, comments, tasks, reminders, bookmarks, movement history, and parent. Its entire child family is copied into the first column with fresh IDs, updated parent links, and incremented iteration numbers, even when children are not marked recurring. Tasks start unchecked with new IDs, and reminders are copied with their notification state. The original family remains intact. Reopening or completing the same original again does not create duplicate successors. Boards need at least two columns.
