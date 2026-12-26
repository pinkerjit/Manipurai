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
} from 'lucide-react';

export default function App() {
  const [activeTab, setActiveTab] = useState<string>(() => {
    const tabParam = new URLSearchParams(window.location.search).get('tab');
    return tabParam || 'phase5';
  });
  const [contributorSubTab, setContributorSubTab] = useState<string>('overview');
  const [currentUser, setCurrentUser] = useState<User>(initialUsers[0]);
  const [allUsers, setAllUsers] = useState<User[]>(initialUsers);
  const [isDarkMode, setIsDarkMode] = useState<boolean>(false);
  const [isKeyboardOpen, setIsKeyboardOpen] = useState<boolean>(false);
  const [activeTranslatorSeedText, setActiveTranslatorSeedText] = useState<string>('');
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

  // Handle dark mode class toggle on body/html
  useEffect(() => {
    if (isDarkMode) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [isDarkMode]);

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

  return (
    <div className="min-h-screen flex flex-col bg-gradient-to-b from-[#D3F0FF] via-[#EFF9FF] to-[#FFFFFF] dark:from-[#0A1320] dark:via-[#0E1A2D] dark:to-[#0B1422] text-[#142333] dark:text-[#F0F8FF] transition-colors duration-200">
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
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-white/90 dark:bg-[#142238] border border-[#D9ECF8] dark:border-[#213652] text-xs font-semibold text-[#142333] dark:text-[#F0F8FF] shadow-xs hover:bg-white dark:hover:bg-[#1C304A] transition-colors"
            >
              <ArrowLeft size={14} />
              <span>Back to Home</span>
            </button>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setIsKeyboardOpen(!isKeyboardOpen)}
                title="Toggle Meitei Mayek Keyboard"
                aria-label="Toggle Meitei Mayek Keyboard"
                className={`h-9 w-9 rounded-full border transition-all flex items-center justify-center shadow-xs ${
                  isKeyboardOpen
                    ? 'bg-gradient-to-br from-[#5EC8FF] to-[#3DA8F7] border-transparent text-white'
                    : 'bg-white/90 dark:bg-[#142238] border-[#D9ECF8] dark:border-[#213652] text-[#4D657C] dark:text-[#A9C1D8] hover:text-[#142333]'
                }`}
              >
                <Keyboard size={15} />
              </button>
              <button
                onClick={() => setIsDarkMode(!isDarkMode)}
                title={isDarkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                aria-label={isDarkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                className="h-9 w-9 rounded-full bg-white/90 dark:bg-[#142238] border border-[#D9ECF8] dark:border-[#213652] text-[#4D657C] dark:text-[#A9C1D8] hover:text-[#142333] transition-colors flex items-center justify-center shadow-xs"
              >
                {isDarkMode ? <Sun size={15} /> : <Moon size={15} />}
              </button>
            </div>
          </div>
        )}

        {activeTab === 'phase5' && (
          <Phase5Platform
            fallbackUserName={currentUser.name}
            onOpenVoiceStudio={() => setActiveTab('voice_studio')}
            onOpenContributions={() => setActiveTab('contributor')}
            onOpenAdminSuite={() => setActiveTab('admin')}
            isDarkMode={isDarkMode}
            onToggleDarkMode={() => setIsDarkMode(!isDarkMode)}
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
      <footer className="border-t border-[#D9ECF8] dark:border-[#213652] bg-white/75 dark:bg-[#0F1B2E]/85 backdrop-blur-md py-10 px-4">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-center justify-between gap-6 text-xs text-[#4D657C] dark:text-[#8FB0CE]">
          <div className="flex items-center space-x-3 text-center md:text-left">
            <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#64CBFF] to-[#32A0F2] text-white font-meetei font-bold text-base flex items-center justify-center shadow-xs">
              ꯁ
            </div>
            <div>
              <div className="font-bold text-[#142333] dark:text-[#F0F8FF]">
                SAYOL AI – Manipuri Language Intelligence Platform
              </div>
              <p className="text-[11px] text-[#768EA4] dark:text-[#7D98B2]">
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
