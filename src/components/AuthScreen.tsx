import { useState, type FormEvent } from 'react';
import { Aperture, ArrowRight, Eye, EyeOff, LockKeyhole, Mail, ShieldCheck, Sparkles } from 'lucide-react';
import { isSupabaseConfigured, supabase } from '../lib/supabase';

const BRAND_LOGO = 'https://raw.githubusercontent.com/framvixstudio/Framvix/main/public/brand/framvix-logo-horizontal.png';

export default function AuthScreen() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!supabase || !isSupabaseConfigured) {
      setError('Supabase is not configured. Add the project URL and publishable key to .env.local.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (signInError) throw signInError;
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
        <h1>Welcome <em>back.</em></h1>
        <p className="lens-auth-description">
          Sign in to your private FRAMVIX Studio owner workspace. Accounts are created manually by the studio administrator.
        </p>

        <form className="lens-auth-form" onSubmit={submit}>
          <label>
            <span><Mail size={14} /> Email address</span>
            <input type="email" autoComplete="username" value={email} onChange={(change) => setEmail(change.target.value)} placeholder="studio@example.com" required />
          </label>
          <label>
            <span><LockKeyhole size={14} /> Password</span>
            <div className="lens-auth-password">
              <input type={showPassword ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={(change) => setPassword(change.target.value)} placeholder="Your studio password" required />
              <button type="button" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? 'Hide password' : 'Show password'}>{showPassword ? <EyeOff size={15} /> : <Eye size={15} />}</button>
            </div>
          </label>
          {error && <div className="lens-auth-alert error"><ShieldCheck size={15} />{error}</div>}
          <button className="lens-auth-submit" type="submit" disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in to Lens'}
            {!busy && <ArrowRight size={16} />}
          </button>
        </form>

        <div className="lens-auth-foot"><ShieldCheck size={14} /> Private owner access · Supabase Auth</div>
        <a className="lens-auth-client-link" href="/client">Looking for your photos? <span>Open client gallery <ArrowRight size={13} /></span></a>
      </section>
      <div className="lens-auth-footer"><span><Sparkles size={12} /> EVERY FRAME. FOUND IN SECONDS.</span><span>FRAMVIX LENS · {new Date().getFullYear()}</span></div>
    </main>
  );
}
