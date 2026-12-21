# Framebox

Record a region of your screen on Windows, trim the result and speed up a whole clip or a single section up to 60×. Recordings stay in your local Videos folder.

[Download page](https://jmmoser7.github.io/video-screen-recorder-editor/) · [Windows x64 installer](https://github.com/jmmoser7/video-screen-recorder-editor/releases/latest/download/Framebox-Setup.exe) · [Portable ZIP](https://github.com/jmmoser7/video-screen-recorder-editor/releases/latest/download/Framebox-Portable.zip) · [Release notes](https://github.com/jmmoser7/video-screen-recorder-editor/releases/latest)

## Install on Windows

Close Framebox before installing or updating. Run **Framebox-Setup.exe** and open **Framebox** from Start. Setup installs for the current Windows account. For the ZIP, choose **Extract All** and open **Framebox.exe** in the extracted folder. Keep the files together.

Both builds include Electron, FFmpeg and FFprobe. No separate runtimes or account are required. The builds are unsigned. Windows may show an unknown publisher warning.

## Record

Click Free, 1:1, 9:16, 11:17, or 16:9 in the left sidebar to immediately arm drawing; **Draw frame** reuses the selected ratio. Drag on a monitor and release. The frame stays visible while the app gets out of your way. Press **Enter** or click **▶** at its lower-left corner to record, **Ⅱ** to pause, and **Enter** or **▶** again to resume. Paused time is omitted from the saved video. The interior of the frame remains click-through so you can use the application beneath it. Controls stay visible for full-screen selections, above the taskbar.

**Esc** or the small **×** at the upper-right closes an unused frame. If recording has started, either action saves the recording and closes the frame, even while paused. **Ctrl+Shift+R** also finishes a recording. Windows capture exclusion keeps the frame controls out of the video.

Open **▾** beside the frame's play button for **Continue recording** or **New recording**. Continue resumes the current clip. New recording saves the current clip and immediately starts another using the same frame.

Newly used frames appear in **Saved regions** in the sidebar. Click an entry to restore its size and position on the same monitor. The list keeps the most recently used region first and remembers entries across app restarts. Click an entry's **×** to remove it from the palette.

Records at 30 fps with the mouse cursor, without audio, into H.264 MP4. The frame is limited to one monitor per recording. Physical pixel conversion supports Windows display scaling. Recordings live in your Windows Videos folder under **Framebox**; **Open recordings folder** reveals them.

## Preview and edit

- Move across a recording card to scrub through the video. Double-click it, or focus it and press Enter, to open the editor.
- Right-click a recording card and choose **Copy to clipboard** to copy the video file for pasting into another Windows app.
- Right-click a recording card (or focus it and press Shift+F10), choose **Delete recording**, and confirm to move the video to the Recycle Bin. Cancel leaves it unchanged.
- Drag blue timeline end handles to trim the beginning and end.
- Select **Whiteout** (`W`) and drag across an unwanted interval. Repeat for additional intervals. Preview playback skips removed intervals.
- Hover either end of a whiteout strip to edit that existing boundary. The tooltip changes to edit mode, and the video preview follows the boundary while dragging. Whiteouts are shown below the thumbnails, without whitening the frames.
- Timeline frames retain the source aspect ratio while zooming; zoom adds more correctly sized frames instead of stretching them.
- Select **Scrub** (`V`) to seek. Space plays/pauses. Left/right arrows step approximately one frame; Shift steps one second.
- For the **whole video**, pick a **Speed** preset or choose **Custom…** and enter a value from 0.25× to 60×. At 60×, a minute of video takes one second.
- For **just one section**, leave **Speed** at 1×. Select **Bunch** (`B`), drag across the section, then right-click the marked range. Enter a **Section speed** up to 60× and click **Apply**. Repeat for other sections. Changing the whole-video speed also multiplies each section’s speed.
- Preview skips frames at high speeds. Saving applies the timing to video and audio. The finished video must be at least one frame long (two seconds of source at 60× for a 30 fps recording).
- **Alt-drag either edge** of a bunch to compress or stretch its duration. The opposite edge stays anchored, the timeline scale stays fixed, and unused timeline space appears in black. Drag an edge without Alt to adjust the source range. The preview follows the edge being dragged.
- In the **Graph mapper**, entering a section speed sets a constant **Linear** rate. Choose **Ease in / out** or drag the Bézier handles to vary the speed. Horizontal position is output time and vertical position is source progress. **Output duration** changes the timing while preserving the selected curve. **Cancel** discards popup changes. **Remove range** and **Undo** restore earlier timing.
- Right-drag or scroll over the timeline to pan. Ctrl+scroll zooms around the pointer. Double-click the timeline or press **Normalize** to fill the bar with the whole recording. The slim overview below also pans the view.
- Undo (`Ctrl+Z`) restores the previous edit. Reset edits restores the current source.
- **Save changes** (`Ctrl+S`) joins the kept intervals and overwrites the same MP4. Save re-encodes the video, so edits are permanent after saving. An interrupted file replacement is recovered on next launch. Encoding or validation failures leave the original intact.
- **Save as copy** exports the current edits into a new recording and opens that copy in the editor. The original recording stays unchanged.

## Development

Use a local Windows checkout with Node.js 22.12 or newer. Run `npm ci`, then `npm start`. The `Launch Framebox.cmd` helper prefers an existing installed copy. Use `npm start` to run the checked-out code.

`npm test` checks interval and navigation math. `npm run test:speed` checks 60× preview and export for a whole video and a single section, including decoded frames and audio. `npm run test:app` runs real Electron integration checks with a separate temporary video library, including desktop capture, editing, overwrite, and interaction screenshots. `npm run package` builds an unpacked Windows application with Electron, FFmpeg and FFprobe included. Release binaries are unsigned.

### Release builds

In a Windows PowerShell terminal at the repository root, run the following commands after installing dependencies.

```powershell
npm run package
npm run portable
powershell.exe -NoProfile -File tools/installer/build.ps1 -SmokeTest
powershell.exe -NoProfile -File tools/installer/build.ps1
```

The installer script downloads a checksum-pinned portable NSIS compiler. The smoke test uses an isolated destination. Publish `dist/Framebox-Setup.exe` and `dist/Framebox-Portable.zip` as assets of the same stable GitHub release. The [download page](docs/index.html) is served from `main` under `/docs`. Its links follow the latest release.

See the [third-party notices](THIRD-PARTY-NOTICES.md) for the bundled software.
