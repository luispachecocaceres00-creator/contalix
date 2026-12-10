import React, { useState } from 'react';
import { MetabolismLogo } from '../components/MetabolismLogo';
import { AuthService } from '../services/authService';

interface NewPasswordScreenProps {
  onDone: () => void;
}

export const NewPasswordScreen: React.FC<NewPasswordScreenProps> = ({
  onDone,
}) => {
  const [pass, setPass] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pass.length < 8) {
      setError('Usa al menos 8 caracteres');
      return;
    }
    if (confirm !== pass) {
      setError('Las contraseñas no coinciden');
      return;
    }

    setBusy(true);
    setError(null);
    const res = await AuthService.updatePassword(pass);
    if (res.ok) {
      onDone();
    } else {
      setBusy(false);
      setError(res.message ?? 'No se pudo actualizar la contraseña.');
    }
  };

  return (
    <main className="min-h-screen bg-[#FCFCFC] px-6 py-8">
      <div className="mx-auto max-w-md">
        <div className="flex items-center gap-2.5 mb-6">
          <MetabolismLogo size={34} />
          <h1 className="text-xl font-bold text-[#263B42]">Nueva contraseña</h1>
        </div>

        <p className="text-sm text-[#263B42] mb-5">
          Elige una contraseña nueva para tu cuenta.
        </p>

        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label
              htmlFor="new-pass"
              className="block text-xs font-semibold text-[#263B42] mb-1.5"
            >
              Contraseña nueva
            </label>
            <input
              id="new-pass"
              type="password"
              value={pass}
              onChange={(e) => setPass(e.target.value)}
              className="w-full rounded-xl border border-[#DCE5E6] bg-white px-3.5 py-2.5 text-sm text-[#263B42] focus:border-[#20A99B] focus:outline-none"
            />
            <p className="mt-1 text-xs text-[#879397]">Mínimo 8 caracteres</p>
          </div>

          <div>
            <label
              htmlFor="confirm-new-pass"
              className="block text-xs font-semibold text-[#263B42] mb-1.5"
            >
              Repite la contraseña
            </label>
            <input
              id="confirm-new-pass"
              type="password"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              className="w-full rounded-xl border border-[#DCE5E6] bg-white px-3.5 py-2.5 text-sm text-[#263B42] focus:border-[#20A99B] focus:outline-none"
            />
          </div>

          {error && (
            <p className="text-sm font-medium text-red-600" role="alert">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-xl bg-[#2E7D5B] py-3 text-sm font-semibold text-white hover:bg-[#24664A] disabled:opacity-60 cursor-pointer"
          >
            {busy ? 'Guardando...' : 'Guardar contraseña'}
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => AuthService.signOut()}
            className="w-full py-2 text-sm font-medium text-[#263B42] hover:underline cursor-pointer"
          >
            Cancelar
          </button>
        </form>
      </div>
    </main>
  );
};
