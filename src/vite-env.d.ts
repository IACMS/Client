/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** IACMS API gateway base URL (no trailing slash), e.g. http://localhost:3000 */
  readonly VITE_API_URL?: string;
  /** IAM v2 issuer (sign-in), e.g. http://localhost:3001 */
  readonly VITE_IAM_ISSUER?: string;
  /** The IACMS web client id in IAM */
  readonly VITE_IAM_CLIENT_ID?: string;
  /** The IACMS API identifier in IAM (access token audience) */
  readonly VITE_IACMS_API_IDENTIFIER?: string;
  /** IAM's console URL */
  readonly VITE_IAM_CONSOLE_URL?: string;
  /** Scopes asked at sign-in (default: openid profile email offline_access) */
  readonly VITE_IAM_SCOPE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

declare module "mammoth";
