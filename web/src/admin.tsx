import { ArrowDown, ArrowLeft, ArrowUp, Download, Eye, FileSpreadsheet, KeyRound, List, Plus } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, NavLink, Route, Routes, useNavigate, useParams } from 'react-router';
import type { AdminPackage, AgentToken, Draft, Mode, PackageAccessMode, PackageContent, Question, ResultRow } from '../../shared/models.js';
import { api, ApiError, message } from './api.js';
import { EditorQuestions, filterQuestions, initialQuestionFilters, type QuestionFilters } from './editor-questions.js';
import { PackageAccessPanel } from './package-access.js';
import { ResultTable } from './participant.js';
import { AttemptPage } from './tryout.js';
import { Empty, ErrorBanner, formatDate, letters, MathText, modeLabels, PageHead, QuestionContent, QuestionImages } from './ui.js';

const accessModeLabels: Record<PackageAccessMode, string> = {
  public: 'Semua peserta', token: 'Token', disabled: 'Nonaktif',
};

const publicationNotices: Record<PackageAccessMode, string> = {
  public: 'Paket terbit untuk semua peserta.',
  token: 'Paket terbit untuk peserta dengan token.',
  disabled: 'Revisi terbit. Akses peserta masih nonaktif.',
};

function PackageList() {
  const [items, setItems] = useState<AdminPackage[]>();
  const [create, setCreate] = useState(false);
  const [archived, setArchived] = useState(false);
  const [title, setTitle] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const navigate = useNavigate();
  useEffect(() => { void api<AdminPackage[]>('/admin/packages').then(setItems).catch(error => setError(message(error))); }, []);

  async function add(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError('');
    try {
      const draft = await api<Draft>('/admin/packages', 'POST', { title, mode: 'simulation', durationMinutes: 100 });
      navigate('/admin/packages/' + draft.id);
    } catch (error) { setError(message(error)); }
    finally { setPending(false); }
  }

  const visible = items?.filter(item => item.archived === archived);
  return <>
    <PageHead title="Dashboard admin" actions={<>
      <Link className="button secondary" to="/admin/import"><FileSpreadsheet size={17} /> Impor Excel</Link>
      <button onClick={() => setCreate(!create)}><Plus size={18} /> Paket baru</button>
    </>}>Kelola paket, terbitkan tryout, dan tinjau hasil peserta.</PageHead>
    <ErrorBanner>{error}</ErrorBanner>
    {create && <form className="panel inline-form" onSubmit={add}>
      <label>Nama paket<input autoFocus required maxLength={180} value={title} onChange={event => setTitle(event.target.value)} /></label>
      <button disabled={pending}>Buat draf</button>
    </form>}
    <div className="tabs" aria-label="Filter status paket">
      <button className={!archived ? 'active' : ''} aria-pressed={!archived} onClick={() => setArchived(false)}>Paket aktif</button>
      <button className={archived ? 'active' : ''} aria-pressed={archived} onClick={() => setArchived(true)}>Arsip</button>
    </div>
    {visible ? visible.length ? <div className="panel table-wrap"><table>
      <thead><tr><th>Paket</th><th>Mode</th><th>Soal</th><th>Status</th><th>Akses peserta</th><th>Aksi</th></tr></thead>
      <tbody>{visible.map(item => <tr key={item.id}>
        <td><strong>{item.title}</strong></td><td>{modeLabels[item.mode]}</td><td>{item.questionCount}</td>
        <td><span className={'tag ' + (item.published ? 'published' : 'draft')}>{item.archived ? 'Arsip' : item.published ? item.hasDraft ? 'Terbit · ada revisi' : 'Terbit' : 'Draf'}</span></td>
        <td>{item.archived ? 'Tersembunyi' : accessModeLabels[item.accessMode]}</td>
        <td><Link to={'/admin/packages/' + item.id}>Kelola</Link></td>
      </tr>)}</tbody>
    </table></div> : <Empty>{archived ? 'Belum ada paket di arsip.' : 'Belum ada paket.'}</Empty> : !error && <p role="status">Memuat paket…</p>}
  </>;
}

