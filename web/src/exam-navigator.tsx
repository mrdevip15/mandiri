import { Flag } from 'lucide-react';
import { useState } from 'react';
import type { AttemptQuestion } from '../../shared/models.js';

const filters = [
  { id: 'all', label: 'Semua' },
  { id: 'unanswered', label: 'Belum dijawab' },
  { id: 'marked', label: 'Ditandai' },
] as const;

export function ExamNavigator({ questions, position, answered, marked, disabled, onNavigate, onSubmit }: {
  questions: AttemptQuestion[];
  position: number;
  answered: number;
  marked: number;
  disabled: boolean;
  onNavigate: (position: number) => void;
  onSubmit: () => void;
}) {
  const [filter, setFilter] = useState<typeof filters[number]['id']>('all');
  const visible = questions.map((question, index) => ({ question, index })).filter(({ question }) =>
    filter === 'all' || (filter === 'unanswered' ? question.choice === null : question.marked));
  const sections = Map.groupBy(visible, ({ question }) => question.section);
  const counts = { all: questions.length, unanswered: questions.length - answered, marked };

  return <aside className="panel exam-progress" id="navigasi-soal" aria-labelledby="nav-soal-judul">
    <h2 id="nav-soal-judul">Daftar soal</h2>
    <p>{answered} dari {questions.length} dijawab</p>
    <progress value={answered} max={questions.length} aria-label="Progres soal" />
    <div className="exam-filters" role="group" aria-label="Filter soal">
      {filters.map(({ id, label }) => <button key={id} className="secondary" aria-pressed={filter === id}
        onClick={() => setFilter(id)}>{label} ({counts[id]})</button>)}
    </div>
    <div className="exam-sections">
      {!sections.size && <p>{filter === 'marked' ? 'Belum ada soal yang ditandai.' : 'Semua soal sudah dijawab.'}</p>}
      {[...sections].map(([section, items]) => <section key={section} aria-label={section}>
        <h3>{section}</h3>
        <div className="number-grid">{items.map(({ question, index }) => {
          const status = question.choice === null ? 'belum dijawab' : 'terjawab';
          return <button key={question.id} className={'secondary ' + (question.choice !== null ? 'filled' : '')}
            aria-label={'Soal ' + (index + 1) + ' · ' + section + ' · ' + status + (question.marked ? ' · ditandai' : '')}
            aria-current={index === position ? 'step' : undefined} disabled={disabled} onClick={() => onNavigate(index)}>
            {index + 1}{question.marked && <Flag size={10} aria-hidden="true" className="question-flag" />}
          </button>;
        })}</div>
      </section>)}
    </div>
    <button disabled={disabled} onClick={onSubmit}>Kumpulkan ujian</button>
  </aside>;
}
