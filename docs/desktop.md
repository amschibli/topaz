# Topaz as a desktop app

For one computer, without a server, an account or Docker. Your notes are plain files in a folder that you choose.

[Download the newest version](https://github.com/amschibli/topaz/releases/latest):

| Your computer | File |
| --- | --- |
| Windows 10 or 11 | `Topaz-Windows.exe` |
| Mac with an Apple chip (since 2020) | `Topaz-Mac-Apple.dmg` |
| Older Mac with Intel | `Topaz-Mac-Intel.dmg` |
| Ubuntu, Debian, Mint | `Topaz-Linux.deb` |
| Fedora, openSUSE | `Topaz-Linux.rpm` |
| Other Linux | `Topaz-Linux.AppImage` |

## The first start

Windows and macOS warn about programs whose maker has not paid for a certificate. Topaz has none. Only go on if you downloaded the file from the page above.

- **Windows:** at “Windows protected your PC”, click **More info**, then **Run anyway**. If Windows 11 blocks Topaz without such a button, its **Smart App Control** is on. It allows
  no exceptions for single programs.
- **Mac:** open the `.dmg` and drag Topaz into **Applications**. Start it, and close the warning. Then open **System Settings → Privacy & Security**, scroll down and
  click **Open Anyway**. This is needed once for each new version.
- **Linux, `.AppImage`:** allow it to run first: right mouse button → **Properties** → executable, or `chmod +x Topaz-Linux.AppImage`. On Ubuntu, take the `.deb`.

To compare a file with what GitHub made, there is `SHA256SUMS.txt` on the same page.

Then choose where your notes are:

- **On this computer**: Topaz suggests the folder `Topaz` in your documents. You can also choose one that already has notes, for example a vault of Obsidian. Topaz then
  works in this folder, so make a copy of it first.
- **Nextcloud** or **another WebDAV server**: so other devices and other installations of Topaz can use the same notes.

## Good to know

- **Phone:** the app is only for this computer. For your phone, use [Topaz on a server](install.md). Both can use the same folder on Nextcloud.
- **Nextcloud and the full mode of Claude Code** go together, too: see [With the Nextcloud program](#with-the-nextcloud-program).
- **Updates:** Topaz does not look for them by itself. **Help → Look for a newer version** opens the download page (press Alt to see the menu on Windows and Linux). Install
  the new version over the old one. Notes and settings stay.
- **Reminders** come as notifications of your computer, but only while Topaz is open.
- **Sharing by link**, the button for saving web pages, passkeys and logging in are not there.
- **Access:** there is no password. Whoever can use your account on the computer can also read your notes. Other computers in your network cannot reach Topaz.
- **Claude Code as the AI:** if it is installed on this computer and signed in, choose **Settings → AI → Claude Code**. Ask AI then works with your Claude subscription, without
  an API key. If Topaz does not find it, start Topaz with `TOPAZ_CLAUDE_CODE_PATH` set to the program.
- **Full mode:** with Claude Code, you can choose in a new chat that it may work in the folder with your notes. See [below](#the-full-mode-of-claude-code).
- **Other programs** may change the files at any time. Topaz notices it with the next sync.

## With the Nextcloud program

Your notes are on Nextcloud, and you want them as real files on this computer, too, for example for the full mode of Claude Code or without a network:

1. Try it with a copy of a few notes first.
2. Install the [Nextcloud program](https://nextcloud.com/install/#desktop-clients) and let it sync the folder with your notes.
3. Turn off **virtual files** for this folder. Otherwise some notes are only placeholders, which Topaz cannot read.
4. In Topaz, choose **On this computer** and then this folder. Do not connect the app to Nextcloud directly as well.

A [server with Topaz](install.md) can use the same folder on Nextcloud, so that you have the notes on your phone.

- **Not at once:** a change takes a moment until it is on the other device. Before you go on somewhere else, wait until the Nextcloud program says that it is done.
- **The same note in two places:** if you change a note on two devices before they have synced, the Nextcloud program does not merge the texts, as Topaz does. The text from Nextcloud keeps
  the name, and yours is next to it as `Note (conflicted copy 2026-12-29 143000).md`. This copy usually stays on this computer. Topaz shows it as a note, so you can move over
  what is missing, and then delete it.
- **What comes along:** notes, files, and when a flashcard is due, because that is in the notes. Settings, chats and older versions of notes stay in each Topaz.

## The full mode of Claude Code

Normally the AI only suggests changes to notes, and Topaz makes them. In the full mode, Claude Code works in the folder with your notes itself. It can make files that Topaz
cannot, such as Excel tables and presentations, or change many files at once. It is off in each new chat until you choose it above the text field.

- **It asks first.** You see each change to a file and each command in the chat, or in a window if the chat is closed. The question belongs to the program, so nothing in a note or in a plugin can press its buttons. For changes to files you can allow all of
  them for one question; commands always ask. Only simple commands that read, such as listing files, run without asking.
- **Auto mode:** if you choose it for a chat, Topaz asks once, and then Claude Code changes files and runs commands without asking. It checks them itself with the
  [auto mode of Claude Code](https://code.claude.com/docs/en/permission-modes) and stops what looks risky, but it can be wrong. After a restart of Topaz, it asks again in an older chat.
- **Only allow what you understand.** A command that you allow can do everything that you can do on this computer, also outside of the folder. Notes can hold hidden instructions
  from somebody else, for example in a text copied from a web page. Claude is told to ignore them, but nobody can promise that.
- **What it reads goes to Anthropic.** That can be every file in the folder. Unlike in the normal chat, passwords in notes are not blacked out.
- **Outside of the folder** it can read or write nothing without a command. Without one it cannot change hidden files either.
- **Going back:** the version history keeps a note before Claude Code changes it. This is also so in the auto mode. Before the first command of a question, all notes (not other files) are copied to `before-claude` in the
  data folder of Topaz. The last five copies stay.
- **Which files it can make** depends on the programs on your computer. For Word, Excel and PowerPoint, Python helps a lot.
- Claude Code keeps these conversations in its own folder (`~/.claude`), also if you delete the chat in Topaz.
- If a start script of your own runs Claude Code as another user, it has to allow the folder with the notes, start Claude Code there, and pass on input, output and all options.
- Your notes have to be in a folder on this computer. With a folder that the [Nextcloud program](#with-the-nextcloud-program) syncs, new files also reach your other devices.

## Where everything is

The notes are in the folder you chose. Settings, older versions of notes and backups are in the data folder of Topaz:

| System | Folder |
| --- | --- |
| Windows | `%APPDATA%\Topaz` |
| macOS | `~/Library/Application Support/Topaz` |
| Linux | `~/.config/Topaz` |

Topaz makes a backup each day that it is open, and keeps the last three. They are on the same disk, so also keep a copy somewhere else:

- **Make a copy:** Settings → **Sync** → **Download as ZIP**. The file has all notes, pictures and other files, and the schedules of your flashcards, which are in the notes. Put it on
  a USB stick or into a cloud. Your settings are not in it.
- **Bring it back:** in the same place, **Bring back from ZIP…**. On a new computer, the window that greets you has the same button. Notes that are there already stay as they are.
- **From the daily backup:** the folder `topaz/backups` in the data folder has one folder for each day. Its `vault-1.zip` can be brought back in the same way.

**Uninstalling deletes neither the notes nor this folder.** Changes that could not be saved into the files yet are also in there, so don't delete it while Topaz shows any.
