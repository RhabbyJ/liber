export function contentSecurityPolicy(options: {
  nonce: string | null;
  production: boolean;
  secure: boolean;
  supabaseUrl: string | undefined;
}): string;
