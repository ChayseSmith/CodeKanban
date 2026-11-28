# Developer access

Developer access unlocks the hidden **Settings → Developer settings** section. It currently contains **Invite developers** and your pending invitations, with room for future developer configuration. This role does not grant access to other users' boards, Firebase administration, or GitHub deployment.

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
