import React, { lazy, Suspense, useState, useEffect } from 'react';
import Wordmark from './components/Wordmark';
import {
  initAuth,
  googleSignIn,
  googleLogout,
  fetchUsers,
  fetchUserById,
  saveUser,
  fetchShiftTemplates,
  fetchShifts,
  purgeExpiredSnapshots,
  fetchAvailabilities,
  fetchShiftSwaps,
  fetchHolidays,
  fetchSchedulePeriod,
  saveSchedulePeriod,
  seedInitialData,
  getDoctorGroups,
  getRotationAssignments,
  updateUserRole,
  syncUserHomeGroupScopes
} from './firebase';
import { User, ShiftTemplate, Shift, Availability, ShiftSwap, Holiday, Role, SchedulePeriod, DoctorGroup, GroupRotationAssignment } from './types';

import Navbar from './components/Navbar';
import LoginView from './components/LoginView';
import PrivacyPolicyView from './components/PrivacyPolicyView';
import TermsOfServiceView from './components/TermsOfServiceView';
import { RefreshCw, AlertCircle, Sparkles, Layers } from 'lucide-react';

// Workspaces are mutually exclusive. Loading them on demand keeps the first
// authenticated bundle focused on shell, auth, and the selected workspace.
const AdminDashboard = lazy(() => import('./components/AdminDashboard'));
const PersonalCalendar = lazy(() => import('./components/PersonalCalendar'));
const SchedulerDashboard = lazy(() => import('./components/SchedulerDashboard'));
const UserDashboard = lazy(() => import('./components/UserDashboard'));
const PooledShiftsDashboard = lazy(() => import('./components/PooledShiftsDashboard'));

const getPublicPageFromUrl = (): 'privacy' | 'terms' | null => {
  const path = window.location.pathname.toLowerCase();
  const search = new URLSearchParams(window.location.search);
  const pageParam = search.get('page')?.toLowerCase() || search.get('view')?.toLowerCase();
  const hash = window.location.hash.toLowerCase();

  if (path.includes('privacy') || pageParam === 'privacy' || hash === '#privacy') {
    return 'privacy';
  }
  if (path.includes('terms') || pageParam === 'terms' || hash === '#terms') {
    return 'terms';
  }
  return null;
};

