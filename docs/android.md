# Topaz as an app for Android

**This is a first test version.** The whole of Topaz runs on your phone or tablet: no server, no account and no internet. Notes, folders, pictures, drawings with
the pen, tasks, flashcards and a calendar of your own work.

**The notes are only in this app.** Whoever deletes the app also deletes the notes, so let it make copies.

Not there yet: syncing with other devices, reminders, the AI, mail, other calendars and plugins. If you have a server with Topaz, open it in the
browser as before ([Topaz on your phone](phone.md)). The app knows nothing about it.

## Install it

1. On the phone or tablet, open the [newest version](https://github.com/amschibli/topaz/releases/latest) and download `Topaz-Android.apk`.
2. Open the file.
3. Android asks whether this app (the browser or the file manager) may install others. Allow it once, and take the permission back afterwards if you like. Play Protect
   may also warn, because it does not know the app.

**Update:** install the new version over the old one. The notes stay. Make a copy before anyway.

Between two versions, **Actions** > **Android** on GitHub has a test build of each change, at the bottom of a run with a green tick. You have to be logged in for that.

It needs Android 8 or newer, and an up-to-date **Android System WebView** or **Chrome** (version 120).

## Copies of your notes

In the settings, under **Sync** > **Daily copy**, choose a folder. Topaz then writes a ZIP file with all notes, pictures and drawings into it: once a day while the app is open, and only if
something has changed. It keeps the last 5 and never touches other files. Without a folder, it reminds you once a week.

- Android does not allow "Downloads" itself or the whole storage. Choose "Documents" or a new folder.
- To see the files, open the folder on the device itself (in Files: the menu, then the name of the device). The collection "Documents" there only shows PDFs and texts, no ZIP files.
- A folder on the device stays when the app is deleted, but it gets lost with the device. An SD card is safer, or a folder that another app takes to your computer or cloud.
- The settings of Topaz are not in the copy.

**Bring back from ZIP…**, in the same place and in the window that greets you after a new installation, reads such a file. What is there already stays as it is. This also works with
**Download as ZIP** from Topaz on a server or a computer.

## The key

Android only takes an update if it is signed with the same key as the app before. Without a key of your own, each build gets another one: you have to delete the app
with its notes before you can install the next. So make the key once:

```sh
android/key.sh
```

It makes the folder `topaz-android-key` in your home folder and says what to do with it. **Never put it into the repo.** Keep a copy in a safe place: without it, nobody
can ever update the app again.

The **Android** workflow builds and tries the app with a key that is made up each time. Only then another job, in which no package from npm or Gradle runs, signs the
tested app with this key. Without a new version, that job does the same with a key that it throws away.

## How it works

The app is the same page and the same server as everywhere else (`web/` and `server/`). The server runs in a thread of the page, and `android/src/node` replaces the few parts
of Node that it needs. SQLite is the version for browsers from its own authors. The notes are ordinary files in the storage of the app, which other apps cannot
read. A small part in Java (`android/native`) reads and writes them.

`npm run android` in the main folder puts the newest state into `android/native`. Then open that folder in Android Studio and press **Run**. Do that on an emulated device: on a
device with the app from GitHub, Android Studio would have to delete it first, with its notes.

| Check | What it does |
| --- | --- |
| `npm test` in `android/` | runs the tests of the server on these replacements, and compares them with Node. With `TOPAZ_DISK=java`, the files go through the Java code (needs a JDK) |
| `node test/app.mjs` in `android/`, after `npm run sync` | uses the finished page in a browser, and also stops it while it saves |
| the **Android** workflow | builds the app, installs it on an emulated tablet and uses it there |
