import { ArrowRight, BookOpen, Brain, Clock3, FileCheck2, KeyRound, LockKeyhole } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import type { AttemptView, CatalogItem, Mode, ResultRow, User } from '../../shared/models.js';
import { api, message } from './api.js';
import { Empty, ErrorBanner, formatDate, modeLabels, PageHead } from './ui.js';

const modeIcons = { practice: BookOpen, diagnostic: Brain, simulation: FileCheck2 };
const filters = ['all', 'practice', 'diagnostic', 'simulation'] as const;
const instructions: Record<Mode, string> = {
  practice: 'Pembahasan muncul setelah setiap jawaban. Tiga kali keluar dari tab ujian akan mengakhiri percobaan.',
  diagnostic: 'Jawaban terkunci setelah dipilih. Pembahasan tampil setelah selesai.',
  simulation: 'Kamu bisa menandai soal untuk ditinjau dan mengubah jawaban sampai waktu habis atau ujian dikumpulkan.',
};

export function Catalog({ user }: { user: User }) {
  const [items, setItems] = useState<CatalogItem[]>();
  const [filter, setFilter] = useState<Mode | 'all'>('all');
  const [selected, setSelected] = useState<CatalogItem>();
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const [startError, setStartError] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [redeemOpen, setRedeemOpen] = useState(false);
  const [token, setToken] = useState('');
  const [redeeming, setRedeeming] = useState(false);
  const [redeemError, setRedeemError] = useState('');
  const [redeemNotice, setRedeemNotice] = useState('');
  const navigate = useNavigate();
  useEffect(() => { void api<CatalogItem[]>('/catalog').then(setItems).catch(error => setError(message(error))); }, []);

  useEffect(() => {
    const modal = dialog.current;
    if (!selected || !modal || modal.open) return;
    modal.showModal();
    cancel.current?.focus();
  }, [selected]);

  async function start(item: CatalogItem) {
    if (pending) return;
    setStartError('');
    setPending(true);
    try {
      const attempt = await api<AttemptView>('/packages/' + item.id + '/attempts', 'POST');
      navigate('/attempts/' + attempt.id);
    } catch (error) { setStartError(message(error)); }
    finally { setPending(false); }
  }

  async function redeem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setRedeeming(true);
    setRedeemError('');
    setRedeemNotice('');
    try {
      const unlocked = await api<{ title: string }>('/package-access/redeem', 'POST', { token });
      setItems(await api<CatalogItem[]>('/catalog'));
      setFilter('all');
      setToken('');
      setRedeemOpen(false);
      setRedeemNotice('Akses paket ' + unlocked.title + ' ditambahkan.');
    } catch (error) { setRedeemError(message(error)); }
    finally { setRedeeming(false); }
  }

  const visible = items?.filter(item => filter === 'all' || filter === item.mode);
  return <>
    <div className="catalog-hero">
      <div><h1>Halo, {user.name.split(/\s+/)[0]}!</h1>
        <p>Pilih paket untuk mulai latihan atau lanjutkan progresmu.</p></div>
      <Link className="button hero-button" to="/results">Riwayat hasil <ArrowRight size={17} /></Link>
    </div>
    <section className="catalog-section">
      <PageHead title="Paket tryout" actions={
        <button className="secondary" aria-expanded={redeemOpen} aria-controls="redeem-package"
          onClick={() => setRedeemOpen(!redeemOpen)}><KeyRound size={17} /> Masukkan token</button>
      } />
      {redeemOpen && <form id="redeem-package" className="panel form-panel" onSubmit={redeem}>
        <ErrorBanner>{redeemError}</ErrorBanner>
        <div className="access-form">
          <label>Token paket<input required autoFocus autoComplete="off" spellCheck={false} maxLength={30}
            value={token} onChange={event => setToken(event.target.value)} /></label>
          <button disabled={redeeming}>{redeeming ? 'Memeriksa…' : 'Buka paket'}</button>
        </div>
      </form>}
      {redeemNotice && <p className="success" role="status">{redeemNotice}</p>}
      <div className="tabs" aria-label="Filter paket">{filters.map(mode =>
        <button key={mode} className={mode === filter ? 'active' : ''} aria-pressed={mode === filter}
          onClick={() => setFilter(mode)}>{mode === 'all' ? 'Semua paket' : modeLabels[mode]}</button>)}</div>
      <ErrorBanner>{error}</ErrorBanner>
      <dialog ref={dialog} className="panel start-dialog" id="petunjuk-tryout" aria-labelledby="judul-petunjuk"
        onCancel={event => { if (pending) event.preventDefault(); }} onClose={() => setSelected(undefined)}>
        {selected && <>
          <header>
            <h2 id="judul-petunjuk">Petunjuk tryout</h2>
            <p className="start-package-title">{selected.title}</p>
          </header>
          <div className="start-facts">
            <span><FileCheck2 size={17} aria-hidden="true" /> {selected.questionCount} soal</span>
            <span><Clock3 size={17} aria-hidden="true" /> {selected.durationMinutes ? selected.durationMinutes + ' menit' : 'Tanpa batas waktu'}</span>
          </div>
          <p>{instructions[selected.mode]}</p>
          {selected.durationMinutes && <p className="start-note">Timer berjalan setelah kamu mulai.</p>}
          <ErrorBanner>{startError}</ErrorBanner>
          <div className="actions start-actions">
            <button ref={cancel} className="secondary" disabled={pending} onClick={() => dialog.current?.close()}>Batal</button>
            <button disabled={pending} onClick={() => void start(selected)}>
              {pending ? 'Menyiapkan…' : 'Mulai tryout'} <ArrowRight size={17} aria-hidden="true" />
            </button>
          </div>
        </>}
      </dialog>
      {!items && !error && <p role="status">Memuat paket…</p>}
      {visible?.length === 0 && <Empty>Belum ada paket dalam kategori ini.</Empty>}
      <div className="card-grid">{visible?.map(item => {
        const Icon = modeIcons[item.mode];
        return <article key={item.id} className={'package-card ' + (item.lock ? 'locked' : '')}>
          <div className="card-top"><span className={'mode-icon ' + item.mode}><Icon size={22} /></span>
            <span className={'tag ' + item.mode}>{modeLabels[item.mode]}</span></div>
          <h2>{item.title}</h2>
          <div className="card-meta"><span>{item.questionCount} soal</span>
            <span><Clock3 size={15} />{item.durationMinutes ? item.durationMinutes + ' menit' : 'Tanpa batas'}</span></div>
          {item.best !== null && <p className="best">Skor terbaik {item.best}</p>}
          {item.activeAttempt ? <Link className="button secondary" to={'/attempts/' + item.activeAttempt}>{item.readOnly ? 'Lihat percobaan' : 'Lanjutkan'} <ArrowRight size={17} /></Link>
            : item.lock ? <span className="lock-note"><LockKeyhole size={15} /> {item.lock}</span>
            : item.readOnly ? <span className="lock-note"><LockKeyhole size={15} /> Akses dicabut · hanya dapat dilihat</span>
            : <button className="secondary" aria-haspopup="dialog" aria-controls="petunjuk-tryout" onClick={() => {
              setStartError('');
              setSelected(item);
            }}>Lihat petunjuk <ArrowRight size={17} /></button>}
        </article>;
      })}</div>
    </section>
  </>;
}