export default function App() {
  // Public Routing State (accessible without login for Google App Verification)
  const [publicPage, setPublicPage] = useState<'privacy' | 'terms' | null>(getPublicPageFromUrl());

  useEffect(() => {
    const handleLocationChange = () => {
      setPublicPage(getPublicPageFromUrl());
    };

    window.addEventListener('popstate', handleLocationChange);
    window.addEventListener('hashchange', handleLocationChange);
    return () => {
      window.removeEventListener('popstate', handleLocationChange);
      window.removeEventListener('hashchange', handleLocationChange);
    };
  }, []);

  const handleBackFromPublicPage = () => {
    setPublicPage(null);
    if (window.location.hash) {
      window.location.hash = '';
    }
    if (window.location.search.includes('page=') || window.location.search.includes('view=')) {
      window.history.pushState({}, '', window.location.pathname);
    }
    if (window.location.pathname === '/privacy' || window.location.pathname === '/terms') {
      window.history.pushState({}, '', '/');
    }
  };

  const handleOpenPrivacy = () => {
    window.location.hash = '#privacy';
    setPublicPage('privacy');
  };

  const handleOpenTerms = () => {
    window.location.hash = '#terms';
    setPublicPage('terms');
  };

  // Auth state
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [isAuthLoading, setIsAuthLoading] = useState(true);

  // Database state
  const [users, setUsers] = useState<User[]>([]);
  const [templates, setTemplates] = useState<ShiftTemplate[]>([]);
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [availabilities, setAvailabilities] = useState<Availability[]>([]);
  const [swaps, setSwaps] = useState<ShiftSwap[]>([]);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [schedulePeriod, setSchedulePeriod] = useState<SchedulePeriod | null>(null);
  const [groups, setGroups] = useState<DoctorGroup[]>([]);
  const [rotationAssignments, setRotationAssignments] = useState<GroupRotationAssignment[]>([]);


  // UI state
  const [activeTab, setActiveTab] = useState<string>('calendar');
  const [isDataLoading, setIsDataLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [infoMessage, setInfoMessage] = useState('');

  // Sync state observer for user auth
  useEffect(() => {
    const unsubscribe = initAuth(
      async (firebaseUser) => {
        setIsAuthLoading(true);
        try {
          // Load profile or create a default one
          let profile = await fetchUserById(firebaseUser.uid);
          const userEmail = (firebaseUser.email || '').toLowerCase();
          const isDevAdmin = userEmail === 'ofbperth@gmail.com';

          if (!profile) {
            console.log('No user profile found. Creating a default entry in Firestore.');

            profile = {
              id: firebaseUser.uid,
              name: firebaseUser.displayName || 'Anonymous Doctor',
              email: firebaseUser.email || '',
              role: isDevAdmin ? 'admin' : 'user',
              isVirtual: false,
              createdAt: new Date().toISOString()
            };
            await saveUser(profile);
          } else if (isDevAdmin && profile.role !== 'admin') {
            // Always enforce admin for ofbperth@gmail.com
            profile.role = 'admin';
            await updateUserRole(profile.id, 'admin');
          }

          // Set current user FIRST so the app can render even if seeding fails
          setActiveTab('calendar');
          setCurrentUser(profile);

          // Seeding writes templates, groups, and config. It is admin-only;
          // self-promoted schedulers may only manage shifts in their own group.
          if (profile.role === 'admin') {
            await seedInitialData();
          }
          await loadAllData(profile);
        } catch (err: any) {
          console.error('Error handling auth state change:', err);
          setErrorMessage('Could not load user profile from Firestore.');
        } finally {
          setIsAuthLoading(false);
        }
      },
      () => {
        setCurrentUser(null);
        setIsAuthLoading(false);
      }
    );

    return () => unsubscribe();
  }, []);

  // Fetch all hospital entities
  const loadAllData = async (viewer?: User) => {
    setIsDataLoading(true);
    try {
      const [u, t, s, a, sw, h, sp, grps, rotAsgmts] = await Promise.all([
        fetchUsers(),
        fetchShiftTemplates(),
        fetchShifts(),
        fetchAvailabilities(),
        fetchShiftSwaps(),
        fetchHolidays(),
        fetchSchedulePeriod(),
        getDoctorGroups(),
        getRotationAssignments('current')
      ]);

      const effectiveViewer = viewer || currentUser;
      const scopedUsers = effectiveViewer?.role === 'admin'
        ? await syncUserHomeGroupScopes(u, rotAsgmts, 'current')
        : u;

      setUsers(scopedUsers);
      setTemplates(t);
      setShifts(s);
      setAvailabilities(a);
      setSwaps(sw);
      setHolidays(h);
      setSchedulePeriod(sp);
      setGroups(grps);
      setRotationAssignments(rotAsgmts);

      const refreshedCurrentUser = scopedUsers.find(user => user.id === effectiveViewer?.id);
      if (refreshedCurrentUser && (!currentUser || effectiveViewer?.id === currentUser.id)) {
        setCurrentUser(refreshedCurrentUser);
      }

      setErrorMessage('');
      if (viewer?.role === 'admin') {
        try {
          await purgeExpiredSnapshots(s);
        } catch (error) {
          console.error('Snapshot cleanup failed', error);
          setErrorMessage('Expired snapshot cleanup failed. It will retry at the next admin sign-in.');
        }
      }

    } catch (err: any) {
      console.error('Error loading Firestore collections:', err);
      if (err?.code === 'permission-denied' || err?.message?.includes('permission')) {
        setErrorMessage('Database access denied (Missing or insufficient permissions). Please check Firestore rules.');
      } else {
        setErrorMessage('Database connection slow. Attempting reconnection...');
      }
    } finally {
      setIsDataLoading(false);
    }
  };

  // Login handler
  const handleLogin = async () => {
    setIsAuthLoading(true);
    try {
      const result = await googleSignIn();
      if (result) {
        // onAuthStateChanged is the single owner of profile and directory
        // loading. Calling loadAllData here would race it and duplicate every
        // collection read on each successful sign-in.
      }
    } catch (err: any) {
      console.error('Login error details:', err);
      const msg = err?.code ? `[${err.code}] ${err.message}` : (err?.message || 'Sign-in cancelled or credentials refused by provider.');
      setErrorMessage(msg);
    } finally {
      setIsAuthLoading(false);
    }
  };

  // Logout handler
  const handleLogout = async () => {
    try {
      await googleLogout();
      setCurrentUser(null);
    } catch (err: any) {
      console.error(err);
    }
  };

  // Role Change handler
  const handleRoleChange = async (newRole: Role) => {
    if (!currentUser) return;
    // Guard: only admins may set role to 'admin'
    if (newRole === 'admin' && currentUser.role !== 'admin') return;
    // Guard: ofbperth@gmail.com must always remain admin
    if (currentUser.email?.toLowerCase() === 'ofbperth@gmail.com' && newRole !== 'admin') return;
    try {
      await updateUserRole(currentUser.id, newRole);
      setCurrentUser({ ...currentUser, role: newRole });
      setUsers(prev => prev.map(u => u.id === currentUser.id ? { ...u, role: newRole } : u));
      setErrorMessage('');
    } catch (err: any) {
      console.error('Error updating role:', err);
      setErrorMessage('Could not update user role.');
    }
  };

  // Render public Privacy and Terms pages directly if requested via URL, hash, or state
  if (publicPage === 'privacy') {
    return <PrivacyPolicyView onBack={handleBackFromPublicPage} />;
  }

  if (publicPage === 'terms') {
    return <TermsOfServiceView onBack={handleBackFromPublicPage} />;
  }

  if (isAuthLoading) {
    return (
      <div className="min-h-screen bg-transparent flex flex-col items-center justify-center font-sans text-white relative">
        <div className="mesh-bg" />
        <div className="glass border border-white/10 rounded-3xl p-8 flex flex-col items-center text-center shadow-2xl relative">
          <div className="mb-4 text-3xl"><Wordmark /></div>
          <div className="text-sm font-bold text-slate-100 font-display">Initializing DutyFlow Platform</div>
          <div className="text-[11px] text-slate-400 mt-1 font-mono">Synchronizing rosters & directories...</div>
        </div>
      </div>
    );
  }

  // If not logged in, show elegant medical themed sign-in
  if (!currentUser) {
    return (
      <LoginView
        onLogin={handleLogin}
        isLoading={isAuthLoading}
        errorMessage={errorMessage}
        onOpenPrivacy={handleOpenPrivacy}
        onOpenTerms={handleOpenTerms}
      />
    );
  }

  // Navigation tab configurations based on user permissions
  const renderDashboard = () => {
    if (activeTab === 'calendar') {
      return <PersonalCalendar key={currentUser.id} userId={currentUser.id}
        shifts={shifts} templates={templates} groups={groups} />;
    }
    if (activeTab === 'admin' && currentUser.role === 'admin') {
      return (
        <AdminDashboard
          currentUser={currentUser}
          users={users}
          templates={templates}
          holidays={holidays}
          schedulePeriod={schedulePeriod}
          groups={groups}
          rotationAssignments={rotationAssignments}
          onRefresh={loadAllData}
        />
      );
    }

    if (activeTab === 'schedule' && (currentUser.role === 'admin' || currentUser.role === 'scheduler')) {
      return (
        <SchedulerDashboard
          currentUser={currentUser}
          users={users}
          templates={templates}
          shifts={shifts}
          availabilities={availabilities}
          holidays={holidays}
          schedulePeriod={schedulePeriod}
          groups={groups}
          rotationAssignments={rotationAssignments}
          onRefresh={loadAllData}
        />
      );
    }

    if (activeTab === 'pooled') {
      return (
        <PooledShiftsDashboard
          currentUser={currentUser}
          users={users}
          templates={templates}
          shifts={shifts}
          availabilities={availabilities}
          holidays={holidays}
          onRefresh={loadAllData}
        />
      );
    }

    // Default or Fallback to User Portal
    return (
      <UserDashboard
        currentUser={currentUser}
        users={users}
        templates={templates}
        shifts={shifts}
        availabilities={availabilities}
        swaps={swaps}
        holidays={holidays}
        schedulePeriod={schedulePeriod}
        groups={groups}
        rotationAssignments={rotationAssignments}
        onRefresh={loadAllData}
        onRoleChange={handleRoleChange}
        activeTab={activeTab}
        onOpenPrivacy={handleOpenPrivacy}
        onOpenTerms={handleOpenTerms}
      />
    );
  };


  return (
    <div className="min-h-screen bg-transparent text-slate-200 flex flex-col font-sans pb-12 relative" id="app-root">
      <Navbar
        user={currentUser}
        onLogout={handleLogout}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        onOpenPrivacy={handleOpenPrivacy}
        onOpenTerms={handleOpenTerms}
      />

      {/* Main Content Area */}
      <main className="flex-1 max-w-screen-2xl mx-auto w-full min-w-0 px-3 sm:px-6 lg:px-8 mt-4">
        {/* Sync or system notifications */}
        {infoMessage && (
          <div className="mb-4 rounded-2xl bg-teal-500/10 border border-teal-500/30 p-4 text-xs text-teal-400 flex items-center gap-2 animate-fade-in" id="app-info-banner">
            <Sparkles className="h-4 w-4 shrink-0" />
            <span>{infoMessage}</span>
          </div>
        )}
        {errorMessage && (
          <div className="mb-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 p-4 text-xs text-rose-400 flex items-center gap-2 animate-fade-in" id="app-error-banner">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Global Loading overlay if fetching */}
        {isDataLoading && (
          <div className="mb-4 flex items-center justify-center gap-2 text-xs text-teal-400 font-mono" id="app-global-loader">
            <RefreshCw className="h-3 w-3 animate-spin" />
            <span>Refreshing active hospital rosters...</span>
          </div>
        )}

        {/* Render selected workspace */}
        <div id="active-workspace-panel">
          <Suspense fallback={null}>
            {renderDashboard()}
          </Suspense>
        </div>
      </main>
    </div>
  );
}
