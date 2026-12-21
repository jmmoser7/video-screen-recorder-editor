import { packager } from '@electron/packager';

// Only ship runtime files. Recordings, development output and the website
// can live next to the app in a local checkout.
const runtime = new Set([
  'package.json', 'framebox.ico', 'main.js', 'preload.js', 'region-store.js',
  'index.html', 'style.css', 'renderer.js', 'model.js', 'bunch-editor.js',
  'retime-filters.js', 'frame.html', 'frame.js', 'selector.html', 'selector.js',
  'LICENSE', 'THIRD-PARTY-NOTICES.md',
]);

const paths = await packager({
  dir: '.', name: 'Framebox', platform: 'win32', arch: 'x64',
  icon: 'framebox.ico', out: 'dist', asar: false, tmpdir: false,
  overwrite: true, prune: true,
  ignore(file) {
    if (!file || file === '/' || file === '/node_modules') return false;
    if (file.startsWith('/node_modules/')) {
      return file.startsWith('/node_modules/.')
        || /^\/node_modules\/ffprobe-static\/bin\/(darwin|linux|win32\/ia32)(\/|$)/.test(file);
    }
    return !runtime.has(file.slice(1));
  },
});
console.log('Packaged', paths.join(', '));
