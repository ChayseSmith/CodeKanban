# Code Kanban

Native Android and VS Code Kanban boards using the same Firebase backend.

- `android/`: Android app, reminders, automations, collaboration and updates.
- `vscode/`: VS Code extension source, including file boards and cloud boards.
- `firebase/`: shared Firestore security rules and deployment tests.

## Install

Download `code-kanban.apk` or `code-kanban-<version>.vsix` from a versioned [GitHub release](https://github.com/ChayseSmith/CodeKanban/releases). In VS Code, use **Extensions → … → Install from VSIX…**, select the file, and reload the window.

Non-default branch pushes publish beta builds. Stable builds retain the weekly Sunday release schedule. Each versioned release contains both installers; Android channel feeds still describe the APK only.

## Connect VS Code to Android

1. Open a local `.kanban` board. Click **Cloud sign in → Sign in** and use the same email/password as Android. The Command Palette also has **Code Kanban: Cloud Sync Account** and **Code Kanban: Open Cloud Boards**.
2. Click **Migrate to cloud** at the top of the board and review the confirmation. Migration includes nested descendants and required ancestor boards, preserving relative workspace paths. Original files remain backups.
3. Edit the cloud board in either app. Changes stream through Firestore automatically; **Sync** explicitly refreshes/retries queued changes.
4. Use **Cloud boards** to browse all accessible cloud boards. On another computer, open the matching local workspace, then choose **Attach workspace boards** from the cloud account menu to associate it with the migrated workspace.
5. For shared boards, use **Board invitations** in the cloud account menu and accept the invitation. Verify your email first and choose **Refresh account** after following its verification link. Owners can use **Share current board** to invite another account.

See [VS Code cloud sync](vscode/CLOUD_SYNC.md) for hierarchy examples, conflicts, Firebase configuration and current limitations.

## Development

Use Node.js 22 or newer:

```sh
cd vscode
npm ci --ignore-scripts
npm run check:types
npm run test:unit
npx vsce package --no-dependencies --no-yarn
```

The GitHub workflow also runs Firestore/Auth emulator integration tests before publishing. Android build and setup documentation is in `android/`.

The former `code-kanban/` nested Git checkout is preserved locally as a legacy source reference, but is no longer the extension build source. Its source was imported into `vscode/` so a normal clone contains the extension and the release workflow can build it. The extension's MIT license and attribution are retained in [vscode/LICENSE](vscode/LICENSE).
