import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline/promises';
import { hash } from 'argon2';
import { z } from 'zod';
import type { PackageContent, Question } from '../shared/models.js';
import { createPool, migrate, transaction } from './db.js';
import { readWorkbook } from './excel.js';
import { contentSchema, emailSchema, passwordSchema } from './validation.js';

type LegacyQuestion = {
  opsi: string[]; kunci: number; soal: string; kategori?: string; mapel?: string; tingkat?: number; pembahasan?: string;
} | {
  options: Record<string, string>[]; key: string; text: string; cat: string; explain?: string;
};

async function loadLegacy(file: string, section: string): Promise<Question[]> {
  const questions: LegacyQuestion[] = JSON.parse(await readFile(file + '.json', 'utf8'));
  return questions.map((question, index) => {
    const base = { id: randomUUID(), number: index + 1, section, images: [] };
    if ('opsi' in question) return { ...base, text: question.soal, options: question.opsi,
      category: [question.mapel, question.kategori].filter(Boolean).join(' · ') || undefined,
      level: question.tingkat, explanation: question.pembahasan, scoring: { type: 'single', correct: question.kunci } };
    const choices = Object.entries(question.options[0]);
    return { ...base, text: question.text, options: choices.map(([, text]) => text),
      category: question.cat, explanation: question.explain,
      scoring: { type: 'single', correct: choices.findIndex(([key]) => key === question.key.toLowerCase()) } };
  });
}

const database = createPool();

async function seed() {
  const legacy: { file: string; title: string; duration: number | null; level?: number; pass?: number; archived?: boolean; diagnostic?: number }[] = [
    ...Array.from({ length: 5 }, (_, index) => ({
      file: 'questions-' + (index + 1), title: 'Latihan Level ' + (index + 1), duration: 25, level: index + 1, pass: 8,
    })),
    { file: 'akmil', title: 'Paket AKMIL', duration: 50, pass: 20, archived: true },
    { file: 'latihan-andi-1', title: 'Latihan Andi 1', duration: 30, pass: 8, archived: true },
    ...Array.from({ length: 5 }, (_, index) => ({
      file: 'diagnostik-numerasi-cpns' + (index ? '-' + (index + 1) : ''),
      title: 'Diagnostik Numerasi CPNS · Paket ' + (index + 1), duration: null, diagnostic: index + 1,
    })),
  ];
  const packages = await Promise.all(legacy.map(async (item): Promise<{ item: typeof legacy[number]; content: PackageContent }> => ({
    item,
    content: contentSchema.parse({
      title: item.title, mode: item.diagnostic ? 'diagnostic' : 'practice', durationMinutes: item.duration,
      questions: await loadLegacy(item.file, item.diagnostic ? 'Numerasi' : 'Latihan'),
    }),
  })));
  const sample = await readWorkbook(await readFile('data/soal-kedinasan-01-super.xlsx'), 'Kedinasan 01 SUPER', 100);
  if (!sample.content) throw new Error(JSON.stringify(sample.issues));
  await transaction(database, async client => {
    for (const { item, content } of packages) {
      const id = randomUUID();
      const { rowCount } = await client.query(
        `INSERT INTO packages (id, seed_key, legacy_level, diagnostic_order, archived, passing_score, published_version)
         VALUES ($1,$2,$3,$4,$5,$6,1) ON CONFLICT (seed_key) DO NOTHING`,
        [id, item.file, item.level, item.diagnostic, item.archived ?? false, item.pass],
      );
      if (rowCount) await client.query('INSERT INTO package_versions VALUES ($1, 1, $2)', [id, content]);
    }
    await client.query('INSERT INTO packages (id, seed_key, draft) VALUES ($1, $2, $3) ON CONFLICT (seed_key) DO NOTHING',
      [randomUUID(), 'kedinasan-01-super', sample.content]);
  });
  console.log('Seed SmartTryout selesai.');
}

try {
  const [command, emailArg, nameArg] = process.argv.slice(2);
  if (command === 'migrate') await migrate(database);
  else if (command === 'seed') await seed();
  else if (command === 'admin') {
    const email = emailSchema.parse(emailArg);
    const name = z.string().trim().min(1).max(100).parse(nameArg);
    const input = createInterface({ input: process.stdin, terminal: false });
    let password: string | undefined;
    try {
      for await (const line of input) {
        password = line;
        break;
      }
    } finally {
      input.close();
    }
    await database.query('INSERT INTO users (name, email, password_hash, role) VALUES ($1,$2,$3,$4)',
      [name, email, await hash(passwordSchema.parse(password)), 'admin']);
    console.log('Akun admin dibuat.');
  } else throw new Error('Perintah tidak dikenal.');
} finally {
  await database.end();
}
