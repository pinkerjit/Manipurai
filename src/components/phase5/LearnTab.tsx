/**
 * SAYOL AI – Learn Manipuri (Phase 5 LMS)
 * Verified-dictionary-linked courses across levels & skills with interactive
 * flashcards, quizzes, fill-blank, sentence-build, XP, streaks, badges & certificates.
 */

import React, { useEffect, useState } from 'react';
import {
  GraduationCap,
  Award,
  Flame,
  CheckCircle2,
  ArrowLeft,
  Volume2,
  Loader2,
  Sparkles,
} from 'lucide-react';
import { p5Fetch, playPreviewTts } from './phase5Api';

interface LessonSummary {
  id: number;
  slug: string;
  title: string;
  lessonType: string;
  summary: string;
  xpReward: number;
  progress: { status: string; masteryPercent: number; xpEarned: number };
}

interface CourseItem {
  id: number;
  slug: string;
  title: string;
  category: string;
  level: string;
  description: string;
  badgeName: string;
  estimatedMinutes: number;
  lessons: LessonSummary[];
}

interface ExerciseItem {
  id: number;
  exerciseType: string;
  prompt: string;
  promptSubtext: string;
  optionsJson: string[];
  correctAnswer: string;
  explanation: string;
  dictionaryEntryCode?: string | null;
}

interface LearningStats {
  totalXp: number;
  completedLessons: number;
  inProgressLessons: number;
  totalAttempts: number;
  accuracyPercent: number;
  streakDays: number;
  badges: string[];
  certificateEligible: boolean;
}

interface LearnTabProps {
  onNotify: (msg: string, isError?: boolean) => void;
}

const CATEGORIES = [
  'All',
  'Beginner',
  'Intermediate',
  'Advanced',
  'Vocabulary',
  'Daily conversation',
  'Grammar',
  'Reading',
  'Listening',
];

