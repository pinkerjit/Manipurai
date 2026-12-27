/**
 * SAYOL AI – Phase 5 Manipuri AI Learning & Conversation Platform Shell
 * Combines IMG_6459 (soft sky-blue/white airy light mode) and IMG_6460 (deep violet dark mode)
 * with all 11 navigation sections, Firebase Google Sign-In, mobile bottom bar & slide drawer.
 */

import React, { useEffect, useState } from 'react';
import {
  Home,
  MessageSquare,
  AudioWaveform,
  Languages,
  BookOpen,
  GraduationCap,
  Mic,
  Bookmark,
  Users,
  History,
  Settings,
  ShieldCheck,
  Sparkles,
  LogIn,
  LogOut,
  Menu,
  X,
  Cpu,
  Keyboard,
  Sun,
  Moon,
  Palette,
} from 'lucide-react';
import { onAuthStateChanged, signOut, type User as FirebaseUser } from 'firebase/auth';
import { auth, signInWithGoogle } from '../../lib/firebase';
import { HomeDashboardTab } from './HomeDashboardTab';
import { AiChatTab } from './AiChatTab';
import { VoiceAssistantTab } from './VoiceAssistantTab';
import { TranslateTab } from './TranslateTab';
import { DictionaryTab } from './DictionaryTab';
import { LearnTab } from './LearnTab';
import { PronunciationCoachTab } from './PronunciationCoachTab';
import { VocabularyTab } from './VocabularyTab';
import { HistoryTab, SettingsTab } from './HistorySettingsTab';
import { FeedbackModal } from './FeedbackModal';
import { type FeedbackTarget } from './phase5Api';

interface Phase5PlatformProps {
  fallbackUserName: string;
  initialSection?: string;
  sectionRequestKey?: number;
  onOpenVoiceStudio: () => void;
  onOpenContributions: () => void;
  onOpenAdminSuite: () => void;
  isDarkMode?: boolean;
  onToggleDarkMode?: () => void;
  paletteTheme?: 'green' | 'blue';
  onTogglePaletteTheme?: () => void;
  isKeyboardOpen?: boolean;
  onToggleKeyboard?: () => void;
}

const NAV_ITEMS = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'chat', label: 'AI Chat', icon: MessageSquare },
  { id: 'voice', label: 'Voice Assistant', icon: AudioWaveform },
  { id: 'translate', label: 'Translate', icon: Languages },
  { id: 'dictionary', label: 'Dictionary', icon: BookOpen },
  { id: 'learn', label: 'Learn Manipuri', icon: GraduationCap },
  { id: 'coach', label: 'Pronunciation Coach', icon: Mic },
  { id: 'vocabulary', label: 'My Vocabulary', icon: Bookmark },
  { id: 'contributions', label: 'Community Contributions', icon: Users },
  { id: 'history', label: 'History', icon: History },
  { id: 'settings', label: 'Settings', icon: Settings },
];

const MOBILE_BOTTOM_TABS = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'chat', label: 'Chat', icon: Sparkles },
  { id: 'voice', label: 'Voice', icon: Mic },
  { id: 'translate', label: 'Translate', icon: Languages },
  { id: 'learn', label: 'Learn', icon: GraduationCap },
];

