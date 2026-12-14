import { ArrowLeft, ArrowRight, Check, Clock3, Flag, LayoutGrid, TriangleAlert } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import type { AttemptView } from '../../shared/models.js';
import { ResultDetail } from './result-detail.js';
import { ExamNavigator } from './exam-navigator.js';
import { api, message } from './api.js';
import { ErrorBanner, letters, MathText, modeLabels, PageHead, QuestionContent } from './ui.js';

function clock(milliseconds: number) {
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));
  return [Math.floor(seconds / 60), seconds % 60].map(part => String(part).padStart(2, '0')).join(':');
}

type Action =
  | { type: 'answer'; questionId: string; choice: number | null; elapsedMs: number }
  | { type: 'mark'; questionId: string; marked: boolean }
  | { type: 'position'; position: number }
  | { type: 'violation' | 'submit' | 'abandon' };

function ActiveAttempt({ initial }: { initial: AttemptView }) {
  const [attempt, setAttempt] = useState(initial);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [confirmation, setConfirmation] = useState<'submit' | 'abandon'>();
  const [now, setNow] = useState(Date.now());
  const [warn, setWarn] = useState(false);
  const questionPanel = useRef<HTMLElement>(null);
  const busy = useRef(false);
  const wrongStreak = useRef(0);
  const timing = useRef({ id: '', base: 0, since: 0 });
  const question = attempt.questions[attempt.position];
  const simulation = attempt.mode === 'simulation';
  const practice = attempt.mode === 'practice';
  const complete = Boolean(attempt.completedAt);

  function checkpoint() {
    const tracker = timing.current;
    if (tracker.since) tracker.base += performance.now() - tracker.since;
    tracker.since = 0;
    return Math.min(604800000, Math.round(tracker.base));
  }

  async function send(action: Action) {
    const response = await api<AttemptView>('/attempts/' + attempt.id, 'PATCH', action);
    setAttempt(current => current.completedAt ? current : response);
    return response;
  }

  async function act(action: Action) {
    if (busy.current || complete || attempt.readOnly) return;
    busy.current = true;
    setPending(true);
    setError('');
    try {
      const response = await send(action);
      if (action.type === 'answer' && practice && !response.completedAt) {
        const review = response.questions[response.position].review;
        if (review) {
          wrongStreak.current = review.points ? 0 : Math.min(3, wrongStreak.current + 1);
          const sound = review.points ? 'correct.mp3' : 'wrong-' + wrongStreak.current + '.mp3';
          void new Audio('/sounds/' + sound).play().catch(() => undefined);
        }
      }
      setConfirmation(undefined);
    } catch (error) {
      setError(message(error));
      void api<AttemptView>('/attempts/' + attempt.id).then(data => {
        if (data.readOnly) {
          setAttempt(data);
          setConfirmation(undefined);
        }
      }).catch(() => undefined);
    }
    finally {
      setPending(false);
      busy.current = false;
      if (document.hasFocus() && !document.hidden) timing.current.since = performance.now();
    }
  }

  useEffect(() => {
    if (complete || attempt.readOnly) return;
    let current = true;
    const deadline = attempt.deadline ? Date.parse(attempt.deadline) : null;
    const interval = window.setInterval(() => {
      const time = Date.now();
      setNow(time);
      if (deadline !== null && time >= deadline && !busy.current) {
        busy.current = true;
        void api<AttemptView>('/attempts/' + attempt.id).then(data => {
          if (current) { setAttempt(data); setError(''); }
        }).catch(error => { if (current) setError(message(error)); }).finally(() => { busy.current = false; });
      }
    }, 1000);
    return () => { current = false; window.clearInterval(interval); };
  }, [attempt.deadline, attempt.id, complete, attempt.readOnly]);

  useEffect(() => {
    if (complete || attempt.readOnly) return;
    timing.current = { id: question.id, base: question.elapsedMs,
      since: document.hasFocus() && !document.hidden ? performance.now() : 0 };
    let lastViolation = 0;
    let live = true;

    function saveTiming() {
      const elapsedMs = checkpoint();
      if (!elapsedMs) return;
      void fetch('/api/attempts/' + attempt.id, { method: 'PATCH', keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'timing', questionId: question.id, elapsedMs }),
      }).catch(() => undefined);
    }

    function blur() {
      saveTiming();
      if (!practice || Date.now() - lastViolation < 750) return;
      lastViolation = Date.now();
      void api<AttemptView>('/attempts/' + attempt.id, 'PATCH', { type: 'violation' }).then(data => {
        if (!live && !data.completedAt) return;
        setAttempt(current => current.completedAt ? current : data.completedAt ? data
          : { ...current, violations: Math.max(current.violations, data.violations) });
        if (!data.completedAt) setWarn(true);
      }).catch(error => { if (live) setError(message(error)); });
    }

    function focus() {
      if (!document.hidden && !timing.current.since) timing.current.since = performance.now();
    }

    function visibility() { if (document.hidden) blur(); else focus(); }
    window.addEventListener('blur', blur);
    window.addEventListener('focus', focus);
    window.addEventListener('pagehide', saveTiming);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      live = false;
      window.removeEventListener('blur', blur);
      window.removeEventListener('focus', focus);
      window.removeEventListener('pagehide', saveTiming);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [attempt.id, complete, practice, question.id, attempt.readOnly]);

  if (complete) return <ResultDetail detail={attempt} />;

  const answered = attempt.questions.filter(item => item.choice !== null).length;
  const marked = attempt.questions.filter(item => item.marked).length;
  const time = attempt.deadline ? Date.parse(attempt.deadline) - now : now - Date.parse(attempt.startedAt);
  const expired = Boolean(attempt.deadline && time <= 0);
  const last = attempt.position === attempt.questions.length - 1;

  async function navigateQuestion(position: number, fromNavigator = false) {
    if (busy.current) return;
    if (simulation) {
      const elapsedMs = checkpoint();
      if (elapsedMs) void api('/attempts/' + attempt.id, 'PATCH', { type: 'timing', questionId: question.id, elapsedMs }).catch(() => undefined);
    }
    await act({ type: 'position', position });
    if (fromNavigator) {
      questionPanel.current?.focus({ preventScroll: true });
      if (window.matchMedia('(max-width: 900px)').matches) questionPanel.current?.scrollIntoView({ block: 'start' });
    }
  }

  return <>
    <Link className="back-link" to="/"><ArrowLeft size={16} /> Paket tryout</Link>
    <PageHead title={attempt.title}><span className="tag">{modeLabels[attempt.mode]}</span></PageHead>
    <ErrorBanner>{error}</ErrorBanner>
    {attempt.readOnly && <div className="notice" role="status">Akses paket telah dicabut. Percobaan ini hanya dapat dilihat; jawaban dan pengumpulan dinonaktifkan.</div>}
    {warn && <div className="warning" role="status"><TriangleAlert size={18} /> Perpindahan tab tercatat ({attempt.violations}/3).
      <button className="text-button" onClick={() => setWarn(false)}>Tutup</button></div>}
    <div className="exam-layout">
      <section className="panel exam-question" ref={questionPanel} tabIndex={-1} aria-label="Soal aktif">
        <div className="question-meta"><span>{question.section} · Soal {attempt.position + 1} dari {attempt.questions.length}</span>
          <span className={time < 60000 && attempt.deadline ? 'timer urgent' : 'timer'}><Clock3 size={17} />{clock(time)}</span></div>
        {question.category && <p className="category">{question.category}</p>}
        <QuestionContent question={question} />
        <div className="answers">{question.options.map((option, index) => {
          const scoring = question.review?.scoring;
          const correct = scoring?.type === 'single' && scoring.correct === index;
          return <button key={index} className={['option', question.choice === index ? 'selected' : '', correct ? 'correct' : ''].join(' ')}
            aria-pressed={question.choice === index} disabled={attempt.readOnly || pending || expired || (!simulation && question.choice !== null)}
            onClick={() => void act({ type: 'answer', questionId: question.id, choice: index, elapsedMs: checkpoint() })}>
            <span className="letter">{letters[index]}</span><MathText text={option} />{correct && <Check size={18} />}
          </button>;
        })}</div>
        {question.review && <div className="feedback"><strong>{question.review.points > 0 ? 'Jawaban mendapat poin' : 'Jawaban belum tepat'}</strong>
          {question.review.explanation && <MathText text={question.review.explanation} />}</div>}
        {simulation && <div className="actions exam-tools">
          <button className={'secondary mark-question' + (question.marked ? ' is-marked' : '')} disabled={attempt.readOnly || pending || expired}
            aria-pressed={question.marked}
            onClick={() => void act({ type: 'mark', questionId: question.id, marked: !question.marked })}>
            <Flag size={16} /> Tandai untuk ditinjau
          </button>
          <a className="button secondary exam-nav-link" href="#navigasi-soal"><LayoutGrid size={16} /> Daftar soal</a>
        </div>}
        <div className="actions question-actions">
          {simulation && attempt.position > 0 && <button className="secondary" disabled={attempt.readOnly || pending || expired}
            onClick={() => void navigateQuestion(attempt.position - 1)}><ArrowLeft size={17} /> Sebelumnya</button>}
          {simulation && question.choice !== null && <button className="text-button" disabled={attempt.readOnly || pending || expired}
            onClick={() => void act({ type: 'answer', questionId: question.id, choice: null, elapsedMs: checkpoint() })}>Kosongkan</button>}
          {!last && <button disabled={attempt.readOnly || pending || expired || (!simulation && question.choice === null)}
            onClick={() => void navigateQuestion(attempt.position + 1)}>Berikutnya <ArrowRight size={17} /></button>}
          {last && <button disabled={attempt.readOnly || pending || expired || (!simulation && question.choice === null)}
            onClick={() => setConfirmation('submit')}>Kumpulkan</button>}
        </div>
      </section>
      {simulation ? <ExamNavigator questions={attempt.questions} position={attempt.position} answered={answered}
        marked={marked} disabled={attempt.readOnly || pending || expired} onNavigate={position => void navigateQuestion(position, true)}
        onSubmit={() => setConfirmation('submit')} /> : <aside className="panel exam-progress">
        <h2>Progres soal</h2><p>{answered} dari {attempt.questions.length} dijawab</p>
        <progress aria-label="Progres soal" value={answered} max={attempt.questions.length} />
        <button className="secondary" disabled={attempt.readOnly || pending || expired} onClick={() => setConfirmation('abandon')}>Akhiri percobaan</button>
      </aside>}
    </div>
    {confirmation && !attempt.readOnly && <div className="dialog-backdrop"><section className="panel dialog" role="dialog" aria-modal="true" aria-labelledby="confirm-title">
      <h2 id="confirm-title">{confirmation === 'submit' ? 'Kumpulkan ujian?' : 'Akhiri percobaan?'}</h2>
      <p>{answered} dari {attempt.questions.length} soal sudah dijawab. Jawaban yang tersimpan akan dinilai.</p>
      {simulation && marked > 0 && <p>{marked} soal masih ditandai untuk ditinjau.</p>}
      <div className="actions"><button disabled={pending || expired} onClick={() => void act({ type: confirmation })}>Ya, akhiri</button>
        <button autoFocus className="secondary" disabled={pending} onClick={() => setConfirmation(undefined)}>Kembali</button></div>
    </section></div>}
  </>;
}

export function AttemptPage({ admin = false }: { admin?: boolean }) {
  const { id } = useParams();
  const [loaded, setLoaded] = useState<AttemptView>();
  const [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    void api<AttemptView>((admin ? '/admin/results/' : '/attempts/') + id).then(data => {
      if (current) { setLoaded(data); setError(''); }
    }).catch(error => { if (current) setError(message(error)); });
    return () => { current = false; };
  }, [id, admin]);
  if (error) return <ErrorBanner>{error}</ErrorBanner>;
  if (!loaded || loaded.id !== id) return <p role="status">Memuat ujian…</p>;
  if (loaded.completedAt) return <ResultDetail key={loaded.id} detail={loaded} admin={admin} />;
  return <ActiveAttempt key={loaded.id} initial={loaded} />;
}
