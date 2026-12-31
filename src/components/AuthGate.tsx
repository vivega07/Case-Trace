import { useState } from 'react';
import { signInWithPopup } from 'firebase/auth';
import { FileCheck2, GitCompare, History, Lock, Network, ShieldAlert } from 'lucide-react';
import { auth, googleProvider } from '../lib/firebase';

export function AuthGate() {
  const [signingIn, setSigningIn] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleGoogleSignIn = async () => {
    setError(null);
    setSigningIn(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to sign in with Google.';
      if (msg.includes('popup-closed-by-user')) {
        setError('Sign-in popup was closed before completing authentication.');
      } else if (msg.includes('unauthorized-domain')) {
        setError('This preview domain is not authorized in Firebase Authentication settings.');
      } else {
        setError(msg);
      }
    } finally {
      setSigningIn(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0B1120] text-slate-100 flex flex-col">
      <header className="border-b border-[#1E2D45] px-6 py-4">
        <div className="max-w-6xl mx-auto flex items-center justify-between gap-8">
          <span className="text-lg font-semibold tracking-tight text-slate-100 whitespace-nowrap shrink-0">
            CaseTrace
          </span>
          <span className="text-xs text-slate-400 whitespace-nowrap shrink-0">
            Investigation-Support Prototype
          </span>
        </div>
      </header>

      <main className="flex-1 flex items-center justify-center px-6 py-12">
        <div className="max-w-5xl w-full grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
          <div className="lg:col-span-7 flex flex-col justify-center space-y-6">
            <div className="space-y-3">
              <p className="text-xs font-medium text-blue-400 tracking-wide">
                Digital Forensic Workspace
              </p>
              <h1 className="text-3xl sm:text-4xl font-semibold tracking-tight text-slate-100 leading-tight [text-wrap:balance]">
                Multi-Source Investigation Timeline and Evidence Correlation
              </h1>
              <p className="text-sm sm:text-base text-slate-400 leading-relaxed max-w-xl">
                Organise CSV logs, documents, and imagery across cases. Preserve original
                timestamps and SHA-256 digests, identify potential inconsistencies
                deterministically, and generate traceable PDF investigation reports.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4 pt-2 border-t border-[#1E2D45]">
              <div className="flex items-start gap-3">
                <FileCheck2 className="w-4 h-4 text-blue-400 mt-0.5 shrink-0" />
                <div>
                  <p className="text-sm font-medium text-slate-200">SHA-256 Integrity Ledger</p>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Preserved original file bytes with re-hash verification.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <History className="w-4 h-4 text-blue-400 mt-0.5 shrink-0" />
                <div>
                  <p className="text-sm font-medium text-slate-200">Raw Timestamp Preservation</p>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Timezone uncertainty retained; missing values separated.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <GitCompare className="w-4 h-4 text-blue-400 mt-0.5 shrink-0" />
                <div>
                  <p className="text-sm font-medium text-slate-200">Deterministic Correlation</p>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Duplicates, proximity, cross-source links, and potential conflicts.
                  </p>
                </div>
              </div>
              <div className="flex items-start gap-3">
                <Network className="w-4 h-4 text-blue-400 mt-0.5 shrink-0" />
                <div>
                  <p className="text-sm font-medium text-slate-200">Evidence-Backed Graph</p>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Inspect entities, vehicles, locations, and source records.
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 flex">
            <div className="w-full bg-[#111827] border border-[#1E2D45] rounded-lg p-7 flex flex-col justify-between space-y-6">
              <div className="space-y-2">
                <div className="flex items-center gap-2 text-slate-300">
                  <Lock className="w-4 h-4 text-blue-400" />
                  <h2 className="text-base font-semibold">Investigator Sign-In</h2>
                </div>
                <p className="text-xs text-slate-400 leading-relaxed">
                  Cases, uploaded evidence, extracted events, and audit logs are strictly scoped
                  to your verified Google account via Cloud Firestore security rules.
                </p>
              </div>

              <div className="space-y-4">
                {error && (
                  <div className="p-3 rounded-md bg-rose-950/50 border border-rose-800/60 text-xs text-rose-200 leading-relaxed">
                    {error}
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleGoogleSignIn}
                  disabled={signingIn}
                  className="w-full flex items-center justify-center gap-3 px-4 py-2.5 rounded-md bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-sm font-medium text-white transition-colors"
                >
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="currentColor"
                      d="M21.35 11.1h-9.17v2.73h6.51c-.33 3.81-3.5 5.44-6.5 5.44C8.36 19.27 5 16.25 5 12c0-4.1 3.2-7.27 7.2-7.27 3.09 0 4.9 1.97 4.9 1.97L19 4.72S16.56 2 12.1 2C6.42 2 2.03 6.8 2.03 12c0 5.05 4.13 10 10.22 10 5.35 0 9.25-3.67 9.25-9.09 0-1.15-.15-1.81-.15-1.81z"
                    />
                  </svg>
                  {signingIn ? 'Opening Google Sign-In…' : 'Continue with Google'}
                </button>
              </div>

              <div className="pt-4 border-t border-[#1E2D45] flex items-start gap-2.5 text-xs text-slate-400 leading-relaxed">
                <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <p>
                  Investigation-support prototype only, not a certified forensic evidence system.
                  Recorded events represent source observations, not established facts.
                </p>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
