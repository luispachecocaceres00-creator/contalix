import React, { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { MetabolismLogo } from '../components/MetabolismLogo';
import { AuthService } from '../services/authService';

export const AuthScreen: React.FC = () => {
  const [email, setEmail] = useState('');
  const [pass, setPass] = useState('');
  const [confirm, setConfirm] = useState('');
  const [signup, setSignup] = useState(false);
  const [hidePass, setHidePass] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [failures, setFailures] = useState(0);
  const [lockedUntil, setLockedUntil] = useState<number | null>(null);

  const checkEmail = (v: string): string | null => {
    const s = v.trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s)) {
      return 'Escribe un correo válido';
    }
    return null;
  };

  const validateForm = (): string | null => {
    const emailErr = checkEmail(email);
    if (emailErr) return emailErr;

    if (!pass) return 'Escribe tu contraseña';
    if (signup && pass.length < 8) return 'Usa al menos 8 caracteres';
    if (signup && pass.toLowerCase() === email.trim().toLowerCase()) {
      return 'La contraseña no puede ser tu correo';
    }
    if (signup && confirm !== pass) return 'Las contraseñas no coinciden';
    return null;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const validationErr = validateForm();
    if (validationErr) {
      setError(validationErr);
      return;
    }

    if (!signup && lockedUntil && Date.now() < lockedUntil) {
      const secs = Math.ceil((lockedUntil - Date.now()) / 1000);
      setError(`Demasiados intentos. Espera ${secs} segundos.`);
      return;
    }

    setBusy(true);
    setError(null);
    setInfo(null);

    const res = signup
      ? await AuthService.signUp(email.trim(), pass)
      : await AuthService.signIn(email.trim(), pass);

    setBusy(false);

    if (!res.ok) {
      setError(res.message ?? 'No se pudo completar la acción.');
      if (!signup) {
        const nextFailures = failures + 1;
        if (nextFailures >= 5) {
          setLockedUntil(Date.now() + 60_000);
          setFailures(0);
        } else {
          setFailures(nextFailures);
        }
      }
    } else if (res.needsConfirmation) {
      setInfo('Te enviamos un correo. Confírmalo y luego inicia sesión.');
      setSignup(false);
    }
  };

  const handleForgot = async () => {
    if (checkEmail(email) !== null) {
      setError('Escribe tu correo arriba para recuperar la contraseña.');
      return;
    }
    setBusy(true);
    setError(null);
    const res = await AuthService.resetPassword(email.trim());
    setBusy(false);
    if (res.ok) {
      setInfo(
        'Si el correo tiene cuenta, recibirás un enlace para restablecerla.',
      );
    } else {
      setError(res.message ?? 'No se pudo restablecer la contraseña.');
    }
  };

  const handleLocalDemo = async () => {
    setBusy(true);
    setError(null);
    await AuthService.signInLocalDemo();
    setBusy(false);
  };

  return (
    <main className="min-h-screen bg-[#FCFCFC] px-6 py-10 flex items-center justify-center">
      <div className="w-full max-w-md">
        <div className="flex flex-col items-center text-center mb-7">
          <MetabolismLogo size={104} />
          <h1 className="mt-3 text-3xl font-bold tracking-tight text-[#263B42]">
            Nutremio
          </h1>
          <p className="mt-1 text-sm text-[#879397]">
            {signup ? 'Crea tu cuenta' : 'Inicia sesión'}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4" noValidate>
          <div>
            <label
              htmlFor="auth-email"
              className="block text-xs font-semibold text-[#263B42] mb-1.5"
            >
              Correo electrónico
            </label>
            <input
              id="auth-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-xl border border-[#DCE5E6] bg-white px-3.5 py-2.5 text-sm text-[#263B42] focus:border-[#20A99B] focus:outline-none"
              placeholder="tu@correo.com"
            />
          </div>

          <div>
            <label
              htmlFor="auth-password"
              className="block text-xs font-semibold text-[#263B42] mb-1.5"
            >
              Contraseña
            </label>
            <div className="relative">
              <input
                id="auth-password"
                type={hidePass ? 'password' : 'text'}
                autoComplete={signup ? 'new-password' : 'current-password'}
                value={pass}
                onChange={(e) => setPass(e.target.value)}
                className="w-full rounded-xl border border-[#DCE5E6] bg-white px-3.5 py-2.5 pr-11 text-sm text-[#263B42] focus:border-[#20A99B] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setHidePass(!hidePass)}
                aria-label={
                  hidePass ? 'Mostrar contraseña' : 'Ocultar contraseña'
                }
                title={hidePass ? 'Mostrar contraseña' : 'Ocultar contraseña'}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-[#879397] hover:text-[#263B42]"
              >
                {hidePass ? <Eye size={18} /> : <EyeOff size={18} />}
              </button>
            </div>
            {signup && (
              <p className="mt-1 text-xs text-[#879397]">Mínimo 8 caracteres</p>
            )}
          </div>

          {signup && (
            <div>
              <label
                htmlFor="auth-confirm"
                className="block text-xs font-semibold text-[#263B42] mb-1.5"
              >
                Repite la contraseña
              </label>
              <input
                id="auth-confirm"
                type={hidePass ? 'password' : 'text'}
                autoComplete="new-password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
                className="w-full rounded-xl border border-[#DCE5E6] bg-white px-3.5 py-2.5 text-sm text-[#263B42] focus:border-[#20A99B] focus:outline-none"
              />
            </div>
          )}

          {error && (
            <p className="text-sm font-medium text-red-600" role="alert">
              {error}
            </p>
          )}

          {info && (
            <p className="text-sm font-medium text-[#20A99B]" role="status">
              {info}
            </p>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-xl bg-[#2E7D5B] py-3 text-sm font-semibold text-white transition-colors hover:bg-[#24664A] disabled:opacity-60 cursor-pointer"
          >
            {busy ? 'Cargando...' : signup ? 'Crear cuenta' : 'Iniciar sesión'}
          </button>
        </form>

        <div className="mt-4 flex flex-col items-center gap-2 text-sm">
          {!signup && (
            <button
              type="button"
              disabled={busy}
              onClick={handleForgot}
              className="text-[#20A99B] hover:underline font-medium cursor-pointer"
            >
              ¿Olvidaste tu contraseña?
            </button>
          )}

          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setSignup(!signup);
              setError(null);
              setInfo(null);
            }}
            className="text-[#263B42] hover:underline font-medium cursor-pointer"
          >
            {signup ? 'Ya tengo cuenta' : 'No tengo cuenta: crear una'}
          </button>

          {!AuthService.isRemoteMode && (
            <button
              type="button"
              disabled={busy}
              onClick={handleLocalDemo}
              className="mt-2 rounded-xl border border-[#DCE5E6] bg-[#F1FAF9] px-4 py-2 text-xs font-semibold text-[#263B42] hover:bg-[#E3F5F3] cursor-pointer"
            >
              Entrar con cuenta local de prueba
            </button>
          )}
        </div>
      </div>
    </main>
  );
};
