# Developer access

Developer access unlocks the hidden **Settings → Developer settings** section. It contains **View as user**, **Invite developers**, and your pending invitations, with room for future developer configuration. This role does not grant access to other users' boards, Firebase administration, or GitHub deployment.

## Bootstrap the first developer

After the GitHub Actions build has deployed the updated Firestore rules and you have installed its APK:

1. Sign into the app using your own Cloud sync email/password account.
2. Open the Firebase console and select **Kanban** (`kanban-83cd1`).
3. Open **Build → Authentication → Users**. Find the email used in the app and copy its **User UID**. This is not the project number or a service account ID.
4. Open **Build → Firestore Database → Data** and select **Start collection** at the database root. Collection ID: `developers`.
5. For **Document ID**, paste that exact Authentication UID. Do not use Auto-ID.
6. Add a field named `enabled`, choose type **boolean**, and set it to **true**. Save.
7. Return to the signed-in app and open Settings. **Developer settings** appears once the server confirms access. If necessary, return to the app or use **Cloud sync → Refresh account / collaboration**.

The resulting document is `developers/YOUR_AUTH_UID` with `{ enabled: true }`. No secret or service-account credential goes into the app. The Firestore console writes through your administrative Google account; app clients cannot bootstrap themselves.

## Invite another developer

Expand **Settings → Developer settings → Invite developers** and enter their account email. This creates an in-app invitation; it does not send email. The recipient must sign in with that email, verify it, and select **Settings → Cloud sync → Refresh account / collaboration**, then **Developer invitations → Accept**. The invitations entry appears only when there is a pending invitation. Ordinary users do not see Developer settings or Invite developers.

Acceptance creates their membership and consumes the invitation in one atomic write. The inviter must still be an enabled developer. You can revoke your own pending invitations, but nobody can remove an accepted developer from within the app.

## Administrative removal

Only someone with direct administrative Firestore access can delete `developers/USER_UID` or set its boolean `enabled` to `false`. The app hides developer settings when its listener receives that change. Keeping a disabled document prevents reactivation through invitations; delete that document first if you intend to allow a new invitation later. Existing developer documents cannot be modified or deleted by any app account, including their owner and other developers.

## Security and future settings

Membership is checked against server snapshots, never board data, backups, or local settings. Developer controls fail closed without server confirmation. Firestore rules enforce access independently of the UI. Future developer options should use this same role and enforce authorization in their own backend rules; hiding a control alone is insufficient.

The collections are `developers/{authUid}` and `developerInvites/{invitationId}`. Invitations record recipient email, sender UID, pending/accepted/declined/revoked state, accepting UID and creation timestamp. Accepted memberships include their invitation provenance. These collections are separate from device sync and board collaboration permissions.

The existing release workflow deploys `firebase/firestore.rules` before publishing the APK. Security tests run only against the local demo emulator (`firebase/rules.test.cjs`), never your production database.

## View as another user (Spark plan)

**View as user** is available only in your own Developer settings. It uses Firestore security rules and a separate anonymous Firebase Auth session; Cloud Functions, service-account keys, and Blaze billing are not needed.

### One-time setup

1. After the new beta build deploys its rules, install its APK.
2. In Firebase **Authentication → Sign-in method → Add new provider → Anonymous**, enable the provider and save. Keep Email/Password enabled too.
3. Each account you want to view must open this updated app while signed in and online once. The app registers its email in `userDirectory/{uid}` and synchronizes portable settings. If the account was just created, registration happens at sign-in. Email changes/verification are refreshed using **Cloud sync → Refresh account / collaboration**.

### Start and stop

Open **Settings → Developer settings → View as user**, enter the account email, and confirm. Pending board/settings writes must finish first. The app loads that user's private cloud boards, shared boards, template, automation configuration, theme, and release channel. Your own local boards and preferences are kept separately, with no merging. Data that exists only on a different offline phone cannot be retrieved.

An eye icon and the entered account email appear at the top right, with the beta build number below when applicable. Tap this control and select **Stop viewing as** to restore your own account. It stays available while boards are connecting. Viewing another developer exposes that account's developer permissions but cannot start nested viewing sessions.

These are real edits: creating/deleting/moving work items, changing columns, sharing boards and managing board invitations use the selected user's identity and permissions. The original developer's board ownership or role grants do not carry over. Ordinary readers remain read-only. Developer memberships remain immutable, even when viewing a developer.

### Settings and device behavior

Appearance, release channel, default columns/full template, and automation rules are now account-synchronized. Existing settings upload on the first online use of the updated app if that account has no settings document; otherwise the stored account settings load. Concurrent edits to this settings document use last-write-wins behavior. An older app that does not synchronize settings cannot supply its phone-only settings remotely.

Backup folder permissions, reminder alert subscriptions, delivered/snoozed alarm state, and Android permissions belong to a particular phone, not an account. They are not copied from another phone. Backup-folder controls explain this while viewing; automatic backups are suspended for the viewed profile. Your original device reminders continue to run from your own boards. Viewing does not schedule another user's alarms or subscribe this phone to their reminders; editing a reminder still updates its shared configuration.

### Session isolation and revocation

A session grant is stored at `developerSessions/{anonymousAuthUid}` and identifies its actor, target, verified email state, creation time, and expiry. Only a real enabled developer may create one; sessions cannot create more sessions, edit their grant, or widen target permissions. Rules recheck the developer document on reads/writes. They cap grants at one hour; the app ends its session after about 54 minutes. Ending viewing deletes the grant and signs out its anonymous identity. Losing server-confirmed developer access also ends the local session. Expired, removed, or disabled-developer grants cannot read or write user data.

The ordinary Firebase sign-in remains intact. View caches and board files are session-scoped in Android cache storage, and viewed preferences are namespaced separately. Viewing is not resumed after process death; orphaned grants expire on the server. Anonymous Auth accounts can remain in Authentication after sessions end; these accounts have no ordinary developer role or access after the grant is gone/expired. Administrators can delete unused anonymous accounts in the console.

Security tests cover identity spoofing, actor/target separation, session expiry, permission downgrades, nested-session denial, developer revocation, settings isolation, verified invitation acceptance and eight-level inherited board writes.
