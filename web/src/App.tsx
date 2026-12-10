import React, { useCallback, useEffect, useState } from 'react';
import { Toast } from './components/Toast';
import type { UserProfile } from './domain/energy';
import { AuthScreen } from './screens/AuthScreen';
import { DeleteAccountScreen } from './screens/DeleteAccountScreen';
import { FoodEntriesScreen } from './screens/FoodEntriesScreen';
import { FoodSearchScreen } from './screens/FoodSearchScreen';
import { NewPasswordScreen } from './screens/NewPasswordScreen';
import { OnboardingScreen } from './screens/OnboardingScreen';
import { TodayScreen } from './screens/TodayScreen';
import { AuthService, type AuthSessionUser } from './services/authService';
import { ProfileRepository } from './services/profileRepository';

type SubScreen = 'today' | 'entries' | 'search' | 'delete-account';

export const App: React.FC = () => {
  const [user, setUser] = useState<AuthSessionUser | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [profileChecked, setProfileChecked] = useState(false);
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [editingProfile, setEditingProfile] = useState(false);
  const [recoveringPassword, setRecoveringPassword] = useState(false);

  const [subScreen, setSubScreen] = useState<SubScreen>('today');
  const [searchReturnTo, setSearchReturnTo] = useState<'today' | 'entries'>(
    'today',
  );
  const [refreshToken, setRefreshToken] = useState(0);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const loadProfile = useCallback(async () => {
    setLoadingProfile(true);
    setLoadError(null);
    try {
      const p = await ProfileRepository.load();
      setProfile(p);
      setProfileChecked(true);
    } catch {
      setLoadError('No se pudieron cargar tus datos. Revisa tu conexión.');
    } finally {
      setLoadingProfile(false);
    }
  }, []);

  useEffect(() => {
    let active = true;

    AuthService.getCurrentUser().then((initialUser) => {
      if (!active) return;
      setUser(initialUser);
      setAuthReady(true);
      if (initialUser) {
        loadProfile();
      }
    });

    const unsubscribe = AuthService.subscribe((event, nextUser) => {
      if (!active) return;
      if (event === 'PASSWORD_RECOVERY') {
        setUser(nextUser);
        setRecoveringPassword(true);
        return;
      }
      setUser(nextUser);
      if (!nextUser) {
        setProfile(null);
        setProfileChecked(false);
        setLoadError(null);
        setEditingProfile(false);
        setRecoveringPassword(false);
        setSubScreen('today');
      } else {
        loadProfile();
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [loadProfile]);

  const handleSaveProfile = async (p: UserProfile): Promise<string | null> => {
    try {
      await ProfileRepository.save(p);
      setProfile(p);
      setEditingProfile(false);
      return null;
    } catch {
      return 'No se pudieron guardar tus datos. Inténtalo de nuevo.';
    }
  };

  const handleSignOut = async () => {
    await AuthService.signOut();
    setProfile(null);
    setProfileChecked(false);
  };

  let content: React.ReactNode;

  if (!authReady) {
    content = (
      <div className="min-h-screen bg-[#FCFCFC] flex items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-[#83D5CF] border-t-transparent" />
      </div>
    );
  } else if (recoveringPassword) {
    content = (
      <NewPasswordScreen
        onDone={() => {
          setRecoveringPassword(false);
        }}
      />
    );
  } else if (!user) {
    content = <AuthScreen />;
  } else if (loadError) {
    content = (
      <div className="min-h-screen bg-[#FCFCFC] flex flex-col items-center justify-center px-6 text-center">
        <p className="text-sm text-[#263B42] mb-4">{loadError}</p>
        <button
          type="button"
          onClick={loadProfile}
          className="rounded-xl bg-[#2E7D5B] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#24664A] cursor-pointer"
        >
          Reintentar
        </button>
      </div>
    );
  } else if (!profileChecked || loadingProfile) {
    content = (
      <div className="min-h-screen bg-[#FCFCFC] flex items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-[#83D5CF] border-t-transparent" />
      </div>
    );
  } else if (!profile || editingProfile) {
    content = (
      <OnboardingScreen
        initial={profile}
        onSubmit={handleSaveProfile}
        onCancel={profile ? () => setEditingProfile(false) : undefined}
      />
    );
  } else if (subScreen === 'entries') {
    content = (
      <FoodEntriesScreen
        refreshToken={refreshToken}
        onBack={() => setSubScreen('today')}
        onOpenFoodSearch={() => {
          setSearchReturnTo('entries');
          setSubScreen('search');
        }}
        onEntriesChanged={() => setRefreshToken((n) => n + 1)}
        onToast={setToastMessage}
      />
    );
  } else if (subScreen === 'search') {
    content = (
      <FoodSearchScreen
        onBack={() => setSubScreen(searchReturnTo)}
        onSaved={() => {
          setRefreshToken((n) => n + 1);
          setSubScreen(searchReturnTo);
        }}
        onToast={setToastMessage}
      />
    );
  } else if (subScreen === 'delete-account') {
    content = <DeleteAccountScreen onBack={() => setSubScreen('today')} />;
  } else {
    content = (
      <TodayScreen
        profile={profile}
        refreshToken={refreshToken}
        onEditProfile={() => setEditingProfile(true)}
        onSignOut={handleSignOut}
        onOpenFoodEntries={() => setSubScreen('entries')}
        onOpenFoodSearch={() => {
          setSearchReturnTo('today');
          setSubScreen('search');
        }}
        onOpenDeleteAccount={() => setSubScreen('delete-account')}
        onToast={setToastMessage}
      />
    );
  }

  return (
    <>
      {content}
      <Toast message={toastMessage} onDismiss={() => setToastMessage(null)} />
    </>
  );
};

export default App;
