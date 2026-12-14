import { randomUUID } from 'node:crypto';
import ExcelJS from 'exceljs';
import yauzl from 'yauzl';
import type { PackageContent, Question } from '../shared/models.js';
import { contentSchema, HttpError, questionSchema } from './validation.js';

export const workbookMime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export const maxWorkbookBytes = 5 * 1024 * 1024;
const optionHeaders = ['A', 'B', 'C', 'D', 'E'];
const scoreHeaders = optionHeaders.map(letter => 'Skor ' + letter);
const metadataHeaders = ['Kategori', 'Pembahasan', 'Gambar 1', 'Gambar 2'];

export async function checkWorkbookZip(buffer: Buffer) {
  await new Promise<void>((resolve, reject) => {
    yauzl.fromBuffer(buffer, { lazyEntries: true }, (error, zip) => {
      if (error) return reject(error);
      let size = 0;
      zip.on('error', reject);
      zip.on('end', resolve);
      zip.on('entry', entry => {
        size += entry.uncompressedSize;
        if (size > 32 * 1024 * 1024 || zip.entryCount > 300) {
          zip.close();
          reject(new Error('Ukuran workbook setelah ekstraksi melebihi batas.'));
        } else {
          zip.readEntry();
        }
      });
      zip.readEntry();
    });
  });
}

function cellText(cell: ExcelJS.Cell): string {
  const value = cell.value;
  if (value === null || value === undefined) return '';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value);
  if ('hyperlink' in value) return value.text || value.hyperlink;
  if ('richText' in value) return value.richText.map(part => part.text).join('');
  throw new Error('Gunakan nilai teks atau angka pada sel ini.');
}

export interface ImportIssue { sheet: string; row: number; column: string; message: string }

export async function readWorkbook(buffer: Buffer, title: string, durationMinutes: number) {
  if (buffer.length > maxWorkbookBytes) throw new HttpError(413, 'Ukuran workbook maksimal 5 MB.');
  const workbook = new ExcelJS.Workbook();
  try {
    await checkWorkbookZip(buffer);
    await workbook.xlsx.load(buffer as unknown as Parameters<typeof workbook.xlsx.load>[0]);
  } catch {
    throw new HttpError(422, 'Workbook XLSX tidak bisa dibaca atau melebihi batas ukuran.');
  }

  const questions: Question[] = [];
  const issues: ImportIssue[] = [];
  const counts: { section: string; count: number }[] = [];
  for (const sheet of workbook.worksheets) {
    const before = questions.length;
    const headers = new Map<string, number>();
    const addIssue = (row: number, column: string, message: string) => {
      if (issues.length < 100) issues.push({ sheet: sheet.name, row, column, message });
    };
    sheet.getRow(1).eachCell((cell, column) => {
      const name = cell.text.trim().toLowerCase();
      if (headers.has(name)) addIssue(1, cell.address, 'Judul kolom berulang.');
      headers.set(name, column);
    });
    const has = (name: string) => headers.has(name.toLowerCase());
    const weighted = scoreHeaders.some(has);
    const required = ['No', 'Soal', 'A', 'B', ...(weighted ? [...optionHeaders.slice(2), ...scoreHeaders] : ['Kunci'])];
    const missing = required.filter(name => !has(name));
    if (weighted && has('Kunci')) addIssue(1, 'Kunci', 'Pilih satu jenis penilaian untuk bagian ini.');
    for (const name of missing) addIssue(1, name, 'Kolom wajib.');
    if (missing.length) continue;

    const usedNumbers = new Set<number>();
    sheet.eachRow((row, rowNumber) => {
      if (rowNumber === 1) return;
      if (questions.length >= 1000) {
        addIssue(rowNumber, 'Soal', 'Maksimal 1.000 soal per paket.');
        return;
      }
      const get = (name: string) => {
        const column = headers.get(name.toLowerCase());
        if (!column) return '';
        const cell = row.getCell(column);
        try {
          if (name.startsWith('Gambar') && cell.hyperlink) return cell.hyperlink;
          return cellText(cell);
        } catch (error) {
          addIssue(rowNumber, name, (error as Error).message);
          return '';
        }
      };
      const options = optionHeaders.map(get);
      while (options.length && !options.at(-1)?.trim()) options.pop();
      const correct = optionHeaders.indexOf(get('Kunci').trim().toUpperCase());
      const number = Number(get('No'));
      const level = get('Tingkat');
      const parsed = questionSchema.safeParse({
        id: randomUUID(), number, section: sheet.name, text: get('Soal'), options,
        scoring: weighted ? { type: 'weighted', points: scoreHeaders.map(name => Number(get(name))) }
          : { type: 'single', correct },
        category: get('Kategori') || undefined, explanation: get('Pembahasan') || undefined,
        images: [get('Gambar 1'), get('Gambar 2')].map(url => url.trim()).filter(Boolean),
        level: level ? Number(level) : undefined,
      });
      if (!parsed.success) {
        for (const issue of parsed.error.issues) {
          const [field, index] = issue.path;
          const columns: Record<string, string> = {
            number: 'No', text: 'Soal', options: typeof index === 'number' ? optionHeaders[index] : 'A–E',
            scoring: weighted ? scoreHeaders[Number(issue.path[2])] ?? 'Skor A–E' : 'Kunci',
            category: 'Kategori', explanation: 'Pembahasan', images: 'Gambar ' + (Number(index) + 1), level: 'Tingkat',
          };
          addIssue(rowNumber, columns[String(field)] ?? 'Soal', issue.message);
        }
      } else if (usedNumbers.has(number)) {
        addIssue(rowNumber, 'No', 'Nomor soal berulang dalam bagian.');
      } else {
        usedNumbers.add(number);
        questions.push(parsed.data);
      }
    });
    counts.push({ section: sheet.name, count: questions.length - before });
  }
  if (!questions.length && !issues.length) issues.push({ sheet: '', row: 0, column: '', message: 'Workbook belum berisi soal.' });
  const content = issues.length ? null : contentSchema.parse({ title, mode: 'simulation', durationMinutes, questions });
  return { content, issues, counts };
}

export async function writeWorkbook(content: PackageContent) {
  const workbook = new ExcelJS.Workbook();
  const sections = Map.groupBy(content.questions, question => question.section);
  if (!sections.size) sections.set('Soal', []);
  for (const [section, questions] of sections) {
    const sheet = workbook.addWorksheet(section);
    const weighted = questions[0]?.scoring.type === 'weighted';
    const hasLevel = questions.some(question => question.level !== undefined);
    sheet.addRow(['No', 'Soal', ...optionHeaders, ...(weighted ? scoreHeaders : ['Kunci']),
      ...metadataHeaders, ...(hasLevel ? ['Tingkat'] : [])]);
    for (const question of questions) {
      const options = optionHeaders.map((_, index) => question.options[index] ?? '');
      const scoring = question.scoring.type === 'weighted' ? question.scoring.points : [optionHeaders[question.scoring.correct]];
      sheet.addRow([question.number, question.text, ...options, ...scoring, question.category ?? '',
        question.explanation ?? '', question.images[0] ?? '', question.images[1] ?? '', ...(hasLevel ? [question.level ?? ''] : [])]);
    }
    sheet.views = [{ state: 'frozen', ySplit: 1 }];
    sheet.getRow(1).font = { bold: true };
    sheet.getColumn(1).width = 8;
    sheet.getColumn(2).width = 70;
  }
  return Buffer.from(await workbook.xlsx.writeBuffer());
}
