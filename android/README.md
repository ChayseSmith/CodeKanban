# Code Kanban for Android

The Android app keeps its working data in private app storage. Boards can contain other boards; there are no individual board files in shared Android storage. To keep your data after uninstalling, configure the separate backup folder described below.

## Available in this first version

- Create, rename and delete boards and nested boards.
- Long-press a board for **Rename** and **Set Icon**. The offline icon picker includes a searchable Material Design Icons catalog, preset colors, and a custom color wheel with brightness and hex input. Icon choices and colors are included in board backups.
- Choose Light Mode, Dark Mode, or Follow Device under Settings. Follow Device is the default. Default Columns is collapsed until expanded.
- Configure default columns, order and hexadecimal colors, or set a board's columns as the default. Add, rename, color and delete columns on a board.
- Edit the full default template using extension-style JSON. New boards copy starter items and preserve template settings and archive data; supported work-item fields appear in the app.
- When opening a board whose column order, names or colors differ from the default, apply the default layout, defer the prompt, or stop asking for that board. Migration retains work items, placing items from unmatched columns in the first default column. It does not add template starter items to existing boards.
- Create, edit, delete and move work items between columns. Edit descriptions, labels, dates, planning fields, references, checklists and comments.
- Board cards show a description preview, labels, populated planning fields and references, due date, and expandable checklists. Parent links reveal their work item; expandable children show their column progress and can be tapped to reveal them.
- The work-item editor groups details into collapsible Time, Fields, Relational and Comments sections. Recurrence, history and bookmarks are shown as unavailable until those features are implemented. User preference ranks are read-only here and configured through board/column menus.
- Long-press a task on a board card or in the editor to convert it into a child work item or delete it. Converting from the editor first saves the work item's draft.
- Under Time, choose a due date and time and add or remove one-time reminders. Each reminder can use a system alarm sound and optionally enable **Full-screen alarm**. Save the work item to schedule it. Normal notifications show the work-item title; full-screen alarms use a foreground audio service, ring until dismissed or snoozed, and offer repeatable ten-minute snoozes. The alarm screen can show over the lock screen and offers a swipe and an accessible dismiss button. Multiple active alarms are handled one at a time. After reboot, alarms are rescheduled once Android delivers the boot-completed event.
- Full-screen alarms require notifications, exact-alarm access and, on Android 14 or later, full-screen intent access. The reminder editor requests missing permissions. Keep the phone's alarm volume audible. Full-screen presentation and sound remain subject to device, operating-system, notification channel, battery, Do Not Disturb and permission settings. Force-stopping the app, powering off the phone or uninstalling can prevent alarms. Backup snapshots preserve reminder configurations but do not currently preserve active, delivered or snoozed occurrences; restoring an older snapshot can re-alert overdue reminders. Test the entire flow on the intended device, including reboot, lock screen, app closed, repeated snooze and a second independent alarm before relying on it.
- Tap a column header to collapse or expand it, or use **Collapse all** above the columns. The state is saved per board, and a collapsed column remains a drag destination.
- On a board, touch and hold a work item until the phone gives haptic feedback, then drag it to a highlighted column and release. Hold near the top or bottom edge to scroll. To open its action menu, release without dragging within half a second of the pickup feedback. A longer hold released in place cancels the pickup. A normal tap opens the editor.
- In **Automations**, choose **Work item swiped left** or **Work item swiped right**, then set the board scope, conditions and actions. For **Move to column**, enter the destination name on that board. Swipe a work item sideways and release after the haptic cue to run matching rules on that item.
- Use a work item's action menu to choose or clear its parent, convert a checklist task into a child work item, or convert a child without tasks or children back into a parent checklist task. The editor shows parent and child relationships. Converting a work item to a task retains only its title and completion state and asks for confirmation.
- Move a work item to another board from its action menu, or drag it to a board target that appears above the columns while dragging. Descendants move with it, into matching column names or the first column when no name matches. For a child, choose whether to move its root family or detach and move just its subtree. Families containing archived children cannot yet be moved.
- Search work items across all boards and open their editors from the results.

