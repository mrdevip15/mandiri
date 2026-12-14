import { Image, Plus, Search } from 'lucide-react';
import type { Question } from '../../shared/models.js';

export interface QuestionFilters {
  section: string;
  query: string;
  imagesOnly: boolean;
}

export const initialQuestionFilters: QuestionFilters = { section: '', query: '', imagesOnly: false };

export function filterQuestions(questions: Question[], { section, query, imagesOnly }: QuestionFilters) {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return questions.filter(question => {
    if (section && question.section !== section) return false;
    if (imagesOnly && !question.images.length) return false;
    const content = [question.section, question.category ?? '', question.text].join(' ').toLowerCase();
    return terms.every(term => /^\d+$/.test(term) ? question.number === Number(term) : content.includes(term));
  });
}

export function EditorQuestions({ questions, sections, filters, selectedId, disabled, onFilter, onSelect, onAdd }: {
  questions: Question[];
  sections: Map<string, Question[]>;
  filters: QuestionFilters;
  selectedId: string | undefined;
  disabled: boolean;
  onFilter: (filters: QuestionFilters) => void;
  onSelect: (id: string) => void;
  onAdd: () => void;
}) {
  const groups = Map.groupBy(questions, question => question.section);
  const filtered = filters.section || filters.query.trim() || filters.imagesOnly;

  return <aside className="panel editor-list" id="daftar-soal-editor" aria-labelledby="judul-daftar-soal">
    <div className="card-top">
      <h2 id="judul-daftar-soal">Daftar soal</h2>
      <button className="secondary icon-button" disabled={disabled} onClick={onAdd} aria-label="Tambah soal" title="Tambah soal"><Plus size={19} /></button>
    </div>
    <div className="editor-filters">
      <label>Cari soal<span className="editor-search">
        <Search size={16} aria-hidden="true" />
        <input type="search" value={filters.query} placeholder="Nomor, kategori, atau teks"
          onChange={event => onFilter({ ...filters, query: event.target.value })} />
      </span></label>
      <label>Filter bagian<select value={filters.section} onChange={event => onFilter({ ...filters, section: event.target.value })}>
        <option value="">Semua bagian</option>
        {[...sections].map(([section, items]) => <option key={section} value={section}>{section} ({items.length})</option>)}
      </select></label>
      <label className="editor-image-filter"><input type="checkbox" checked={filters.imagesOnly}
        onChange={event => onFilter({ ...filters, imagesOnly: event.target.checked })} /> Soal bergambar saja</label>
      <div className="editor-filter-status">
        <span role="status">{questions.length} soal ditemukan</span>
        {filtered && <button type="button" className="text-button" onClick={() => onFilter(initialQuestionFilters)}>Reset filter</button>}
      </div>
    </div>
    <div className="editor-question-groups">
      {[...groups].map(([section, items]) => <section key={section} className="editor-question-group" aria-label={section}>
        <h3>{section} <small>{items.length}</small></h3>
        <ol>{items.map(question => <li key={question.id}>
          <button className={question.id === selectedId ? 'active' : ''} aria-current={question.id === selectedId ? 'true' : undefined}
            disabled={disabled} onClick={() => onSelect(question.id)}>
            <strong className="editor-question-label">{section} · {question.number}
              {question.images.length > 0 && <Image size={15} role="img" aria-label="Soal bergambar" />}
            </strong>
            <small>{question.text || 'Soal baru'}</small>
          </button>
        </li>)}</ol>
      </section>)}
      {!questions.length && <p className="editor-list-empty">{filtered ? 'Tidak ada soal yang cocok.' : 'Paket ini belum berisi soal.'}</p>}
    </div>
  </aside>;
}
