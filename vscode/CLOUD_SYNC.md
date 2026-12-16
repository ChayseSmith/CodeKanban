# VS Code cloud boards

## First use

Install `code-kanban-<version>.vsix` from a versioned GitHub release using **Extensions → … → Install from VSIX…**. Reload the window. The fork installs as `chaysesmith.code-kanban`. If you have the previous `marcover9000.code-kanban` copy installed, disable it to avoid duplicate commands and board editors. Use **Kanban Update** in the status bar for subsequent beta updates.

Open a file board and choose **Cloud sign in → Sign in**, using the Android account's email/password. You can also create an account, reset its password, request email verification, or sign out from this menu. Passwords are collected by VS Code's native password input. Firebase authentication tokens are persisted through VS Code SecretStorage, outside board documents and webviews.

Click **Migrate to cloud**. Review the ancestor/descendant count before confirming. Save any dirty board documents first. Migration requires a network connection and keeps original files unchanged. After migration, the workspace board panel uses cloud documents; reopening an original backup offers **Open cloud board** and prevents normal board editing of that backup. Editing raw backup JSON deliberately does not update the cloud board.

## Workspace hierarchy

For example:

```text
.todo.kanban                         → Workspace
project/.todo.kanban                 → Workspace / project
project/bugs.kanban                  → Workspace / project / bugs
project/sub/.todo.kanban             → Workspace / project / sub
```

A folder's `.todo.kanban` is its board hub. Other board files in that folder become children of the hub. A folder without `.todo.kanban` uses its first board filename in sorted order as the hub. Each hub belongs to its nearest ancestor hub. If the workspace has no root board, migration creates a cloud workspace container without writing a new local file.

Migrating a nested board includes that board's descendants and necessary ancestors, but does not migrate unrelated sibling branches. Intermediate folders with no board remain part of relative paths and breadcrumbs. Stable board IDs and a persisted migration journal make retrying interrupted migration safe; existing cloud copies with different source contents are rejected rather than overwritten.

Cloud records retain workspace IDs, workspace names and relative paths. Local workspace associations are per account and workspace. Use **Attach workspace boards** from the account menu on another computer to pick an existing cloud workspace. **Cloud boards** opens a virtual workspace containing all accessible private and shared boards, without requiring matching disk files. Nested boards subsequently created in Android are included through their cloud parent links.

## Live sync and offline edits

Both applications use the same schema-1 board/column/work-item records. Firestore listeners apply remote edits automatically. **Sync** requests a server refresh and retries pending changes. VS Code stores a durable local cache/outbox under extension global storage and queues private-board edits while offline. Shared boards remain read-only until the current session has received their permissions from the server.

Changes to different work items merge independently. A conflicting edit to the same record is retained locally and reported instead of silently replacing another client's data. Copy/export any pending edits you need before choosing **Discard pending edits** in the account menu; this discards the account's entire desktop outbox and refreshes from the cloud. Sign-out is blocked while pending changes remain.

Native-only data such as card accents, buttons, timestamps, reminder sounds and alarm options is preserved when VS Code edits known fields. Account-wide Android settings, automations configuration and VS Code settings are not unified in this first cloud-board integration.

## Shared boards

**Share current board** moves an owned private board tree into the existing shared-board backend, then asks for the collaborator's email and Read/Write permission. An invite is recorded in-app; an email message is not sent. Existing shared boards are also supported. Recipients use **Board invitations** and must have verified their email. After verification, use **Refresh account** to refresh authentication claims.

Shared reads/writes enforce the existing Firestore rules, including nearest nested-board permission overrides. A read grant cannot edit cards; a write grant can edit work items and columns; only owners can change board metadata or invite users through this extension. Detailed permission editing remains available in Android. Shared hierarchies retain the backend's eight-level limit.

## Firebase configuration

The extension includes the public client configuration for the same Firebase project as Android. This is not a service-account key. No Firebase admin credentials are packaged in the VSIX. Existing security rules continue to enforce account and board permissions; this feature requires no new production rules.

If the bundled API key has Android-only application restrictions, register a **Web app** in Firebase Console → Project settings → General → Your apps. Copy its public `apiKey`, `projectId` and `authDomain` into the VS Code user setting `code-kanban.cloud-config` (as an object). Use the same project ID as Android. Do not paste a service-account JSON file or private key here. Reload VS Code after changing this setting.

## Current limits

- Cloud reminder alerts are not scheduled by VS Code yet. Android reminder subscriptions continue to determine which phone rings. Existing local-only boards retain desktop reminders. The migration confirmation calls out this change.
- Directly renaming/deleting/creating files in the virtual Cloud boards filesystem is disabled. Manage cloud board creation, deletion and hierarchy in Android for now; work items and columns remain editable in VS Code.
- Local backups are retained; migration does not delete or continually rewrite them.
- Developer “view as” sessions and Android-only settings/widgets/automations do not have desktop configuration UI yet.

## Checks

`npm run check:types`, `npm run test:unit`, and `npx vsce package --no-dependencies --no-yarn` run from `vscode/`.

The release workflow starts Auth and Firestore emulators with demo project `demo-kanban-sync`. It runs security-rule tests and the actual extension cloud client tests for real-time edits, isolated accounts, persisted authentication and shared permission changes. These tests do not access production data.
