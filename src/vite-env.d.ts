/// <reference types="vite/client" />

interface ImportMetaEnv {
  // No build-time keys are needed: every map source is keyless.
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
