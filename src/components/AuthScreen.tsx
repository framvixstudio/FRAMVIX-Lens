import { useState, type FormEvent } from 'react';
import { Aperture, ArrowRight, Eye, EyeOff, LockKeyhole, Mail, ShieldCheck, Sparkles } from 'lucide-react';
import { isSupabaseConfigured, supabase } from '../lib/supabase';

const BRAND_LOGO = 'https://raw.githubusercontent.com/KaushalPrazapati/Framvix/main/public/brand/framvix-logo-horizontal.png';

export default function AuthScreen() {
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!supabase || !isSupabaseConfigured) {
      setError('Supabase is not configured. Add the project URL and publishable key to .env.local.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (mode === 'signin') {
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (signInError) throw signInError;
      } else {
        const { data, error: signUpError } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            // Keep confirmation links on the same host the user is currently using.
            // Supabase's Site URL remains the fallback, but should not force localhost in production.
            emailRedirectTo: window.location.origin,
          },
        });
        if (signUpError) throw signUpError;
        if (!data.session) {
          setNotice('Account created. Check your email to confirm the address, then sign in here.');
        } else {
          setNotice('Your studio account is ready.');
        }
      }
    } catch (authError) {
      setError(authError instanceof Error ? authError.message : 'Authentication failed. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="lens-auth-screen">
      <div className="lens-auth-ambient lens-auth-ambient-one" />
      <div className="lens-auth-ambient lens-auth-ambient-two" />
      <section className="lens-auth-card">
        <div className="lens-auth-brand">
          <img src={BRAND_LOGO} alt="FRAMVIX Studio" />
          <span>STUDIO WORKSPACE <i /> PRIVATE ACCESS</span>
        </div>
        <div className="lens-auth-icon"><Aperture size={26} /></div>
        <div className="eyebrow">FRAMVIX LENS / STUDIO</div>
        <h1>{mode === 'signin' ? <>Welcome <em>back.</em></> : <>Create your <em>studio access.</em></>}</h1>
        <p className="lens-auth-description">
          {mode === 'signin'
            ? 'Sign in to manage your events, galleries, guests and client deliveries.'
            : 'Create the first FRAMVIX Lens owner account. Use your studio email address.'}
        </p>

        <form className="lens-auth-form" onSubmit={submit}>
          <label>
            <span><Mail size={14} /> Email address</span>
            <input type="email" autoComplete="email" value={email} onChange={(change) => setEmail(change.target.value)} placeholder="studio@example.com" required />
          </label>
          <label>
            <span><LockKeyhole size={14} /> Password</span>
            <div className="lens-auth-password">
              <input type={showPassword ? 'text' : 'password'} autoComplete={mode === 'signin' ? 'current-password' : 'new-password'} value={password} onChange={(change) => setPassword(change.target.value)} placeholder="At least 8 characters" minLength={8} required />
              <button type="button" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? 'Hide password' : 'Show password'}>{showPassword ? <EyeOff size={15} /> : <Eye size={15} />}</button>
            </div>
          </label>
          {error && <div className="lens-auth-alert error"><ShieldCheck size={15} />{error}</div>}
          {notice && <div className="lens-auth-alert success"><ShieldCheck size={15} />{notice}</div>}
          <button className="lens-auth-submit" type="submit" disabled={busy}>
            {busy ? 'Please wait…' : mode === 'signin' ? 'Sign in to Lens' : 'Create studio account'}
            {!busy && <ArrowRight size={16} />}
          </button>
        </form>

        <div className="lens-auth-switch">
          {mode === 'signin' ? 'First time setting up Lens?' : 'Already have studio access?'}
          <button onClick={() => { setMode(mode === 'signin' ? 'signup' : 'signin'); setError(''); setNotice(''); }}>
            {mode === 'signin' ? 'Create owner account' : 'Sign in'}
          </button>
        </div>
        <div className="lens-auth-foot"><ShieldCheck size={14} /> Secure studio sign-in powered by Supabase Auth</div>
      </section>
      <div className="lens-auth-footer"><span><Sparkles size={12} /> EVERY FRAME. FOUND IN SECONDS.</span><span>FRAMVIX LENS · {new Date().getFullYear()}</span></div>
    </main>
  );
}
