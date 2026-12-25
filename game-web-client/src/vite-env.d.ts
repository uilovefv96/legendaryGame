/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_WS_URL?: string;
  readonly VITE_DEFAULT_ACCOUNT?: string;
  readonly VITE_DEV_HOST?: string;
  readonly VITE_DEV_PORT?: string;
  readonly VITE_AUTO_PREVIEW?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