The editor saves when **Save** is tapped. The **More** actions leave the editor and discard unsaved edits. Deleting a board also deletes its descendants; deleting a column deletes its work items. Both require confirmation.

## Protect data across uninstall and reinstall

1. Open **Settings → Backup**, choose **Choose backup folder**, and select a folder outside the app's private storage using Android's picker. The app immediately creates a snapshot and then creates a new snapshot after each saved change. They include boards, cards, columns, collapsed state, defaults and theme. They are not `.kanban` files.
2. Before uninstalling, open **Settings → Backup** and check that the latest backup completed successfully. Backup writes run in the background, and a provider or permission failure is reported in the app. Snapshots accumulate; you may remove older ones yourself after verifying a recent backup. Do not delete the only good backup.
3. After reinstalling, open **Settings → Backup → Choose backup to restore** and select the desired `code-kanban-…json` snapshot. Confirm replacement of current app data. Then choose the backup folder again to resume automatic snapshots.

Files selected through Android's document picker are outside app-specific storage and can remain after uninstall. A device reset, manual deletion, unavailable storage provider, or a backup that hasn't finished can still result in data loss. Use a synced location or a separate copy if you need protection from losing the phone. Restoring replaces the current data; back up anything you want to keep first. This is backup and restore, not automatic synchronization between devices.

## Build and installation

Open `android` in Android Studio, install Android SDK 36, and run the app on a device or emulator. Alternatively, with JDK 17 and the Android SDK installed, run `./gradlew :app:assembleDebug` from this directory. The APK is created at `app/build/outputs/apk/debug/app-debug.apk`.

The GitHub Actions workflow `.github/workflows/android-release.yml` builds, signs and verifies a release APK, then publishes `code-kanban.apk` and `update.json` to a GitHub Release. It runs on pushes to the repository's default branch and can also be started manually on another branch. Successful builds also have a `code-kanban-android` workflow artifact. The older Azure pipeline file is retained for the existing Azure remote; GitHub Actions is the release workflow described here.

Before enabling it, complete this one-time setup in the GitHub repository:

1. Make the repository public if the app should download updates without signing in. Create a persistent Android keystore on a trusted computer **outside the repository**. For example, from PowerShell (choose a private folder you have created):

   ```powershell
   keytool -genkeypair -v -keystore "$env:USERPROFILE\Documents\CodeKanbanSigning\code-kanban.keystore" -alias codekanban -keyalg RSA -keysize 3072 -validity 10000
   ```

   Follow the interactive prompts. Keep the keystore and passwords in a secure location with a separate backup. Losing the signing key prevents in-place updates; never regenerate it for each build. If you already have the key that signed the installed APK, use that key instead.
