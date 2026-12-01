/// <reference types="vite/client" />
declare const __APP_VERSION__: string;
interface ImportMetaEnv {
  readonly VITE_STANDALONE?: string;
  readonly VITE_DATA_URL?: string;
  /** "owner/name" on GitHub, for the link to the app and the update check. */
  readonly VITE_REPO?: string;
}
