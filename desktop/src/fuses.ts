/**
 * electron-builder `electronFuses` for the packaged desktop app.
 * RunAsNode stays off; the server runs in utilityProcess.fork().
 * resetAdHocDarwinSignature is applied only to a macOS .app bundle.
 */
export const DESKTOP_ELECTRON_FUSES = {
  runAsNode: false,
  enableCookieEncryption: true,
  enableNodeOptionsEnvironmentVariable: false,
  enableNodeCliInspectArguments: false,
  enableEmbeddedAsarIntegrityValidation: true,
  onlyLoadAppFromAsar: true,
  grantFileProtocolExtraPrivileges: false,
  resetAdHocDarwinSignature: true,
} as const;
