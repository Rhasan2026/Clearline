import React, { useState } from 'react';
import { sendEmailVerification, signOut, type User } from 'firebase/auth';
import { CheckCircle2, MailCheck, RefreshCw } from 'lucide-react';
import { auth } from '../lib/firebase';
import { mapAuthError } from '../lib/authErrors';

interface Props {
  user: User;
  onVerified: () => void;
}

export function VerifyEmailGate({ user, onVerified }: Props) {
  const [checking, setChecking] = useState(false);
  const [resending, setResending] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ text: string; tone: 'ok' | 'err' } | null>(null);

  async function handleCheckVerified() {
    setChecking(true);
    setStatusMsg(null);
    try {
      await user.reload();
      if (auth.currentUser?.emailVerified) {
        await auth.currentUser.getIdToken(true);
        onVerified();
      } else {
        setStatusMsg({
          text: 'Your email is not verified yet. Open the link we sent to your inbox, then check again.',
          tone: 'err',
        });
      }
    } catch (err) {
      setStatusMsg({ text: mapAuthError(err), tone: 'err' });
    } finally {
      setChecking(false);
    }
  }

  async function handleResend() {
    setResending(true);
    setStatusMsg(null);
    try {
      await sendEmailVerification(user);
      setStatusMsg({
        text: `Verification email sent to ${user.email || 'your address'}. Check your inbox and spam folder.`,
        tone: 'ok',
      });
    } catch (err) {
      setStatusMsg({ text: mapAuthError(err), tone: 'err' });
    } finally {
      setResending(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex items-center justify-center p-6">
      <div className="max-w-md w-full bg-white border border-slate-200 rounded-xl p-7 space-y-5">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-[#EFF6FF] flex items-center justify-center text-[#1D4ED8] shrink-0">
            <MailCheck className="w-5 h-5" />
          </div>
          <div>
            <h1 className="text-lg font-semibold text-slate-900">Verify your email</h1>
            <p className="text-xs text-slate-500">Required before creating or accessing tenant records</p>
          </div>
        </div>

        <p className="text-sm text-slate-600 leading-relaxed">
          We sent a verification link to <strong className="text-slate-900">{user.email}</strong>. Click the link in that email, then continue below.
        </p>

        {statusMsg && (
          <div
            className={`p-3 rounded-md border text-xs ${
              statusMsg.tone === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-amber-50 border-amber-200 text-amber-900'
            }`}
          >
            {statusMsg.text}
          </div>
        )}

        <div className="space-y-2.5">
          <button
            type="button"
            disabled={checking}
            onClick={() => void handleCheckVerified()}
            className="w-full inline-flex items-center justify-center gap-2 py-2.5 text-sm font-semibold bg-[#1D4ED8] text-white rounded-md hover:bg-[#1E40AF] disabled:opacity-60"
          >
            <CheckCircle2 className="w-4 h-4" />
            {checking ? 'Checking...' : "I've verified — continue"}
          </button>

          <button
            type="button"
            disabled={resending}
            onClick={() => void handleResend()}
            className="w-full inline-flex items-center justify-center gap-2 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-md hover:bg-slate-50 disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${resending ? 'animate-spin' : ''}`} />
            {resending ? 'Sending...' : 'Resend verification email'}
          </button>
        </div>

        <div className="pt-4 border-t border-slate-200 flex items-center justify-between text-xs">
          <span className="text-slate-500">Wrong email address?</span>
          <button
            type="button"
            onClick={() => void signOut(auth)}
            className="font-medium text-slate-700 hover:text-slate-900 underline"
          >
            Sign out
          </button>
        </div>
      </div>
    </div>
  );
}
