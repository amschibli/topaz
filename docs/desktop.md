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

- **Windows:** at “Windows protected your PC”, click **More info**, then **Run anyway**.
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
- **Updates:** Topaz does not look for them by itself. **Help → Look for a newer version** opens the download page (press Alt to see the menu on Windows and Linux). Install
  the new version over the old one. Notes and settings stay.
- **Reminders** come as notifications of your computer, but only while Topaz is open.
- **Sharing by link**, the button for saving web pages, passkeys and logging in are not there.
- **Access:** there is no password. Whoever can use your account on the computer can also read your notes. Other computers in your network cannot reach Topaz.
- **Claude Code as the AI:** if it is installed on this computer and signed in, choose **Settings → AI → Claude Code**. Ask AI then works with your Claude subscription, without
  an API key. If Topaz does not find it, start Topaz with `TOPAZ_CLAUDE_CODE_PATH` set to the program.
- **Other programs** may change the files at any time. Topaz notices it with the next sync.

## Where everything is

The notes are in the folder you chose. Settings, older versions of notes and backups are in the data folder of Topaz:

| System | Folder |
| --- | --- |
| Windows | `%APPDATA%\Topaz` |
| macOS | `~/Library/Application Support/Topaz` |
| Linux | `~/.config/Topaz` |

Topaz makes a backup each day that it is open, and keeps the last three. They are on the same disk, so also keep a copy somewhere else.
**Uninstalling deletes neither the notes nor this folder.** Changes that could not be saved into the files yet are also in there, so don't delete it while Topaz shows any.
