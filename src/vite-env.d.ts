/// <reference types="vite/client" />

/// <reference types="vite/client" />

declare const __VM_EDITION__: 'standard' | 'oie' | undefined;

interface ImportMetaEnv {
  readonly VITE_STANDARD_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