interface ImportIssue { sheet: string; row: number; column: string; message: string }
interface ImportResult { draft?: Draft; counts: { section: string; count: number }[]; issues: ImportIssue[] }

function ImportPage() {
  const [title, setTitle] = useState('');
  const [duration, setDuration] = useState(100);
  const [file, setFile] = useState<File>();
  const [report, setReport] = useState<ImportResult>();
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const navigate = useNavigate();

  async function upload(save: boolean) {
    if (!file) return;
    const form = new FormData();
    form.append('workbook', file);
    setPending(true);
    setError('');
    try {
      const query = new URLSearchParams({ title, durationMinutes: String(duration), save: String(save) });
      const data = await api<ImportResult>('/admin/import?' + query, 'POST', form);
      if (data.draft) navigate('/admin/packages/' + data.draft.id);
      else setReport(data);
    } catch (error) {
      setError(message(error));
      setReport(error instanceof ApiError && error.data.issues ? error.data as unknown as ImportResult : undefined);
    } finally { setPending(false); }
  }

  return <>
    <PageHead title="Impor soal Excel">Setiap sheet menjadi satu bagian. Gunakan kolom Kunci untuk soal pilihan tunggal atau Skor A–E untuk soal berbobot.</PageHead>
    <ErrorBanner>{error}</ErrorBanner>
    <form className="panel form-panel" onSubmit={event => { event.preventDefault(); void upload(false); }}>
      <label>Nama paket<input required maxLength={180} value={title} disabled={pending} onChange={event => { setTitle(event.target.value); setReport(undefined); }} /></label>
      <label>Durasi (menit)<input type="number" required min={1} max={600} value={duration} disabled={pending} onChange={event => { setDuration(Number(event.target.value)); setReport(undefined); }} /></label>
      <label>Workbook .xlsx<input type="file" required accept=".xlsx" disabled={pending} onChange={event => {
        const next = event.target.files?.[0];
        setFile(next);
        if (next && !title) setTitle(next.name.replace(/\.xlsx$/i, ''));
        setReport(undefined);
      }} /></label>
      <div className="actions"><button disabled={pending}>{pending ? 'Memproses…' : 'Periksa workbook'}</button>
        {report && !report.issues.length && <button type="button" className="secondary" disabled={pending}
          onClick={() => void upload(true)}>Simpan sebagai draf</button>}</div>
    </form>
    {report && <section className="panel form-panel">
      <h2>Pratinjau impor</h2>
      <ul>{report.counts.map(item => <li key={item.section}>{item.section} · {item.count} soal valid</li>)}</ul>
      {!!report.issues.length && <div className="table-wrap"><table>
        <thead><tr><th>Sheet</th><th>Baris</th><th>Kolom</th><th>Masalah</th></tr></thead>
        <tbody>{report.issues.map((issue, index) => <tr key={index}><td>{issue.sheet || '–'}</td>
          <td>{issue.row || '–'}</td><td>{issue.column || '–'}</td><td>{issue.message}</td></tr>)}</tbody>
      </table></div>}
    </section>}
  </>;
}

