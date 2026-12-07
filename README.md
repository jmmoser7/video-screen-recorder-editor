# Video Screen Recorder and Editor

Framebox is a small Windows screen recorder with a local video library and simple editing.

Double-click **Launch Framebox.cmd**. The installed copy is at `%LOCALAPPDATA%/Framebox/Framebox-win32-x64/Framebox.exe`. The launcher installs a local copy from `dist` if needed, so the app's renderer does not run from a network share. Recordings stay in your Videos folder.

For development, use a local checkout with Node.js, then `npm install` and `npm start`. `npm run package` creates `dist/Framebox-win32-x64/Framebox.exe`; distribute that whole folder, not the EXE alone. The packaged app needs no Node.js installation.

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
- Choose **Speed** in the editor for 0.25× through 4× playback. Preview uses the selected speed, and saving applies it to the video and its audio. Undo and Reset edits include speed changes.
- Select **Bunch** (`B`) and drag across a section to give it its own timing. **Alt-drag either edge** to compress or stretch its duration. The opposite edge stays anchored, the timeline scale stays fixed, and unused timeline space appears in black. Drag an edge without Alt to adjust the source range. The video preview follows the source timestamp at the edge being dragged.
- Right-click a bunch range to open its **Graph mapper**. Drag the Bézier handles, use **Linear** for constant speed, or **Ease in / out** for an S-curve. Horizontal position is output time and vertical position is source progress. Set the output duration, then Apply. Cancel discards popup changes. Remove range and Undo restore earlier timing. Separate bunch ranges can be combined with Whiteout and the overall Speed control.
- Right-drag or scroll over the timeline to pan. Ctrl+scroll zooms around the pointer. Double-click the timeline or press **Normalize** to fill the bar with the whole recording. The slim overview below also pans the view.
- Undo (`Ctrl+Z`) restores the previous edit. Reset edits restores the current source.
- **Save changes** (`Ctrl+S`) joins the kept intervals and overwrites the same MP4. Save re-encodes the video, so edits are permanent after saving. An interrupted file replacement is recovered on next launch. Encoding or validation failures leave the original intact.
- **Save as copy** exports the current edits into a new recording and opens that copy in the editor. The original recording stays unchanged.

The interface uses Slate's light palette, compact controls and thin borders. Timeline navigation follows `C:/Users/jmoser/source/repos/AtlasFileExplorer`: right-drag and wheel to pan, cursor-anchored Ctrl+wheel to zoom, and double-click to fit. No Atlas or Slate source files are modified.

## Development

`npm test` checks interval and navigation math. `npm run test:app` runs real Electron integration checks with a separate temporary video library, including desktop capture, editing, overwrite, and interaction screenshots. `npm run package` builds an unpacked Windows application with Electron, FFmpeg and FFprobe included. Release binaries are unsigned.

FFmpeg's license and notices are included in its installed package (`node_modules/ffmpeg-static`). This app uses a GPL-enabled FFmpeg build, distributed as a separate executable. See the included third-party notices when redistributing.
