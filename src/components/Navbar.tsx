/**
 * SAYOL AI – Primary Application Navigation Bar
 * Airy icy sky-blue & cloud-white glassmorphic header matching the reference UI.
 */

import React from 'react';
import {
  BookOpen,
  Languages,
  Mic,
  Users,
  Keyboard,
  Sun,
  Moon,
  Sparkles,
  ChevronDown,
  Bot,
  GraduationCap,
  Cpu,
} from 'lucide-react';
import { User } from '../types';

interface NavbarProps {
  activeTab: string;
  setActiveTab: (tab: string) => void;
  currentUser: User;
  onSwitchUser: (user: User) => void;
  allUsers: User[];
  isDarkMode: boolean;
  setIsDarkMode: (val: boolean) => void;
  onToggleKeyboard: () => void;
  isKeyboardOpen: boolean;
}

export const Navbar: React.FC<NavbarProps> = ({
  activeTab,
  setActiveTab,
  currentUser,
  onSwitchUser,
  allUsers,
  isDarkMode,
  setIsDarkMode,
  onToggleKeyboard,
  isKeyboardOpen,
}) => {
  const [userDropdownOpen, setUserDropdownOpen] = React.useState(false);

  const navItems = [
    { id: 'phase5', label: 'Home', icon: Sparkles },
    { id: 'dictionary', label: 'Dictionary', icon: BookOpen },
    { id: 'ai_assistant', label: 'Chat', icon: Bot },
    { id: 'translator', label: 'Translate', icon: Languages },
    { id: 'learning', label: 'Learn', icon: GraduationCap },
    { id: 'voice_studio', label: 'Studio', icon: Cpu },
    { id: 'audio_studio', label: 'Audio', icon: Mic },
    { id: 'contributor', label: 'Contribute', icon: Users },
  ];

  return (
    <>
    <header className="sticky top-0 z-40 h-[72px] glass-panel border-b border-white/80 dark:border-[#213652] px-4 lg:px-7 flex items-center justify-between gap-3 max-w-full">
      {/* Brand Logo & Wordmark */}
      <button
        onClick={() => setActiveTab('phase5')}
        className="flex items-center gap-2.5 text-left focus-visible:outline-2 focus-visible:outline-[#49B5FF] rounded-full pr-2 whitespace-nowrap shrink-0 group"
      >
        <div className="w-9 h-9 rounded-full bg-gradient-to-br from-[#64CBFF] to-[#32A0F2] text-white flex items-center justify-center shadow-[0_6px_16px_-4px_rgba(50,160,242,0.5)] group-hover:scale-105 transition-transform shrink-0">
          <Sparkles size={17} strokeWidth={2.2} />
        </div>
        <span className="font-extrabold text-[17px] tracking-tight text-[#142333] dark:text-[#F0F8FF]">
          SAYOL AI
        </span>
      </button>

      {/* Main Navigation Links — airy frosted capsule dock */}
      <nav className="hidden md:flex items-center gap-1 bg-white/60 dark:bg-[#132238]/75 p-1 rounded-full border border-[#D9ECF8]/80 dark:border-[#213652] overflow-x-auto min-w-0 shadow-[0_4px_16px_-8px_rgba(41,134,204,0.16)]">
        {navItems.map(item => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => setActiveTab(item.id)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-all whitespace-nowrap shrink-0 ${
                isActive
                  ? 'bg-gradient-to-r from-[#5EC8FF] to-[#3DA8F7] text-white shadow-[0_4px_12px_-3px_rgba(59,166,247,0.55)]'
                  : 'text-[#4D657C] dark:text-[#9CB7D1] hover:text-[#142333] dark:hover:text-[#F0F8FF] hover:bg-white/75 dark:hover:bg-[#1D314D]'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>

      {/* Right Utility Buttons — circular airy white buttons matching reference */}
      <div className="flex items-center gap-2 shrink-0">
        <button
          onClick={onToggleKeyboard}
          title="Toggle Meitei Mayek Keyboard"
          aria-label="Toggle Meitei Mayek Keyboard"
          className={`h-9 w-9 rounded-full border transition-all flex items-center justify-center shrink-0 shadow-xs ${
            isKeyboardOpen
              ? 'bg-gradient-to-br from-[#5EC8FF] to-[#3DA8F7] border-transparent text-white'
              : 'bg-white/90 dark:bg-[#142238] border-[#D9ECF8] dark:border-[#213652] text-[#4D657C] dark:text-[#A9C1D8] hover:text-[#142333] hover:bg-white'
          }`}
        >
          <Keyboard size={15} />
        </button>

        <button
          onClick={() => setIsDarkMode(!isDarkMode)}
          title={isDarkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          aria-label={isDarkMode ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          className="h-9 w-9 rounded-full bg-white/90 dark:bg-[#142238] border border-[#D9ECF8] dark:border-[#213652] text-[#4D657C] dark:text-[#A9C1D8] hover:text-[#142333] hover:bg-white dark:hover:bg-[#1C2E4A] transition-colors flex items-center justify-center shrink-0 shadow-xs"
        >
          {isDarkMode ? <Sun size={15} /> : <Moon size={15} />}
        </button>

        {/* Clean User Avatar Switcher (no admin role pill exposed) */}
        <div className="relative shrink-0">
          <button
            onClick={() => setUserDropdownOpen(!userDropdownOpen)}
            aria-label="Account profile menu"
            className="flex items-center gap-2 p-1 pr-2.5 rounded-full bg-white/90 dark:bg-[#142238] border border-[#D9ECF8] dark:border-[#213652] hover:border-[#7ED0FF] transition-all whitespace-nowrap shrink-0 shadow-xs"
          >
            <img
              src={currentUser.avatarUrl || ''}
              alt={currentUser.name}
              referrerPolicy="no-referrer"
              className="w-7 h-7 rounded-full object-cover border border-[#D9ECF8] dark:border-[#213652] bg-[#E3F4FF] shrink-0"
              onError={e => {
                (e.currentTarget as HTMLImageElement).style.display = 'none';
              }}
            />
            <span className="hidden lg:inline text-xs font-semibold text-[#142333] dark:text-[#F0F8FF] max-w-[120px] truncate">
              {currentUser.name}
            </span>
            <ChevronDown size={13} className="text-[#768EA4] shrink-0" />
          </button>

          {userDropdownOpen && (
            <div className="absolute right-0 mt-2 w-64 glass-panel rounded-[22px] p-2 shadow-[0_20px_50px_-14px_rgba(32,110,175,0.22)] border border-[#D9ECF8] dark:border-[#213652] z-50">
              <div className="px-3 py-2 text-[11px] font-semibold text-[#768EA4] border-b border-[#E8F4FC] dark:border-[#213652]">
                Switch profile
              </div>
              <div className="space-y-1 mt-1">
                {allUsers
                  .filter(u => u.role !== 'admin')
                  .map(user => (
                    <button
                      key={user.id}
                      onClick={() => {
                        onSwitchUser(user);
                        setUserDropdownOpen(false);
                      }}
                      className={`w-full text-left p-2 rounded-2xl flex items-center gap-2.5 transition-colors ${
                        currentUser.id === user.id
                          ? 'bg-[#E6F5FF] dark:bg-[#1D3554] text-[#142333] dark:text-[#F0F8FF]'
                          : 'hover:bg-[#F3FAFF] dark:hover:bg-[#1A2C44] text-[#4D657C] dark:text-[#A9C1D8]'
                      }`}
                    >
                      <img
                        src={user.avatarUrl}
                        alt={user.name}
                        referrerPolicy="no-referrer"
                        className="w-7 h-7 rounded-full object-cover shrink-0 bg-[#E3F4FF]"
                      />
                      <div className="flex-1 min-w-0">
                        <div className="text-xs font-semibold truncate">{user.name}</div>
                        <div className="text-[10px] text-[#768EA4] truncate">{user.email}</div>
                      </div>
                    </button>
                  ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </header>

    {/* Mobile Bottom Navigation Bar (only outside phase5 to prevent duplicate bottom bars) */}
    {activeTab !== 'phase5' && (
      <div className="fixed bottom-0 left-0 right-0 z-40 md:hidden bg-white/95 dark:bg-[#0F1B2E]/95 backdrop-blur-xl border-t border-[#D9ECF8] dark:border-[#213652] px-2 py-1.5 flex items-center gap-1 overflow-x-auto">
        {navItems.slice(0, 6).map(item => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => setActiveTab(item.id)}
              className={`px-3 py-1.5 min-w-[58px] shrink-0 flex flex-col items-center justify-center rounded-full transition-all ${
                isActive
                  ? 'bg-gradient-to-r from-[#5EC8FF] to-[#3DA8F7] text-white font-semibold shadow-xs'
                  : 'text-[#768EA4] hover:text-[#142333] dark:hover:text-white'
              }`}
            >
              <Icon size={16} />
              <span className="text-[10px] mt-0.5 whitespace-nowrap">{item.label}</span>
            </button>
          );
        })}
      </div>
    )}
    </>
  );
};
