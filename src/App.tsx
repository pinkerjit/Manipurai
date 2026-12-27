/**
 * SAYOL AI – Manipuri Language Intelligence Platform
 * Main Application Orchestrator
 */

import React, { useState, useEffect, useRef } from 'react';
import { MeiteiKeyboard } from './components/MeiteiKeyboard';
import { DictionaryView } from './components/DictionaryView';
import { TranslatorView } from './components/TranslatorView';
import { AudioRecorder } from './components/AudioRecorder';
import { SpeechStudioView } from './components/SpeechStudioView';
import { ContributorDashboard } from './components/ContributorDashboard';
import { AdminDashboard } from './components/AdminDashboard';
import { AiChatbotView } from './components/AiChatbotView';
import { WritingAssistantView } from './components/WritingAssistantView';
import { LanguageLearningView } from './components/LanguageLearningView';
import { DeveloperPortalView } from './components/DeveloperPortalView';
import { VoiceDatasetStudio } from './components/voice-studio/VoiceDatasetStudio';
import { Phase5Platform } from './components/phase5/Phase5Platform';
import { initialUsers } from './data/database';
import { User } from './types';
import {
  Sparkles,
  Heart,
  Globe2,
  BookOpen,
  Volume2,
  ShieldCheck,
  Github,
  ArrowLeft,
  Keyboard,
  Sun,
  Moon,
  Palette,
} from 'lucide-react';

