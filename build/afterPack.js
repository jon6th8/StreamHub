// castLabs ships electron.exe.sig next to electron.exe; the renamed app exe needs a matching <exe>.sig name.
const fs = require('fs'), path = require('path');
exports.default = async function (ctx) {
  if (ctx.electronPlatformName !== 'win32') return;
  const sig = path.join(ctx.appOutDir, 'electron.exe.sig');
  const exe = ctx.packager.appInfo.productFilename + '.exe.sig';
  if (fs.existsSync(sig)) fs.copyFileSync(sig, path.join(ctx.appOutDir, exe));
};
