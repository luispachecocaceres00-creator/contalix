import React, { useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { AuthService } from '../services/authService';

interface DeleteAccountScreenProps {
  onBack: () => void;
}

export const DeleteAccountScreen: React.FC<DeleteAccountScreenProps> = ({
  onBack,
}) => {
  const [pass, setPass] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pass) {
      setError('Escribe tu contraseña para confirmar.');
      return;
    }
    setBusy(true);
    setError(null);
    const res = await AuthService.deleteAccount(pass);
    if (!res.ok) {
      setBusy(false);
      setError(res.message ?? 'No se pudo eliminar la cuenta.');
    }
  };

  return (
    <main className="min-h-screen bg-[#FCFCFC] px-6 py-8">
      <div className="mx-auto max-w-md">
        <div className="flex items-center gap-3 mb-6">
          <button
            type="button"
            onClick={onBack}
            aria-label="Volver"
            className="rounded-lg p-2 text-[#263B42] hover:bg-[#EEF4F4] cursor-pointer"
          >
            <ArrowLeft size={20} />
          </button>
          <h1 className="text-xl font-bold text-[#263B42]">
            Eliminar mi cuenta
          </h1>
        </div>

        <h2 className="text-base font-semibold text-[#263B42] mb-2">
          Se eliminará de forma permanente:
        </h2>
        <ul className="space-y-1.5 text-sm text-[#263B42] mb-4 list-disc pl-5">
          <li>Tu cuenta: correo y contraseña.</li>
          <li>Todos los datos asociados a ella en nuestros servidores.</li>
          <li>Tus sesiones abiertas en todos los dispositivos.</li>
        </ul>

        <p className="text-sm font-semibold text-red-600 mb-5">
          Esta acción no se puede deshacer.
        </p>

        <form onSubmit={handleDelete} className="space-y-4">
          <div>
            <label
              htmlFor="delete-pass"
              className="block text-xs font-semibold text-[#263B42] mb-1.5"
            >
              Contraseña para confirmar
            </label>
            <input
              id="delete-pass"
              type="password"
              value={pass}
              onChange={(e) => setPass(e.target.value)}
              className="w-full rounded-xl border border-[#DCE5E6] bg-white px-3.5 py-2.5 text-sm text-[#263B42] focus:border-red-500 focus:outline-none"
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
            className="w-full rounded-xl bg-red-600 py-3 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60 cursor-pointer"
          >
            {busy
              ? 'Eliminando...'
              : 'Eliminar mi cuenta definitivamente'}
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={onBack}
            className="w-full py-2 text-sm font-medium text-[#263B42] hover:underline cursor-pointer"
          >
            Cancelar
          </button>
        </form>
      </div>
    </main>
  );
};