export const Phase5Platform: React.FC<Phase5PlatformProps> = ({
  fallbackUserName,
  initialSection,
  sectionRequestKey,
  onOpenVoiceStudio,
  onOpenContributions,
  onOpenAdminSuite,
  isDarkMode = false,
  onToggleDarkMode,
  paletteTheme = 'green',
  onTogglePaletteTheme,
  isKeyboardOpen = false,
  onToggleKeyboard,
}) => {
  const [section, setSection] = useState(initialSection || 'home');

  useEffect(() => {
    if (initialSection) {
      setSection(initialSection);
      setDrawerOpen(false);
      window.scrollTo({ top: 0 });
    }
  }, [initialSection, sectionRequestKey]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [fbUser, setFbUser] = useState<FirebaseUser | null>(null);
  const isAdminUser = fbUser?.email?.toLowerCase() === 'datamousham@gmail.com';
  const [pendingPrompt, setPendingPrompt] = useState('');
  const [pendingConvId, setPendingConvId] = useState<number | null>(null);
  const [feedbackTarget, setFeedbackTarget] = useState<FeedbackTarget | null>(null);
  const [toast, setToast] = useState<{ msg: string; isError?: boolean } | null>(null);

  useEffect(() => {
    if (!auth) return;
    return onAuthStateChanged(auth, u => {
      setFbUser(u);
    });
  }, []);

  const notify = (msg: string, isError = false) => {
    setToast({ msg, isError });
    window.setTimeout(() => setToast(null), 3600);
  };

  const handleSignIn = async () => {
    try {
      await signInWithGoogle();
      notify('Signed in with Google.');
    } catch {
      notify('Google Sign-In was cancelled or unavailable.', true);
    }
  };

  const handleSignOut = async () => {
    if (!auth) return;
    await signOut(auth);
    notify('Signed out.');
  };

  const selectSection = (id: string) => {
    if (id === 'contributions') {
      onOpenContributions();
      return;
    }
    setSection(id);
    setDrawerOpen(false);
    window.scrollTo({ top: 0 });
  };

  const userName = fbUser?.displayName || fallbackUserName || 'Friend';

  return (
    <div className="min-h-screen sayol-shell-bg transition-colors">
      {/* Toast Notification */}
      {toast && (
        <div
          className={`fixed bottom-20 lg:bottom-6 right-5 z-50 px-4 py-3 rounded-2xl text-xs font-semibold shadow-xl border backdrop-blur-md ${
            toast.isError
              ? 'bg-red-500/95 text-white border-red-400'
              : 'bg-[#142333]/95 dark:bg-[#2F9EF2]/95 text-white border-[#273B52] dark:border-[#7ED0FF]'
          }`}
        >
          {toast.msg}
        </div>
      )}

      {/* Feedback Modal */}
      <FeedbackModal
        target={feedbackTarget}
        onClose={() => setFeedbackTarget(null)}
        onSubmitted={m => notify(m)}
        onError={m => notify(m, true)}
      />

      {/* Mobile Slide-Over Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-[#0B1829]/40 backdrop-blur-xs" onClick={() => setDrawerOpen(false)} />
          <aside className="relative w-72 max-w-[85vw] sayol-sidebar backdrop-blur-xl h-full p-4 flex flex-col justify-between shadow-2xl overflow-y-auto border-r">
            <div>
              <div className="flex items-center justify-between mb-5 px-2">
                <span className="text-base font-extrabold text-[var(--text-primary)] flex items-center gap-2">
                  <span className="w-7 h-7 rounded-full sayol-active-pill inline-flex items-center justify-center">
                    <Sparkles size={14} />
                  </span>
                  SAYOL AI
                </span>
                <button onClick={() => setDrawerOpen(false)} className="p-1.5 rounded-full sayol-hover-item">
                  <X size={18} />
                </button>
              </div>
              <nav className="space-y-1">
                {NAV_ITEMS.map(item => {
                  const Icon = item.icon;
                  const active = section === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => selectSection(item.id)}
                      className={`w-full px-3.5 py-2.5 rounded-full text-xs font-semibold flex items-center gap-2.5 transition-colors ${
                        active
                          ? 'sayol-active-pill'
                          : 'text-[var(--text-secondary)] sayol-hover-item'
                      }`}
                    >
                      <Icon size={16} />
                      {item.label}
                    </button>
                  );
                })}

                <button
                  onClick={() => {
                    setDrawerOpen(false);
                    onOpenVoiceStudio();
                  }}
                  className="w-full px-3.5 py-2.5 rounded-full text-xs font-semibold flex items-center gap-2.5 text-[var(--text-secondary)] sayol-hover-item"
                >
                  <Cpu size={16} /> Voice & Dataset Studio
                </button>

                <button
                  onClick={() => {
                    setDrawerOpen(false);
                    onOpenAdminSuite();
                  }}
                  className="w-full px-3.5 py-2.5 rounded-full text-xs font-semibold flex items-center gap-2.5 text-[var(--text-secondary)] sayol-hover-item"
                >
                  <ShieldCheck size={16} style={{ color: 'var(--accent-solid)' }} /> Admin Panel
                </button>

                {onTogglePaletteTheme && (
                  <button
                    onClick={onTogglePaletteTheme}
                    className="w-full px-3.5 py-2.5 rounded-full text-xs font-semibold flex items-center gap-2.5 text-[var(--text-secondary)] sayol-hover-item"
                  >
                    <Palette size={16} style={{ color: 'var(--accent-solid)' }} /> Theme: {paletteTheme === 'green' ? 'Soft Green' : 'Sky Blue'}
                  </button>
                )}

                {onToggleKeyboard && (
                  <button
                    onClick={() => {
                      setDrawerOpen(false);
                      onToggleKeyboard();
                    }}
                    className="w-full px-3.5 py-2.5 rounded-full text-xs font-semibold flex items-center gap-2.5 text-[var(--text-secondary)] sayol-hover-item"
                  >
                    <Keyboard size={16} /> Meitei Mayek Keyboard
                  </button>
                )}
              </nav>
            </div>
            <div className="pt-4 border-t border-[var(--border)] space-y-2">
              {fbUser ? (
                <button onClick={handleSignOut} className="w-full py-2.5 rounded-full border border-[var(--border)] text-xs font-semibold flex items-center justify-center gap-1.5">
                  <LogOut size={14} /> Sign out
                </button>
              ) : (
                <button onClick={handleSignIn} className="w-full py-2.5 rounded-full sayol-active-pill text-xs font-semibold flex items-center justify-center gap-1.5 shadow-sm">
                  <LogIn size={14} /> Sign in with Google
                </button>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* Main Responsive Grid */}
      <div className="max-w-[1440px] mx-auto px-3 sm:px-6 py-4 lg:py-6 grid grid-cols-1 lg:grid-cols-[248px_1fr] gap-6">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:flex flex-col justify-between rounded-[28px] sayol-sidebar backdrop-blur-xl border p-4 h-[calc(100vh-48px)] sticky top-6 shadow-[0_14px_40px_-18px_rgba(31,42,31,0.12)]">
          <div className="space-y-4 overflow-y-auto pr-1">
            <div className="px-2 pt-1">
              <div className="text-sm font-extrabold text-[var(--text-primary)] flex items-center gap-2">
                <span className="w-7 h-7 rounded-full sayol-active-pill inline-flex items-center justify-center shadow-xs">
                  <Sparkles size={14} />
                </span>
                SAYOL AI
              </div>
              <p className="text-[11px] text-[var(--text-muted)] mt-1 pl-9">Manipuri Assistant</p>
            </div>

            <nav className="space-y-1">
              {NAV_ITEMS.map(item => {
                const Icon = item.icon;
                const active = section === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => selectSection(item.id)}
                    className={`w-full px-3.5 py-2.5 rounded-full text-xs font-semibold flex items-center gap-2.5 transition-all ${
                      active
                        ? 'sayol-active-pill'
                        : 'text-[var(--text-secondary)] sayol-hover-item'
                    }`}
                  >
                    <Icon size={15} />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </nav>

            <div className="pt-3 border-t border-[var(--border)] space-y-1">
              <button
                onClick={onOpenVoiceStudio}
                className="w-full px-3.5 py-2 rounded-full text-xs font-semibold flex items-center gap-2.5 text-[var(--text-secondary)] sayol-hover-item"
              >
                <Cpu size={14} style={{ color: 'var(--accent-solid)' }} /> Voice & Dataset Studio
              </button>
              <button
                onClick={onOpenAdminSuite}
                data-testid="sidebar-admin-shortcut"
                className="w-full px-3.5 py-2 rounded-full text-xs font-semibold flex items-center justify-between gap-2 text-[var(--text-secondary)] sayol-hover-item"
              >
                <span className="flex items-center gap-2.5">
                  <ShieldCheck size={14} style={{ color: 'var(--accent-solid)' }} /> Admin Panel
                </span>
                <span className="text-[10px] px-1.5 py-0.5 rounded-full sayol-accent-badge font-bold">
                  {isAdminUser ? 'Admin' : 'Console'}
                </span>
              </button>
            </div>
          </div>

          <div className="pt-3 border-t border-[var(--border)] space-y-2">
            {(onToggleKeyboard || onToggleDarkMode || onTogglePaletteTheme) && (
              <div className="space-y-1.5">
                {onTogglePaletteTheme && (
                  <button
                    onClick={onTogglePaletteTheme}
                    data-testid="palette-theme-toggle"
                    title={`Switch to ${paletteTheme === 'green' ? 'Sky Blue' : 'Soft Green'} Theme`}
                    className="w-full py-2 px-3 rounded-full bg-white/80 dark:bg-[#1D261D]/80 border border-[var(--border)] text-[11px] font-semibold text-[var(--text-primary)] sayol-hover-item flex items-center justify-between gap-1.5 transition-colors"
                  >
                    <span className="flex items-center gap-1.5">
                      <Palette size={13} style={{ color: 'var(--accent-solid)' }} />
                      <span>Theme: {paletteTheme === 'green' ? 'Soft Green' : 'Sky Blue'}</span>
                    </span>
                    <span
                      className="w-3.5 h-3.5 rounded-full border border-white/80 shadow-xs"
                      style={{ background: paletteTheme === 'green' ? '#A6CFA3' : '#49B5FF' }}
                    />
                  </button>
                )}
                <div className="flex items-center gap-2">
                  {onToggleKeyboard && (
                    <button
                      onClick={onToggleKeyboard}
                      title="Toggle Meitei Mayek Keyboard"
                      className={`flex-1 py-2 px-2.5 rounded-full border text-[11px] font-semibold flex items-center justify-center gap-1.5 transition-all ${
                        isKeyboardOpen
                          ? 'sayol-active-pill border-transparent'
                          : 'bg-white/80 dark:bg-[#1D261D]/80 border-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <Keyboard size={13} />
                      <span>Mayek</span>
                    </button>
                  )}
                  {onToggleDarkMode && (
                    <button
                      onClick={onToggleDarkMode}
                      title={isDarkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                      className="flex-1 py-2 px-2.5 rounded-full bg-white/80 dark:bg-[#1D261D]/80 border border-[var(--border)] text-[11px] font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center justify-center gap-1.5 transition-colors"
                    >
                      {isDarkMode ? <Sun size={13} /> : <Moon size={13} />}
                      <span>{isDarkMode ? 'Light' : 'Dark'}</span>
                    </button>
                  )}
                </div>
              </div>
            )}
            {fbUser ? (
              <div className="flex items-center justify-between gap-2 px-2">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[var(--text-primary)] truncate">{fbUser.displayName || 'User'}</div>
                  <div className="text-[10px] text-[var(--text-muted)] truncate">{fbUser.email}</div>
                </div>
                <button
                  onClick={handleSignOut}
                  title="Sign out"
                  className="p-1.5 rounded-full text-[var(--text-muted)] hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20"
                >
                  <LogOut size={14} />
                </button>
              </div>
            ) : (
              <button
                onClick={handleSignIn}
                className="w-full py-2.5 px-3 rounded-full sayol-active-pill text-xs font-semibold flex items-center justify-center gap-1.5 shadow-sm hover:opacity-95 transition-opacity"
              >
                <LogIn size={14} /> Sign in with Google
              </button>
            )}
          </div>
        </aside>

        {/* Main Content Column */}
        <div className="min-w-0 pb-20 lg:pb-6">
          {/* Mobile Compact Header Trigger */}
          <div className="flex items-center justify-between lg:hidden mb-3">
            <button
              onClick={() => setDrawerOpen(true)}
              aria-label="Open menu"
              className="p-2.5 rounded-full bg-white/90 dark:bg-[#182018] border border-[var(--border)] shadow-xs text-[var(--text-primary)]"
            >
              <Menu size={18} />
            </button>
            <span className="text-sm font-extrabold tracking-tight text-[var(--text-primary)]">
              {section === 'home' ? 'SAYOL AI' : NAV_ITEMS.find(n => n.id === section)?.label || 'SAYOL AI'}
            </span>
            <div className="flex items-center gap-1.5">
              {onTogglePaletteTheme && (
                <button
                  onClick={onTogglePaletteTheme}
                  aria-label="Switch color theme"
                  className="p-2 rounded-full bg-white/90 dark:bg-[#182018] border border-[var(--border)] shadow-xs text-[var(--text-secondary)]"
                >
                  <Palette size={15} style={{ color: 'var(--accent-solid)' }} />
                </button>
              )}
              {onToggleDarkMode && (
                <button
                  onClick={onToggleDarkMode}
                  aria-label="Toggle dark mode"
                  className="p-2 rounded-full bg-white/90 dark:bg-[#182018] border border-[var(--border)] shadow-xs text-[var(--text-secondary)]"
                >
                  {isDarkMode ? <Sun size={15} /> : <Moon size={15} />}
                </button>
              )}
              <button
                onClick={onOpenAdminSuite}
                aria-label="Admin Panel"
                className="p-2 rounded-full bg-white/90 dark:bg-[#182018] border border-[var(--border)] shadow-xs text-[var(--text-secondary)]"
              >
                <ShieldCheck size={15} style={{ color: 'var(--accent-solid)' }} />
              </button>
            </div>
          </div>

          {section === 'home' && (
            <HomeDashboardTab
              userName={userName}
              onNavigate={selectSection}
              onStartChatWithPrompt={p => {
                setPendingPrompt(p);
                setPendingConvId(null);
                setSection('chat');
              }}
              onOpenConversation={id => {
                setPendingConvId(id);
                setSection('chat');
              }}
              onNotify={notify}
            />
          )}

          {section === 'chat' && (
            <AiChatTab
              userName={userName}
              initialPrompt={pendingPrompt}
              initialConversationId={pendingConvId}
              onPromptConsumed={() => setPendingPrompt('')}
              onOpenVoice={() => setSection('voice')}
              onOpenFeedback={setFeedbackTarget}
              onNotify={notify}
            />
          )}

          {section === 'voice' && <VoiceAssistantTab onNotify={notify} />}

          {section === 'translate' && (
            <TranslateTab onOpenFeedback={setFeedbackTarget} onNotify={notify} />
          )}

          {section === 'dictionary' && (
            <DictionaryTab onOpenFeedback={setFeedbackTarget} onNotify={notify} />
          )}

          {section === 'learn' && <LearnTab onNotify={notify} />}

          {section === 'coach' && <PronunciationCoachTab onNotify={notify} />}

          {section === 'vocabulary' && <VocabularyTab onNotify={notify} />}

          {section === 'history' && (
            <HistoryTab
              onNotify={notify}
              onOpenConversation={id => {
                setPendingConvId(id);
                setSection('chat');
              }}
            />
          )}

          {section === 'settings' && (
            <SettingsTab
              onNotify={notify}
              onSignIn={handleSignIn}
              isAuthenticated={Boolean(fbUser)}
            />
          )}
        </div>
      </div>

      {/* Mobile Bottom Tab Bar matching reference pill dock */}
      <nav className="fixed bottom-0 left-0 right-0 z-40 lg:hidden sayol-sidebar backdrop-blur-xl border-t px-2 py-2 flex items-center justify-around">
        {MOBILE_BOTTOM_TABS.map(tab => {
          const Icon = tab.icon;
          const active = section === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setSection(tab.id)}
              className={`px-3.5 py-1.5 rounded-full text-[11px] font-semibold flex items-center gap-1.5 transition-all ${
                active
                  ? 'sayol-active-pill'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              <Icon size={16} />
              {active && <span>{tab.label}</span>}
            </button>
          );
        })}
      </nav>
    </div>
  );
};