export function ResultTable({ rows, admin = false }: { rows: ResultRow[]; admin?: boolean }) {
  if (!rows.length) return <Empty>Belum ada hasil ujian.</Empty>;
  return <div className="table-wrap panel"><table>
    <thead><tr><th>Paket</th>{admin && <th>Peserta</th>}<th>Selesai</th><th>Skor</th><th>Rincian</th></tr></thead>
    <tbody>{rows.map(row => <tr key={row.id}><td><strong>{row.title}</strong></td>
      {admin && <td>{row.name}<small>{row.email}</small></td>}
      <td>{formatDate(row.completedAt)}</td><td>{row.points} / {row.maxPoints}</td>
      <td><Link to={(admin ? '/admin/results/' : '/attempts/') + row.id}>Lihat hasil</Link></td></tr>)}</tbody>
  </table></div>;
}

export function History() {
  const [data, setData] = useState<{ items: ResultRow[]; more: boolean }>();
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    void api<{ items: ResultRow[]; more: boolean }>('/results?offset=' + offset).then(data => {
      if (current) { setData(data); setError(''); }
    }).catch(error => { if (current) setError(message(error)); });
    return () => { current = false; };
  }, [offset]);
  return <><PageHead title="Riwayat hasil">Lihat skor dan pembahasan dari percobaan yang sudah selesai.</PageHead>
    <ErrorBanner>{error}</ErrorBanner>
    {data ? <ResultTable rows={data.items} /> : !error && <p role="status">Memuat hasil…</p>}
    <div className="actions pagination">
      {offset > 0 && <button className="secondary" onClick={() => setOffset(offset - 50)}>Sebelumnya</button>}
      {data?.more && <button className="secondary" onClick={() => setOffset(offset + 50)}>Berikutnya</button>}
    </div>
  </>;
}