export const LearnTab: React.FC<LearnTabProps> = ({ onNotify }) => {
  const [courses, setCourses] = useState<CourseItem[]>([]);
  const [stats, setStats] = useState<LearningStats | null>(null);
  const [category, setCategory] = useState('All');
  const [loading, setLoading] = useState(true);

  const [activeLesson, setActiveLesson] = useState<{
    lesson: { id: number; title: string; contentMarkdown: string; xpReward: number; dictionaryEntryCodes: string[] };
    exercises: ExerciseItem[];
    progress: { status: string; masteryPercent: number; xpEarned: number };
  } | null>(null);
  const [flippedCard, setFlippedCard] = useState<Record<number, boolean>>({});
  const [answers, setAnswers] = useState<Record<number, string>>({});
  const [feedback, setFeedback] = useState<Record<number, { ok: boolean; text: string }>>({});
  const [showCert, setShowCert] = useState(false);

  const loadCatalog = async () => {
    setLoading(true);
    try {
      const res = await p5Fetch('/api/phase5/learning/catalog');
      const data = await res.json();
      if (res.ok) {
        setCourses(data.courses || []);
        setStats(data.stats || null);
      }
    } catch {
      onNotify('Failed to load learning catalog.', true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCatalog();
  }, []);

  const openLesson = async (slug: string) => {
    try {
      const res = await p5Fetch(`/api/phase5/learning/lessons/${slug}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not load lesson.');
      setActiveLesson(data);
      setAnswers({});
      setFeedback({});
      setFlippedCard({});
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Lesson load failed.', true);
    }
  };

  const submitAnswer = async (ex: ExerciseItem, userAnswer: string) => {
    if (!activeLesson) return;
    try {
      const res = await p5Fetch('/api/phase5/learning/attempt', {
        method: 'POST',
        body: JSON.stringify({
          lessonId: activeLesson.lesson.id,
          exerciseId: ex.id,
          userAnswer,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not submit answer.');
      setFeedback(prev => ({
        ...prev,
        [ex.id]: {
          ok: Boolean(data.isCorrect),
          text: data.isCorrect ? `Correct! ${data.explanation}` : `Expected "${data.correctAnswer}". ${data.explanation}`,
        },
      }));
      setActiveLesson(prev => (prev ? { ...prev, progress: data.lessonProgress } : prev));
      loadCatalog();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Submission failed.', true);
    }
  };

  const filtered = category === 'All'
    ? courses
    : courses.filter(c => c.category.toLowerCase() === category.toLowerCase() || c.level.toLowerCase() === category.toLowerCase());

  if (activeLesson) {
    return (
      <div className="space-y-5">
        <div className="flex items-center justify-between">
          <button
            onClick={() => setActiveLesson(null)}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 dark:text-[#7ED0FF] hover:underline"
          >
            <ArrowLeft size={14} /> Back to courses
          </button>
          <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
            Mastery: {activeLesson.progress.masteryPercent}% · {activeLesson.progress.xpEarned}/{activeLesson.lesson.xpReward} XP
          </span>
        </div>

        <div className="rounded-3xl bg-white dark:bg-[#142238] border border-[#D9ECF8] dark:border-[#D9ECF8] dark:border-[#213652] p-6 space-y-3">
          <h1 className="text-xl font-bold text-slate-900 dark:text-white">{activeLesson.lesson.title}</h1>
          <div className="text-sm text-slate-700 dark:text-slate-200 whitespace-pre-wrap leading-relaxed">
            {activeLesson.lesson.contentMarkdown.replace(/\*\*/g, '')}
          </div>
          {activeLesson.lesson.dictionaryEntryCodes.length > 0 && (
            <div className="text-[11px] text-blue-600 dark:text-[#7ED0FF] font-medium">
              Verified dictionary links: {activeLesson.lesson.dictionaryEntryCodes.join(', ')}
            </div>
          )}
        </div>

        <div className="space-y-4">
          {activeLesson.exercises.map((ex, idx) => (
            <div key={ex.id} className="rounded-3xl bg-white dark:bg-[#142238] border border-[#D9ECF8] dark:border-[#D9ECF8] dark:border-[#213652] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wide text-[#2B93E8] dark:text-[#7ED0FF]">
                  Exercise {idx + 1} · {ex.exerciseType.replace('_', ' ')}
                </span>
                <button
                  onClick={() => playPreviewTts(ex.prompt).catch(() => {})}
                  className="p-1.5 rounded-lg hover:bg-sky-50 dark:hover:bg-[#1A314F] text-blue-600 dark:text-[#7ED0FF]"
                  title="Listen"
                >
                  <Volume2 size={14} />
                </button>
              </div>

              {ex.exerciseType === 'flashcard' ? (
                <div className="space-y-3">
                  <button
                    onClick={() => setFlippedCard(prev => ({ ...prev, [ex.id]: !prev[ex.id] }))}
                    className="w-full rounded-2xl bg-gradient-to-br from-sky-50 to-purple-50 dark:from-purple-950/50 dark:to-indigo-950/50 border border-[#CBE6F8]/70 dark:border-purple-700/40 p-8 text-center transition-all"
                  >
                    <div className="text-xl font-bold text-slate-900 dark:text-white">
                      {flippedCard[ex.id] ? ex.correctAnswer : ex.prompt}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-[#A7DFFF] mt-2">
                      {flippedCard[ex.id] ? ex.explanation : ex.promptSubtext || 'Tap to reveal meaning'}
                    </div>
                  </button>
                  <button
                    onClick={() => submitAnswer(ex, 'reviewed')}
                    className="px-4 py-2 rounded-xl bg-blue-600 dark:bg-[#32A0F2] text-white text-xs font-semibold"
                  >
                    Mark card reviewed
                  </button>
                </div>
              ) : ex.optionsJson && ex.optionsJson.length > 0 ? (
                <div className="space-y-2.5">
                  <div className="text-sm font-semibold text-slate-900 dark:text-white">{ex.prompt}</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">{ex.promptSubtext}</div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                    {ex.optionsJson.map(opt => (
                      <button
                        key={opt}
                        onClick={() => submitAnswer(ex, opt)}
                        className="text-left px-4 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-blue-400 dark:hover:border-purple-400 hover:bg-sky-50/50 dark:hover:bg-[#1A314F] text-xs font-medium text-slate-800 dark:text-slate-100"
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="text-sm font-semibold text-slate-900 dark:text-white">{ex.prompt}</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">{ex.promptSubtext}</div>
                  <div className="flex gap-2">
                    <input
                      value={answers[ex.id] || ''}
                      onChange={e => setAnswers(prev => ({ ...prev, [ex.id]: e.target.value }))}
                      placeholder="Type your Manipuri answer..."
                      className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                    />
                    <button
                      onClick={() => submitAnswer(ex, answers[ex.id] || '')}
                      className="px-4 py-2 rounded-xl bg-gradient-to-r from-sky-500 to-[#32A0F2] text-white text-xs font-semibold"
                    >
                      Check
                    </button>
                  </div>
                </div>
              )}

              {feedback[ex.id] && (
                <div
                  className={`rounded-xl px-3.5 py-2.5 text-xs ${
                    feedback[ex.id].ok
                      ? 'bg-sky-50 dark:bg-sky-950/40 text-blue-800 dark:text-sky-200 border border-[#CBE6F8] dark:border-sky-800/40'
                      : 'bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-200 border border-amber-200 dark:border-amber-800/40'
                  }`}
                >
                  {feedback[ex.id].text}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">Learn Manipuri</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Structured courses built directly on verified dictionary entries.
          </p>
        </div>
        {stats?.certificateEligible && (
          <button
            onClick={() => setShowCert(true)}
            className="px-4 py-2 rounded-full bg-gradient-to-r from-[#49B5FF] to-blue-600 text-white text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Award size={14} /> View Certificate
          </button>
        )}
      </div>

      {/* Stats Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl bg-white dark:bg-[#142238] border border-[#D9ECF8] dark:border-[#D9ECF8] dark:border-[#213652] p-4">
          <div className="text-[11px] text-slate-500">Total XP</div>
          <div className="text-xl font-bold text-slate-900 dark:text-white mt-0.5">{stats?.totalXp ?? 0}</div>
        </div>
        <div className="rounded-2xl bg-white dark:bg-[#142238] border border-[#D9ECF8] dark:border-[#D9ECF8] dark:border-[#213652] p-4">
          <div className="text-[11px] text-slate-500 flex items-center gap-1">
            <Flame size={12} className="text-[#3DA8F7]" /> Streak
          </div>
          <div className="text-xl font-bold text-slate-900 dark:text-white mt-0.5">{stats?.streakDays ?? 0} day(s)</div>
        </div>
        <div className="rounded-2xl bg-white dark:bg-[#142238] border border-[#D9ECF8] dark:border-[#D9ECF8] dark:border-[#213652] p-4">
          <div className="text-[11px] text-slate-500">Completed lessons</div>
          <div className="text-xl font-bold text-slate-900 dark:text-white mt-0.5">{stats?.completedLessons ?? 0}</div>
        </div>
        <div className="rounded-2xl bg-white dark:bg-[#142238] border border-[#D9ECF8] dark:border-[#D9ECF8] dark:border-[#213652] p-4">
          <div className="text-[11px] text-slate-500">Quiz accuracy</div>
          <div className="text-xl font-bold text-slate-900 dark:text-white mt-0.5">{stats?.accuracyPercent ?? 0}%</div>
        </div>
      </div>

      {/* Category Filter Row */}
      <div className="flex flex-wrap gap-2">
        {CATEGORIES.map(cat => (
          <button
            key={cat}
            onClick={() => setCategory(cat)}
            className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors ${
              category === cat
                ? 'bg-slate-900 dark:bg-[#32A0F2] text-white border-transparent'
                : 'bg-white dark:bg-[#142238] text-slate-600 dark:text-slate-300 border-[#D9ECF8] dark:border-[#D9ECF8] dark:border-[#213652] hover:bg-sky-50'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {stats && stats.badges.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Sparkles size={14} className="text-[#3DA8F7]" />
          <span className="font-semibold text-slate-700 dark:text-slate-200">Earned badges:</span>
          {stats.badges.map(b => (
            <span key={b} className="px-2.5 py-1 rounded-full bg-[#F0F9FF] dark:bg-[#1B3554] text-[#1E7FD0] dark:text-[#A7DFFF] font-medium text-[11px]">
              {b}
            </span>
          ))}
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center py-12 text-slate-500 text-xs gap-2">
          <Loader2 size={16} className="animate-spin" /> Loading Manipuri curriculum...
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {filtered.map(course => (
            <div key={course.id} className="rounded-3xl bg-white dark:bg-[#142238] border border-white dark:border-[#213652] dark:border-[#D9ECF8] dark:border-[#213652] p-5 space-y-4 shadow-xs">
              <div>
                <div className="flex items-center justify-between text-[11px] font-semibold text-blue-600 dark:text-[#7ED0FF]">
                  <span>{course.category} · {course.level}</span>
                  <span className="text-slate-400">{course.estimatedMinutes} min</span>
                </div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white mt-1 flex items-center gap-2">
                  <GraduationCap size={17} className="text-[#3DA8F7]" />
                  {course.title}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{course.description}</p>
              </div>

              <div className="space-y-2">
                {course.lessons.map(lesson => (
                  <button
                    key={lesson.id}
                    onClick={() => openLesson(lesson.slug)}
                    className="w-full rounded-2xl border border-slate-100 dark:border-slate-800 hover:border-sky-300 dark:hover:border-purple-600 p-3 flex items-center justify-between gap-3 text-left transition-colors"
                  >
                    <div>
                      <div className="text-xs font-bold text-slate-900 dark:text-white">{lesson.title}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-1">{lesson.summary}</div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 text-[11px] font-semibold">
                      {lesson.progress.status === 'completed' ? (
                        <span className="text-blue-600 dark:text-sky-300 inline-flex items-center gap-1">
                          <CheckCircle2 size={13} /> Done
                        </span>
                      ) : (
                        <span className="text-slate-400">{lesson.progress.masteryPercent}%</span>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Certificate Modal */}
      {showCert && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="max-w-lg w-full rounded-3xl bg-white dark:bg-[#142238] border-2 border-purple-300 dark:border-purple-700 p-8 text-center space-y-4 shadow-2xl">
            <Award size={44} className="mx-auto text-[#2B93E8] dark:text-[#7ED0FF]" />
            <div className="text-xs uppercase tracking-widest text-blue-600 dark:text-sky-300 font-bold">
              SAYOL AI Learning Certificate
            </div>
            <h2 className="text-2xl font-bold text-slate-900 dark:text-white">Manipuri Foundations Scholar</h2>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Awarded for completing {stats?.completedLessons} verified Manipuri lessons with {stats?.totalXp} XP and {stats?.accuracyPercent}% quiz accuracy.
            </p>
            <button
              onClick={() => setShowCert(false)}
              className="px-6 py-2.5 rounded-full bg-gradient-to-r from-sky-500 to-[#32A0F2] text-white text-xs font-semibold"
            >
              Close Certificate
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