2. Under **Settings → Secrets and variables → Actions → Secrets**, add `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, and `ANDROID_KEY_PASSWORD`. For the sample command, the alias is `codekanban`; with the default PKCS12 keystore, use the same password for the keystore and key. To copy the keystore's Base64 to the clipboard for the secret without putting it in Git, run:

   ```powershell
   [Convert]::ToBase64String([IO.File]::ReadAllBytes("$env:USERPROFILE\Documents\CodeKanbanSigning\code-kanban.keystore")) | Set-Clipboard
   ```

   Paste it into the `ANDROID_KEYSTORE_BASE64` secret and clear your clipboard afterward. Do not commit the keystore, Base64 value, or passwords. Authorize Actions to create releases if repository or organization policy restricts the workflow token.
3. Under **Settings → Secrets and variables → Actions → Variables**, set `ANDROID_VERSION_BASE` to a non-negative integer at least as large as the version code of any APK signed with this key that is already installed. For a new key and fresh installation, `1000000` is a suitable starting value. The workflow adds its GitHub run number to this base. Never lower the base: Android refuses version downgrades. A rerun has the same run number and cannot overwrite an existing release tag; start a new workflow run instead.
4. Commit and push the changes to the GitHub default branch, or start **Android release** manually in Actions. Download `code-kanban.apk` from the release. The build log displays the public signing-certificate fingerprint; successive builds should show the same fingerprint.

If the installed app was signed with a different key and that key is unavailable, Android cannot update it with the new key. First use **Settings → Backup** in the installed app and verify a snapshot has completed. Then uninstall the old app, install the newly signed APK, restore the snapshot, and reconnect the backup folder. Uninstalling removes app-private data; snapshots do not include ringing, snoozed, or delivered reminder occurrence state. Re-test reminders after the transition. Later builds signed with the same key can update in place. A local `assembleDebug` build uses a different debug key and cannot update the signed release.

The release APK checks the latest published GitHub release when the app opens or returns to the foreground; **Settings → Updates → Check for updates** performs a manual check and reports errors in detail. When a newer release exists, the app offers to download it, checks its SHA-256, package ID, version and signing certificate, and asks Android to install it with your confirmation. Android may ask you to allow Code Kanban to install unknown apps. The app does not update silently or poll continuously in the background. A public repository and both release assets are required. Keep unrelated releases out of the repository's latest-release slot, or include the Android update assets in them. Debug and Azure-built APKs do not have the GitHub update source configured.

## Feature backlog

These extension capabilities are not yet implemented in the Android app:

- Import/export of `.kanban` files, sync with a computer, and conflict handling.
- Reordering cards or columns, archive/restore, copying items, bulk actions, and custom colors beyond the presets.
- Grouped cross-board columns, field filters, sorting, saved search, a combined task view, and taskless-item view.
- Full behavior for all template fields: template archive, board label settings and unsupported work-item properties are retained but are not yet available as working app features; board-level label management and color-coded labels.
- Date/time picker and due-date validation, formatted Markdown, independently editable comments, task editing and reordering, numeric field validation, ADO links and SM copy actions.
- Recurring reminders, configurable snooze duration, and backup/restore of delivered, ringing and snoozed occurrence state. Android may delay notifications because of device power management, and notification presentation depends on system and channel settings.
- Recurring work items, moving archived descendants, file bookmarks, column history, audit history/export, and cross-board preference ranking sessions.
- Display-density options, accessibility and large-screen polish, automated UI tests, and Play Store distribution.
- VS Code-specific integration such as editor selections, workspace discovery, sidebar views and window-title changes.

The Android storage format is private and is not currently the extension's `.kanban` format. Feature names shared with the extension do not imply full behavioral parity.

The board picker bundles [Material Design Icons](https://github.com/Templarian/MaterialDesign-Webfont) version 7.4.47. Its font, icon-name index, and license notices are in `app/src/main/assets/mdi/`.

## Release channels

Choose **Settings → Updates → Release channel → Stable or Beta**. A fresh installation defaults to Stable; an explicitly chosen channel is preserved across updates. The preference persists across app restarts and updates. Each channel has a separate public update feed (`android-stable` or `android-beta` release assets); versioned APK releases remain independently available. All non-default branch pushes publish beta releases. Stable releases run weekly on Sundays at 8:00 a.m. America/Denver time, using the latest default-branch commit (currently main). Merges and pushes to main do not publish immediately. Manual runs publish only from non-default branches as beta; selecting main skips the release job to preserve the weekly stable cadence. Beta releases are marked as prereleases.

Channel switches never downgrade an installed APK. If the installed beta version is newer than stable, wait for stable to publish a higher version code. The shared signing secrets and version base must remain consistent. The first release using this workflow must populate each channel feed before users can check that channel. Older app versions continue using GitHub's latest stable release. Channel feed releases use replaceable assets, so do not enable release immutability for those feed releases. The channel preference is local app configuration and is not yet part of exported board snapshots.

Channel feed releases intentionally contain only `update.json`; their `apkUrl` points to the signed APK in the corresponding numbered release. An older app that predates channel support checks only GitHub's latest stable release. To opt into beta initially, install the numbered beta release's APK manually and select Beta under Settings. Publishing a stable build from the default branch makes channel support available through the old stable updater as well. A stable feed does not exist until the first successful default-branch release using the channel workflow.

Updates and Backup are collapsible sections within Settings and start collapsed. Expand Updates to choose a release channel or check manually; expand Backup to connect a folder, view backup status, or restore.

After each successful publication, the moving `android-beta` tag points to the published non-default-branch commit. The moving `android` tag points to the published default-branch commit (currently main). `android-stable` also moves with stable builds to preserve existing app update-feed URLs. Numbered `android-<versionCode>` tags remain fixed. Failed builds do not advance these channel tags, and tag pushes do not trigger APK builds. Manual beta runs follow the selected non-default branch. All non-default branches share the beta tag and feed.

The weekly schedule becomes active after this workflow is merged into the repository's default branch. Change `on.schedule` in `.github/workflows/android-release.yml` to configure the day, time or IANA timezone. The timezone follows daylight saving time automatically. GitHub may delay scheduled starts, so 8:00 a.m. is the requested start time, not a delivery guarantee. Each successful weekly run publishes a new stable build even if main has not changed since the previous week.

## Device reminder subscriptions

Open **Reminders** to search reminders across all boards and work items. A green left border means this installation is subscribed; a red border means it is not. Each reminder can be subscribed or unsubscribed independently. Unsubscribing cancels this installation's pending/snoozed alert and stops an active alarm; it does not disable the reminder on another device. Subscription does not reset already-delivered occurrences. Opening a work item from the list allows editing its reminder settings.

New local reminders are tagged with a randomly generated installation ID (no hardware identifier). This ID survives app updates but is excluded from Android backups and changes after uninstall/reinstall. Existing local reminders are adopted on upgrade. Backups carry reminder origin IDs, but subscription decisions stay local and are scoped to the installation ID. Restored reminders from another installation, including legacy backups without an origin, remain silent until explicitly subscribed. The app posts an imported-reminder notification with **Apply to this device** and **No** actions when notifications are permitted. Dismissing it does not subscribe; the Reminders list remains available if notifications are denied. **No** affects only this device. Notification permission, exact-alarm access, alarm volume and full-screen access still determine delivery.

There is no cloud sync yet. Backup restore exercises the import behavior now. Future sync must preserve reminder IDs and `originDeviceId`, call `ReminderSubscriptions.prepare(context, incomingData, true)` before saving imported data, then refresh scheduling and discovery; it must not copy another installation's subscription preferences. Device-specific sound selection across synced devices remains future work.

On the **Beta** update channel, Code Kanban checks `update.json` about once per minute while its main screen is visible, and immediately when returning to the app. Checks stop when the app is hidden; there is no background update service or persistent notification. Stable keeps its foreground-entry checks without minute polling. Automatic checks show each new version once per app process, so choosing Later does not reopen the same popup every minute; **Settings → Updates → Check for updates** can offer it again. Newer builds still prompt automatically. Failed requests retry with increasing delays up to fifteen minutes, and HTTP rate-limit responses honor Retry-After or the supplied reset time. Automatic failures are logged quietly; manual checks report errors. Feeds are public release-asset downloads rather than GitHub REST API calls, and no GitHub credentials are embedded. GitHub/CDN caching and throttling can delay detection.

## Automations

Open **Automations → Create automation** to choose a board scope, trigger, All/Any conditions, and one or more ordered actions. Tap a rule to edit it, use its switch to enable/disable it, or long-press to reorder/delete it. Run counts and last-run times appear on each rule. Rules and runtime state are included in board backups. Restoring does not replay create/move events.

Choose **User preference** to compare rank numerically or check whether a positive rank is set. Choose **Formula** to write a condition that returns true or false. Use double quotes for text and combine conditions with `and`, `or`, and `not (...)`.

- `this.user_preference >= 5` compares the current item's rank.
- `this.column not in ["Completed", "Intend"]` compares the current column by name. Use `this.column.name` or `this.board.name` to read the name explicitly.
- `this.tasks[0].done == true` checks the first checklist task. List indexes start at zero.
- `any(this.children, it.priority >= 3 and it.column.name == "Review")` checks whether a direct child matches. Use `all(list, condition)` to require every member to match. An empty list satisfies `all`, so also check `list.length > 0` if it must contain an item.
- `exists(this.due) and this.due != ""` checks for a populated due date. An absent property or an out-of-range index evaluates to `null`.

Paths can reference stored fields, such as `this.recurrenceSchedule.days` and `this.tags[0].name`, as well as related objects. Use `this.parent`, `this.children`, `this.tasks`, `this.board`, and `this.column` to start a related path. Child work items can use these same paths. Use **Conditions become true** to react to a related item's change.

Triggers: work item created, work item fields updated, moved into another column/board, and conditions becoming true. Conditions include current/previous column name, item age and time in column (hours), title, description, labels, priority, story points, difficulty, overdue due date and task completion. Board scope applies to one board, not automatically to its nested boards. Column names are case-insensitive; renaming a column requires updating rules referencing its name. Due-date checks use local calendar dates.

Actions: set/clear card accent color, complete/reopen all tasks, add a reminder after a configurable number of minutes, add a label, or set priority/story points/difficulty. Automated reminders use ordinary notifications and originate on the device executing the automation, respecting the reminder subscription model. Notification and timing permissions are still required. They can be edited into full-screen alarms afterwards.

Examples:
- **Moved**, condition **Column name Equals Done**, action **Complete all tasks**.
- **Moved**, condition **Column name Equals Doing**, action **Add reminder after minutes: 60**.
- **Conditions become true**, condition **Item age At least 168 hours**, action **Set card accent color: #EF4444**.

Rules run in list order on atomic saves. Conditions/events are evaluated from the user change before automation actions; actions do not recursively trigger other rules. A conditions-become-true rule runs once when matching begins, not every minute, and can run again after conditions stop matching and later become true. Saving/editing or re-enabling such a rule resets its match state, so it can run immediately against existing items. Deleting/disabling a rule does not undo its past actions. Use clear-color or reopen-task actions when needed. Age/condition checks run on app entry, on saves, and approximately once per minute while the main screen is visible and no dialog is being edited. They catch up when reopening the app; there is no background automation service. Existing items without timestamps start aging when this feature first runs. Exact schedules, arbitrary scripting, webhooks, custom trigger/action plugins and cloud execution are future features.

For stale work items, choose **Conditions become true → Column age (hours) → At least → 48** (2 days), optionally add **Column name Equals Doing**, and choose a color action. Column age measures only the uninterrupted time in the current column. Every move to a different column or board resets it to zero, including returning to a previous column. Editing the item or restarting the app preserves it; total item age remains separate. Existing colors remain until another color/clear-color action runs. To clear stale coloring immediately after moves, add a **Moved** rule with **Clear card accent color**.

## Configurable buttons

Each board has a **Board buttons** section, collapsed by default, with a pencil edit button after the configured buttons to add/edit/delete buttons. The pencil is available even when no buttons are configured. Columns have **Manage buttons** in their ⋮ context menu. To add buttons to a work-item card, long-press the card and choose **Manage buttons**. Configured work-item buttons appear directly on the card and consume their own gestures instead of opening/dragging the card. Button labels and case-sensitive IDs are editable; IDs must be unique within their owner and use 1–64 letters/digits/dots/underscores/hyphens, starting with a letter or digit. IDs may be reused in other locations.

In Automations choose **Button tapped**, **Button double-tapped**, or **Button long-pressed**, then enter the button ID or choose an existing button, and select its location (Any/Board/Column/Work item). The existing board scope and All/Any conditions still apply. A board button targets all work items directly in that board, a column button only its column, and a work-item button only that item. Nested boards are not included automatically. Changing or deleting a button does not rewrite/delete its automation rules.

For example: add a board button labeled **Reset colors** with ID **reset-colors**. Create a **Button tapped** rule matching that ID, location **Board**, no conditions, action **Clear card accent color**. The button clears every item's accent in that board. Use location **Column** with the same ID for the equivalent column button. Different gestures can run different actions. Single taps wait for the system double-tap window, so double taps do not also fire tap actions; long presses provide haptic feedback. Button presses are transient events: saving/reopening/refreshing does not replay them. Each deliberate press may run again, including adding another reminder. Changes are saved atomically with the automation actions and included in backups; matching-column buttons are retained when applying a default layout. Physical gesture behavior still needs validation on the target phone.

Automation actions can **Reset column age to zero**, **Set column age (hours)**, **Reset item age to zero**, or **Set item age (hours)**. Set-age actions accept non-negative fractional hours (0.5 = 30 minutes), up to 876000 hours. Column age and total item age are independent; changing either adjusts its corresponding timestamp without moving the item. Other field actions include setting title, description, priority, story points, difficulty, labels and due date, or clearing the due date.

For a reset-staleness button, configure two actions on the same button rule: **Clear card accent color**, then **Reset column age to zero**. Keep the separate **Conditions become true → Column age At least 24 hours → Set card accent color** rule. When actions make a previously matched condition false, it is re-armed in the same save, so the color can return after a fresh interval even if you close the app and reopen it after that interval. Actions still do not recursively execute other rules in that save. Age checks catch up on reopening rather than running continuously in the background.

Custom buttons lay out horizontally first, in their configured order, with a 112 dp minimum width, 48 dp minimum touch height and 8 dp gaps. They wrap onto another row using the available board/column/card width. Longer labels can grow or wrap within the available width, and rows adapt to rotation and right-to-left layouts.

## Private cloud sync

See [Firebase setup and first sync](../firebase/README.md). Settings → Cloud sync supports email/password account creation, sign-in, password reset, explicit initial upload/merge or cloud download, retries, sign-out, and recovery of the local snapshot saved before linking. Boards, columns, work items, relationships, reminders and custom buttons sync. Theme, release channel, default templates, automation definitions/runtime state and reminder subscriptions stay local in this first version. Incoming data does not replay local creation/move automations. Automations are not a cloud execution service.

Each board, column and work item has its own Firestore record. Different-item edits are independent; concurrent edits to the same record use last-write-wins. Offline edits use both Firebase persistence and a durable local outbox. Deletions use tombstones. A device receives live updates while the app is open and catches up when reopened; newly remote reminders cannot alert on a device until it has received and subscribed to them. Switching cloud accounts requires an explicit board connection; it never automatically uploads local boards to a different account. Signing out retains boards locally. Private account sync is separate from the shared-board collaboration described below.

## Board permissions and invitations

While viewing a board, open its **⋮ → Board permissions** dialog. Enable collaboration on its top-level board tree, then invite an email address with Read or Write. Collaborators accept in **Settings → Cloud sync → Board invitations** after verifying their email. These are in-app invitations; no invitation email is sent. Owners can set per-user **Inherit / Read / Write / No access** on nested boards. The nearest explicit permission takes precedence; owner access cannot be downgraded. Shared board settings and hierarchy remain owner-managed. See [collaboration setup and limits](../firebase/README.md#board-collaboration-and-inherited-permissions). You must publish the updated Firestore rules, and every participant must install this app version or newer. Shared nesting currently supports eight levels.

## Developer view-as

Developer accounts can use **Settings → Developer settings → View as user** to temporarily operate on another account’s cloud boards and portable settings. The eye/email control at the top right ends viewing and restores the developer’s profile. This works on Firebase Spark with Anonymous authentication enabled; see [setup and session behavior](../firebase/DEVELOPERS.md#view-as-another-user-spark-plan). Changes affect real data with the selected account’s permissions. Backup folder grants and reminder alert subscriptions remain device-specific.

Emails without a registered app profile open a saved local unsigned profile with normal first-run defaults and Sign up/Sign in actions. Re-entering the same email restores that local configuration. Signup uploads its boards and portable settings without changing the developer’s own account; existing accounts require their password when using the Sign in option.

Child work items offer **Transpose** in their context menu, also available by long-pressing a child link in a card’s Children section. This makes the child the parent of its former parent; if there was a grandparent, the promoted child takes the former parent’s place. Other child links, columns and work-item contents are preserved.

## Search, filter, and sort

Open the collapsed **Search, filter, and sort** section while viewing a board or All Work. It follows the VS Code `WorkItemQueryControls`/`workItemQuery.ts` options: Title, Description, Story Points, Priority, User preference, Difficulty Estimation, ADO WorkItem, SM Item, Labels, Due date, Recurring, Iteration, Tasks, Comments, Parent ID, Board and Column.

Search is case-insensitive, checks every supported field and requires every whitespace-separated term to match. Add any number of filters; all rules must match. Comparisons include Contains, Equals, At least/on or after, At most/on or before, Is empty, Is filled, and Overdue for due dates. Date comparisons have native date/time pickers; numeric comparisons accept decimal values. Imported VS Code metadata is included alongside native Android fields.

Sort by any supported field in ascending or descending order, or use Board order. Numeric fields sort numerically; text uses natural, case/accent-insensitive ordering, missing values remain last in either direction and ties retain their original order. Sorting changes the view only, not saved card ordering.

On boards, active search or filters hide columns without matching work items. Sorting alone preserves empty columns. Clear filters restores the complete board. You can drag work items between visible columns while search, filters or sorting are active. Use the work item’s Move to column action for a destination hidden by the current filters. Following a parent/child link clears the board query to reveal its target. Controls remain usable on read-only shared boards and query state stays local to the current view.

`android/tests/WorkItemQueryTest.java` checks 150 reference results generated directly from the checked-in extension query implementation, plus native field/date mappings and empty-column behavior. Regenerate the fixture with `node android/tests/generate-query-parity.cjs` after installing the extension's dependencies. This does not modify the extension.

## User preference ranking

Open a board's **⋮ → User preference** to rank all its active work items, or choose **User preference** in a column's ⋮ menu to rank that column. All active items in that scope participate, including items hidden by a search/filter; archived items are excluded. Pick any item from either list to add it next in the merged order above them. When one list runs out, a lone remaining item is appended automatically. If two or more remain, keep their order or choose the remaining items yourself. Lower preference numbers mean higher preference.

Ranking preserves existing ranks and gaps where possible, merges tied and unranked items, and incorporates newly added items when you resume. Existing paused sessions started with pairwise choices resume with those choices. Existing distinct ranks do not require redundant choices. A single item or an already ordered scope can finish without comparisons. Ranks are written only when completed; after making comparisons, **Save ranking** confirms the final order. The preference field is shown on cards and in Fields, and can be used by search, filters and sorting.

**Back** undoes the previous choice, including the last choice from the final review. **Pause** closes the dialog and keeps progress; choose User preference in the same board/column menu to resume. Android's Back gesture pauses the dialog. **Cancel ranking → Discard** deletes the unfinished comparison session and leaves previously saved ranks unchanged.

Each choice and Back operation is durably saved to an atomic, account-scoped local progress file. Leaving the app while a comparison is open preserves the active session and resumes it when the app returns, including after process recreation. Resume reconciles added, removed, renamed and moved work items, keeping earlier choices and comparing newly added batches. Progress is device-local and separate from cloud-synchronized account settings; completed ranks sync with work items normally. View-as profiles use the selected account's progress namespace, and unsigned email profiles stay isolated.

Use **Clear user preference** in a board/column menu to set that scope's active ranks to zero and discard that scope's unfinished comparison session. Other columns and archived items are untouched when clearing a column. Shared boards require Write or Owner access for ranking and clearing. Known incoming changes or a changed board snapshot stop an outdated save while retaining the comparison session; pause/resume to load current data and continue.

`android/tests/UserPreferenceTest.java` checks comparison pair order and results against 37 fixtures generated directly from the VS Code `rankPreferences` implementation, plus undo/review, changing scopes, stable item identity, removed-ID reuse, durable pause/resume/discard, failed-write recovery, clearing, and incoming-change guards. Regenerate with `node android/tests/generate-preference-parity.cjs` after installing the extension's dependencies.
