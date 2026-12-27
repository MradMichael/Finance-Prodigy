# The Android app carries ESSA's own icon

Owner's yes to build: 27 December 2026 ("Yes, with Lebanon", to a message that offered the icon and the Privacy and
Terms fixes). Going live waits for its own yes.

## What a person sees

Before: the Android app's icon, and the picture shown while it starts, are the blue placeholder of Capacitor, the tool
that builds the app.

After: ESSA's gold E on ink, the same as the website's icon, on the home screen, on phones that recolour icons to match
the wallpaper, and while the app starts.

## How

- `client/scripts/build-android-icons.mjs` makes the five foreground pictures from `client/public/icon-512.png`, the
  icon every other size comes from. It needs Node only.
- The app supports Android 8 and later (`minSdkVersion = 26`), and every such phone draws its icon from the two layers
  in `mipmap-anydpi-v26`. The flat pictures for older phones are never used, so they go.
- One drawing, `drawable/splash.xml`, replaces eleven start-screen pictures, so nothing is stretched.

## Tests first

`client/android-icon.test.ts`: the sizes, gold and no blue, the tile inside the circle every phone shows, the E cut out,
ink behind it, and no placeholder left. The Android workflow builds the app with these files on the pull request.

## Not covered

- Nobody has seen it on a phone. The Android workflow keeps a debug app for 14 days, to look at.
- The Play Store page's own icon is `client/public/icon-512.png`, which already fits.