export default function App() {
  const [activeTab, setActiveTab] = useState<string>(() => {
    const tabParam = new URLSearchParams(window.location.search).get('tab');
    return tabParam || 'phase5';
  });
  const [contributorSubTab, setContributorSubTab] = useState<string>('overview');
  const [currentUser, setCurrentUser] = useState<User>(initialUsers[0]);
  const [allUsers, setAllUsers] = useState<User[]>(initialUsers);
  const [isDarkMode, setIsDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('sayol_dark_mode') === 'true';
    } catch {
      return false;
    }
  });
  const [paletteTheme, setPaletteTheme] = useState<'green' | 'blue'>(() => {
    try {
      const saved = localStorage.getItem('sayol_palette_theme');
      return saved === 'blue' ? 'blue' : 'green';
    } catch {
      return 'green';
    }
  });
  const [isKeyboardOpen, setIsKeyboardOpen] = useState<boolean>(false);
  const [activeTranslatorSeedText, setActiveTranslatorSeedText] = useState<string>('');
  const [phase5Section, setPhase5Section] = useState<string>('home');
  const [phase5SectionKey, setPhase5SectionKey] = useState<number>(0);
  const lastFocusedInputRef = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const onFocusIn = (e: FocusEvent) => {
      const target = e.target;
      if (
        (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) &&
        !target.closest('[role="dialog"][aria-label="Meitei Mayek QWERTY Keyboard"]') &&
        target.type !== 'file' &&
        target.type !== 'checkbox' &&
        target.type !== 'radio' &&
        !target.readOnly &&
        !target.disabled
      ) {
        lastFocusedInputRef.current = target;
      }
    };
    document.addEventListener('focusin', onFocusIn);
    return () => document.removeEventListener('focusin', onFocusIn);
  }, []);

  // Handle dark mode & Soft Green / Sky Blue palette attributes on html root
  useEffect(() => {
    if (isDarkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
    try {
      localStorage.setItem('sayol_dark_mode', String(isDarkMode));
    } catch {
      // ignore storage quota errors
    }
  }, [isDarkMode]);

  useEffect(() => {
    document.documentElement.setAttribute('data-palette', paletteTheme);
    try {
      localStorage.setItem('sayol_palette_theme', paletteTheme);
    } catch {
      // ignore storage quota errors
    }
  }, [paletteTheme]);

  const togglePaletteTheme = () => setPaletteTheme(prev => (prev === 'green' ? 'blue' : 'green'));

  // Sync users list from server
  const refreshUsers = async () => {
    try {
      const res = await fetch('/api/auth/me');
      const data = await res.json();
      if (data.usersList) {
        setAllUsers(data.usersList);
      }
    } catch (e) {
      console.warn('Sync users note:', e);
    }
  };

  useEffect(() => {
    refreshUsers();
  }, []);

  const handleOpenSubmitWord = () => {
    setActiveTab('contributor');
    setContributorSubTab('submit_word');
  };

  const handleOpenTranslatorFromWord = (text: string) => {
    setActiveTranslatorSeedText(text);
    setActiveTab('translator');
  };

  const handleOpenModuleFromAdmin = (moduleId: string) => {
    const phase5Map: Record<string, string> = {
      dictionary: 'dictionary',
      ai_chat: 'chat',
      voice_assistant: 'voice',
      translate: 'translate',
      learning: 'learn',
      pronunciation: 'coach',
      vocabulary: 'vocabulary',
      history: 'history',
    };

    if (moduleId === 'contributions') {
      setContributorSubTab('overview');
      setActiveTab('contributor');
      window.scrollTo({ top: 0 });
      return;
    }

    if (moduleId === 'voice_studio') {
      setActiveTab('voice_studio');
      window.scrollTo({ top: 0 });
      return;
    }

    if (moduleId === 'standalone_dictionary') {
      setActiveTab('dictionary');
      window.scrollTo({ top: 0 });
      return;
    }

    const mappedSection = phase5Map[moduleId];
    if (mappedSection) {
      setPhase5Section(mappedSection);
      setPhase5SectionKey(k => k + 1);
      setActiveTab('phase5');
      window.scrollTo({ top: 0 });
      return;
    }

    setActiveTab('phase5');
    window.scrollTo({ top: 0 });
  };

  return (
    <div className="min-h-screen flex flex-col sayol-shell-bg transition-colors duration-200">
      {/* Floating Virtual Keyboard Drawer if opened */}
      {isKeyboardOpen && (
        <div className="fixed bottom-3 left-2 right-2 sm:left-auto sm:right-4 z-50 animate-slide-up sm:w-[660px] max-w-[calc(100vw-16px)]">
          <MeiteiKeyboard
            initialTarget={lastFocusedInputRef.current}
            onClose={() => setIsKeyboardOpen(false)}
          />
        </div>
      )}

      {/* Main View Area */}
      <main className="flex-1 pb-16">
        {activeTab !== 'phase5' && (
          <div className="max-w-[1440px] mx-auto px-4 pt-4 flex items-center justify-between gap-3">
            <button
              onClick={() => setActiveTab('phase5')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white/90 dark:bg-[#182018] border border-[var(--border)] text-xs font-semibold text-[var(--text-primary)] shadow-xs hover:bg-white transition-colors"
            >
              <ArrowLeft size={14} />
              <span>Back to Home</span>
            </button>
            <div className="flex items-center gap-2">
              <button
                onClick={togglePaletteTheme}
                title={`Switch to ${paletteTheme === 'green' ? 'Sky Blue' : 'Soft Green'} Theme`}
                aria-label={`Switch to ${paletteTheme === 'green' ? 'Sky Blue' : 'Soft Green'} Theme`}
                className="h-9 px-3 rounded-full bg-white/90 dark:bg-[#182018] border border-[var(--border)] text-xs font-semibold text-[var(--text-primary)] transition-colors flex items-center gap-1.5 shadow-xs"
              >
                <Palette size={14} style={{ color: 'var(--accent-solid)' }} />
                <span>{paletteTheme === 'green' ? 'Soft Green' : 'Sky Blue'}</span>
              </button>
              <button
                onClick={() => setIsKeyboardOpen(!isKeyboardOpen)}
                title="Toggle Meitei Mayek Keyboard"
                aria-label="Toggle Meitei Mayek Keyboard"
                className={`h-9 w-9 rounded-full border transition-all flex items-center justify-center shadow-xs ${
                  isKeyboardOpen
                    ? 'sayol-active-pill border-transparent'
                    : 'bg-white/90 dark:bg-[#182018] border-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Keyboard size={15} />
              </button>
              <button
                onClick={() => setIsDarkMode(!isDarkMode)}
                title={isDarkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                aria-label={isDarkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                className="h-9 w-9 rounded-full bg-white/90 dark:bg-[#182018] border border-[var(--border)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors flex items-center justify-center shadow-xs"
              >
                {isDarkMode ? <Sun size={15} /> : <Moon size={15} />}
              </button>
            </div>
          </div>
        )}

        {activeTab === 'phase5' && (
          <Phase5Platform
            fallbackUserName={currentUser.name}
            initialSection={phase5Section}
            sectionRequestKey={phase5SectionKey}
            onOpenVoiceStudio={() => setActiveTab('voice_studio')}
            onOpenContributions={() => setActiveTab('contributor')}
            onOpenAdminSuite={() => setActiveTab('admin')}
            isDarkMode={isDarkMode}
            onToggleDarkMode={() => setIsDarkMode(!isDarkMode)}
            paletteTheme={paletteTheme}
            onTogglePaletteTheme={togglePaletteTheme}
            isKeyboardOpen={isKeyboardOpen}
            onToggleKeyboard={() => setIsKeyboardOpen(!isKeyboardOpen)}
          />
        )}

        {activeTab === 'dictionary' && (
          <DictionaryView
            onOpenSubmitWord={handleOpenSubmitWord}
            onOpenTranslator={handleOpenTranslatorFromWord}
          />
        )}

        {activeTab === 'ai_assistant' && (
          <AiChatbotView
            onOpenWordInDictionary={word => {
              setActiveTranslatorSeedText(word);
              setActiveTab('dictionary');
            }}
            onOpenKeyboard={() => setIsKeyboardOpen(true)}
          />
        )}

        {activeTab === 'translator' && (
          <TranslatorView
            initialText={activeTranslatorSeedText}
            onOpenKeyboard={() => setIsKeyboardOpen(true)}
            onSubmitCorrection={correction => {
              setActiveTab('contributor');
              setContributorSubTab('my_submissions');
            }}
          />
        )}

        {activeTab === 'writing_suite' && (
          <WritingAssistantView onOpenKeyboard={() => setIsKeyboardOpen(true)} />
        )}

        {activeTab === 'learning' && (
          <LanguageLearningView
            onOpenDictionaryWord={() => setActiveTab('dictionary')}
            onOpenKeyboard={() => setIsKeyboardOpen(true)}
          />
        )}

        {activeTab === 'audio_studio' && (
          <div className="py-4">
            <AudioRecorder
              onSubmissionSuccess={() => {
                setActiveTab('contributor');
                setContributorSubTab('my_submissions');
              }}
            />
          </div>
        )}

        {activeTab === 'speech_engine' && (
          <SpeechStudioView onOpenKeyboard={() => setIsKeyboardOpen(true)} />
        )}

        {activeTab === 'contributor' && (
          <ContributorDashboard
            currentUser={currentUser}
            onOpenKeyboard={() => setIsKeyboardOpen(true)}
            defaultSubTab={contributorSubTab}
          />
        )}

        {activeTab === 'admin' && (
          <AdminDashboard
            currentUser={currentUser}
            onRefreshData={refreshUsers}
            onOpenDeveloperPortal={() => setActiveTab('api_portal')}
            onOpenModule={handleOpenModuleFromAdmin}
          />
        )}

        {activeTab === 'api_portal' && (
          <DeveloperPortalView onOpenAdmin={() => setActiveTab('admin')} />
        )}

        {activeTab === 'voice_studio' && (
          <VoiceDatasetStudio onOpenDeveloperPortal={() => setActiveTab('api_portal')} />
        )}
      </main>

      {/* Footer */}
      <footer className="border-t border-[var(--border)] bg-[var(--sidebar-bg)] backdrop-blur-md py-10 px-4">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-center justify-between gap-6 text-xs text-[var(--text-secondary)]">
          <div className="flex items-center space-x-3 text-center md:text-left">
            <div className="w-8 h-8 rounded-full sayol-active-pill font-meetei font-bold text-base flex items-center justify-center shadow-xs">
              ꯁ
            </div>
            <div>
              <div className="font-bold text-[var(--text-primary)]">
                SAYOL AI – Manipuri Language Intelligence Platform
              </div>
              <p className="text-[11px] text-[var(--text-muted)]">
                Open-source dictionary, acoustic voice collection, and neural AI training infrastructure.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-5 font-medium">
            <button onClick={() => setActiveTab('dictionary')} className="hover:text-[#1F7FD4] dark:hover:text-[#7ED0FF] transition-colors">
              Public Dictionary
            </button>
            <button onClick={() => setActiveTab('ai_assistant')} className="hover:text-[#1F7FD4] dark:hover:text-[#7ED0FF] transition-colors">
              AI Assistant
            </button>
            <button onClick={() => setActiveTab('translator')} className="hover:text-[#1F7FD4] dark:hover:text-[#7ED0FF] transition-colors">
              Translator & Mayek
            </button>
            <button onClick={() => setActiveTab('writing_suite')} className="hover:text-[#1F7FD4] dark:hover:text-[#7ED0FF] transition-colors">
              Writing Suite
            </button>
            <button onClick={() => setActiveTab('learning')} className="hover:text-[#1F7FD4] dark:hover:text-[#7ED0FF] transition-colors">
              Pathashala
            </button>
            <button onClick={() => setActiveTab('audio_studio')} className="hover:text-[#1F7FD4] dark:hover:text-[#7ED0FF] transition-colors">
              Audio Studio
            </button>
            <button onClick={() => setActiveTab('speech_engine')} className="hover:text-[#1F7FD4] dark:hover:text-[#7ED0FF] transition-colors">
              TTS & STT
            </button>
            <button onClick={() => setActiveTab('voice_studio')} className="hover:text-[#1F7FD4] dark:hover:text-[#7ED0FF] font-semibold transition-colors">
              Voice & Dataset Studio
            </button>
            <button onClick={() => setActiveTab('api_portal')} className="hover:text-[#1F7FD4] dark:hover:text-[#7ED0FF] transition-colors">
              API & Developer Docs
            </button>

          </div>

          <div className="text-center md:text-right text-[11px] text-[#768EA4] dark:text-[#7D98B2] shrink-0">
            <div>CC-BY-4.0 & Open Manipuri Research License</div>
            <div className="flex items-center justify-center md:justify-end gap-1 mt-0.5 whitespace-nowrap">
              <span>Made with</span>
              <Heart size={12} className="text-[#E55B67] fill-[#E55B67]" />
              <span>for Manipuri language preservation</span>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
