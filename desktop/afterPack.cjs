// After packing. macOS: an ad-hoc signature, because Apple silicon does not start an app without one.
// Windows: the icon and version details go into the .exe here, so no Wine is needed.
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

exports.default = async (ctx) => {
  const { productFilename: name, version } = ctx.packager.appInfo;
  if (ctx.electronPlatformName === "darwin" && ctx.arch === 4) {   // 4 = universal: sign the merged app only
    execFileSync("codesign", ["--force", "--deep", "--sign", "-", path.join(ctx.appOutDir, `${name}.app`)], { stdio: "inherit" });
  }
  if (ctx.electronPlatformName === "win32") {
    const m = await import("resedit"), R = m.default ?? m, exe = path.join(ctx.appOutDir, `${name}.exe`), lang = { lang: 1033, codepage: 1200 };
    const nt = R.NtExecutable.from(fs.readFileSync(exe), { ignoreCert: true }), res = R.NtExecutableResource.from(nt);
    const ico = R.Data.IconFile.from(fs.readFileSync(path.join(__dirname, "icons", "icon.ico")));
    R.Resource.IconGroupEntry.replaceIconsForResource(res.entries, 1, 1033, ico.icons.map((i) => i.data));
    const info = R.Resource.VersionInfo.fromEntries(res.entries)[0], v = version.split(".").map(Number);
    info.setStringValues(lang, { ProductName: name, FileDescription: name, CompanyName: "Gianne Angely", LegalCopyright: "Gianne Angely", OriginalFilename: `${name}.exe`, InternalName: name });
    info.setFileVersion(v[0], v[1], v[2], 0, 1033);
    info.setProductVersion(v[0], v[1], v[2], 0, 1033);
    info.outputToResourceEntries(res.entries);
    res.outputResource(nt);
    fs.writeFileSync(exe, Buffer.from(nt.generate()));
  }
};