function QuestionEditor({ question, onChange }: { question: Question; onChange: (question: Question) => void }) {
  const edit = (changes: Partial<Question>) => onChange({ ...question, ...changes });
  const single = question.scoring.type === 'single';
  return <div className="question-editor">
    <div className="field-grid">
      <label>Bagian<input value={question.section} onChange={event => edit({ section: event.target.value })} maxLength={31} /></label>
      <label>Nomor<input type="number" min={1} value={question.number}
        onChange={event => edit({ number: Number(event.target.value) })} /></label>
      <label>Kategori<input value={question.category ?? ''} onChange={event => edit({ category: event.target.value })} /></label>
      <label>Tingkat numerasi<input type="number" min={1} max={10} value={question.level ?? ''}
        onChange={event => edit({ level: event.target.value ? Number(event.target.value) : undefined })} /></label>
    </div>
    <div className="editor-text-field">
      <label htmlFor="teks-soal-editor">Teks soal</label>
      <textarea id="teks-soal-editor" rows={4} value={question.text} onChange={event => edit({ text: event.target.value })} />
    </div>
    <QuestionImages images={question.images} />
    <label>URL gambar (satu per baris, maksimal dua)<textarea rows={2} key={question.id} defaultValue={question.images.join('\n')}
      onChange={event => edit({ images: event.target.value.split('\n').map(url => url.trim()).filter(Boolean) })} /></label>
    <div className="field-grid">
      <label>Penilaian<select value={question.scoring.type} onChange={event => {
        if (event.target.value === 'single') edit({ scoring: { type: 'single', correct: 0 } });
        else edit({ scoring: { type: 'weighted', points: [5, 4, 3, 2, 1] },
          options: letters.map((_, index) => question.options[index] ?? '') });
      }}><option value="single">Kunci tunggal</option><option value="weighted">Bobot per opsi</option></select></label>
      {single && <label>Jumlah opsi<select value={question.options.length} onChange={event => {
        const length = Number(event.target.value);
        const correct = question.scoring.type === 'single' ? Math.min(question.scoring.correct, length - 1) : 0;
        edit({ scoring: { type: 'single', correct }, options: Array.from({ length }, (_, index) => question.options[index] ?? '') });
      }}>{[2, 3, 4, 5].map(count => <option key={count}>{count}</option>)}</select></label>}
    </div>
    {question.options.map((option, index) => <div className="option-edit" key={index}>
      <label>Opsi {letters[index]}<textarea rows={2} value={option} onChange={event => {
        const options = [...question.options]; options[index] = event.target.value; edit({ options });
      }} /></label>
      {question.scoring.type === 'single' ? <label className="radio"><input type="radio" name={'correct-' + question.id}
        checked={question.scoring.correct === index} onChange={() => edit({ scoring: { type: 'single', correct: index } })} /> Benar</label>
        : <label>Skor<input type="number" min={1} max={5} value={question.scoring.points[index]} onChange={event => {
          if (question.scoring.type !== 'weighted') return;
          const points = [...question.scoring.points]; points[index] = Number(event.target.value);
          edit({ scoring: { type: 'weighted', points } });
        }} /></label>}
    </div>)}
    <label>Pembahasan<textarea rows={4} value={question.explanation ?? ''} onChange={event => edit({ explanation: event.target.value })} /></label>
  </div>;
}

