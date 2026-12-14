import { Archive, ArchiveRestore, Copy, KeyRound } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import type { PackageAccess, PackageAccessMode, PackageToken } from '../../shared/models.js';
import { api, message } from './api.js';
import { ErrorBanner, formatDate } from './ui.js';

export function PackageAccessPanel({ id, access, onChange }: {
  id: string;
  access: PackageAccess;
  onChange: (access: PackageAccess) => void;
}) {
  const [tokens, setTokens] = useState<PackageToken[]>([]);
  const [label, setLabel] = useState('');
  const [mode, setMode] = useState(access.accessMode);
  const [created, setCreated] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [pending, setPending] = useState(false);
  const endpoint = '/admin/packages/' + id;

  useEffect(() => {
    let current = true;
    void api<PackageToken[]>(endpoint + '/tokens').then(data => {
      if (current) setTokens(data);
    }).catch(error => { if (current) setError(message(error)); });
    return () => { current = false; };
  }, [endpoint]);

  async function run(action: () => Promise<void>) {
    setPending(true);
    setError('');
    setNotice('');
    try { await action(); }
    catch (error) { setError(message(error)); }
    finally { setPending(false); }
  }

  async function saveAccess(changes: Partial<PackageAccess>) {
    const saved = await api<PackageAccess>(endpoint + '/access', 'PUT', changes);
    onChange(saved);
    setMode(saved.accessMode);
    setNotice(saved.archived ? 'Paket tersimpan di arsip.' : 'Akses paket diperbarui.');
    if (saved.archived || saved.accessMode !== 'token') setCreated('');
  }

  function add(event: FormEvent) {
    event.preventDefault();
    void run(async () => {
      const { token, ...record } = await api<PackageToken & { token: string }>(endpoint + '/tokens', 'POST', { label });
      setTokens(current => [record, ...current]);
      setCreated(token);
      setLabel('');
    });
  }

  function revoke(id: string) {
    if (!window.confirm('Cabut token ini beserta akses peserta yang menggunakannya?')) return;
    void run(async () => {
      await api(endpoint + '/tokens/' + id, 'DELETE');
      setTokens(values => values.map(token => token.id === id ? { ...token, revokedAt: new Date().toISOString() } : token));
      setCreated('');
      setNotice('Token dicabut.');
    });
  }

  return <section className="panel form-panel access-panel">
    <div className="card-top">
      <h2>Akses peserta</h2>
      <button className="secondary" type="button" disabled={pending} onClick={() => void run(() => saveAccess({ archived: !access.archived }))}>
        {access.archived ? <><ArchiveRestore size={17} /> Pulihkan dari arsip</> : <><Archive size={17} /> Arsipkan paket</>}
      </button>
    </div>
    <ErrorBanner>{error}</ErrorBanner>
    {notice && <p className="success" role="status">{notice}</p>}
    {access.archived ? <p>Paket diarsipkan dan tersembunyi dari katalog peserta.</p> :
      <form className="access-form" onSubmit={event => { event.preventDefault(); void run(() => saveAccess({ accessMode: mode })); }}>
        <label>Visibilitas paket<select disabled={pending} value={mode} onChange={event => setMode(event.target.value as PackageAccessMode)}>
          <option value="disabled">Nonaktif</option><option value="public">Semua peserta</option><option value="token">Peserta dengan token</option>
        </select></label>
        <button disabled={pending || mode === access.accessMode}>Simpan akses</button>
      </form>}
    {!access.archived && access.accessMode === 'token' && <form className="access-form" onSubmit={add}>
      <label>Nama token<input required maxLength={100} value={label} onChange={event => setLabel(event.target.value)}
        placeholder="Mis. Kelas A" /></label>
      <button className="secondary" disabled={pending}><KeyRound size={17} /> Buat token paket</button>
    </form>}
    {created && <div className="access-form">
      <label>Token paket baru<input readOnly value={created} onFocus={event => event.target.select()} /></label>
      <button className="secondary" onClick={() => void navigator.clipboard.writeText(created)
        .then(() => setNotice('Token disalin.')).catch(error => setError(message(error)))}><Copy size={17} /> Salin token</button>
    </div>}
    {!!tokens.length && <div className="table-wrap"><table>
      <thead><tr><th>Token paket</th><th>Peserta</th><th>Status</th><th>Aksi</th></tr></thead>
      <tbody>{tokens.map(token => <tr key={token.id}>
        <td>{token.label}<small>{formatDate(token.createdAt)}</small></td><td>{token.redemptions}</td>
        <td>{token.revokedAt ? 'Dicabut' : 'Aktif'}</td>
        <td>{!token.revokedAt && <button className="text-button danger-text" disabled={pending} onClick={() => revoke(token.id)}>Cabut</button>}</td>
      </tr>)}</tbody>
    </table></div>}
  </section>;
}
