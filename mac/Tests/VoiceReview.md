# Voice recovery review

Build a test bundle with `sh mac/build.sh`. Launch its executable directly with
`PB_VOICE_BRIDGE=fake PB_VOICE_SCRIPT="$PWD/mac/Tests/voice-recovery.json"`.
For screenshots, set `PB_VOICE_SHOTS` to an existing temporary directory outside the repository and
`PB_VOICE_THEME` to `light` or `dark`. This fixture renders only the app’s own layers on a solid backdrop.
It does not use the microphone, the live bridge, the system clipboard, a real board, or the user's history.

The script checks the *absence* of intent calls until explicit Retry after reconnection. It checks empty and
unmatched drafts, a corrected recipient and an explicit send with Undo, model polling through failure and
retry, local feature counts and clearing, and the full result timeout after activity. It takes about a minute.

## Visual review, 2026-12-17

- Pass one: the model download link blended into the status, the suggestion heading repeated the name,
  and the row looked like a resolved recipient. Use a small system button, shorten the heading for a single
  unresolved person, and mark each selectable suggestion with a plus and a spoken “Choose” label.
- Pass two: reviewed the light and dark connection, correction, progress, and settings views. Separated
  informational replies from recovery notices and removed the warning treatment after connection.
  The settings capture shows the first viewport; the category list continues below it.

Real glass, permission prompts, native Allow and Keychain persistence across an application upgrade require
a separate manual review on a test Mac. The fake bridge deliberately does not exercise those paths.
