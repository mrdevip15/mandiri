import { ClipboardCheck, ImageOff } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Mode, Question } from '../../shared/models.js';

export const modeLabels: Record<Mode, string> = { practice: 'Latihan', diagnostic: 'Diagnostik', simulation: 'Simulasi' };
export const letters = ['A', 'B', 'C', 'D', 'E'];
export const formatDate = (value: string) =>
  new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));

export function Brand() {
  return <div className="brand">
    <span className="brand-icon"><ClipboardCheck size={22} aria-hidden="true" /></span>
    <span><strong>SmartTryout System</strong><small>Provided by mrdevip15</small></span>
  </div>;
}

export function PageHead({ title, children, actions }: { title: string; children?: ReactNode; actions?: ReactNode }) {
  return <header className="page-head">
    <div><h1>{title}</h1>{children && <p>{children}</p>}</div>
    {actions && <div className="actions">{actions}</div>}
  </header>;
}

export function ErrorBanner({ children }: { children?: ReactNode }) {
  return children ? <p className="error" role="alert">{children}</p> : null;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="panel empty">{children}</div>;
}

export function MathText({ text }: { text: string }) {
  const element = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const target = element.current;
    if (!target) return;
    target.textContent = text;
    if (!/\$|\\[([]/.test(text)) return;
    let current = true;
    void Promise.all([import('katex/contrib/auto-render'), import('katex/dist/katex.min.css')]).then(([module]) => {
      if (current) module.default(target, {
        delimiters: [{ left: '$$', right: '$$', display: true }, { left: '$', right: '$', display: false },
          { left: '\\(', right: '\\)', display: false }, { left: '\\[', right: '\\]', display: true }],
        throwOnError: false,
      });
    }).catch(() => undefined);
    return () => { current = false; };
  }, [text]);
  return <div className="math" ref={element} />;
}

function pipeCell(line: string) {
  const value = line.trim();
  if (!value.endsWith('|')) return null;
  const cell = value.slice(0, -1).replace(/^\|/, '').trim();
  return cell && !cell.includes('|') ? cell : null;
}

function pipeTableColumns(cells: string[]) {
  const first = cells[0]?.toLocaleLowerCase('id-ID');
  if ((first === 'x' && cells[1]?.toLocaleLowerCase('id-ID') === 'y') ||
      (first === 'p' && cells[1]?.toLocaleLowerCase('id-ID') === 'q')) return 2;
  if (first === 'produk') {
    let storeHeaders = 0;
    while (/^toko\s+[a-z]$/i.test(cells[storeHeaders + 1] ?? '')) storeHeaders += 1;
    return storeHeaders >= 2 ? storeHeaders + 1 : 0;
  }
  if (first === 'toko' && cells[1]?.toLocaleLowerCase('id-ID') === 'harga dasar' &&
      cells[2]?.toLocaleLowerCase('id-ID') === 'diskon') return 3;
  return 0;
}

function questionTextBlocks(text: string) {
  const lines = text.split('\n');
  const blocks: ({ type: 'text'; text: string } | { type: 'table'; rows: string[][] })[] = [];
  let paragraph: string[] = [];
  const flushParagraph = () => {
    if (paragraph.length) blocks.push({ type: 'text', text: paragraph.join('\n') });
    paragraph = [];
  };

  for (let index = 0; index < lines.length;) {
    if (pipeCell(lines[index]) === null) {
      paragraph.push(lines[index++]);
      continue;
    }
    let end = index;
    const cells: string[] = [];
    while (end < lines.length) {
      const cell = pipeCell(lines[end]);
      if (cell === null) break;
      cells.push(cell);
      end += 1;
    }
    const columns = pipeTableColumns(cells);
    if (!columns || cells.length < columns * 2 || cells.length % columns !== 0) {
      paragraph.push(...lines.slice(index, end));
      index = end;
      continue;
    }
    flushParagraph();
    const rows: string[][] = [];
    for (let cell = 0; cell < cells.length; cell += columns) rows.push(cells.slice(cell, cell + columns));
    blocks.push({ type: 'table', rows });
    index = end;
  }
  flushParagraph();
  return blocks;
}

export function QuestionText({ text }: { text: string }) {
  const blocks = questionTextBlocks(text);
  if (!blocks.some(block => block.type === 'table')) return <MathText text={text} />;
  return <div className="question-text">
    {blocks.map((block, index) => block.type === 'text'
      ? block.text.trim() ? <MathText key={index} text={block.text} /> : null
      : <div className="question-text-table" key={index}>
        <table><thead><tr>{block.rows[0].map((cell, cellIndex) =>
          <th key={cellIndex} scope="col"><MathText text={cell} /></th>)}</tr></thead>
          <tbody>{block.rows.slice(1).map((row, rowIndex) => <tr key={rowIndex}>{row.map((cell, cellIndex) =>
            <td key={cellIndex}><MathText text={cell} /></td>)}</tr>)}</tbody>
        </table>
      </div>)}
  </div>;
}

function QuestionImage({ url, index }: { url: string; index: number }) {
  const [failed, setFailed] = useState(false);
  return failed ? <p className="image-error"><ImageOff size={18} /> Gambar {index + 1} gagal dimuat.</p>
    : <img src={url} alt={'Gambar soal ' + (index + 1)} referrerPolicy="no-referrer" onError={() => setFailed(true)} />;
}

export function QuestionImages({ images }: { images: string[] }) {
  return images.length ? <div className="question-images">
    {images.map((url, index) => <QuestionImage key={url + index} url={url} index={index} />)}
  </div> : null;
}

export function QuestionContent({ question }: { question: Pick<Question, 'text' | 'images'> }) {
  return <><QuestionText text={question.text} /><QuestionImages images={question.images} /></>;
}
