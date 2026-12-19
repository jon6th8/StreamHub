// 1) castLabs ships electron.exe.sig next to electron.exe; the renamed app exe needs a matching <exe>.sig name.
// 2) Embed the StreamHub icon + product info in the exe itself (works without Wine/rcedit), so the taskbar,
//    pinned shortcuts and Alt-Tab show the StreamHub icon instead of the Electron one.
const fs = require('fs'), path = require('path');

function embedIcon(exePath, icoPath, info) {
  const ResEdit = require('resedit');
  const exe = ResEdit.NtExecutable.from(fs.readFileSync(exePath));
  const res = ResEdit.NtExecutableResource.from(exe);
  const ico = ResEdit.Data.IconFile.from(fs.readFileSync(icoPath));
  const groups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries);
  const groupId = groups.length ? groups[0].id : 1, lang = groups.length ? groups[0].lang : 1033;
  ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, groupId, lang, ico.icons.map((i) => i.data));
  const vi = ResEdit.Resource.VersionInfo.fromEntries(res.entries)[0];
  if (vi) {
    vi.setStringValues({ lang: 1033, codepage: 1200 }, info);
    vi.outputToResourceEntries(res.entries);
  }
  res.outputResource(exe);
  fs.writeFileSync(exePath, Buffer.from(exe.generate()));
}

exports.default = async function (ctx) {
  if (ctx.electronPlatformName !== 'win32') return;
  const name = ctx.packager.appInfo.productFilename;
  const exePath = path.join(ctx.appOutDir, name + '.exe');
  const sig = path.join(ctx.appOutDir, 'electron.exe.sig');
  if (fs.existsSync(sig)) fs.copyFileSync(sig, exePath + '.sig');
  const ico = path.join(ctx.packager.projectDir, 'build', 'icon.ico');
  if (fs.existsSync(exePath) && fs.existsSync(ico)) {
    embedIcon(exePath, ico, { ProductName: name, FileDescription: name, InternalName: name, OriginalFilename: name + '.exe', CompanyName: name, LegalCopyright: name });
  }
};
