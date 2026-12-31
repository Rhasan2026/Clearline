export type OAuthProviderKey = 'google' | 'github' | 'microsoft';

const PROVIDER_LABELS: Record<OAuthProviderKey, string> = {
  google: 'Google',
  github: 'GitHub',
  microsoft: 'Microsoft',
};

export function mapAuthError(err: unknown, provider?: OAuthProviderKey): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code: unknown }).code)
      : '';
  const providerName = provider ? PROVIDER_LABELS[provider] : 'this provider';

  switch (code) {
    case 'auth/popup-closed-by-user':
      return `${providerName} sign-in popup was closed before completing.`;
    case 'auth/cancelled-popup-request':
      return 'Another sign-in window is already open. Finish that prompt first.';
    case 'auth/popup-blocked':
      return 'Browser blocked the sign-in popup. Allow popups for this site and try again.';
    case 'auth/operation-not-allowed':
      return provider
        ? `${providerName} sign-in is not yet enabled in Firebase Console (Authentication → Sign-in method). Use Google OAuth or enable ${providerName} there.`
        : 'Email/Password sign-in is not yet enabled in Firebase Console (Authentication → Sign-in method). Use Google OAuth or enable Email/Password there.';
    case 'auth/unauthorized-domain':
      return 'This domain is not yet listed under Firebase Console → Authentication → Settings → Authorized domains.';
    case 'auth/invalid-email':
      return 'Enter a valid email address.';
    case 'auth/user-disabled':
      return 'This account has been disabled. Contact your workspace administrator.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Incorrect email or password. Try again or reset your password.';
    case 'auth/email-already-in-use':
      return 'An account already exists for this email. Switch to Sign in instead.';
    case 'auth/weak-password':
      return 'Password must be at least 8 characters with letters and numbers.';
    case 'auth/account-exists-with-different-credential':
      return 'An account with this email already exists using a different sign-in method (try Google).';
    case 'auth/too-many-requests':
      return 'Too many attempts. Wait a minute and try again.';
    case 'auth/network-request-failed':
      return 'Network error while contacting authentication server. Check your connection.';
    default:
      if (err instanceof Error && err.message) {
        return err.message.replace(/^Firebase:\s*/i, '').replace(/\s*\(auth\/[^)]+\)\.?$/i, '').trim() || 'Authentication failed.';
      }
      return 'Authentication failed. Please try again.';
  }
}

export function formatProviderName(providerId: string): string {
  switch (providerId) {
    case 'google.com':
      return 'Google';
    case 'github.com':
      return 'GitHub';
    case 'microsoft.com':
      return 'Microsoft';
    case 'password':
      return 'Email & Password';
    default:
      return providerId;
  }
}