function Editor() {
  const { id } = useParams();
  const [draft, setDraft] = useState<Draft>();
  const [content, setContent] = useState<PackageContent>();
  const [selectedId, setSelectedId] = useState<string>();
  const [tab, setTab] = useState<'questions' | 'settings' | 'access'>('questions');
  const [filters, setFilters] = useState(initialQuestionFilters);
  const [accessOpened, setAccessOpened] = useState(false);
  const detailPanel = useRef<HTMLElement>(null);
  const [preview, setPreview] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [dirty, setDirty] = useState(false);

  function load(next: Draft) { setDraft(next); setContent(next.content); setDirty(false); }
  useEffect(() => {
    let current = true;
    void api<Draft>('/admin/packages/' + id).then(data => { if (current) load(data); })
      .catch(error => { if (current) setError(message(error)); });
    return () => { current = false; };
  }, [id]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  if (!draft || !content || draft.id !== id) return error ? <ErrorBanner>{error}</ErrorBanner> : <p role="status">Memuat paket…</p>;
  const sections = Map.groupBy(content.questions, question => question.section);
  const visible = filterQuestions(content.questions, filters);
  const current = content.questions.find(question => question.id === selectedId) ?? visible[0];
  const selected = current ? content.questions.indexOf(current) : -1;

  function applyFilters(next: QuestionFilters) {
    setSelectedId(current && filterQuestions([current], next).length ? current.id : undefined);
    setFilters(next);
  }

  function selectQuestion(questionId: string) {
    setSelectedId(questionId);
    if (window.matchMedia('(max-width: 900px)').matches) {
      detailPanel.current?.focus({ preventScroll: true });
      detailPanel.current?.scrollIntoView({ block: 'start' });
    }
  }

  function edit(changes: Partial<PackageContent>) {
    setContent(value => value ? { ...value, ...changes } : value);
    setDirty(true);
    setNotice('');
  }

  function addQuestion() {
    if (!content) return;
    const section = filters.section || current?.section || content.questions.at(-1)?.section || 'Soal';
    const inSection = sections.get(section) ?? [];
    const last = inSection.at(-1);
    const scoring: Question['scoring'] = last?.scoring.type === 'weighted'
      ? { type: 'weighted', points: [5, 4, 3, 2, 1] } : { type: 'single', correct: 0 };
    const question: Question = {
      id: crypto.randomUUID(),
      number: Math.max(0, ...inSection.map(item => item.number)) + 1,
      section, text: '', options: Array<string>(last?.options.length ?? 5).fill(''), scoring, images: [],
    };
    const questions = [...content.questions];
    questions.splice(last ? questions.indexOf(last) + 1 : questions.length, 0, question);
    edit({ questions });
    setSelectedId(question.id);
    setFilters({ ...initialQuestionFilters, section: filters.section });
    setPreview(false);
  }

  function move(offset: number) {
    if (!content || !current) return;
    const target = selected + offset;
    if (content.questions[target]?.section !== current.section) return;
    const questions = [...content.questions];
    [questions[selected], questions[target]] = [questions[target], questions[selected]];
    edit({ questions });
    setSelectedId(current.id);
  }

  async function save(publish: boolean) {
    if (!draft || !content) return;
    setPending(true);
    setError('');
    setNotice('');
    try {
      let saved = draft;
      if (dirty) {
        saved = await api<Draft>('/admin/packages/' + id, 'PUT', { revision: draft.revision, content });
        load(saved);
      }
      if (publish) {
        saved = await api<Draft>('/admin/packages/' + id + '/publish', 'POST', { revision: saved.revision });
        load(saved);
      }
      setNotice(publish ? publicationNotices[saved.accessMode] : 'Draf tersimpan.');
    } catch (error) { setError(message(error)); }
    finally { setPending(false); }
  }

  return <>
    <Link className="back-link" to="/admin"><ArrowLeft size={16} /> Paket</Link>
    <PageHead title={content.title} actions={<>
      <a href={'/api/admin/packages/' + id + '/export'} className="button secondary"><Download size={17} /> Ekspor Excel</a>
      <button className="secondary" disabled={pending || !dirty} onClick={() => void save(false)}>Simpan draf</button>
      <button disabled={pending || draft.archived || (!dirty && !draft.hasDraft)} onClick={() => void save(true)}>Terbitkan</button>
    </>}>{draft.archived ? 'Arsip' : draft.published ? 'Paket terbit' : 'Draf'}{dirty ? ' · Perubahan belum disimpan' : ''}</PageHead>
    <ErrorBanner>{error}</ErrorBanner>
    {notice && <p className="success" role="status">{notice}</p>}
    <div className="tabs editor-tabs" role="group" aria-label="Pengaturan editor paket">
      <button aria-pressed={tab === 'questions'} className={tab === 'questions' ? 'active' : ''}
        onClick={() => setTab('questions')}>Soal ({content.questions.length})</button>
      <button aria-pressed={tab === 'settings'} className={tab === 'settings' ? 'active' : ''}
        onClick={() => setTab('settings')}>Pengaturan paket</button>
      <button aria-pressed={tab === 'access'} className={tab === 'access' ? 'active' : ''}
        onClick={() => { setAccessOpened(true); setTab('access'); }}>Akses peserta</button>
    </div>
    {accessOpened && <div hidden={tab !== 'access'}>
      <PackageAccessPanel key={draft.id} id={draft.id} access={draft}
        onChange={access => setDraft(current => current && { ...current, ...access })} />
    </div>}
    {tab === 'settings' && <fieldset className="panel field-grid package-settings" disabled={pending}>
      <label>Nama paket<input value={content.title} onChange={event => edit({ title: event.target.value })} maxLength={180} /></label>
      <label>Mode<select value={content.mode} onChange={event => {
        const mode = event.target.value as Mode;
        edit({ mode, durationMinutes: mode === 'diagnostic' ? null : content.durationMinutes ?? 100 });
      }}>{Object.entries(modeLabels).map(([mode, label]) => <option value={mode} key={mode}>{label}</option>)}</select></label>
      <label>Durasi (menit)<input disabled={content.mode === 'diagnostic'} type="number" min={1} max={600}
        value={content.durationMinutes ?? ''} onChange={event => edit({ durationMinutes: Number(event.target.value) || null })} /></label>
    </fieldset>}
    {tab === 'questions' && <div className="editor-layout">
      <EditorQuestions questions={visible} sections={sections} filters={filters} selectedId={current?.id}
        disabled={pending} onFilter={applyFilters} onSelect={selectQuestion} onAdd={addQuestion} />
      {current ? <section className="panel editor-detail" ref={detailPanel} tabIndex={-1} aria-labelledby="judul-editor-soal">
        <div className="editor-detail-title">
          <h2 id="judul-editor-soal">{current.section} · Soal {current.number}</h2>
          <a className="button secondary editor-list-link" href="#daftar-soal-editor"><List size={16} /> Daftar soal</a>
        </div>
        <div className="actions editor-actions">
          <button className="secondary" onClick={() => setPreview(!preview)}><Eye size={17} /> {preview ? 'Edit soal' : 'Pratinjau'}</button>
          <button className="secondary icon-button" aria-label="Geser ke atas" disabled={pending || content.questions[selected - 1]?.section !== current.section} onClick={() => move(-1)}><ArrowUp size={17} /></button>
          <button className="secondary icon-button" aria-label="Geser ke bawah" disabled={pending || content.questions[selected + 1]?.section !== current.section} onClick={() => move(1)}><ArrowDown size={17} /></button>
          <button className="text-button danger-text" disabled={pending} onClick={() => {
            const questions = content.questions.filter(question => question.id !== current.id);
            edit({ questions });
            const remaining = filterQuestions(questions, filters);
            setSelectedId(remaining[Math.max(0, Math.min(visible.indexOf(current), remaining.length - 1))]?.id);
            if (filters.section && !questions.some(question => question.section === filters.section)) {
              setFilters({ ...filters, section: '' });
            }
          }}>Hapus soal</button>
        </div>
        {preview ? <div className="exam-question"><QuestionContent question={current} /><div className="answers">
          {current.options.map((option, index) => <div key={index} className="option"><span className="letter">{letters[index]}</span><MathText text={option} /></div>)}
        </div></div> : <fieldset disabled={pending}><QuestionEditor key={current.id} question={current} onChange={question => {
          setSelectedId(question.id);
          const questions = content.questions.map(item => item.id === question.id ? question : item);
          edit({ questions });
          if (filters.section && !questions.some(item => item.section === filters.section)) {
            setFilters({ ...filters, section: '' });
          }
        }} /></fieldset>}
      </section> : <Empty>{content.questions.length ? 'Ubah filter untuk memilih soal.' : 'Tambah soal untuk mengisi paket ini.'}</Empty>}
    </div>}
  </>;
}

function Results() {
  const [rows, setRows] = useState<{ items: ResultRow[]; more: boolean }>();
  const [packages, setPackages] = useState<AdminPackage[]>([]);
  const [filters, setFilters] = useState({ packageId: '', search: '', offset: 0 });
  const [error, setError] = useState('');
  useEffect(() => { void api<AdminPackage[]>('/admin/packages').then(setPackages).catch(error => setError(message(error))); }, []);
  useEffect(() => {
    let current = true;
    const query = new URLSearchParams({ offset: String(filters.offset) });
    if (filters.packageId) query.set('packageId', filters.packageId);
    if (filters.search) query.set('search', filters.search);
    void api<{ items: ResultRow[]; more: boolean }>('/admin/results?' + query).then(data => {
      if (current) { setRows(data); setError(''); }
    }).catch(error => { if (current) setError(message(error)); });
    return () => { current = false; };
  }, [filters]);
  return <><PageHead title="Hasil peserta">Cari peserta, pilih paket, dan buka rincian jawaban.</PageHead>
    <form className="panel inline-form" onSubmit={event => {
      event.preventDefault();
      const values = new FormData(event.currentTarget);
      setFilters({ search: String(values.get('search')), packageId: String(values.get('packageId')), offset: 0 });
    }}>
      <label>Peserta<input name="search" placeholder="Nama atau email" /></label>
      <label>Paket<select name="packageId"><option value="">Semua paket</option>
        {packages.map(item => <option key={item.id} value={item.id}>{item.title}</option>)}</select></label>
      <button>Terapkan filter</button>
    </form>
    <ErrorBanner>{error}</ErrorBanner>
    {rows && <ResultTable rows={rows.items} admin />}
    <div className="actions pagination">
      {filters.offset > 0 && <button className="secondary" onClick={() => setFilters({ ...filters, offset: filters.offset - 50 })}>Sebelumnya</button>}
      {rows?.more && <button className="secondary" onClick={() => setFilters({ ...filters, offset: filters.offset + 50 })}>Berikutnya</button>}
    </div>
  </>;
}

function Tokens() {
  const [tokens, setTokens] = useState<AgentToken[]>([]);
  const [label, setLabel] = useState('');
  const [created, setCreated] = useState('');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  useEffect(() => { void api<AgentToken[]>('/admin/tokens').then(setTokens).catch(error => setError(message(error))); }, []);

  async function add(event: FormEvent) {
    event.preventDefault();
    setPending(true); setError(''); setCreated('');
    try {
      const { token, ...record } = await api<AgentToken & { token: string }>('/admin/tokens', 'POST', { label });
      setTokens(values => [record, ...values]); setCreated(token); setLabel('');
    } catch (error) { setError(message(error)); }
    finally { setPending(false); }
  }

  async function revoke(id: string) {
    if (!window.confirm('Cabut akses token ini?')) return;
    setPending(true); setError('');
    try {
      await api('/admin/tokens/' + id, 'DELETE');
      setTokens(values => values.filter(token => token.id !== id)); setCreated('');
    } catch (error) { setError(message(error)); }
    finally { setPending(false); }
  }

  return <>
    <PageHead title="Akses MCP">Hubungkan AI agent untuk membuat dan memeriksa draf paket.</PageHead>
    <ErrorBanner>{error}</ErrorBanner>
    <section className="panel form-panel"><h2>Pengaturan koneksi</h2>
      <label>Endpoint<input readOnly value={window.location.origin + '/mcp'} /></label>
      <p>Pilih Streamable HTTP pada client MCP dan isi header <code>Authorization: Bearer TOKEN</code>.</p>
    </section>
    <form className="panel inline-form" onSubmit={add}>
      <label>Nama token<input required maxLength={100} value={label} onChange={event => setLabel(event.target.value)} /></label>
      <button disabled={pending}><KeyRound size={17} /> Buat token</button>
    </form>
    {created && <div className="panel form-panel"><label>Salin token sekarang<input value={created} readOnly onFocus={event => event.target.select()} /></label>
      <button className="secondary" onClick={() => void navigator.clipboard.writeText(created).catch(error => setError(message(error)))}>Salin token</button></div>}
    {tokens.length ? <div className="panel table-wrap"><table>
      <thead><tr><th>Token</th><th>Dibuat</th><th>Aksi</th></tr></thead>
      <tbody>{tokens.map(token => <tr key={token.id}><td>{token.label}</td><td>{formatDate(token.createdAt)}</td>
        <td><button className="text-button danger-text" disabled={pending} onClick={() => void revoke(token.id)}>Cabut</button></td></tr>)}</tbody>
    </table></div> : <Empty>Belum ada token MCP.</Empty>}
  </>;
}

export default function Admin() {
  return <>
    <nav className="tabs admin-tabs" aria-label="Navigasi admin">
      <NavLink to="/admin" end>Paket</NavLink><NavLink to="/admin/import">Impor Excel</NavLink>
      <NavLink to="/admin/results">Hasil peserta</NavLink><NavLink to="/admin/mcp">Akses MCP</NavLink>
    </nav>
    <Routes>
      <Route index element={<PackageList />} />
      <Route path="packages/:id" element={<Editor />} />
      <Route path="import" element={<ImportPage />} />
      <Route path="results" element={<Results />} />
      <Route path="results/:id" element={<AttemptPage admin />} />
      <Route path="mcp" element={<Tokens />} />
    </Routes>
  </>;
}
