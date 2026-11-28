# Mobile builds (Android and iPhone)

Builds run on GitHub, so you don't need Android Studio or a Mac.

## One-time setup
1. Create a GitHub repository and push this folder to it.
2. The proxy address is in `.env`. Check it is correct.

## Run a build
1. On GitHub, open the **Actions** tab.
2. Choose **Build mobile (Android and iPhone simulator)**, then **Run workflow**.
3. When it finishes, download:
   - **android-apk**: install `app-debug.apk` on any Android phone (allow installs from this source).
   - **ios-simulator-app**: runs only in the Xcode Simulator on a Mac. It won't install on an iPhone.

## iPhone
Installing on a real iPhone needs an Apple Developer account (paid, about $99 a year) and a signing setup. That step is not included yet.

## Notes
- The first build can take 10 to 20 minutes.
- If a build fails, open the failed step in the Actions log and check the first red error line.
