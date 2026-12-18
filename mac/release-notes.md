A small Mac app that opens the board in its own window, with a Dock icon, menus, and ⌘ shortcuts. It runs on Safari's engine and uses the same site, so sync and the bridge work as they do in Safari. Apple silicon and Intel, macOS 13 or later.

**New in 1.3: pick up where voice left off**

- **Reconnect without repeating yourself.** Voice shows whether the bridge is offline, needs an update, or needs the Mac app to connect. After reconnecting, choose **Retry** to use the waiting transcript. Connecting alone never submits it.
- **Finish a message in the panel.** Say “Send a message to Sam” and fill in the text. When a name is uncertain, choose the right person from suggestions. A blank or unresolved draft can’t be sent. You still confirm every send.
- **See what’s happening.** Follow model preparation, download and verification. Idle results close after 30 seconds; editing and the Undo window are protected.
- **Keep requests local.** Simple greetings work without a connection. Voice Settings lets you review, copy or clear category counts for unsupported requests on this Mac.
- **Find your way around.** Settings now shows a compact status for each section. Try the four-step **Quick walkthrough** on a new board or replay it from Settings → Advanced.

Update the bridge from the board’s Settings for the latest matching and progress details. Mac voice and the board connect separately. If prompted, open **Voice Settings** from the menu bar, choose **Connect**, and approve the Mac app.

**New in 1.2: more you can say**

- **Ask about your board.** Hold the shortcut and ask, for example, "what's overdue?" or "what's on for tomorrow?". The panel answers from your board in a line or two, with links to the cards and items it names; click one to jump to it. Answers stay in the panel and are never stored.
- **Reply in a thread.** Say "reply to Sam's last message: sounds good". The panel shows Sam's message above your reply, so you can check it's the right one. Nothing is sent until you click **Send** or say "send it", and Undo works as before.
- **Dictate into the board.** Click into an item, a card title, a status, a note, or the search box, then hold the shortcut: your words are typed into that field. The panel says "Dictating into…" so you know where they go.
- **Recent transcripts.** The last 20 things you said are kept on this Mac only, so you can copy one, use it again, or delete it. Open them with **⌘Y** while the panel is open, the clock button in the panel, or **Voice Settings…**. They're never synced or backed up, and turning off **Keep my last 20 transcripts on this Mac** in Voice Settings stops keeping them and deletes them.

Asking about your board and thread replies need the latest Project Board Bridge. If the panel says the bridge needs an update, click **Update now** in Project Board's Settings.

**New in 1.1: voice**

Hold **Right Option** anywhere, say what you want, and let go. A small panel shows your words as you speak, then turns them into a Slack message, a to-do, a note, or a status draft. Nothing is sent or added until you click **Send** or **Add**, and a sent message can be undone for a few seconds. Voice needs the Project Board Bridge on this Mac: choose **Voice Settings…** in the app's menu bar icon and click **Connect**.

The first time you use voice, macOS asks for these:

- **Microphone**, to hear you while the shortcut is held. It listens only then.
- **Speech Recognition**, for live words on this Mac.
- **Accessibility**, so a single key like Right Option can start voice from any app. Until you allow it, use **⌃⌥Space**.
- **Open at login** (optional, in the welcome steps or Voice Settings), so voice is ready in the menu bar after a restart. It shows up under System Settings → General → Login Items.

The app is ad-hoc signed, not signed by Apple, so each update looks like a new app to macOS. **After updating, macOS may ask for these permissions again**, and the Keychain may ask once to let the new version read the bridge connection. If voice stops hearing you after an update, open System Settings → Privacy & Security, turn Project Board off and on again under Microphone and Accessibility, then reopen the app.

**Open it the first time**

The app isn't signed by Apple yet, so macOS asks once. The zip has the same steps in **Read me first.txt**, next to the app.

1. Download **Project-Board-mac.zip** below (Safari unzips it), drag **Project Board** into **Applications**, and double-click it. macOS says **"Project Board" Not Opened**. Click **Done**, not Move to Trash.
2. Open **System Settings → Privacy & Security**, scroll down to **Security**, and click **Open Anyway** next to "Project Board". Enter your Mac password if it asks. (The button stays for about an hour after step 1.)
3. Open **Project Board** again and click **Open Anyway** to confirm. From then on it opens normally.

On macOS 14 and earlier, Control-click the app in Applications, choose **Open**, then click **Open**.

**Already use Project Board somewhere else?** The app keeps its own copy of the board, separate from your browser. On its welcome board, click **Bring your board** and sign in to sync with the same repository, and your board comes along.
