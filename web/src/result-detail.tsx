import { ArrowDown, ArrowLeft, ArrowRight, Check, CircleMinus, ClipboardCheck, Clock3, Flag, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { Link } from 'react-router';
import type { AttemptQuestion, AttemptView } from '../../shared/models.js';
import { formatDate, letters, MathText, QuestionContent } from './ui.js';
import './result-detail.css';

const resultReasons: Record<string, string> = {
  expired: 'Waktu habis', violations: 'Batas pelanggaran tercapai',
  abandoned: 'Percobaan diakhiri', submitted: 'Ujian dikumpulkan',
};
const outcomes = {
  correct: { label: 'Benar', tone: 'good', icon: Check },
  maximum: { label: 'Poin penuh', tone: 'good', icon: Check },
  incorrect: { label: 'Salah', tone: 'wrong', icon: X },
  partial: { label: 'Poin sebagian', tone: 'partial', icon: CircleMinus },
  unanswered: { label: 'Belum dijawab', tone: 'neutral', icon: CircleMinus },
  ungraded: { label: 'Skor belum tersedia', tone: 'neutral', icon: CircleMinus },
} as const;
const filters = [
  { id: 'all', label: 'Semua soal', matches: () => true },
  { id: 'missed', label: 'Kurang poin', matches: (question: AttemptQuestion) => {
    const outcome = outcomeOf(question);
    return outcome === 'incorrect' || outcome === 'partial';
  } },
  { id: 'unanswered', label: 'Belum dijawab', matches: (question: AttemptQuestion) => question.choice === null },
  { id: 'marked', label: 'Ditandai saat ujian', matches: (question: AttemptQuestion) => question.marked },
] as const;

function outcomeOf(question: AttemptQuestion): keyof typeof outcomes {
  if (question.choice === null) return 'unanswered';
  if (!question.review) return 'ungraded';
  const full = question.review.points === question.review.maxPoints;
  if (question.review.scoring.type === 'weighted') return full ? 'maximum' : 'partial';
  return full ? 'correct' : 'incorrect';
}

function tally(questions: AttemptQuestion[]) {
  return questions.reduce((total, question) => ({
    points: total.points + (question.review?.points ?? 0),
    max: total.max + (question.review?.maxPoints ?? 0),
    answered: total.answered + Number(question.choice !== null),
    full: total.full + Number(question.review !== undefined && question.review.points === question.review.maxPoints),
  }), { points: 0, max: 0, answered: 0, full: 0 });
}

function duration(ms: number) {
  const seconds = Math.max(0, Math.round(ms / 1000));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  const rest = seconds % 60;
  if (hours) return hours + 'j ' + minutes + 'm';
  if (minutes) return minutes + 'm ' + rest + 'd';
  return Math.max(rest, ms > 0 ? 1 : 0) + ' detik';
}

function QuestionReview({ question, admin }: { question: AttemptQuestion; admin: boolean }) {
  const review = question.review;
  const outcome = outcomes[outcomeOf(question)];
  const Icon = outcome.icon;
  const scoring = review?.scoring;

  return <>
    <div className="result-question-meta">
      <span className={'result-outcome ' + outcome.tone}><Icon size={14} aria-hidden="true" /> {outcome.label}</span>
      {review && <span>{review.points} / {review.maxPoints} poin</span>}
      {question.elapsedMs > 0 && <span><Clock3 size={14} aria-hidden="true" /> {duration(question.elapsedMs)}</span>}
      {question.marked && <span><Flag size={14} aria-hidden="true" /> Ditandai saat ujian</span>}
    </div>
    <div className="result-stem"><QuestionContent question={question} /></div>
    <ol className="result-options" aria-label="Pilihan jawaban">{question.options.map((option, index) => {
      const chosen = question.choice === index;
      const weight = scoring?.type === 'weighted' ? scoring.points[index] : undefined;
      const best = scoring?.type === 'single' ? scoring.correct === index : weight !== undefined && weight === review?.maxPoints;
      const style = best ? 'best' : chosen ? (scoring?.type === 'single' ? 'wrong-choice' : 'chosen') : '';
      return <li key={index} className={style}>
        <span className="result-letter">{letters[index]}</span>
        <div className="result-option-copy">
          <MathText text={option} />
          {(chosen || best) && <div className="result-option-labels">
            {chosen && <span>{admin ? 'Jawaban peserta' : 'Jawabanmu'}</span>}
            {best && <span><Check size={13} aria-hidden="true" /> {weight === undefined ? 'Kunci jawaban' : 'Poin tertinggi'}</span>}
          </div>}
        </div>
        {weight !== undefined && <span className="result-option-points">{weight} poin</span>}
      </li>;
    })}</ol>
    <section className="result-explanation" aria-labelledby="penjelasan-soal">
      <h4 id="penjelasan-soal">Pembahasan</h4>
      {review?.explanation ? <MathText text={review.explanation} /> : <p>Belum ada pembahasan.</p>}
    </section>
  </>;
}

export function ResultDetail({ detail, admin = false }: { detail: AttemptView; admin?: boolean }) {
  const [section, setSection] = useState('');
  const [filterId, setFilterId] = useState<typeof filters[number]['id']>('all');
  const [selectedId, setSelectedId] = useState<string>();
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const questionHeading = useRef<HTMLHeadingElement>(null);
  const groups = Map.groupBy(detail.questions, question => detail.mode === 'diagnostic'
    ? 'Tingkat ' + (question.level ?? '–') : question.section);
  const total = tally(detail.questions);
  const source = section ? groups.get(section) ?? [] : detail.questions;
  const filter = filters.find(item => item.id === filterId) ?? filters[0];
  const visible = source.filter(filter.matches);
  const visibleTones = new Set(visible.map(question => outcomes[outcomeOf(question)].tone));
  const current = visible.find(question => question.id === selectedId) ?? visible[0];
  const position = current ? visible.indexOf(current) : -1;
  const percent = total.max ? Math.round(total.points / total.max * 100) : 0;

  function openSection(name: string) {
    setSection(name);
    setFilterId('all');
    setSelectedId(undefined);
    reviewHeading.current?.focus({ preventScroll: true });
    reviewHeading.current?.scrollIntoView({ block: 'start' });
  }

  function selectQuestion(question: AttemptQuestion, scroll: boolean) {
    setSelectedId(question.id);
    if (scroll) requestAnimationFrame(() => {
      questionHeading.current?.focus({ preventScroll: true });
      questionHeading.current?.scrollIntoView({ block: 'start' });
    });
  }

  return <div className="result-page">
    <Link className="back-link" to={admin ? '/admin/results' : '/results'}><ArrowLeft size={16} /> Riwayat hasil</Link>
    <header className="result-hero">
      <div className="result-hero-main">
        <div className="result-eyebrow"><ClipboardCheck size={16} aria-hidden="true" /> Hasil tryout</div>
        <h1>{detail.title}</h1>
        <div className="result-completion">
          <span>{resultReasons[detail.reason ?? ''] ?? 'Selesai'}</span>
          {detail.completedAt && <time dateTime={detail.completedAt}>{formatDate(detail.completedAt)}</time>}
        </div>
        <dl className="result-hero-stats">
          <div><dt>Dijawab</dt><dd>{total.answered} / {detail.questions.length}</dd></div>
          <div><dt>Durasi</dt><dd>{duration(Date.parse(detail.completedAt ?? detail.startedAt) - Date.parse(detail.startedAt))}</dd></div>
          {detail.passingScore !== null && <div><dt>Status</dt><dd>{total.points >= detail.passingScore ? 'Lulus' : 'Belum lulus'}</dd></div>}
          {detail.mode === 'diagnostic' && detail.questions.length > 0 && <div>
            <dt>Proyeksi TIU (simulasi)</dt><dd>{5 * Math.round(total.full / detail.questions.length * 35)} / 175</dd>
          </div>}
        </dl>
      </div>
      <div className="result-score">
        <span>Skor akhir</span>
        <div><strong>{total.points}</strong><small>/ {total.max}</small></div>
        <progress value={total.points} max={total.max || 1} aria-label="Skor akhir" />
        <span>{percent}% dari skor maksimal</span>
      </div>
    </header>

    <section className="result-breakdown" aria-labelledby="hasil-per-bagian">
      <h2 id="hasil-per-bagian">Skor per {detail.mode === 'diagnostic' ? 'tingkat' : 'bagian'}</h2>
      <div className="result-sections">
        {[...groups].map(([name, questions]) => {
          const score = tally(questions);
          const timed = questions.filter(question => question.elapsedMs > 0);
          const activeAverage = timed.length ? timed.reduce((sum, question) => sum + question.elapsedMs, 0) / timed.length : 0;
          return <button key={name} className="result-section" type="button" onClick={() => openSection(name)}
            aria-label={'Tinjau ' + name + ', ' + score.points + ' dari ' + score.max + ' poin'}>
            <span className="result-section-name">{name} <ArrowDown size={15} aria-hidden="true" /></span>
            <span className="result-section-score"><strong>{score.points}</strong> / {score.max}</span>
            <progress value={score.points} max={score.max || 1} aria-hidden="true" />
            <span className="result-section-note">{score.answered} / {questions.length} dijawab</span>
            {activeAverage > 0 && <span className="result-section-note">Rata-rata aktif {duration(activeAverage)}</span>}
          </button>;
        })}
      </div>
    </section>

    <section className="result-review" aria-labelledby="judul-tinjau">
      <h2 ref={reviewHeading} id="judul-tinjau" tabIndex={-1}>Tinjau soal</h2>
      <div className="result-review-layout">
        <aside className="panel result-navigator" aria-label="Navigasi pembahasan">
          <div className="result-controls">
            <div>
              <label htmlFor="result-section-filter">{detail.mode === 'diagnostic' ? 'Tingkat' : 'Bagian'}</label>
              <select id="result-section-filter" value={section} onChange={event => { setSection(event.target.value); setSelectedId(undefined); }}>
                <option value="">Semua {detail.mode === 'diagnostic' ? 'tingkat' : 'bagian'}</option>
                {[...groups.keys()].map(name => <option key={name} value={name}>{name}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="result-outcome-filter">Filter soal</label>
              <select id="result-outcome-filter" value={filterId} onChange={event => {
                const next = filters.find(item => item.id === event.target.value);
                if (next) { setFilterId(next.id); setSelectedId(undefined); }
              }}>
                {filters.map(item => <option key={item.id} value={item.id}>{item.label} ({source.filter(item.matches).length})</option>)}
              </select>
            </div>
          </div>
          <p className="result-count" role="status">{visible.length} dari {source.length} soal</p>
          <div className="result-picker">
            {[...Map.groupBy(visible, question => detail.mode === 'diagnostic'
              ? 'Tingkat ' + (question.level ?? '–') : question.section)].map(([name, questions]) => (
              <div key={name} className="result-picker-section" role="group" aria-label={name}>
                <h3>{name}</h3>
                <div className="result-number-grid">{questions.map(question => {
                  const outcome = outcomes[outcomeOf(question)];
                  return <button key={question.id} type="button" className={'result-number ' + outcome.tone}
                    aria-current={current?.id === question.id ? 'true' : undefined}
                    aria-label={name + ' · Soal ' + question.number + ' · ' + outcome.label + (question.marked ? ' · Ditandai' : '')}
                    onClick={() => selectQuestion(question, window.matchMedia('(max-width: 900px)').matches)}>
                    {question.number}{question.marked && <Flag size={10} aria-hidden="true" />}
                  </button>;
                })}</div>
              </div>
            ))}
          </div>
          {visibleTones.size > 1 && <ul className="result-legend" aria-label="Arti warna nomor soal">
            {visibleTones.has('good') && <li className="good">Poin penuh</li>}
            {visibleTones.has('wrong') && <li className="wrong">Salah</li>}
            {visibleTones.has('partial') && <li className="partial">Poin sebagian</li>}
            {visibleTones.has('neutral') && <li>Tanpa jawaban atau skor</li>}
          </ul>}
        </aside>
        {current ? <article className="panel result-question" aria-labelledby="judul-pembahasan-soal">
          <header>
            <div className="result-question-heading">
              <h3 id="judul-pembahasan-soal" ref={questionHeading} tabIndex={-1}>{current.section} · Soal {current.number}</h3>
              <span>{position + 1} dari {visible.length}</span>
            </div>
          </header>
          <QuestionReview key={current.id} question={current} admin={admin} />
          <footer className="result-question-actions">
            <button className="secondary" disabled={position < 1}
              onClick={() => selectQuestion(visible[position - 1], true)}><ArrowLeft size={16} /> Sebelumnya</button>
            <button className="secondary" disabled={position >= visible.length - 1}
              onClick={() => selectQuestion(visible[position + 1], true)}>Berikutnya <ArrowRight size={16} /></button>
          </footer>
        </article> : <div className="panel result-empty">
          <h3>Tidak ada soal yang cocok</h3>
          <button className="secondary" onClick={() => { setFilterId('all'); setSection(''); setSelectedId(undefined); }}>
            Reset filter
          </button>
        </div>}
      </div>
    </section>
  </div>;
}
